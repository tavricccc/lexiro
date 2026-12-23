import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { D1Database } from "@cloudflare/workers-types";
import { Library } from "../src/library/repository";
import { handleLibraryApi, handleSharedSet } from "../src/library/api";
import { libraryDb, rejection } from "./d1";

let runtime: Awaited<ReturnType<typeof libraryDb>>["runtime"];
let db: D1Database;
beforeAll(async () => ({ runtime, db } = await libraryDb()));
afterAll(() => runtime.dispose());

const call = async (lib: Library, uid: string, method: string, path: string, body?: unknown) => {
  const response = await handleLibraryApi(new Request(`http://w${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }), uid, lib);
  return response && { status: response.status, body: await response.json() as any };
};

describe("library API", () => {
  it("creates a set, adds a word and reads them back", async () => {
    const uid = randomUUID(), lib = new Library(db, { unlimited: true });
    const set = (await call(lib, uid, "POST", "/sets", { name: "Unit" }))!.body;
    await call(lib, uid, "POST", `/sets/${set.id}/words`, { words: [{ word: "bank", senses: [{ pos: "noun", meaning: "銀行" }] }] });
    const content = (await call(lib, uid, "GET", `/sets/${set.id}`))!.body;
    expect(content.words.map((w: any) => [w.word, w.senses[0].pos])).toEqual([["bank", "n."]]);
  });

  it("reads several sets at once and leaves out one that is gone", async () => {
    const uid = randomUUID(), lib = new Library(db, { unlimited: true });
    const ids = [];
    for (const name of ["A", "B"]) ids.push((await call(lib, uid, "POST", "/sets", { name }))!.body.id);
    const { sets } = (await call(lib, uid, "GET", `/sets?ids=${[...ids, "gone"].join(",")}`))!.body;
    expect(sets.map((content: any) => content.set.name)).toEqual(["A", "B"]);
  });

  it("names the revision a write moved from and to, and lists starred words", async () => {
    const uid = randomUUID();
    const send = (method: string, path: string, body?: unknown) =>
      handleLibraryApi(new Request(`http://w${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }), uid, new Library(db, { unlimited: true }));
    const created = (await send("POST", "/sets", { name: "Unit" }))!;
    const set = await created.json() as any;
    expect(created.headers.get("Lexiro-Revision")).toBe("1");
    const added = (await send("POST", `/sets/${set.id}/words`, { words: [{ word: "bank", senses: [{ pos: "noun", meaning: "銀行" }] }, { word: "able", senses: [{ pos: "adj", meaning: "能夠的" }] }] }))!;
    expect([added.headers.get("Lexiro-Revision-Before"), added.headers.get("Lexiro-Revision")]).toEqual(["1", "2"]);
    const [bank] = ((await added.json()) as any).words.filter((w: any) => w.word === "bank");
    await send("POST", `/sets/${set.id}/words/star`, { ids: [bank.id], starred: true });
    const read = (await send("GET", "/starred"))!;
    expect(read.headers.get("Lexiro-Revision")).toBeNull();
    expect(((await read.json()) as any).words.map((w: any) => w.word)).toEqual(["bank"]);
  });

  it("names the progress a practice write moved from and to, apart from the library revision", async () => {
    const uid = randomUUID();
    const send = (method: string, path: string, body?: unknown) =>
      handleLibraryApi(new Request(`http://w${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }), uid, new Library(db, { unlimited: true }));
    await send("POST", "/sets", { name: "Unit" });
    const goal = (await send("PUT", "/learning/goal", { goal: 30 }))!;
    const revision = await (await send("GET", "/revision"))!.json();
    expect([goal.headers.get("Lexiro-Revision"), goal.headers.get("Lexiro-Progress-Before"), goal.headers.get("Lexiro-Progress"), revision])
      .toEqual([null, "0", "1", { revision: 1, progress: 1 }]);
  });

  it("keeps a finished round and lists it", async () => {
    const uid = randomUUID(), lib = new Library(db, { unlimited: true });
    const round = {
      id: randomUUID(), setIds: [], tasks: ["reverse"], startedAt: "2026-11-13T09:00:00.000Z", endedAt: "2026-11-13T09:05:00.000Z",
      total: 1, correct: 1, marked: [], items: [{ kind: "reverse" }], choices: [[2]],
    };
    await call(lib, uid, "POST", "/rounds", round);
    const listed = (await call(lib, uid, "GET", "/rounds?limit=5"))!.body;
    expect([listed.rounds.map((r: any) => r.id), listed.next]).toEqual([[round.id], null]);
  });

  it("answers an unknown path with null so other handlers can take it", async () => {
    expect(await call(new Library(db), randomUUID(), "GET", "/rooms")).toBeNull();
  });

  it("rejects a known path with the wrong method", async () => {
    const error = await rejection(call(new Library(db), randomUUID(), "PATCH", "/library"));
    expect([error.status, error.code]).toEqual([405, "method_not_allowed"]);
  });

  it("refuses to update a set that does not exist", async () => {
    const error = await rejection(call(new Library(db, { unlimited: true }), randomUUID(), "PUT", "/sets/set_nope", { name: "X" }));
    expect(error.code).toBe("set_not_found");
  });

  it("serves a shared set without signing in", async () => {
    const uid = randomUUID(), lib = new Library(db, { unlimited: true });
    const set = await lib.putSet(uid, undefined, { name: "Shared" });
    const { id } = await lib.share(uid, set.id);
    const response = await handleSharedSet(`/shared/${id}`, lib);
    expect(((await response!.json()) as any).set.name).toBe("Shared");
  });

  it.each(["aB3_dE-fG7hIjK0lMn1oPq", "0b7c2a52-6b43-4c2e-9d0a-0f6c1f1c2d3e"])("still opens and adds the older share %s", async (code) => {
    const uid = randomUUID(), lib = new Library(db, { unlimited: true });
    const set = await lib.putSet(uid, undefined, { name: "Old" });
    await db.prepare("INSERT INTO shares(id,uid,set_id,created_at) VALUES(?,?,?,?)").bind(code, uid, set.id, "2026-01-01").run();
    const opened = await (await handleSharedSet(`/shared/${code}`, lib))!.json() as any;
    const added = await call(lib, randomUUID(), "POST", `/shared/${code}/add`, { folderId: null });
    expect([opened.set.name, added?.body.name]).toEqual(["Old", "Old"]);
  });

  it("adds a shared set by a code typed in lower case", async () => {
    const uid = randomUUID(), lib = new Library(db, { unlimited: true });
    const set = await lib.putSet(uid, undefined, { name: "Shared" });
    const { id } = await lib.share(uid, set.id);
    const added = await call(lib, randomUUID(), "POST", `/shared/${id.toLowerCase()}/add`, {});
    expect(added?.body.name).toBe("Shared");
  });
});
