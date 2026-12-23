import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";
import {
  checkQuestion,
  compareWords,
  emptyLearning,
  newId,
  newShareCode,
  nextLevel,
  normalizeExample,
  normalizeWord,
  prefsInput,
  questionSenseIds,
  ROUND_HISTORY_LIMIT,
  ROUND_SIZE_LIMIT,
  roundInput,
  type AnswerBatch,
  type Example,
  type Familiarity,
  type CheckedQuestion,
  type DailyGoal,
  type Folder,
  type FolderInput,
  type Issue,
  type Learning,
  type Prefs,
  type Question,
  type Relation,
  type RelationKind,
  type RoundPage,
  type RoundRecord,
  type RoundSummary,
  type Sense,
  type SetInput,
  type SetSummary,
  type Tally,
  type Word,
  type WordInput,
  type WordSet,
  folderInput,
  setInput,
  wordInput,
} from "../contract";
import { HttpError, httpError } from "../http";

/**
 * Rows one account may write per UTC day. D1's free write quota is shared by
 * every account; this keeps one account to a small slice of it.
 */
export const DAILY_WRITE_LIMIT = 3000;
export const SET_WORD_LIMIT = 2000;
export const SET_QUESTION_LIMIT = 1000;
const RECEIPT_RETENTION_MS = 30 * 86_400_000;

interface SetRow {
  id: string; folder_id: string | null; name: string; hue: string; icon: string; ord: number | null;
  word_count: number; question_count: number; created_at: string; updated_at: string;
}
interface WordRow { id: string; set_id: string; word: string; starred: number; senses: string; relations?: string; updated_at: string }
interface QuestionRow { id: string; set_id: string; kind: string; difficulty: number; body: string; created_at: string; updated_at: string }

const setValue = (row: SetRow): SetSummary => ({
  id: row.id, name: row.name, folderId: row.folder_id, hue: row.hue as WordSet["hue"], icon: row.icon as WordSet["icon"],
  order: row.ord, createdAt: row.created_at, updatedAt: row.updated_at, wordCount: row.word_count, questionCount: row.question_count,
});
type StoredSense = Omit<Sense, "examples"> & { examples?: (string | Example)[] };
type StoredRelation = Omit<Relation, "examples"> & { examples?: (string | Example)[] };
const parseSenses = (raw: string): Sense[] =>
  (JSON.parse(raw) as StoredSense[]).map((sense) => ({
    ...sense,
    examples: (sense.examples ?? []).map(normalizeExample),
  }));
const parseRelations = (raw: string | undefined): Relation[] =>
  (JSON.parse(raw || "[]") as StoredRelation[]).map((rel) => ({
    ...rel,
    examples: (rel.examples ?? []).map(normalizeExample),
  }));
const wordValue = (row: WordRow): Word => ({
  id: row.id, setId: row.set_id, word: row.word, starred: row.starred === 1,
  senses: parseSenses(row.senses), relations: parseRelations(row.relations), updatedAt: row.updated_at,
});
const questionValue = (row: QuestionRow): Question => ({
  ...JSON.parse(row.body), id: row.id, setId: row.set_id, kind: row.kind, difficulty: row.difficulty,
  createdAt: row.created_at, updatedAt: row.updated_at,
});

export interface SetContent { set: SetSummary; words: Word[]; questions: Question[] }
export interface QuestionReport {
  saved: string[];
  failed: { index: number; errors: Issue[] }[];
  warnings: { index: number; warnings: Issue[] }[];
}
export interface Backup { version: 1; exportedAt: string; folders: Folder[]; sets: SetContent[]; prefs: Prefs; goal: DailyGoal }

/**
 * The account's two counters: `revision` moves with every library write
 * (folders, sets, words, questions, shares), `progress` with every other one
 * (answers, rounds, goal, prefs).
 */
export type Counter = "revision" | "progress";
export interface Revisions { revision: number; progress: number }

interface SenseRow { sense_id: string; word_id: string; level: Familiarity; answered: number; correct: number; last_day: string }

export class Library {
  constructor(readonly db: D1Database, readonly options: { unlimited?: boolean; now?: () => Date } = {}) {}

  /**
   * Each counter just before this instance's first write and just after its
   * last, so a client can tell its own change from someone else's.
   */
  written: { before: number; after: number } | null = null;
  progressed: { before: number; after: number } | null = null;

  private now() { return (this.options.now?.() ?? new Date()).toISOString(); }

  // ---- account ----------------------------------------------------------

  /** The account row's statements: create it on first use. */
  private ensure(uid: string) {
    return this.db.prepare("INSERT INTO accounts(uid,created_at) VALUES(?,?) ON CONFLICT(uid) DO NOTHING").bind(uid, this.now());
  }

  /** Refuses `rows` more writes when they would pass today's limit. */
  private async requireQuota(uid: string, rows: number) {
    if (this.options.unlimited) return;
    const quota = await this.db.prepare("SELECT quota_day,quota_writes FROM accounts WHERE uid=?").bind(uid).first<{ quota_day: string; quota_writes: number }>();
    const used = quota?.quota_day === this.now().slice(0, 10) ? quota.quota_writes : 0;
    if (used + rows > DAILY_WRITE_LIMIT) throw httpError(429, "daily_write_limit", `Daily write limit of ${DAILY_WRITE_LIMIT} rows reached; it resets at 00:00 UTC`);
  }

