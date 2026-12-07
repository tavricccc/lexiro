import {
  useInfiniteQuery,
  useQuery,
  type InfiniteData,
} from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";

import type { RoundPage, RoundSummary } from "@/core/contract";
import {
  fitRecord,
  summaryOf,
  type PracticeRecord,
} from "@/core/domain/round";
import { syncStorage } from "@/platform/install";
import { api, ApiError } from "./api";
import { currentAccount } from "./auth";
import { isOnline } from "./network";
import { keys, queryClient } from "./queries";

/**
 * Finished rounds wait on the device until the Worker keeps them, so a round
 * finished offline still reaches the history. Sending a round again replaces
 * it there, so a resend is harmless and later stars are kept.
 */
const storageKey = (uid: string) => `lexiro:rounds:${uid}`;
const listeners = new Set<() => void>();
let snapshot: { uid: string; records: PracticeRecord[] } = {
  uid: "",
  records: [],
};

function read(uid: string): PracticeRecord[] {
  if (snapshot.uid === uid) return snapshot.records;
  let records: PracticeRecord[] = [];
  try {
    records = JSON.parse(syncStorage.getItem(storageKey(uid)) ?? "[]");
  } catch {
    records = [];
  }
  snapshot = { uid, records: Array.isArray(records) ? records : [] };
  return snapshot.records;
}

function write(uid: string, records: PracticeRecord[]) {
  snapshot = { uid, records };
  if (records.length) syncStorage.setItem(storageKey(uid), JSON.stringify(records));
  else syncStorage.removeItem(storageKey(uid));
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Keeps a finished round in the history, or its newer copy: starring on the
 * results keeps it again. It is sent shortly, so a run of stars goes as one,
 * or when back online.
 */
export function keepRound(record: PracticeRecord) {
  const uid = currentAccount()?.uid;
  if (!uid) return;
  const fitted = fitRecord(record);
  write(uid, [fitted, ...read(uid).filter((entry) => entry.id !== record.id)]);
  queryClient.setQueryData(keys.round(record.id), fitted);
  clearTimeout(timer);
  timer = setTimeout(() => void flushRounds(), 1500);
}

type Pages = InfiniteData<RoundPage, string | null>;

/** Puts a kept round at the top of the cached history, if the history was read. */
function listFirst(summary: RoundSummary) {
  queryClient.setQueryData<Pages>(keys.rounds, (data) => {
    if (!data?.pages.length) return data;
    const [first, ...rest] = data.pages;
    const rounds = [
      summary,
      ...first.rounds.filter((round) => round.id !== summary.id),
    ];
    return { ...data, pages: [{ ...first, rounds }, ...rest] };
  });
}

function unlist(id: string) {
  queryClient.setQueryData<Pages>(
    keys.rounds,
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          rounds: page.rounds.filter((round) => round.id !== id),
        })),
      },
  );
}

let flushing: Promise<void> | null = null;
let again = false;

/**
 * Sends every waiting round, oldest first, and stops at the first that
 * cannot go. One send runs at a time; a call during it sends again after.
 */
export function flushRounds(): Promise<void> {
  if (flushing) {
    again = true;
    return flushing;
  }
  flushing = (async () => {
    do {
      again = false;
      await sendWaiting();
    } while (again);
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

async function sendWaiting() {
  const uid = currentAccount()?.uid;
  if (!uid || !isOnline()) return;
  for (const record of [...read(uid)].reverse()) {
    try {
      let own: boolean | null = null;
      await api("/rounds", {
        method: "POST",
        json: record,
        onProgress: (value) => (own = value),
      });
      // Someone else practised too: the history is being read again instead.
      if (own !== false) listFirst(summaryOf(record));
      // A newer copy kept while this one was on its way stays to be sent.
      write(uid, read(uid).filter((entry) => entry !== record));
    } catch (reason) {
      // A round the Worker refuses outright would block the queue forever.
      if (
        reason instanceof ApiError &&
        (reason.status === 400 || reason.status === 413)
      ) {
        write(uid, read(uid).filter((entry) => entry !== record));
      } else {
        return;
      }
    }
  }
}

function usePending(): PracticeRecord[] {
  const uid = currentAccount()?.uid ?? "";
  return useSyncExternalStore(subscribe, () =>
    uid ? read(uid) : snapshot.records,
  );
}

const PAGE = 30;

/** The finished rounds, newest first: those still waiting to be sent, then the Worker's, a page at a time. */
export function useRounds() {
  const pending = usePending();
  const query = useInfiniteQuery({
    queryKey: keys.rounds,
    queryFn: ({ pageParam }) =>
      api<RoundPage>(
        `/rounds?limit=${PAGE}${pageParam ? `&before=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
    // The progress counter says when the history changed.
    staleTime: Infinity,
  });
  const rounds = useMemo(() => {
    const seen = new Set<string>();
    return [
      ...pending.map(summaryOf),
      ...(query.data?.pages.flatMap((page) => page.rounds) ?? []),
    ]
      .filter((round) => !seen.has(round.id) && Boolean(seen.add(round.id)))
      .sort((a, b) => b.endedAt.localeCompare(a.endedAt));
  }, [pending, query.data]);
  return {
    rounds,
    loading: query.isPending && !pending.length,
    error: query.error,
    more: query.hasNextPage,
    loadMore: query.fetchNextPage,
    loadingMore: query.isFetchingNextPage,
    refetch: query.refetch,
  };
}

/** One finished round with its cards; a kept round never changes, so it is read once. */
export function useRound(id: string) {
  const waiting = usePending().find((record) => record.id === id);
  const query = useQuery({
    queryKey: keys.round(id),
    queryFn: () => api<PracticeRecord>(`/rounds/${encodeURIComponent(id)}`),
    staleTime: Infinity,
    enabled: !waiting && Boolean(id),
  });
  return {
    record: waiting ?? query.data,
    loading: !waiting && query.isPending,
    error: query.error,
    retry: () => void query.refetch(),
  };
}

/** Removes a round from the history, on this device and the Worker. */
export async function deleteRound(id: string) {
  const uid = currentAccount()?.uid;
  if (uid && read(uid).some((record) => record.id === id)) {
    write(uid, read(uid).filter((record) => record.id !== id));
  }
  // A copy already on its way must land before the delete, or it would come back.
  await flushing?.catch(() => {});
  await api(`/rounds/${encodeURIComponent(id)}`, { method: "DELETE" });
  unlist(id);
  queryClient.removeQueries({ queryKey: keys.round(id), exact: true });
}
