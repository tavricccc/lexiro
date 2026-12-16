import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { D1Database } from "@cloudflare/workers-types";
import { Library } from "../src/library/repository";
import { parseShareCode, ROUND_HISTORY_LIMIT, SHARE_CODE_LENGTH } from "../src/contract";
import { libraryDb, rejection } from "./d1";

let runtime: Awaited<ReturnType<typeof libraryDb>>["runtime"];
let db: D1Database;
beforeAll(async () => ({ runtime, db } = await libraryDb()));
afterAll(() => runtime.dispose());

/** A fresh account in the shared database, so tests do not see each other. */
function account(options: ConstructorParameters<typeof Library>[1] = {}) {
  return { uid: randomUUID(), lib: new Library(db, { unlimited: true, ...options }) };
}
const sense = (meaning: string, pos = "n.") => ({ pos, meaning });
async function setWithWord(lib: Library, uid: string) {
  const set = await lib.putSet(uid, undefined, { name: "Unit 1" });
  const { words } = await lib.putWords(uid, set.id, [{ word: "bank", senses: [sense("銀行"), sense("河岸")] }]);
  return { set, word: words[0] };
}
const vocabulary = (senseId: string, extra: Record<string, unknown> = {}) => ({
  kind: "vocabulary", difficulty: 1, senseId, answer: 0,
  prompt: "She walked along the _____ of the river every morning before school started.",
  options: ["bank", "shore", "coast", "edge"], ...extra,
});