  /**
   * Runs `statements` with one of the account's counters raised and `rows`
   * counted against the daily write limit, all in one transaction. Returns
   * the statements' own results.
   */
  private async commit(uid: string, rows: number, statements: D1PreparedStatement[], counter: Counter = "revision") {
    const day = this.now().slice(0, 10);
    await this.requireQuota(uid, rows);
    const results = await this.db.batch([
      this.ensure(uid),
      this.db.prepare(`SELECT ${counter} AS value FROM accounts WHERE uid=?`).bind(uid),
      ...statements,
      this.db.prepare(
        `UPDATE accounts SET ${counter}=${counter}+1, quota_writes=CASE WHEN quota_day=? THEN quota_writes+? ELSE ? END, quota_day=? WHERE uid=? RETURNING ${counter} AS value`,
      ).bind(day, rows, rows, day, uid),
    ]);
    const before = (results[1].results[0] as { value: number } | undefined)?.value ?? 0;
    const after = (results.at(-1)?.results[0] as { value: number } | undefined)?.value ?? before + 1;
    const moved = counter === "revision" ? this.written : this.progressed;
    const next = { before: moved?.before ?? before, after };
    if (counter === "revision") this.written = next;
    else this.progressed = next;
    return results.slice(2, -1);
  }

  async revision(uid: string): Promise<Revisions> {
    const row = await this.db.prepare("SELECT revision,progress FROM accounts WHERE uid=?").bind(uid).first<Revisions>();
    return { revision: row?.revision ?? 0, progress: row?.progress ?? 0 };
  }

  private storeReceipt(uid: string, id: string, result: unknown) {
    return this.db.prepare("INSERT OR IGNORE INTO receipts(uid,id,result,created_at) VALUES(?,?,?,?)").bind(uid, id, JSON.stringify(result), this.now());
  }
  async purgeReceipts(now: number) {
    await this.db.prepare("DELETE FROM receipts WHERE created_at<?").bind(new Date(now - RECEIPT_RETENTION_MS).toISOString()).run();
  }

  async prefs(uid: string): Promise<{ prefs: Prefs; goal: DailyGoal }> {
    const row = await this.db.prepare("SELECT prefs,goal FROM accounts WHERE uid=?").bind(uid).first<{ prefs: string; goal: number }>();
    return { prefs: prefsInput.parse(row ? JSON.parse(row.prefs) : {}), goal: (row?.goal ?? 20) as DailyGoal };
  }
  /** Changes the prefs that are given and keeps the rest, so neither an Agent nor an older app resets what it does not know. */
  async putPrefs(uid: string, value: Record<string, unknown>): Promise<Prefs> {
    const prefs = prefsInput.parse({ ...(await this.prefs(uid)).prefs, ...value });
    await this.commit(uid, 1, [this.db.prepare("UPDATE accounts SET prefs=? WHERE uid=?").bind(JSON.stringify(prefs), uid)], "progress");
    return prefs;
  }
  async putGoal(uid: string, goal: DailyGoal) {
    await this.commit(uid, 1, [this.db.prepare("UPDATE accounts SET goal=? WHERE uid=?").bind(goal, uid)], "progress");
  }

  // ---- reads ------------------------------------------------------------

  async library(uid: string): Promise<{ revision: number; folders: Folder[]; sets: SetSummary[] }> {
    const [account, folders, sets] = await this.db.batch([
      this.db.prepare("SELECT revision FROM accounts WHERE uid=?").bind(uid),
      this.db.prepare("SELECT id,name,parent_id,ord,updated_at FROM folders WHERE uid=? ORDER BY ord,name").bind(uid),
      this.db.prepare("SELECT * FROM sets WHERE uid=?").bind(uid),
    ]);
    return {
      revision: (account.results[0] as { revision: number } | undefined)?.revision ?? 0,
      folders: (folders.results as { id: string; name: string; parent_id: string | null; ord: number; updated_at: string }[]).map((row) => ({
        id: row.id, name: row.name, parentId: row.parent_id, order: row.ord, updatedAt: row.updated_at,
      })),
      sets: (sets.results as unknown as SetRow[]).map(setValue),
    };
  }

  /** Every starred word across the library, for the starred list and its count. */
  async starred(uid: string): Promise<{ words: Word[] }> {
    const { results } = await this.db.prepare("SELECT id,set_id,word,starred,senses,relations,updated_at FROM words WHERE uid=? AND starred=1").bind(uid).all();
    return { words: (results as unknown as WordRow[]).map(wordValue).sort((a, b) => compareWords(a.word, b.word)) };
  }

  async findSet(uid: string, setId: string): Promise<SetSummary | null> {
    const row = await this.db.prepare("SELECT * FROM sets WHERE uid=? AND id=?").bind(uid, setId).first<SetRow>();
    return row ? setValue(row) : null;
  }
  async requireSet(uid: string, setId: string): Promise<SetSummary> {
    const set = await this.findSet(uid, setId);
    if (!set) throw httpError(404, "set_not_found", `Set ${setId} does not exist`);
    return set;
  }

  async setContent(uid: string, setId: string): Promise<SetContent> {
    const [content] = await this.setContents(uid, [setId]);
    if (!content) throw httpError(404, "set_not_found", `Set ${setId} does not exist`);
    return content;
  }

  /** Several sets in one read; one that does not exist is left out. */
  async setContents(uid: string, setIds: string[]): Promise<SetContent[]> {
    const results = await this.db.batch(setIds.flatMap((setId) => [
      this.db.prepare("SELECT * FROM sets WHERE uid=? AND id=?").bind(uid, setId),
      this.db.prepare("SELECT id,set_id,word,starred,senses,relations,updated_at FROM words WHERE uid=? AND set_id=?").bind(uid, setId),
      this.db.prepare("SELECT id,set_id,kind,difficulty,body,created_at,updated_at FROM questions WHERE uid=? AND set_id=? ORDER BY created_at,id").bind(uid, setId),
    ]));
    return setIds.flatMap((_, index) => {
      const [set, words, questions] = results.slice(index * 3, index * 3 + 3);
      const row = set.results[0] as SetRow | undefined;
      if (!row) return [];
      return [{
        set: setValue(row),
        words: (words.results as unknown as WordRow[]).map(wordValue).sort((a, b) => compareWords(a.word, b.word)),
        questions: (questions.results as unknown as QuestionRow[]).map(questionValue),
      }];
    });
  }

  // ---- folders ----------------------------------------------------------

