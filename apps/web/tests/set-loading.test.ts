import { beforeEach, describe, expect, it, vi } from "vitest";

const stored = vi.hoisted(() => new Map<string, unknown>());
const request = vi.hoisted(() => vi.fn());
vi.mock("@/data/auth", () => ({ currentAccount: () => ({ uid: "u" }) }));
vi.mock("@/data/api", async (original) => ({ ...(await original<typeof import("@/data/api")>()), api: request }));
vi.mock("idb-keyval", () => ({
  keys: async () => [...stored.keys()],
  getMany: async (names: string[]) => names.map((name) => stored.get(name)),
  setMany: async () => undefined,
  delMany: async () => undefined,
}));

const { queryClient, setQuery, startPersistence } = await import("@/data/queries");

const content = (id: string) => ({ set: { id, name: id }, words: [], questions: [] });
/** A query as an earlier visit stored it. */
function store(queryKey: string[], data: unknown) {
  const queryHash = JSON.stringify(queryKey);
  stored.set(`lexiro:q:u:${queryHash}`, { queryKey, queryHash, state: { data, dataUpdatedAt: Date.now(), status: "success", fetchStatus: "idle", dataUpdateCount: 1, error: null, errorUpdateCount: 0, errorUpdatedAt: 0, fetchFailureCount: 0, fetchFailureReason: null, fetchMeta: null, isInvalidated: false } });
}

beforeEach(async () => {
  stored.clear();
  request.mockReset();
  request.mockImplementation(async (path: string) => (path.startsWith("/sets?ids=") ? { sets: path.slice(10).split(",").filter((id) => id !== "gone").map(content) } : content(path.split("/").at(-1)!)));
  queryClient.clear();
  await startPersistence("u");
});

describe("loading sets", () => {
  it("asks for the sets of one practice in a single request", async () => {
    await Promise.all(["a", "b", "c"].map((id) => queryClient.fetchQuery(setQuery(id, true))));
    expect(request.mock.calls.map(([path]) => path)).toEqual(["/sets?ids=a,b,c"]);
  });

  it("fails only the set that is gone", async () => {
    const results = await Promise.allSettled(["a", "gone"].map((id) => queryClient.fetchQuery(setQuery(id, true))));
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected"]);
  });

  it("uses the stored copy of a set asked for while the app is still opening", async () => {
    store(["set", "a"], content("a"));
    queryClient.clear();
    await startPersistence("u");
    await queryClient.fetchQuery(setQuery("a", true));
    expect(request).not.toHaveBeenCalled();
  });
});