describe("sets and words", () => {
  it("lists a new set with its word count", async () => {
    const { uid, lib } = account();
    const { set } = await setWithWord(lib, uid);
    const { sets } = await lib.library(uid);
    expect(sets.map((s) => [s.id, s.name, s.wordCount])).toEqual([[set.id, "Unit 1", 1]]);
  });

  it("returns a set's words A to Z", async () => {
    const { uid, lib } = account();
    const set = await lib.putSet(uid, undefined, { name: "S" });
    await lib.putWords(uid, set.id, ["pear", "Apple", "mango"].map((word) => ({ word, senses: [sense("水果")] })));
    expect((await lib.setContent(uid, set.id)).words.map((w) => w.word)).toEqual(["Apple", "mango", "pear"]);
  });

  it("adds new meanings to a word already spelled the same in the set", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    await lib.putWords(uid, set.id, [{ word: "Bank", senses: [sense("銀行"), sense("存放", "v.")] }]);
    const [stored] = (await lib.setContent(uid, set.id)).words;
    expect([stored.id, stored.senses.map((s) => s.meaning)]).toEqual([word.id, ["銀行", "河岸", "存放"]]);
  });

  it("refuses to rename a word to a spelling the set already has", async () => {
    const { uid, lib } = account();
    const { set } = await setWithWord(lib, uid);
    const { words } = await lib.putWords(uid, set.id, [{ word: "river", senses: [sense("河")] }]);
    const error = await rejection(lib.putWords(uid, set.id, [{ id: words[0].id, word: "bank", senses: [sense("河")] }]));
    expect([error.status, error.code]).toEqual([409, "duplicate_word"]);
  });

  it("keeps a sense's id when its meaning is edited", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    await lib.putWords(uid, set.id, [{ id: word.id, word: "bank", senses: word.senses.map((s) => ({ ...s, meaning: `${s.meaning}！` })) }]);
    const [stored] = (await lib.setContent(uid, set.id)).words;
    expect(stored.senses.map((s) => s.id)).toEqual(word.senses.map((s) => s.id));
  });

  it("removes the questions of a sense that is removed from its word", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    await lib.putQuestions(uid, set.id, [vocabulary(word.senses[1].id)]);
    const result = await lib.putWords(uid, set.id, [{ id: word.id, word: "bank", senses: [word.senses[0]] }]);
    expect([result.removedQuestionIds.length, (await lib.setContent(uid, set.id)).questions]).toEqual([1, []]);
  });

  it("removes a deleted word's questions", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    await lib.putQuestions(uid, set.id, [vocabulary(word.senses[0].id)]);
    await lib.deleteWords(uid, set.id, [word.id]);
    const content = await lib.setContent(uid, set.id);
    expect([content.words, content.questions, content.set.questionCount]).toEqual([[], [], 0]);
  });

  it("copies words into another set, merging a spelling it already has", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    const target = await lib.putSet(uid, undefined, { name: "Target" });
    await lib.putWords(uid, target.id, [{ word: "bank", senses: [sense("河岸")] }]);
    await lib.copyWords(uid, set.id, [word.id], target.id);
    const [copy] = (await lib.setContent(uid, target.id)).words;
    expect(copy.senses.map((s) => s.meaning)).toEqual(["河岸", "銀行"]);
  });

  it("moves a deleted folder's sets to its parent", async () => {
    const { uid, lib } = account();
    const parent = await lib.putFolder(uid, undefined, { name: "School" });
    const child = await lib.putFolder(uid, undefined, { name: "Grade 10", parentId: parent.id });
    const set = await lib.putSet(uid, undefined, { name: "S", folderId: child.id });
    await lib.deleteFolder(uid, child.id);
    expect((await lib.findSet(uid, set.id))?.folderId).toBe(parent.id);
  });

  it("deletes a set with its words, questions and share link", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    await lib.putQuestions(uid, set.id, [vocabulary(word.senses[0].id)]);
    const { id } = await lib.share(uid, set.id);
    await lib.deleteSet(uid, set.id);
    const left = await db.prepare("SELECT (SELECT COUNT(*) FROM words WHERE uid=?1)+(SELECT COUNT(*) FROM questions WHERE uid=?1) AS n").bind(uid).first<number>("n");
    expect([left, await lib.shared(id)]).toEqual([0, null]);
  });

  it("raises the library revision on a library write and leaves progress alone", async () => {
    const { uid, lib } = account();
    await lib.putSet(uid, undefined, { name: "S" });
    const before = await lib.revision(uid);
    await lib.putSet(uid, undefined, { name: "T" });
    expect(await lib.revision(uid)).toEqual({ revision: before.revision + 1, progress: before.progress });
  });

  it("raises progress, not the library revision, when prefs change", async () => {
    const { uid, lib } = account();
    await lib.putSet(uid, undefined, { name: "S" });
    const before = await lib.revision(uid);
    await lib.putPrefs(uid, { practiceSize: 30 });
    expect(await lib.revision(uid)).toEqual({ revision: before.revision, progress: before.progress + 1 });
  });

  it("keeps a set's counts right through adds and deletes", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    const { words } = await lib.putWords(uid, set.id, [{ word: "river", senses: [sense("河")] }, { word: "shore", senses: [sense("岸")] }]);
    await lib.putQuestions(uid, set.id, [vocabulary(word.senses[0].id), vocabulary(word.senses[1].id), vocabulary(words[0].senses[0].id)]);
    await lib.deleteWords(uid, set.id, [word.id, "word_missing"]);
    await lib.deleteQuestions(uid, set.id, [(await lib.setContent(uid, set.id)).questions[0].id]);
    const summary = await lib.requireSet(uid, set.id);
    expect([summary.wordCount, summary.questionCount]).toEqual([2, 0]);
  });

  it("leaves the revision alone when a delete names nothing in the set", async () => {
    const { uid, lib } = account();
    const { set } = await setWithWord(lib, uid);
    const before = await lib.revision(uid);
    await lib.deleteWords(uid, set.id, ["word_missing"]);
    await lib.deleteQuestions(uid, set.id, ["question_missing"]);
    expect(await lib.revision(uid)).toEqual(before);
  });

  it("refuses to delete words of a set that does not exist", async () => {
    const { uid, lib } = account();
    expect((await rejection(lib.deleteWords(uid, "set_missing", ["w"]))).code).toBe("set_not_found");
  });

  it("stops writes past the daily limit", async () => {
    const uid = randomUUID();
    const lib = new Library(db);
    await db.prepare("INSERT INTO accounts(uid,created_at,quota_day,quota_writes) VALUES(?,?,?,?)").bind(uid, "2026-01-01", new Date().toISOString().slice(0, 10), 3000).run();
    const error = await rejection(lib.putSet(uid, undefined, { name: "S" }));
    expect([error.status, error.code]).toEqual([429, "daily_write_limit"]);
  });
});