  async putFolder(uid: string, id: string | undefined, value: FolderInput): Promise<Folder> {
    const input = folderInput.parse(value);
    const folder: Folder = { ...input, id: id ?? newId("folder"), updatedAt: this.now() };
    if (folder.parentId === folder.id) throw httpError(400, "invalid_parent", "A folder cannot contain itself");
    if (folder.parentId && !(await this.db.prepare("SELECT 1 FROM folders WHERE uid=? AND id=?").bind(uid, folder.parentId).first()))
      throw httpError(400, "folder_not_found", `Folder ${folder.parentId} does not exist`);
    await this.commit(uid, 1, [
      this.db.prepare(
        "INSERT INTO folders(uid,id,name,parent_id,ord,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(uid,id) DO UPDATE SET name=excluded.name,parent_id=excluded.parent_id,ord=excluded.ord,updated_at=excluded.updated_at",
      ).bind(uid, folder.id, folder.name, folder.parentId, folder.order, folder.updatedAt),
    ]);
    return folder;
  }

  /** Removes a folder; its sets and subfolders move up to its parent. */
  async deleteFolder(uid: string, id: string) {
    const parent = await this.db.prepare("SELECT parent_id FROM folders WHERE uid=? AND id=?").bind(uid, id).first<{ parent_id: string | null }>();
    if (!parent) return;
    await this.commit(uid, 1, [
      this.db.prepare("UPDATE sets SET folder_id=? WHERE uid=? AND folder_id=?").bind(parent.parent_id, uid, id),
      this.db.prepare("UPDATE folders SET parent_id=? WHERE uid=? AND parent_id=?").bind(parent.parent_id, uid, id),
      this.db.prepare("DELETE FROM folders WHERE uid=? AND id=?").bind(uid, id),
    ]);
  }

  // ---- sets -------------------------------------------------------------

  async putSet(uid: string, id: string | undefined, value: SetInput): Promise<SetSummary> {
    const input = setInput.parse(value);
    const now = this.now();
    const existing = id ? await this.findSet(uid, id) : null;
    if (input.folderId && !(await this.db.prepare("SELECT 1 FROM folders WHERE uid=? AND id=?").bind(uid, input.folderId).first()))
      throw httpError(400, "folder_not_found", `Folder ${input.folderId} does not exist`);
    const set: SetSummary = {
      ...input, id: id ?? newId("set"), createdAt: existing?.createdAt ?? now, updatedAt: now,
      wordCount: existing?.wordCount ?? 0, questionCount: existing?.questionCount ?? 0,
    };
    await this.commit(uid, 1, [
      this.db.prepare(
        "INSERT INTO sets(uid,id,folder_id,name,hue,icon,ord,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(uid,id) DO UPDATE SET folder_id=excluded.folder_id,name=excluded.name,hue=excluded.hue,icon=excluded.icon,ord=excluded.ord,updated_at=excluded.updated_at",
      ).bind(uid, set.id, set.folderId, set.name, set.hue, set.icon, set.order, set.createdAt, set.updatedAt),
    ]);
    return set;
  }

  /** Places sets in the given order, lowest first. */
  async orderSets(uid: string, ids: string[]) {
    await this.commit(uid, ids.length, ids.map((id, index) => this.db.prepare("UPDATE sets SET ord=? WHERE uid=? AND id=?").bind(index, uid, id)));
  }

  async deleteSet(uid: string, setId: string) {
    await this.commit(uid, 1, [
      this.db.prepare("DELETE FROM question_senses WHERE uid=? AND question_id IN (SELECT id FROM questions WHERE uid=? AND set_id=?)").bind(uid, uid, setId),
      this.db.prepare("DELETE FROM questions WHERE uid=? AND set_id=?").bind(uid, setId),
      this.db.prepare("DELETE FROM words WHERE uid=? AND set_id=?").bind(uid, setId),
      this.db.prepare("DELETE FROM shares WHERE uid=? AND set_id=?").bind(uid, setId),
      this.db.prepare("DELETE FROM sets WHERE uid=? AND id=?").bind(uid, setId),
    ]);
  }

  /**
   * Moves the set's `updatedAt` and its counts. A count given as a number is
   * the one the write just read in full; `{ less }` subtracts what it removed,
   * so a write that never read the whole set does not count it again.
   */
  private recount(uid: string, setId: string, counts: { words?: number | { less: number }; questions?: number | { less: number } }) {
    const column = (name: string, value: number | { less: number } | undefined) =>
      value === undefined ? name : typeof value === "number" ? String(Math.max(0, Math.trunc(value))) : `MAX(0,${name}-${Math.trunc(value.less)})`;
    return this.db.prepare(
      `UPDATE sets SET word_count=${column("word_count", counts.words)}, question_count=${column("question_count", counts.questions)}, updated_at=?3 WHERE uid=?1 AND id=?2`,
    ).bind(uid, setId, this.now());
  }

  /** The set's row and its words, without its questions. */
  private async setWords(uid: string, setId: string): Promise<{ set: SetSummary; words: Word[] }> {
    const [set, words] = await this.db.batch([
      this.db.prepare("SELECT * FROM sets WHERE uid=? AND id=?").bind(uid, setId),
      this.db.prepare("SELECT id,set_id,word,starred,senses,relations,updated_at FROM words WHERE uid=? AND set_id=?").bind(uid, setId),
    ]);
    const row = set.results[0] as SetRow | undefined;
    if (!row) throw httpError(404, "set_not_found", `Set ${setId} does not exist`);
    return { set: setValue(row), words: (words.results as unknown as WordRow[]).map(wordValue) };
  }

  /** Statements removing questions, with their sense index. */
  private dropQuestions(uid: string, ids: string[]) {
    return ids.flatMap((id) => [
      this.db.prepare("DELETE FROM question_senses WHERE uid=? AND question_id=?").bind(uid, id),
      this.db.prepare("DELETE FROM questions WHERE uid=? AND id=?").bind(uid, id),
    ]);
  }

