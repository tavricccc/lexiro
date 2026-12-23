import {
  QueryClient,
  dehydrate,
  hydrate,
  useQuery,
  type DehydratedState,
  type QueryKey,
} from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { AppState } from "react-native";

import {
  compareWords,
  defaultPrefs,
  type Learning,
  type LibraryIndex,
  type Prefs,
  type SetContent,
  type SetSummary,
  type Word,
} from "@/core/contract";
import {
  delMany,
  getMany,
  keys as storedKeys,
  setMany,
} from "@/platform/kv";
import {
  api,
  ApiError,
  setProgressListener,
  setRevisionListener,
} from "./api";
import { currentAccount } from "./auth";
import { isOnline, onReconnect } from "./network";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 7 * 86_400_000,
      networkMode: "offlineFirst",
      retry: (count, error) =>
        count < 2 &&
        !(
          error instanceof ApiError &&
          error.status >= 400 &&
          error.status < 500 &&
          error.code !== "rate_limited"
        ),
      retryDelay: (count, error) =>
        error instanceof ApiError && error.code === "rate_limited"
          ? 20_000
          : Math.min(1000 * 2 ** count, 8000),
    },
  },
});

export const keys = {
  library: ["library"] as const,
  set: (id: string) => ["set", id] as const,
  starred: ["starred"] as const,
  learning: ["learning"] as const,
  prefs: ["prefs"] as const,
  shared: (code: string) => ["shared", code] as const,
  share: (setId: string) => ["share", setId] as const,
  connections: ["connections"] as const,
  activeRoom: ["rooms", "active"] as const,
  rounds: ["rounds"] as const,
  round: (id: string) => ["round", id] as const,
};

/**
 * Set content changes only through a revision the library index reports, and
 * `syncLibrary` refetches exactly those sets, so a cached set stays fresh for
 * long; the window is a backstop, not the sync.
 */
const SET_STALE_MS = 10 * 60_000;

const fetchSet = (id: string) =>
  api<SetContent>(`/sets/${encodeURIComponent(id)}`);

/** Sets asked for in one request at most; the Worker takes no more. */
const TOGETHER = 10;
interface Waiting {
  id: string;
  resolve: (content: SetContent) => void;
  reject: (reason: unknown) => void;
}
let waiting: Waiting[] = [];

/** Practice across sets asks for them in the same moment, so they travel together instead of one request each. */
function fetchTogether(id: string): Promise<SetContent> {
  return new Promise((resolve, reject) => {
    if (!waiting.length) setTimeout(sendTogether);
    waiting.push({ id, resolve, reject });
  });
}

async function sendGroup(group: Waiting[]) {
  try {
    const { sets } = await api<{ sets: SetContent[] }>(
      `/sets?ids=${group.map(({ id }) => encodeURIComponent(id)).join(",")}`,
    );
    const found = new Map(sets.map((content) => [content.set.id, content]));
    for (const { id, resolve, reject } of group) {
      const content = found.get(id);
      if (content) resolve(content);
      else reject(new ApiError(404, "set_not_found", "找不到這個單字集，可能已被刪除。"));
    }
  } catch (reason) {
    for (const { reject } of group) reject(reason);
  }
}

function sendTogether() {
  const all = waiting;
  waiting = [];
  for (let at = 0; at < all.length; at += TOGETHER) {
    const group = all.slice(at, at + TOGETHER);
    if (group.length > 1) void sendGroup(group);
    else fetchSet(group[0].id).then(group[0].resolve, group[0].reject);
  }
}

/** A set asked for while the stored ones are still being read back needs no request when it is among them. */
async function readSet(id: string, together: boolean): Promise<SetContent> {
  const stored = () => queryClient.getQueryData<SetContent>(keys.set(id));
  if (!stored()) {
    await setsRestored;
    const found = stored();
    if (found) return found;
  }
  return together ? fetchTogether(id) : fetchSet(id);
}

/** Query options for one set's content; `together` lets it share a request with the others asked for now. */
export const setQuery = (id: string, together = false) => ({
  queryKey: keys.set(id),
  queryFn: () => readSet(id, together),
  staleTime: SET_STALE_MS,
});

/** Every library index read goes through here, so the sets are always checked against it. */
const libraryQuery = { queryKey: keys.library, queryFn: () => fetchLibrary() };