describe("questions", () => {
  it("saves the valid questions of a partial batch and reports the rest by field", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    const report = await lib.putQuestions(uid, set.id, [vocabulary(word.senses[0].id), vocabulary(word.senses[0].id, { prompt: "No blank here." })]);
    expect([report.saved.length, report.failed.map((f) => [f.index, f.errors[0].field])]).toEqual([1, [[1, "prompt"]]]);
  });

  it("saves nothing from an atomic batch with an invalid question", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    await lib.putQuestions(uid, set.id, [vocabulary(word.senses[0].id), vocabulary("sense_missing")], "atomic");
    expect((await lib.setContent(uid, set.id)).questions).toEqual([]);
  });

  it("rejects a question about a sense outside the set", async () => {
    const { uid, lib } = account();
    const { set } = await setWithWord(lib, uid);
    const report = await lib.putQuestions(uid, set.id, [vocabulary("sense_elsewhere")]);
    expect(report.failed[0].errors[0].code).toBe("unknown_sense");
  });

  it("stores a cloze passage with its items", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    const options = ["bank", "shore", "coast", "edge"];
    await lib.putQuestions(uid, set.id, [{
      kind: "cloze", difficulty: 1, passage: "We sat on the __1__ and watched the __2__.",
      items: [{ blank: 1, options, answer: 0, senseId: word.senses[1].id }, { blank: 2, options, answer: 1, senseId: word.senses[1].id }],
    }]);
    const [question] = (await lib.setContent(uid, set.id)).questions;
    expect(question.kind === "cloze" && question.items.map((item) => item.blank)).toEqual([1, 2]);
  });
});

describe("learning", () => {
  const batch = (senseId: string, correct: boolean[]) => ({
    batchId: randomUUID(),
    answers: correct.map((value) => ({ senseId, wordId: "w", task: "meaning" as const, correct: value, day: "2026-11-13" })),
  });

  it("counts a resent batch once", async () => {
    const { uid, lib } = account();
    const answers = batch("s1", [true]);
    await lib.recordAnswers(uid, answers);
    await lib.recordAnswers(uid, answers);
    expect((await lib.learning(uid)).days["2026-11-13"]).toEqual({ answered: 1, correct: 1 });
  });

  it("raises familiarity on right answers and lowers it on a wrong one", async () => {
    const { uid, lib } = account();
    await lib.recordAnswers(uid, batch("s1", [true, true, true, false]));
    expect((await lib.learning(uid)).senses.s1.level).toBe(2);
  });

  it("continues familiarity from where an earlier batch left it", async () => {
    const { uid, lib } = account();
    await lib.recordAnswers(uid, batch("s1", [true, true, true]));
    await lib.recordAnswers(uid, batch("s1", [true, false]));
    expect((await lib.learning(uid)).senses.s1).toMatchObject({ level: 2, answered: 5, correct: 4 });
  });

  it("adds a batch onto the day's and the task's tallies", async () => {
    const { uid, lib } = account();
    await lib.recordAnswers(uid, batch("s1", [true, false]));
    await lib.recordAnswers(uid, batch("s2", [true]));
    const learning = await lib.learning(uid);
    expect([learning.days["2026-11-13"], learning.tasks.meaning]).toEqual([{ answered: 3, correct: 2 }, { answered: 3, correct: 2 }]);
  });

  it("keeps the latest day a sense was practised", async () => {
    const { uid, lib } = account();
    await lib.recordAnswers(uid, { batchId: randomUUID(), answers: [{ senseId: "s1", wordId: "w", task: "meaning", correct: true, day: "2026-11-20" }] });
    await lib.recordAnswers(uid, batch("s1", [true]));
    expect((await lib.learning(uid)).senses.s1.lastDay).toBe("2026-11-20");
  });

  it("reports a resent batch as not applied", async () => {
    const { uid, lib } = account();
    const answers = batch("s1", [true]);
    await lib.recordAnswers(uid, answers);
    expect(await lib.recordAnswers(uid, answers)).toEqual({ applied: false });
  });

  it("raises progress, not the library revision, when answers arrive", async () => {
    const { uid, lib } = account();
    await lib.putSet(uid, undefined, { name: "S" });
    const before = await lib.revision(uid);
    await lib.recordAnswers(uid, batch("s1", [true]));
    expect(await lib.revision(uid)).toEqual({ revision: before.revision, progress: before.progress + 1 });
  });

  it("reads learning with the progress it was read at", async () => {
    const { uid, lib } = account();
    await lib.recordAnswers(uid, batch("s1", [true]));
    await lib.putGoal(uid, 30);
    expect(await lib.learning(uid)).toMatchObject({ goal: 30, revision: 2 });
  });
});