  /** Questions that practise any of these senses; they go when the sense goes. */
  private async questionsUsing(uid: string, senseIds: string[]): Promise<string[]> {
    const rows = await this.selectIn<{ question_id: string }>("SELECT DISTINCT question_id FROM question_senses WHERE uid=? AND sense_id IN", [uid], senseIds);
    return [...new Set(rows.map((row) => row.question_id))];
  }

  /**
   * `sql` ending in `IN`, run over `values` after `params`, in chunks: D1
   * binds at most 100 parameters. The chunks go in one batch.
   */
  private async selectIn<T>(sql: string, params: unknown[], values: string[]): Promise<T[]> {
    const unique = [...new Set(values)];
    if (!unique.length) return [];
    const statements: D1PreparedStatement[] = [];
    for (let at = 0; at < unique.length; at += 90) {
      const chunk = unique.slice(at, at + 90);
      statements.push(this.db.prepare(`${sql} (${chunk.map(() => "?").join(",")})`).bind(...params, ...chunk));
    }
    const results = statements.length === 1 ? [await statements[0].all<T>()] : await this.db.batch<T>(statements);
    return results.flatMap((result) => result.results);
  }

  // ---- words ------------------------------------------------------------

  /**
   * Adds or replaces words. A word without an id that spells the same as one
   * in the set merges into it: its new meanings are added. Senses keep their
   * id when edited; removing a sense removes the questions that practise it.
   */
  async putWords(uid: string, setId: string, values: WordInput[]): Promise<{ words: Word[]; removedQuestionIds: string[] }> {
    const content = await this.setWords(uid, setId);
    const byId = new Map(content.words.map((word) => [word.id, word]));
    const byNorm = new Map(content.words.map((word) => [normalizeWord(word.word), word]));
    const now = this.now();
    const written = new Map<string, Word>();
    const removedSenses: string[] = [];
    for (const value of values) {
      const input = wordInput.parse(value);
      const norm = normalizeWord(input.word);
      const previous = input.id ? byId.get(input.id) : byNorm.get(norm);
      if (input.id && !previous) throw httpError(404, "word_not_found", `Word ${input.id} is not in this set`);
      const clash = byNorm.get(norm);
      if (clash && previous && clash.id !== previous.id) throw httpError(409, "duplicate_word", `"${input.word}" is already in this set`);
      const senses: Sense[] = input.senses.map((sense) => ({ ...sense, id: sense.id ?? newId("sense") }));
      const relations: Relation[] = input.relations.map((rel) => ({ ...rel, id: rel.id ?? newId("rel") }));
      if (previous && !input.id) {
        // Same spelling, no id: add the meanings and relations it does not have yet.
        const known = new Set(previous.senses.map((sense) => `${sense.pos}|${sense.meaning}`));
        senses.unshift(...previous.senses);
        for (let index = senses.length - 1; index >= previous.senses.length; index--)
          if (known.has(`${senses[index].pos}|${senses[index].meaning}`)) senses.splice(index, 1);
        const knownRel = new Set(previous.relations.map((rel) => `${rel.kind}|${normalizeWord(rel.word)}|${rel.meaning}`));
        relations.unshift(...previous.relations);
        for (let index = relations.length - 1; index >= previous.relations.length; index--)
          if (knownRel.has(`${relations[index].kind}|${normalizeWord(relations[index].word)}|${relations[index].meaning}`)) relations.splice(index, 1);
      } else if (previous) {
        const kept = new Set([...senses.map((sense) => sense.id), ...relations.map((rel) => rel.id)]);
        removedSenses.push(
          ...previous.senses.filter((sense) => !kept.has(sense.id)).map((sense) => sense.id),
          ...previous.relations.filter((rel) => !kept.has(rel.id)).map((rel) => rel.id),
        );
      }
      const allIds = [...senses.map((sense) => sense.id), ...relations.map((rel) => rel.id)];
      if (new Set(allIds).size !== allIds.length) throw httpError(400, "duplicate_sense", `"${input.word}" repeats a sense or relation id`);
      const word: Word = { id: previous?.id ?? input.id ?? newId("word"), setId, word: input.word, starred: input.starred, senses, relations, updatedAt: now };
      if (previous && previous.word !== word.word) byNorm.delete(normalizeWord(previous.word));
      byId.set(word.id, word);
      byNorm.set(norm, word);
      written.set(word.id, word);
    }
    if (byId.size > SET_WORD_LIMIT) throw httpError(400, "set_word_limit", `A set holds at most ${SET_WORD_LIMIT} words`);
    const removedQuestionIds = await this.questionsUsing(uid, removedSenses);
    await this.commit(uid, written.size + removedQuestionIds.length, [
      ...[...written.values()].map((word) =>
        this.db.prepare(
          "INSERT INTO words(uid,id,set_id,word,norm,starred,senses,relations,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(uid,id) DO UPDATE SET word=excluded.word,norm=excluded.norm,starred=excluded.starred,senses=excluded.senses,relations=excluded.relations,updated_at=excluded.updated_at",
        ).bind(uid, word.id, setId, word.word, normalizeWord(word.word), Number(word.starred), JSON.stringify(word.senses), JSON.stringify(word.relations), now),
      ),
      ...this.dropQuestions(uid, removedQuestionIds),
      this.recount(uid, setId, { words: byId.size, questions: { less: removedQuestionIds.length } }),
    ]);
    return { words: [...written.values()], removedQuestionIds };
  }