export const useLibrary = () => useQuery(libraryQuery);

export const useSet = (id: string) =>
  useQuery({ ...setQuery(id), enabled: Boolean(id) });

/**
 * Learning and prefs change only through the progress counter, which the
 * revision watch follows, so they are never refetched just for being old.
 */
export const useLearningRemote = () =>
  useQuery({
    queryKey: keys.learning,
    queryFn: () => api<Learning>("/learning"),
    staleTime: Infinity,
  });

/** A cache from before a preference existed reads as that preference's default. */
const withDefaults = (prefs: Partial<Prefs>): Prefs => ({ ...defaultPrefs(), ...prefs });

export const usePrefs = () =>
  useQuery({
    queryKey: keys.prefs,
    queryFn: () => api<Prefs>("/prefs"),
    staleTime: Infinity,
    select: withDefaults,
  });

export function orderedSets(sets: SetSummary[]): SetSummary[] {
  return [...sets].sort(
    (a, b) =>
      (a.order ?? Infinity) - (b.order ?? Infinity) ||
      compareWords(a.name, b.name),
  );
}

/** Every set's starred words, A to Z, grouped by set in library order: one request. */
export function useStarredWords() {
  const library = useLibrary();
  const starred = useQuery({
    queryKey: keys.starred,
    queryFn: () => api<{ words: Word[] }>("/starred"),
    staleTime: SET_STALE_MS,
  });
  const groups = useMemo(() => {
    const bySet = new Map<string, Word[]>();
    for (const word of starred.data?.words ?? []) {
      bySet.set(word.setId, [...(bySet.get(word.setId) ?? []), word]);
    }
    return orderedSets(library.data?.sets ?? []).flatMap((set) => {
      const words = bySet
        .get(set.id)
        ?.sort((a, b) => compareWords(a.word, b.word));
      return words?.length ? [{ set, words }] : [];
    });
  }, [library.data?.sets, starred.data]);
  return {
    groups,
    loading: library.isPending || starred.isPending,
    count: groups.reduce((sum, group) => sum + group.words.length, 0),
  };
}

// ---- revisions: telling our own writes from everyone else's ----

/** Sets this device changed itself and already patched in the cache. */
const patched = new Set<string>();

/**
 * Called by `api` for every write the Worker answers with its revisions. When
 * the write moved the account straight on from the revision the cache knows,
 * no one else wrote in between, so the cache only takes the new number.
 */
function noteRevision(before: number, after: number): boolean {
  const cached = queryClient.getQueryData<LibraryIndex>(keys.library);
  if (cached && cached.revision === before) {
    queryClient.setQueryData<LibraryIndex>(keys.library, {
      ...cached,
      revision: after,
    });
    return true;
  }
  scheduleSync();
  return false;
}
setRevisionListener(noteRevision);

/**
 * After this device changed sets it already patched in the cache: the library
 * index is refreshed soon (counts, updatedAt), and those sets take their new
 * summary instead of being downloaded again.
 */
export function afterWrite(
  setIds: string[],
  own: boolean,
  now = false,
): Promise<void> {
  if (own) for (const id of setIds) patched.add(id);
  if (now) {
    clearTimeout(syncTimer);
    return syncLibrary();
  }
  // Quick successive writes (starring down a list) share one sync.
  scheduleSync(800);
  return Promise.resolve();
}

let syncTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleSync(delay = 0) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => void syncLibrary(), delay);
}

/**
 * Brings the cache up to date with the Worker without refetching every set:
 * the library index is read again, and `fetchLibrary` reconciles the sets.
 */
export async function syncLibrary(): Promise<void> {
  await queryClient
    .fetchQuery({ ...libraryQuery, staleTime: 0 })
    .catch(() => {});
}

// ---- progress: practice moves a counter of its own ----

/** Reads that show practice, goal or prefs; they follow the progress counter. */
const PROGRESS_KEYS: QueryKey[] = [keys.learning, keys.rounds, keys.prefs];

/**
 * Called by `api` for every practice write (answers, rounds, goal, prefs).
 * Learning carries the progress it was read at: when the write moved straight
 * on from it, the write was this device's alone and the caller patches the
 * cache; otherwise someone else practised too and the reads are refetched.
 */