describe("practice history", () => {
  const round = (endedAt: string, extra: Record<string, unknown> = {}) => ({
    id: randomUUID(), setIds: ["set_1"], tasks: ["meaning"], startedAt: "2026-11-13T09:00:00.000Z", endedAt,
    total: 2, correct: 1, marked: ["shore"],
    items: [{ kind: "meaning", word: "bank" }, { kind: "meaning", word: "river" }], choices: [[0], [null]], ...extra,
  });

  it("lists finished rounds newest first without their cards", async () => {
    const { uid, lib } = account();
    const older = round("2026-11-13T09:10:00.000Z");
    const newer = round("2026-11-14T09:10:00.000Z");
    await lib.putRound(uid, older);
    await lib.putRound(uid, newer);
    const { rounds } = await lib.rounds(uid);
    expect(rounds.map((r) => [r.id, "items" in r])).toEqual([[newer.id, false], [older.id, false]]);
  });

  it("reads one round back with its cards and answers", async () => {
    const { uid, lib } = account();
    const sent = round("2026-11-13T09:10:00.000Z");
    await lib.putRound(uid, sent);
    expect(await lib.round(uid, sent.id)).toEqual(sent);
  });

  it("stores a resent round once", async () => {
    const { uid, lib } = account();
    const sent = round("2026-11-13T09:10:00.000Z");
    await lib.putRound(uid, sent);
    await lib.putRound(uid, sent);
    expect((await lib.rounds(uid)).rounds.length).toBe(1);
  });

  it("keeps the stars a round gained after it was first sent", async () => {
    const { uid, lib } = account();
    const sent = round("2026-11-13T09:10:00.000Z");
    await lib.putRound(uid, sent);
    await lib.putRound(uid, { ...sent, marked: ["shore", "coast"] });
    expect((await lib.round(uid, sent.id)).marked).toEqual(["shore", "coast"]);
  });

  it("pages through rounds with the cursor it hands out", async () => {
    const { uid, lib } = account();
    for (const day of [11, 12, 13]) await lib.putRound(uid, round(`2026-11-${day}T09:10:00.000Z`));
    const first = await lib.rounds(uid, null, 2);
    const second = await lib.rounds(uid, first.next, 2);
    expect([first.rounds.map((r) => r.endedAt.slice(8, 10)), second.rounds.map((r) => r.endedAt.slice(8, 10)), second.next]).toEqual([["13", "12"], ["11"], null]);
  });

  it("drops the oldest round once the history is full", async () => {
    const { uid, lib } = account();
    const oldest = round("2026-01-01T00:00:00.000Z");
    await lib.putRound(uid, oldest);
    await db.batch(Array.from({ length: ROUND_HISTORY_LIMIT }, (_, index) => db.prepare("INSERT INTO rounds(uid,id,ended_at,summary,body) VALUES(?,?,?,?,?)")
      .bind(uid, `r${index}`, `2026-06-01T00:00:${String(index % 60).padStart(2, "0")}.${String(index).padStart(3, "0")}Z`, "{}", "{}")));
    await lib.putRound(uid, round("2026-12-01T00:00:00.000Z"));
    expect((await rejection(lib.round(uid, oldest.id))).code).toBe("round_not_found");
  });

  it("refuses a round whose right answers pass its total", async () => {
    const { uid, lib } = account();
    await expect(lib.putRound(uid, round("2026-11-13T09:10:00.000Z", { correct: 3 }))).rejects.toThrow("correct cannot pass total");
  });

  it("deletes a round", async () => {
    const { uid, lib } = account();
    const sent = round("2026-11-13T09:10:00.000Z");
    await lib.putRound(uid, sent);
    await lib.deleteRound(uid, sent.id);
    expect((await lib.rounds(uid)).rounds).toEqual([]);
  });

  it("raises progress, not the library revision, when a round is kept", async () => {
    const { uid, lib } = account();
    await lib.putRound(uid, round("2026-11-13T09:10:00.000Z"));
    expect(await lib.revision(uid)).toEqual({ revision: 0, progress: 1 });
  });
});