  /**
   * Folds standalone words into a target headword's `relations`, keeping their
   * sense IDs so existing questions and learning progress stay intact.
   */
  async mergeWords(
    uid: string,
    setId: string,
    merges: { targetWordId: string; items: { wordId: string; kind: RelationKind; note?: string }[] }[],
  ): Promise<{ words: Word[]; mergedCount: number }> {
    const content = await this.setWords(uid, setId);
    const byId = new Map(content.words.map((word) => [word.id, word]));
    const targetIds = new Set(merges.map((entry) => entry.targetWordId));
    const removed = new Set<string>();
    const updated = new Map<string, Word>();
    const rebind: { fromWordId: string; toWordId: string }[] = [];
    const now = this.now();

    for (const merge of merges) {
      const target = updated.get(merge.targetWordId) ?? byId.get(merge.targetWordId);
      if (!target) throw httpError(404, "word_not_found", `Target word ${merge.targetWordId} is not in this set`);
      const nextRelations = [...target.relations];
      const usedIds = new Set([...target.senses.map((s) => s.id), ...nextRelations.map((r) => r.id)]);
      for (const item of merge.items) {
        if (targetIds.has(item.wordId)) throw httpError(400, "invalid_merge", `Word ${item.wordId} cannot be both merge source and target`);
        if (removed.has(item.wordId)) throw httpError(400, "duplicate_merge", `Word ${item.wordId} is merged more than once`);
        const source = byId.get(item.wordId);
        if (!source) throw httpError(404, "word_not_found", `Source word ${item.wordId} is not in this set`);
        for (const sense of source.senses) {
          const relId = usedIds.has(sense.id) ? newId("rel") : sense.id;
          usedIds.add(relId);
          nextRelations.push({
            id: relId,
            kind: item.kind,
            word: source.word,
            pos: sense.pos,
            meaning: sense.meaning,
            ...(item.note || sense.description ? { note: (item.note ?? sense.description)?.slice(0, 500) } : {}),
            examples: sense.examples.slice(0, 10),
          });
        }
        for (const rel of source.relations) {
          const relId = usedIds.has(rel.id) ? newId("rel") : rel.id;
          usedIds.add(relId);
          nextRelations.push({ ...rel, id: relId });
        }
        removed.add(source.id);
        rebind.push({ fromWordId: source.id, toWordId: target.id });
      }
      if (nextRelations.length > 40) throw httpError(400, "relation_limit", `"${target.word}" exceeds the 40-relation limit`);
      updated.set(target.id, { ...target, relations: nextRelations, updatedAt: now });
    }

    if (!removed.size) return { words: [...updated.values()], mergedCount: 0 };
    await this.commit(uid, updated.size + removed.size, [
      ...[...updated.values()].map((word) =>
        this.db.prepare("UPDATE words SET relations=?, updated_at=? WHERE uid=? AND id=?").bind(JSON.stringify(word.relations), now, uid, word.id),
      ),
      ...rebind.map(({ fromWordId, toWordId }) =>
        this.db.prepare("UPDATE learning_senses SET word_id=? WHERE uid=? AND word_id=?").bind(toWordId, uid, fromWordId),
      ),
      ...[...removed].map((id) => this.db.prepare("DELETE FROM words WHERE uid=? AND id=?").bind(uid, id)),
      this.recount(uid, setId, { words: byId.size - removed.size }),
    ]);
    return { words: [...updated.values()], mergedCount: removed.size };
  }

  async starWords(uid: string, setId: string, ids: string[], starred: boolean) {
    // Touching the set lets other devices see the change from the library index alone.
    await this.commit(uid, ids.length, [
      ...ids.map((id) => this.db.prepare("UPDATE words SET starred=? WHERE uid=? AND set_id=? AND id=?").bind(Number(starred), uid, setId, id)),
      this.db.prepare("UPDATE sets SET updated_at=? WHERE uid=? AND id=?").bind(this.now(), uid, setId),
    ]);
  }

  /** Reads only the words named, not the whole set. */
  async deleteWords(uid: string, setId: string, ids: string[]): Promise<{ removedQuestionIds: string[] }> {
    await this.requireSet(uid, setId);
    const doomed = await this.selectIn<{ id: string; senses: string; relations?: string }>("SELECT id,senses,relations FROM words WHERE uid=? AND set_id=? AND id IN", [uid, setId], ids);
    if (!doomed.length) return { removedQuestionIds: [] };
    const senseIds = doomed.flatMap((word) => [
      ...parseSenses(word.senses).map((sense) => sense.id),
      ...parseRelations(word.relations).map((rel) => rel.id),
    ]);
    const removedQuestionIds = await this.questionsUsing(uid, senseIds);
    await this.commit(uid, doomed.length + removedQuestionIds.length, [
      ...doomed.map((word) => this.db.prepare("DELETE FROM words WHERE uid=? AND id=?").bind(uid, word.id)),
      ...this.dropQuestions(uid, removedQuestionIds),
      this.recount(uid, setId, { words: { less: doomed.length }, questions: { less: removedQuestionIds.length } }),
    ]);
    return { removedQuestionIds };
  }

  /** Copies words into another set. Same spellings there gain the missing meanings. */
  async copyWords(uid: string, fromSetId: string, ids: string[], toSetId: string) {
    const source = await this.setWords(uid, fromSetId);
    await this.requireSet(uid, toSetId);
    const words = source.words.filter((word) => ids.includes(word.id));
    return this.putWords(uid, toSetId, words.map((word) => ({
      word: word.word, starred: word.starred,
      senses: word.senses.map(({ id: _id, ...sense }) => sense),
      relations: word.relations.map(({ id: _id, ...rel }) => rel),
    })));
  }

  // ---- questions --------------------------------------------------------