function noteProgress(before: number, after: number): boolean {
  const cached = queryClient.getQueryData<Learning>(keys.learning);
  if (cached && cached.revision === before) {
    queryClient.setQueryData<Learning>(keys.learning, {
      ...cached,
      revision: after,
    });
    return true;
  }
  void refreshProgress();
  return false;
}
setProgressListener(noteProgress);

/** Another device practised, set a goal or changed prefs: what shows it is read again. */
export async function refreshProgress() {
  await Promise.all(
    PROGRESS_KEYS.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}

const sameSummary = (a: SetSummary, b: SetSummary) =>
  a.name === b.name &&
  a.folderId === b.folderId &&
  a.order === b.order &&
  a.hue === b.hue &&
  a.icon === b.icon &&
  a.wordCount === b.wordCount &&
  a.questionCount === b.questionCount;

/**
 * Reads the library index, then reconciles the cached sets with it: a set
 * whose `updatedAt` moved is refetched if on screen and marked stale if not,
 * unless this device made that change and nobody else wrote since, when it
 * only takes its new summary. Starred words refetch only when something
 * they show may have changed.
 */
async function fetchLibrary(): Promise<LibraryIndex> {
  const known = queryClient.getQueryData<LibraryIndex>(keys.library)?.revision;
  const touched = new Set(patched);
  const fresh = await api<LibraryIndex>("/library");
  for (const id of touched) patched.delete(id);
  // Only this device wrote since the revision the cache knew.
  void setsRestored.then(() => reconcile(fresh, known, touched));
  return fresh;
}

async function reconcile(
  fresh: LibraryIndex,
  known: number | undefined,
  touched: Set<string>,
) {
  const quiet = known === fresh.revision;
  const summaries = new Map(fresh.sets.map((set) => [set.id, set]));
  let anyChanged = false;

  const work: Promise<unknown>[] = [];
  for (const query of queryClient
    .getQueryCache()
    .findAll({ queryKey: ["set"] })) {
    const id = String(query.queryKey[1]);
    const cached = query.state.data as SetContent | undefined;
    const summary = summaries.get(id);
    if (!summary) {
      if (query.getObserversCount()) work.push(query.fetch().catch(() => {}));
      else queryClient.removeQueries({ queryKey: keys.set(id), exact: true });
      continue;
    }
    if (cached && cached.set.updatedAt === summary.updatedAt) {
      if (!sameSummary(cached.set, summary)) {
        queryClient.setQueryData(keys.set(id), { ...cached, set: summary });
      }
      continue;
    }
    if (cached && quiet && touched.has(id)) {
      queryClient.setQueryData(keys.set(id), { ...cached, set: summary });
      continue;
    }
    anyChanged = true;
    work.push(
      queryClient.invalidateQueries({
        queryKey: keys.set(id),
        exact: true,
        refetchType: "active",
      }),
    );
  }
  if ((!quiet && known !== undefined) || anyChanged) {
    work.push(queryClient.invalidateQueries({ queryKey: keys.starred }));
  }
  await Promise.all(work);
}

/**
 * Pull to refresh, or after a change too wide to patch (an import, a shared
 * set added): the index is synced and every other read is marked stale, with
 * what is on screen refetched.
 */
export async function refreshAll() {
  await syncLibrary();
  await queryClient.invalidateQueries({
    predicate: (query) => query.queryKey[0] !== "library",
  });
}

export const invalidate = refreshAll;

/**
 * Watches for library edits made by another device or an AI Agent, and for
 * practice on another device. Polls `/revision` every 30s while foregrounded
 * and online, and checks immediately on foreground resume or network
 * reconnect: a moved library revision syncs the index and the sets it shows
 * changed; moved progress refetches learning, rounds and prefs.
 */
export function useRevisionWatch(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const check = async () => {
      if (stopped || AppState.currentState !== "active" || !isOnline()) return;
      const cached = queryClient.getQueryData<LibraryIndex>(keys.library);
      try {
        const { revision, progress } = await api<{
          revision: number;
          progress: number;
        }>("/revision");
        const learning = queryClient.getQueryData<Learning>(keys.learning);
        await Promise.all([
          !cached || revision !== cached.revision ? syncLibrary() : null,
          learning && learning.revision !== progress ? refreshProgress() : null,
        ]);
      } catch {
        // Next poll or foreground resume will retry.
      }
    };
    void check();
    const timer = setInterval(() => void check(), 30_000);
    const appSub = AppState.addEventListener("change", (next) => {
      if (next === "active") void check();
    });
    const unsubNet = onReconnect(() => void check());
    return () => {
      stopped = true;
      clearInterval(timer);
      appSub.remove();
      unsubNet();
    };
  }, [enabled]);
}