describe("sharing and backup", () => {
  it("gives a set the same link when shared twice", async () => {
    const { uid, lib } = account();
    const { set } = await setWithWord(lib, uid);
    expect((await lib.share(uid, set.id)).id).toBe((await lib.share(uid, set.id)).id);
  });

  it("lets anyone with the link read the set's words", async () => {
    const { uid, lib } = account();
    const { set } = await setWithWord(lib, uid);
    const { id } = await lib.share(uid, set.id);
    expect((await lib.shared(id))?.words.map((w) => w.word)).toEqual(["bank"]);
  });

  it("closes a link once the set is unshared", async () => {
    const { uid, lib } = account();
    const { set } = await setWithWord(lib, uid);
    const { id } = await lib.share(uid, set.id);
    await lib.unshare(uid, set.id);
    expect(await lib.shared(id)).toBeNull();
  });

  it("shares under a short code", async () => {
    const { uid, lib } = account();
    const { set } = await setWithWord(lib, uid);
    const { id } = await lib.share(uid, set.id);
    expect(parseShareCode(id)).toHaveLength(SHARE_CODE_LENGTH);
  });

  it("keeps the owner's stars out of a shared set", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    await lib.starWords(uid, set.id, [word.id], true);
    const { id } = await lib.share(uid, set.id);
    expect((await lib.shared(id))?.words[0].starred).toBe(false);
  });

  it("copies a shared set with its questions into the chosen folder", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    await lib.putQuestions(uid, set.id, [vocabulary(word.senses[1].id)]);
    const { id } = await lib.share(uid, set.id);
    const other = account();
    const folder = await other.lib.putFolder(other.uid, undefined, { name: "朋友" });
    const added = await other.lib.addShared(other.uid, id, folder.id);
    expect(added).toMatchObject({ name: "Unit 1", folderId: folder.id, wordCount: 1, questionCount: 1 });
  });

  it("refuses to add your own shared set", async () => {
    const { uid, lib } = account();
    const { set } = await setWithWord(lib, uid);
    const { id } = await lib.share(uid, set.id);
    expect((await rejection(lib.addShared(uid, id, null))).code).toBe("own_share");
  });

  it("refuses a code nobody shares", async () => {
    const { uid, lib } = account();
    expect((await rejection(lib.addShared(uid, "ABCDEFG2", null))).code).toBe("share_unavailable");
  });

  it("adds nothing when the copy would pass the daily limit", async () => {
    const { uid, lib } = account();
    const { set } = await setWithWord(lib, uid);
    const { id } = await lib.share(uid, set.id);
    const other = account({ unlimited: false });
    await db.prepare("INSERT INTO accounts(uid,created_at,quota_day,quota_writes) VALUES(?,?,?,?)").bind(other.uid, "2026-01-01", new Date().toISOString().slice(0, 10), 2999).run();
    const error = await rejection(other.lib.addShared(other.uid, id, null));
    expect([error.code, (await other.lib.library(other.uid)).sets]).toEqual(["daily_write_limit", []]);
  });

  it("restores a backup into another account with its questions", async () => {
    const { uid, lib } = account();
    const { set, word } = await setWithWord(lib, uid);
    await lib.putQuestions(uid, set.id, [vocabulary(word.senses[1].id)]);
    const other = randomUUID();
    const counts = await lib.importBackup(other, await lib.exportBackup(uid));
    expect(counts).toEqual({ sets: 1, words: 1, questions: 1 });
  });

  it("stores bilingual examples and textbook relations on a headword", async () => {
    const { uid, lib } = account();
    const set = await lib.putSet(uid, undefined, { name: "Level 4" });
    await lib.putWords(uid, set.id, [{
      word: "mercy",
      senses: [{ pos: "n.", meaning: "仁慈", examples: [{ en: "Please have mercy on me.", zh: "請饒了我。" }, "She showed no mercy."] }],
      relations: [
        { kind: "phrase", word: "have mercy on sb", meaning: "饒了某人", note: "= have pity on sb", examples: [{ en: "Have mercy on him.", zh: "饒了他吧。" }] },
        { kind: "derivative", word: "merciful", pos: "a.", meaning: "仁慈的" },
      ],
    }]);
    const [word] = (await lib.setContent(uid, set.id)).words;
    expect(word.senses[0].examples).toEqual([{ en: "Please have mercy on me.", zh: "請饒了我。" }, { en: "She showed no mercy." }]);
    expect(word.relations.map(({ kind, word: w, pos, meaning, note, examples }) => ({ kind, word: w, pos, meaning, note, examples }))).toEqual([
      { kind: "phrase", word: "have mercy on sb", pos: undefined, meaning: "饒了某人", note: "= have pity on sb", examples: [{ en: "Have mercy on him.", zh: "饒了他吧。" }] },
      { kind: "derivative", word: "merciful", pos: "adj.", meaning: "仁慈的", note: undefined, examples: [] },
    ]);
  });

  it("merges standalone words into headword relations without losing questions or progress", async () => {
    const { uid, lib } = account();
    const set = await lib.putSet(uid, undefined, { name: "Level 4" });
    const { words: [mercy, merciful] } = await lib.putWords(uid, set.id, [
      { word: "mercy", senses: [{ pos: "n.", meaning: "仁慈" }] },
      { word: "merciful", senses: [{ pos: "adj.", meaning: "仁慈的" }] },
    ]);
    const senseId = merciful.senses[0].id;
    await lib.putQuestions(uid, set.id, [vocabulary(senseId)]);
    await lib.recordAnswers(uid, { batchId: randomUUID(), answers: [{ senseId, wordId: merciful.id, task: "meaning", correct: true, day: "2026-12-16" }] });

    const merged = await lib.mergeWords(uid, set.id, [{ targetWordId: mercy.id, items: [{ wordId: merciful.id, kind: "derivative" }] }]);
    expect(merged.mergedCount).toBe(1);
    const content = await lib.setContent(uid, set.id);
    expect(content.words).toHaveLength(1);
    expect(content.words[0].relations[0]).toMatchObject({ id: senseId, kind: "derivative", word: "merciful", pos: "adj.", meaning: "仁慈的" });
    expect(content.questions).toHaveLength(1);
    expect((await lib.learning(uid)).senses[senseId].wordId).toBe(mercy.id);
  });
});