  /**
   * Checks and saves questions. `partial` saves the valid ones and reports the
   * rest; `atomic` saves nothing unless every one is valid.
   */
  async putQuestions(uid: string, setId: string, values: unknown[], mode: "atomic" | "partial" = "partial"): Promise<QuestionReport> {
    const content = await this.setContent(uid, setId);
    const senses = new Map(content.words.flatMap((word) => [
      ...word.senses.map((sense) => [sense.id, word.word] as const),
      ...word.relations.map((rel) => [rel.id, rel.word] as const),
    ]));
    const existing = new Map(content.questions.map((question) => [question.id, question]));
    const report: QuestionReport = { saved: [], failed: [], warnings: [] };
    const valid: CheckedQuestion[] = [];
    values.forEach((value, index) => {
      const check = checkQuestion(value, senses);
      if (check.warnings.length) report.warnings.push({ index, warnings: check.warnings });
      if (!check.ok) report.failed.push({ index, errors: check.errors });
      else valid.push(check.question);
    });
    if (mode === "atomic" && report.failed.length) return report;
    const added = valid.filter((question) => !existing.has(question.id)).length;
    if (content.questions.length + added > SET_QUESTION_LIMIT) throw httpError(400, "set_question_limit", `A set holds at most ${SET_QUESTION_LIMIT} questions`);
    if (!valid.length) return report;
    const now = this.now();
    await this.commit(uid, valid.length, [
      ...valid.flatMap((question) => {
        const { id, kind, difficulty, ...body } = question;
        return [
          this.db.prepare("DELETE FROM question_senses WHERE uid=? AND question_id=?").bind(uid, id),
          this.db.prepare(
            "INSERT INTO questions(uid,id,set_id,kind,difficulty,body,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(uid,id) DO UPDATE SET kind=excluded.kind,difficulty=excluded.difficulty,body=excluded.body,updated_at=excluded.updated_at",
          ).bind(uid, id, setId, kind, difficulty, JSON.stringify(body), existing.get(id)?.createdAt ?? now, now),
          ...questionSenseIds(question).map((senseId) =>
            this.db.prepare("INSERT OR IGNORE INTO question_senses(uid,question_id,sense_id) VALUES(?,?,?)").bind(uid, id, senseId),
          ),
        ];
      }),
      this.recount(uid, setId, { questions: content.questions.length + added }),
    ]);
    report.saved = valid.map((question) => question.id);
    return report;
  }

  /** Reads only the questions named, not the whole set. */
  async deleteQuestions(uid: string, setId: string, ids: string[]) {
    await this.requireSet(uid, setId);
    const owned = (await this.selectIn<{ id: string }>("SELECT id FROM questions WHERE uid=? AND set_id=? AND id IN", [uid, setId], ids)).map((row) => row.id);
    if (!owned.length) return { deleted: owned };
    await this.commit(uid, owned.length, [...this.dropQuestions(uid, owned), this.recount(uid, setId, { questions: { less: owned.length } })]);
    return { deleted: owned };
  }

  // ---- learning ---------------------------------------------------------

  async learning(uid: string): Promise<Learning> {
    const [account, senses, days, tasks] = await this.db.batch([
      this.db.prepare("SELECT goal,progress FROM accounts WHERE uid=?").bind(uid),
      this.db.prepare("SELECT sense_id,word_id,level,answered,correct,last_day FROM learning_senses WHERE uid=?").bind(uid),
      this.db.prepare("SELECT day,answered,correct FROM learning_days WHERE uid=?").bind(uid),
      this.db.prepare("SELECT task,answered,correct FROM learning_tasks WHERE uid=?").bind(uid),
    ]);
    const learning = emptyLearning();
    const row = account.results[0] as { goal: number; progress: number } | undefined;
    learning.goal = (row?.goal ?? 20) as DailyGoal;
    learning.revision = row?.progress ?? 0;
    for (const sense of senses.results as unknown as SenseRow[])
      learning.senses[sense.sense_id] = { wordId: sense.word_id, level: sense.level, answered: sense.answered, correct: sense.correct, lastDay: sense.last_day };
    for (const day of days.results as { day: string; answered: number; correct: number }[]) learning.days[day.day] = { answered: day.answered, correct: day.correct };
    for (const task of tasks.results as { task: string; answered: number; correct: number }[]) learning.tasks[task.task] = { answered: task.answered, correct: task.correct };
    return learning;
  }

  /**
   * Applies one queued batch of answers once; a resend changes nothing. The
   * batch is folded here and added onto the stored tallies by upserts, so it
   * takes one transaction and no reads. Familiarity depends on where it
   * starts, so each sense carries its outcome from every starting level.
   * Every upsert is skipped once the receipt exists; the receipt is written
   * last, so in a transaction the check sees the state before this batch.
   */
  async recordAnswers(uid: string, batch: AnswerBatch): Promise<{ applied: boolean }> {
    const receipt = `answers:${batch.batchId}`;
    const senses = new Map<string, Tally & { wordId: string; lastDay: string; levels: Familiarity[] }>();
    const days = new Map<string, Tally>();
    const tasks = new Map<string, Tally>();
    const add = (map: Map<string, Tally>, key: string, correct: boolean) => {
      const tally = map.get(key) ?? { answered: 0, correct: 0 };
      map.set(key, { answered: tally.answered + 1, correct: tally.correct + Number(correct) });
    };
    for (const answer of batch.answers) {
      const sense = senses.get(answer.senseId) ?? { answered: 0, correct: 0, wordId: answer.wordId, lastDay: answer.day, levels: [0, 1, 2, 3] };
      senses.set(answer.senseId, {
        answered: sense.answered + 1,
        correct: sense.correct + Number(answer.correct),
        wordId: answer.wordId,
        lastDay: answer.day > sense.lastDay ? answer.day : sense.lastDay,
        levels: sense.levels.map((level) => nextLevel(level, answer.correct)),
      });
      add(days, answer.day, answer.correct);
      add(tasks, answer.task, answer.correct);
    }
    const fresh = "WHERE NOT EXISTS (SELECT 1 FROM receipts WHERE uid=?1 AND id=?2)";
    const statements = [
      ...[...senses].map(([senseId, s]) => this.db.prepare(
        `INSERT INTO learning_senses(uid,sense_id,word_id,level,answered,correct,last_day) SELECT ?1,?3,?4,?5,?9,?10,?11 ${fresh} ` +
        "ON CONFLICT(uid,sense_id) DO UPDATE SET word_id=excluded.word_id, level=CASE level WHEN 0 THEN ?5 WHEN 1 THEN ?6 WHEN 2 THEN ?7 ELSE ?8 END, " +
        "answered=answered+excluded.answered, correct=correct+excluded.correct, last_day=MAX(last_day,excluded.last_day)",
      ).bind(uid, receipt, senseId, s.wordId, ...s.levels, s.answered, s.correct, s.lastDay)),
      ...[...days].map(([day, t]) => this.db.prepare(
        `INSERT INTO learning_days(uid,day,answered,correct) SELECT ?1,?3,?4,?5 ${fresh} ON CONFLICT(uid,day) DO UPDATE SET answered=answered+excluded.answered, correct=correct+excluded.correct`,
      ).bind(uid, receipt, day, t.answered, t.correct)),
      ...[...tasks].map(([task, t]) => this.db.prepare(
        `INSERT INTO learning_tasks(uid,task,answered,correct) SELECT ?1,?3,?4,?5 ${fresh} ON CONFLICT(uid,task) DO UPDATE SET answered=answered+excluded.answered, correct=correct+excluded.correct`,
      ).bind(uid, receipt, task, t.answered, t.correct)),
      this.storeReceipt(uid, receipt, { applied: true }),
    ];
    const results = await this.commit(uid, statements.length, statements, "progress");
    return { applied: (results.at(-1)?.meta.changes ?? 0) > 0 };
  }