// ---- AsyncStorage persistence so the app opens offline immediately ----

/**
 * Each query is stored under its own key and written only when its data
 * changed, so one starred word does not rewrite every set on disk.
 */
const PERSISTED = new Set([
  "library",
  "set",
  "learning",
  "prefs",
  "starred",
  "rounds",
  "round",
]);
const entryPrefix = (uid: string) => `lexiro:q:${uid}:`;
type DehydratedQuery = DehydratedState["queries"][number];

let unsubscribe: (() => void) | null = null;
/** Settles once the stored sets are back in the cache; an index read before that is checked against them after. */
let setsRestored: Promise<void> = Promise.resolve();

/** Whether opening can wait for a stored query: a set's words, or a round. */
const canFollow = (name: string) => {
  const [kind] = JSON.parse(name) as string[];
  return kind === "set" || kind === "round";
};

/**
 * Empties the cache for another account without detaching what is on
 * screen: in-flight reads are cancelled and reverted, unused queries are
 * dropped, and the rest go back to their empty state (clearing them would
 * leave mounted screens watching queries the cache no longer holds).
 */
async function resetCache() {
  await queryClient.cancelQueries();
  queryClient.removeQueries({ type: "inactive" });
  for (const query of queryClient.getQueryCache().getAll()) query.reset();
}

/**
 * Restores the account's cached reads, then keeps saving each as it changes.
 * Resolves with what every screen needs in place; the sets, most of the
 * weight, follow right after, so opening does not grow with the library.
 */
export async function startPersistence(uid: string) {
  unsubscribe?.();
  await resetCache();
  const prefix = entryPrefix(uid);
  const saved = new Map<string, number>();
  const read = async (names: string[]) => {
    const queries = (await getMany<DehydratedQuery>(names)).filter(
      (entry): entry is DehydratedQuery => Boolean(entry),
    );
    hydrate(queryClient, { mutations: [], queries });
    for (const query of queries) saved.set(query.queryHash, query.state.dataUpdatedAt);
  };
  try {
    const names = (await storedKeys()).filter((name) => name.startsWith(prefix));
    const later = names.filter((name) => canFollow(name.slice(prefix.length)));
    const wait = new Set(later);
    await read(names.filter((name) => !wait.has(name)));
    setsRestored = read(later).catch(() => undefined);
  } catch {
    // Unreadable cache is rebuilt cleanly from network.
  }
  // What is on screen without a cached answer loads now; the library, its
  // sets and everything practice shows are checked against the counters by
  // the revision watch.
  void queryClient.refetchQueries({
    type: "active",
    predicate: (query) => query.state.data === undefined,
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const persist = () => {
    if (currentAccount()?.uid !== uid) return;
    const { queries } = dehydrate(queryClient, {
      shouldDehydrateQuery: (query) =>
        query.state.status === "success" &&
        PERSISTED.has(String(query.queryKey[0])),
    });
    const live = new Set(queries.map((query) => query.queryHash));
    const changed = queries.filter(
      (query) => saved.get(query.queryHash) !== query.state.dataUpdatedAt,
    );
    const gone = [...saved.keys()].filter((hash) => !live.has(hash));
    for (const query of changed)
      saved.set(query.queryHash, query.state.dataUpdatedAt);
    for (const hash of gone) saved.delete(hash);
    if (changed.length) {
      void setMany(
        changed.map((query) => [prefix + query.queryHash, query]),
      ).catch(() => {});
    }
    if (gone.length)
      void delMany(gone.map((hash) => prefix + hash)).catch(() => {});
  };
  unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" && event.type !== "removed") return;
    clearTimeout(timer);
    timer = setTimeout(persist, 1500);
  });
}

export async function stopPersistence(uid?: string) {
  unsubscribe?.();
  unsubscribe = null;
  await resetCache();
  if (!uid) return;
  const prefix = entryPrefix(uid);
  const names = (await storedKeys().catch(() => [])).filter((name) =>
    name.startsWith(prefix),
  );
  await delMany(names).catch(() => {});
}