  // ---- practice history -------------------------------------------------

  /**
   * Keeps a finished round. Sending the same round again replaces it, so
   * stars added on its results after it was first sent are kept too. The
   * oldest past the limit goes.
   */
  async putRound(uid: string, value: unknown): Promise<{ kept: true }> {
    const { items, choices, ...summary } = roundInput.parse(value);
    const body = JSON.stringify({ items, choices });
    if (new TextEncoder().encode(body).length > ROUND_SIZE_LIMIT) throw httpError(413, "round_too_large", `A round may take at most ${ROUND_SIZE_LIMIT} bytes`);
    await this.commit(uid, 1, [
      this.db.prepare("INSERT INTO rounds(uid,id,ended_at,summary,body) VALUES(?,?,?,?,?) ON CONFLICT(uid,id) DO UPDATE SET ended_at=excluded.ended_at,summary=excluded.summary,body=excluded.body")
        .bind(uid, summary.id, summary.endedAt, JSON.stringify(summary), body),
      this.db.prepare("DELETE FROM rounds WHERE uid=?1 AND id IN (SELECT id FROM rounds WHERE uid=?1 ORDER BY ended_at DESC, id DESC LIMIT -1 OFFSET ?2)")
        .bind(uid, ROUND_HISTORY_LIMIT),
    ], "progress");
    return { kept: true };
  }

  /** Finished rounds, newest first, a page at a time; `before` is the previous page's `next`. */
  async rounds(uid: string, before: string | null = null, limit = 30): Promise<RoundPage> {
    const size = Math.max(1, Math.min(100, Math.trunc(limit) || 30));
    const cursor = before ? before.split("|") : null;
    const statement = cursor?.length === 2
      ? this.db.prepare("SELECT ended_at,id,summary FROM rounds WHERE uid=? AND (ended_at,id)<(?,?) ORDER BY ended_at DESC, id DESC LIMIT ?").bind(uid, cursor[0], cursor[1], size + 1)
      : this.db.prepare("SELECT ended_at,id,summary FROM rounds WHERE uid=? ORDER BY ended_at DESC, id DESC LIMIT ?").bind(uid, size + 1);
    const rows = (await statement.all<{ ended_at: string; id: string; summary: string }>()).results;
    const page = rows.slice(0, size);
    const last = page.at(-1);
    return {
      rounds: page.map((row) => JSON.parse(row.summary) as RoundSummary),
      next: rows.length > size && last ? `${last.ended_at}|${last.id}` : null,
    };
  }

  async round(uid: string, id: string): Promise<RoundRecord> {
    const row = await this.db.prepare("SELECT summary,body FROM rounds WHERE uid=? AND id=?").bind(uid, id).first<{ summary: string; body: string }>();
    if (!row) throw httpError(404, "round_not_found", `Round ${id} does not exist`);
    return { ...(JSON.parse(row.summary) as RoundSummary), ...(JSON.parse(row.body) as Pick<RoundRecord, "items" | "choices">) };
  }

  /** The newest rounds that hold an answer that was wrong, skipped or not scored yet, with their cards. */
  async imperfectRounds(uid: string, limit: number): Promise<RoundRecord[]> {
    const rows = (await this.db.prepare(
      "SELECT summary,body FROM rounds WHERE uid=? AND json_extract(summary,'$.correct')<json_extract(summary,'$.total') ORDER BY ended_at DESC, id DESC LIMIT ?",
    ).bind(uid, limit).all<{ summary: string; body: string }>()).results;
    return rows.map((row) => ({ ...(JSON.parse(row.summary) as RoundSummary), ...(JSON.parse(row.body) as Pick<RoundRecord, "items" | "choices">) }));
  }

  async deleteRound(uid: string, id: string) {
    await this.commit(uid, 1, [this.db.prepare("DELETE FROM rounds WHERE uid=? AND id=?").bind(uid, id)], "progress");
  }

  // ---- backup -----------------------------------------------------------

  async exportBackup(uid: string): Promise<Backup> {
    const { folders, sets } = await this.library(uid);
    const { prefs, goal } = await this.prefs(uid);
    const contents = [];
    for (const set of sets) contents.push(await this.setContent(uid, set.id));
    return { version: 1, exportedAt: this.now(), folders, sets: contents, prefs, goal };
  }

  /**
   * Adds a backup's folders and sets as new copies; nothing existing is
   * replaced. Questions whose senses did not survive are skipped.
   */
  async importBackup(uid: string, backup: Backup): Promise<{ sets: number; words: number; questions: number }> {
    if (backup?.version !== 1 || !Array.isArray(backup.sets) || !Array.isArray(backup.folders)) throw new HttpError(400, "invalid_backup");
    const folderIds = new Map<string, string>();
    const pending = [...backup.folders];
    // Parents first, so every new folder can point at its new parent.
    while (pending.length) {
      const index = pending.findIndex((folder) => !folder.parentId || folderIds.has(folder.parentId) || !backup.folders.some((f) => f.id === folder.parentId));
      const [folder] = pending.splice(index === -1 ? 0 : index, 1);
      const saved = await this.putFolder(uid, undefined, { name: folder.name, order: folder.order, parentId: folder.parentId ? folderIds.get(folder.parentId) ?? null : null });
      folderIds.set(folder.id, saved.id);
    }
    let words = 0, questions = 0;
    for (const content of backup.sets) {
      const set = await this.putSet(uid, undefined, {
        name: content.set.name, hue: content.set.hue, icon: content.set.icon, order: content.set.order,
        folderId: content.set.folderId ? folderIds.get(content.set.folderId) ?? null : null,
      });
      const copied = await this.fillSet(uid, set.id, content);
      words += copied.words;
      questions += copied.questions;
    }
    return { sets: backup.sets.length, words, questions };
  }

  /** Copies words and questions into an empty set; a question whose senses did not survive is skipped. */
  private async fillSet(uid: string, setId: string, content: Pick<SetContent, "words" | "questions">): Promise<{ words: number; questions: number }> {
    let words = 0, questions = 0;
    const senseIds = new Map<string, string>();
    for (let at = 0; at < content.words.length; at += 200) {
      const batch = content.words.slice(at, at + 200);
      const saved = await this.putWords(uid, setId, batch.map((word) => ({
        word: word.word, starred: word.starred,
        senses: word.senses.map(({ id: _id, ...sense }) => sense),
        relations: (word.relations ?? []).map(({ id: _id, ...rel }) => rel),
      })));
      const byNorm = new Map(saved.words.map((word) => [normalizeWord(word.word), word]));
      for (const old of batch) {
        const now = byNorm.get(normalizeWord(old.word));
        for (const sense of old.senses) {
          const match = now?.senses.find((s) => s.pos === sense.pos && s.meaning === sense.meaning);
          if (match) senseIds.set(sense.id, match.id);
        }
        for (const rel of old.relations ?? []) {
          const match = now?.relations.find((r) => r.kind === rel.kind && normalizeWord(r.word) === normalizeWord(rel.word) && r.meaning === rel.meaning);
          if (match) senseIds.set(rel.id, match.id);
        }
      }
      words += saved.words.length;
    }
    const remapped = content.questions.flatMap((question): unknown[] => {
      const { id: _id, setId: _set, createdAt: _c, updatedAt: _u, ...rest } = question;
      if ("items" in rest) {
        const items = rest.items.map(({ id: _item, ...entry }) => ({ ...entry, senseId: senseIds.get(entry.senseId) ?? "" }));
        return items.every((entry) => entry.senseId) ? [{ ...rest, items }] : [];
      }
      const senseId = senseIds.get(rest.senseId);
      return senseId ? [{ ...rest, senseId }] : [];
    });
    for (let at = 0; at < remapped.length; at += 100)
      questions += (await this.putQuestions(uid, setId, remapped.slice(at, at + 100))).saved.length;
    return { words, questions };
  }

  // ---- sharing ----------------------------------------------------------

  /** The share link of a set; sharing again returns the same link. */
  async share(uid: string, setId: string): Promise<{ id: string }> {
    await this.requireSet(uid, setId);
    const existing = await this.db.prepare("SELECT id FROM shares WHERE uid=? AND set_id=?").bind(uid, setId).first<string>("id");
    if (existing) return { id: existing };
    const id = newShareCode();
    await this.commit(uid, 1, [this.db.prepare("INSERT INTO shares(id,uid,set_id,created_at) VALUES(?,?,?,?)").bind(id, uid, setId, this.now())]);
    return { id };
  }
  async shareOf(uid: string, setId: string): Promise<string | null> {
    return this.db.prepare("SELECT id FROM shares WHERE uid=? AND set_id=?").bind(uid, setId).first<string>("id");
  }
  async unshare(uid: string, setId: string) {
    await this.commit(uid, 1, [this.db.prepare("DELETE FROM shares WHERE uid=? AND set_id=?").bind(uid, setId)]);
  }
  private async sharedContent(code: string): Promise<{ uid: string; content: SetContent } | null> {
    const share = await this.db.prepare("SELECT uid,set_id FROM shares WHERE id=?").bind(code).first<{ uid: string; set_id: string }>();
    if (!share || !(await this.findSet(share.uid, share.set_id))) return null;
    const { set, words, questions } = await this.setContent(share.uid, share.set_id);
    // The owner's folder, order and stars are their own.
    return {
      uid: share.uid,
      content: { set: { ...set, folderId: null, order: null }, words: words.map((word) => ({ ...word, starred: false })), questions },
    };
  }
  /** Anyone with the code reads the set's current words and questions. */
  async shared(code: string): Promise<SetContent | null> {
    return (await this.sharedContent(code))?.content ?? null;
  }
  /** Copies a shared set into the account, whole or not at all. */
  async addShared(uid: string, code: string, folderId: string | null): Promise<SetSummary> {
    const shared = await this.sharedContent(code);
    if (!shared) throw new HttpError(404, "share_unavailable");
    if (shared.uid === uid) throw new HttpError(409, "own_share");
    const { set: source, words, questions } = shared.content;
    await this.requireQuota(uid, 1 + words.length + questions.length);
    const set = await this.putSet(uid, undefined, { name: source.name, hue: source.hue, icon: source.icon, folderId });
    try {
      await this.fillSet(uid, set.id, shared.content);
    } catch (reason) {
      await this.deleteSet(uid, set.id).catch(() => {});
      throw reason;
    }
    return this.requireSet(uid, set.id);
  }

  // ---- account ----------------------------------------------------------

  async deleteAccount(uid: string) {
    await this.db.batch(["question_senses", "questions", "words", "sets", "folders", "learning_senses", "learning_days", "learning_tasks", "rounds", "receipts", "shares", "accounts"].map((table) =>
      this.db.prepare(`DELETE FROM ${table} WHERE uid=?`).bind(uid)));
  }
}
