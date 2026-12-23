import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { CUSTOM_KIND, isComposed, isComposedKind, LENGTH_RANGES, PARTS_OF_SPEECH, QUESTION_KINDS, RELATION_KINDS, STORED_KINDS, type Difficulty, type Question, type QuestionKind, type Word } from "../contract";
import { HttpError, httpError, issueText } from "../http";
import type { Library, SetContent } from "../library/repository";
import { composedPrompt, questionPrompt, QUESTION_CACHE_KEY } from "../question-prompts";
import { assembleGenerated, generationBrief, outputSchema } from "./generation";
import { menu, MISTAKE_ROUNDS, mistakes, practisedIds, scoreWritten, weakest } from "./practice";

export interface AgentIdentity {
  uid: string;
  email: string;
  /** Set when the grant covers one set only. */
  setId?: string;
}

export const AGENT_INSTRUCTIONS = `Lexiro study-material assistant. You generate all content; the service only stores it and never calls a model. Materials are English by default; talk to the user and write meanings and explanations in Taiwan Traditional Chinese.
Choosing with the user: when the question type, amount or difficulty is open, first read menu(setId) (plus progress when they mention weak words). If userPreference or what they already said settles it, go ahead. Otherwise ask once, in one message, with short choices to pick from (use your client's multiple-choice question tool if it has one): the type by its Chinese name with what the set lacks first, how many, how hard, with your recommendation first and 「你決定」 last. Never re-ask. When they state a lasting preference, offer to keep it with save_preferences.
Writing questions: read prompt(kind) once per type and brief in batches for sources (both can share one read). vocabulary/cloze/wordBank/discourse/reading: generate, optionally validate, then write generated_questions. mixed/translation/writing/custom: write put_questions. A mock exam (模擬考) needs perPaper of each exam type in menu; write only what is missing.
Correcting: read mistakes; for a written answer say the score, each error with its fix, and a better version, then save it with score_written so the app shows it.
Plan the data you need and fetch it in one read with several requests; never download a whole set when a page will do. Confirm before deleting. Report only what real results say. If you are Opus and can start subagents: delegate generation to Sonnet subagents, at most three in parallel, each with a non-overlapping source batch; each reads prompt/brief, generates, validates and writes itself, and reports only item count, errors and saved ids, never question content.`;

const kind = z.enum(QUESTION_KINDS);
/** Any stored kind; generated_questions and validate take the five selection kinds only. */
const storedKind = z.enum(STORED_KINDS);
const COMPOSED_BRIEF_LIMIT = 10;
const difficulty = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const BRIEF_LIMITS: Record<QuestionKind, number> = { vocabulary: 16, cloze: 5, wordBank: 10, discourse: 4, reading: 5 };

const readRequest = z.strictObject({
  resource: z.enum(["sets", "folders", "set", "words", "word", "questions", "question", "prompt", "brief", "menu", "progress", "mistakes"]),
  setId: z.string().optional(),
  folderId: z.string().optional(),
  wordId: z.string().optional(),
  questionId: z.string().optional(),
  q: z.string().max(200).optional().describe("Substring search: words by spelling or Chinese meaning; questions by any text"),
  starred: z.boolean().optional(),
  kind: storedKind.optional(),
  difficulty: difficulty.optional(),
  senseIds: z.array(z.string()).max(50).optional(),
  from: z.number().int().min(0).optional().describe("0-based offset; use next from the previous page"),
  limit: z.number().int().min(1).max(50).optional().describe("Default 20"),
  view: z.enum(["summary", "detail"]).optional(),
});
type ReadRequest = z.infer<typeof readRequest>;

const READ = `Read data: up to 10 independent requests per call. resource:
sets{folderId?} folders | set{setId} | words{setId,q?,starred?,from?,limit?,view?} | word{setId,wordId} | questions{setId,kind?,q?,from?,limit?,view?} | question{setId,questionId}
menu{setId?} every question type with its Chinese name, how many the set has and a 學測 paper takes, and the user's saved preference: read it before asking what to make
progress{setId,from?,limit?} the set's senses, least familiar first | mistakes{setId?,kind?,from?,limit?} recent wrong, skipped or unscored answers, with what was answered; translation/writing include reference and rubric
prompt{kind,difficulty?} generation rules, once per kind; outputSchema for generated_questions, or the stored format for mixed, translation, writing and custom | brief{setId,kind,difficulty?,senseIds?,from?,limit?} sources for one generation batch, plus setWords to draw distractors from.
Lists are pages of summaries (next gives the following offset); view:"detail" returns full items.`;
const WRITE = `Create or modify. action by type:
put_words{words:[{id?,word,starred?,senses:[{id?,pos,meaning,description?,examples?:[{en,zh?}],supplementary?}],relations?:[{id?,kind,word,pos?,meaning,note?,examples?:[{en,zh?}]}]}]} adds or replaces words (keep sense/relation ids to keep questions). Keep all POS of one headword in senses; put phrases/derivatives/synonyms/antonyms in relations (kind: ${RELATION_KINDS.join("|")}). meaning is short Chinese only; usage notes go in description (one point per line, no bullets). Write 1-2 natural examples with Taiwan Traditional Chinese zh for main senses (and phrases when helpful); derivatives/synonyms/antonyms need no examples unless requested. pos: ${PARTS_OF_SPEECH.join(" ")} (v. for vt./vi.).
merge_words{merges:[{targetWordId,items:[{wordId,kind,note?}]}]} folds standalone words into a headword's relations, preserving sense ids, progress and questions.
mark_words{wordIds,starred}
generated_questions{kind,difficulty,output,senseIds?,mode?} output follows prompt's outputSchema; bind each item with senseId.
put_questions{questions,mode?} questions in stored format (mixed, translation, writing, custom); existing id replaces it.
score_written{roundId,card,step,points,feedback?} marks a written answer found with read mistakes: points of its fullPoints, feedback in Traditional Chinese shown under it in the app
save_preferences{note} what the user wants from question writing, in one short note (replaces the old one; at most 500 characters)
rename_set{name}, move_set{folderId|null}, create_folder{name,parentId?}, update_folder{folderId,name?,parentId?}
mode: "partial" (default) or "atomic". At most 100 questions per write.`;
const DELETE = `Delete, irreversible; confirm with the user first. action by type: delete_words{wordIds} (also removes the questions that use them), delete_questions{questionIds}, delete_set, delete_folder{folderId} (its sets move to the parent folder).`;
const VALIDATE = `Check generated questions without writing; same report as write generated_questions.`;

const wordSummary = (word: Word) => ({
  id: word.id,
  word: word.word,
  ...(word.starred ? { starred: true } : {}),
  senses: word.senses.map((s) => ({ id: s.id, pos: s.pos, meaning: s.meaning })),
  ...(word.relations.length ? { relations: word.relations.map((r) => ({ id: r.id, kind: r.kind, word: r.word, ...(r.pos ? { pos: r.pos } : {}), meaning: r.meaning })) } : {}),
});
function questionSummary(question: Question) {
  const text = isComposed(question) ? `${question.label ? `${question.label}: ` : ""}${question.passage ?? question.items[0].prompt}` : "items" in question ? question.passage : question.prompt;
  return {
    id: question.id, kind: question.kind, difficulty: question.difficulty,
    ...("title" in question && question.title ? { title: question.title } : {}),
    preview: text.slice(0, 160),
    senseIds: "items" in question ? [...new Set(question.items.map((item) => item.senseId))] : [question.senseId],
  };
}
const SET_WORDS_LIMIT = 30;
/** Words of the set offered as distractors, the batch's own included: its parts of speech first, then A to Z. */
export function setWords(words: Word[], sources: { pos: string }[], limit = SET_WORDS_LIMIT) {
  const batchPos = new Set(sources.map((source) => source.pos));
  return words
    .flatMap((word) => word.senses.map((sense) => ({ word: word.word, pos: sense.pos, meaningZh: sense.meaning })))
    .sort((a, b) => Number(batchPos.has(b.pos)) - Number(batchPos.has(a.pos)) || a.word.localeCompare(b.word))
    .slice(0, limit);
}
const contains = (haystack: unknown, needle: string) => JSON.stringify(haystack).toLocaleLowerCase().includes(needle.toLocaleLowerCase());
function page<T>(items: T[], request: ReadRequest) {
  const from = request.from ?? 0, limit = request.limit ?? 20;
  const slice = items.slice(from, from + limit);
  return { total: items.length, from, items: slice, ...(from + limit < items.length ? { next: from + limit } : {}) };
}

export class AgentTools {
  constructor(readonly lib: Library, readonly identity: AgentIdentity) {}
  private get uid() { return this.identity.uid; }

  /** The set a request names, held to the grant's set when it has one. */
  private setId(value: string | undefined): string {
    const setId = value ?? this.identity.setId;
    if (!setId) throw httpError(400, "set_id_required", "This request needs setId");
    if (this.identity.setId && setId !== this.identity.setId) throw httpError(403, "set_outside_scope", "This authorization covers one other set");
    return setId;
  }
  private noScope() {
    if (this.identity.setId) throw httpError(403, "folder_outside_scope", "This authorization is limited to one set");
  }

  async read(requests: ReadRequest[]) {
    const contents = new Map<string, Promise<SetContent>>();
    const content = (setId: string) => {
      if (!contents.has(setId)) contents.set(setId, this.lib.setContent(this.uid, setId));
      return contents.get(setId)!;
    };
    const results = [];
    for (const request of requests) {
      try { results.push(await this.readOne(request, content)); }
      catch (reason) { results.push({ error: { code: reason instanceof HttpError ? reason.code : "invalid_request", message: issueText(reason) } }); }
    }
    return { results };
  }

  private async readOne(request: ReadRequest, content: (setId: string) => Promise<SetContent>) {
    const detail = request.view === "detail";
    switch (request.resource) {
      case "sets": {
        const { sets } = await this.lib.library(this.uid);
        const visible = sets.filter((set) => (!this.identity.setId || set.id === this.identity.setId) && (request.folderId === undefined || set.folderId === request.folderId));
        return page(visible.map(({ id, name, folderId, wordCount, questionCount }) => ({ id, name, folderId, wordCount, questionCount })), request);
      }
      case "folders":
        this.noScope();
        return { items: (await this.lib.library(this.uid)).folders };
      case "set": {
        const set = await this.lib.requireSet(this.uid, this.setId(request.setId));
        return set;
      }
      case "words": {
        const { words } = await content(this.setId(request.setId));
        const matching = words.filter((word) => (request.starred === undefined || word.starred === request.starred) && (!request.q || contains([word.word, word.senses.map((s) => s.meaning), word.relations.map((r) => [r.word, r.meaning])], request.q)));
        return page<unknown>(detail ? matching : matching.map(wordSummary), request);
      }
      case "word": {
        const word = (await content(this.setId(request.setId))).words.find((w) => w.id === request.wordId);
        if (!word) throw httpError(404, "word_not_found", `Word ${request.wordId} is not in this set`);
        return word;
      }
      case "questions": {
        const { questions } = await content(this.setId(request.setId));
        const matching = questions.filter((question) => (!request.kind || question.kind === request.kind) && (!request.q || contains(question, request.q)));
        return page<unknown>(detail ? matching : matching.map(questionSummary), request);
      }
      case "question": {
        const question = (await content(this.setId(request.setId))).questions.find((q) => q.id === request.questionId);
        if (!question) throw httpError(404, "question_not_found", `Question ${request.questionId} is not in this set`);
        return question;
      }
      case "menu": {
        const setId = request.setId ?? this.identity.setId;
        const [set, learning, { prefs }] = await Promise.all([setId ? content(this.setId(setId)) : null, this.lib.learning(this.uid), this.lib.prefs(this.uid)]);
        return menu(set, learning, prefs.agentNote);
      }
      case "progress": {
        const [set, learning] = await Promise.all([content(this.setId(request.setId)), this.lib.learning(this.uid)]);
        return page(weakest(set, learning), request);
      }
      case "mistakes": {
        const setId = request.setId ?? this.identity.setId;
        const [set, rounds] = await Promise.all([setId ? content(this.setId(setId)) : null, this.lib.imperfectRounds(this.uid, MISTAKE_ROUNDS)]);
        return page(mistakes(rounds, { kind: request.kind, senseIds: set ? practisedIds(set) : undefined }), request);
      }
      case "prompt": {
        if (!request.kind) throw httpError(400, "kind_required", "prompt needs kind");
        if (isComposedKind(request.kind))
          return { kind: request.kind, promptVersion: QUESTION_CACHE_KEY, rules: composedPrompt(request.kind), write: "write put_questions", brief: { defaultLimit: COMPOSED_BRIEF_LIMIT, maxLimit: 50 } };
        const level = (request.difficulty ?? 2) as Difficulty;
        const [min, max] = LENGTH_RANGES[request.kind][level];
        return {
          kind: request.kind, promptVersion: QUESTION_CACHE_KEY,
          rules: questionPrompt(request.kind, [], level).instructions,
          specification: { difficulty: level, lengthRange: { min, max } },
          outputSchema: outputSchema(request.kind, level),
          brief: { defaultLimit: BRIEF_LIMITS[request.kind], maxLimit: 50 },
        };
      }
      case "brief": {
        if (!request.kind) throw httpError(400, "kind_required", "brief needs kind");
        const level = (request.difficulty ?? 2) as Difficulty;
        const set = await content(this.setId(request.setId));
        if (isComposedKind(request.kind)) {
          const wanted = request.senseIds ? new Set(request.senseIds) : null;
          const all = set.words.flatMap((word) => word.senses.filter((sense) => !wanted || wanted.has(sense.id)).map((sense) => ({ senseId: sense.id, word: word.word, pos: sense.pos, meaningZh: sense.meaning })));
          const limited = page(all, { ...request, limit: request.limit ?? COMPOSED_BRIEF_LIMIT });
          const labels = [...new Set(set.questions.flatMap((question) => (question.kind === CUSTOM_KIND && question.label ? [question.label] : [])))];
          return { ...limited, items: undefined, sources: limited.items, setWords: setWords(set.words, limited.items), ...(request.kind === CUSTOM_KIND ? { labels } : {}), difficulty: level };
        }
        const generated = request.kind;
        const all = generationBrief(set, generated, level, request.senseIds).sources as { ref: string; word: string; pos: string; meaningZh: string; knownExample?: string }[];
        const limited = page(all, { ...request, limit: request.limit ?? BRIEF_LIMITS[generated] });
        return { ...limited, items: undefined, sources: limited.items, setWords: setWords(set.words, limited.items), specification: questionPrompt(generated, limited.items, level).input };
      }
    }
  }

  async createSet(name: string, folderId?: string) {
    this.noScope();
    const set = await this.lib.putSet(this.uid, undefined, { name, folderId: folderId ?? null });
    return { set: { id: set.id, name: set.name } };
  }

  async write(setIdValue: string | undefined, action: Record<string, unknown> & { type: string }) {
    const lib = this.lib, uid = this.uid;
    const input = <T extends z.ZodRawShape>(shape: T) => z.strictObject({ type: z.string(), ...shape }).parse(action);
    switch (action.type) {
      case "create_folder": {
        this.noScope();
        const { name, parentId } = input({ name: z.string(), parentId: z.string().nullable().optional() });
        return { folder: await lib.putFolder(uid, undefined, { name, parentId: parentId ?? null }) };
      }
      case "update_folder": {
        this.noScope();
        const { folderId, name, parentId } = input({ folderId: z.string(), name: z.string().optional(), parentId: z.string().nullable().optional() });
        const folder = (await lib.library(uid)).folders.find((f) => f.id === folderId);
        if (!folder) throw httpError(404, "folder_not_found", `Folder ${folderId} does not exist`);
        return { folder: await lib.putFolder(uid, folderId, { name: name ?? folder.name, parentId: parentId === undefined ? folder.parentId : parentId, order: folder.order }) };
      }
    }
    switch (action.type) {
      case "save_preferences": {
        this.noScope();
        const { note } = input({ note: z.string().max(500) });
        return { saved: (await lib.putPrefs(uid, { agentNote: note })).agentNote };
      }
      case "score_written": {
        const args = input({ roundId: z.string(), card: z.number().int().min(0), step: z.number().int().min(0), points: z.number().min(0), feedback: z.string().trim().max(4000).optional() });
        return scoreWritten(lib, uid, args, async (senseId) => !this.identity.setId
          || practisedIds(await lib.setContent(uid, this.identity.setId)).has(senseId));
      }
    }
    const setId = this.setId(setIdValue);
    switch (action.type) {
      case "put_words": {
        const { words } = input({ words: z.array(z.unknown()).min(1).max(200) });
        const result = await lib.putWords(uid, setId, words as never);
        return { saved: result.words.map(wordSummary), removedQuestionIds: result.removedQuestionIds };
      }
      case "merge_words": {
        const { merges } = input({
          merges: z.array(z.strictObject({
            targetWordId: z.string(),
            items: z.array(z.strictObject({
              wordId: z.string(),
              kind: z.enum(RELATION_KINDS),
              note: z.string().max(500).optional(),
            })).min(1).max(40),
          })).min(1).max(100),
        });
        const result = await lib.mergeWords(uid, setId, merges);
        return { mergedCount: result.mergedCount, saved: result.words.map(wordSummary) };
      }
      case "mark_words": {
        const { wordIds, starred } = input({ wordIds: z.array(z.string()).min(1).max(500), starred: z.boolean() });
        await lib.starWords(uid, setId, wordIds, starred);
        return { marked: wordIds.length, starred };
      }
      case "generated_questions": {
        const args = input({ kind, difficulty, output: z.unknown(), senseIds: z.array(z.string()).optional(), mode: z.enum(["atomic", "partial"]).default("partial") });
        const { questions, report } = assembleGenerated(await lib.setContent(uid, setId), args);
        const saved = questions.length ? await lib.putQuestions(uid, setId, questions, args.mode) : { saved: [], failed: [], warnings: [] };
        return { ...compactReport(report), savedIds: saved.saved, ...(saved.failed.length ? { storeErrors: saved.failed } : {}) };
      }
      case "put_questions": {
        const { questions, mode } = input({ questions: z.array(z.unknown()).min(1).max(100), mode: z.enum(["atomic", "partial"]).default("partial") });
        return lib.putQuestions(uid, setId, questions, mode);
      }
      case "rename_set": {
        const { name } = input({ name: z.string() });
        const set = await lib.requireSet(uid, setId);
        return { set: await lib.putSet(uid, setId, { ...set, name }) };
      }
      case "move_set": {
        this.noScope();
        const { folderId } = input({ folderId: z.string().nullable() });
        const set = await lib.requireSet(uid, setId);
        return { set: await lib.putSet(uid, setId, { ...set, folderId }) };
      }
      default:
        throw httpError(400, "unsupported_action", `Unknown write action ${action.type}`);
    }
  }

  async remove(setIdValue: string | undefined, action: Record<string, unknown> & { type: string }) {
    const input = <T extends z.ZodRawShape>(shape: T) => z.strictObject({ type: z.string(), ...shape }).parse(action);
    if (action.type === "delete_folder") {
      this.noScope();
      const { folderId } = input({ folderId: z.string() });
      await this.lib.deleteFolder(this.uid, folderId);
      return { deleted: folderId };
    }
    const setId = this.setId(setIdValue);
    switch (action.type) {
      case "delete_words": return this.lib.deleteWords(this.uid, setId, input({ wordIds: z.array(z.string()).min(1).max(500) }).wordIds);
      case "delete_questions": return this.lib.deleteQuestions(this.uid, setId, input({ questionIds: z.array(z.string()).min(1).max(500) }).questionIds);
      case "delete_set":
        await this.lib.requireSet(this.uid, setId);
        await this.lib.deleteSet(this.uid, setId);
        return { deleted: setId };
      default:
        throw httpError(400, "unsupported_action", `Unknown delete action ${action.type}`);
    }
  }

  async validate(setId: string, args: { kind: QuestionKind; difficulty: Difficulty; output: unknown; senseIds?: string[] }) {
    return compactReport(assembleGenerated(await this.lib.setContent(this.uid, this.setId(setId)), { ...args, mode: "partial" }).report);
  }
}

/** The generation report without the bulk an Agent does not act on. */
function compactReport(report: ReturnType<typeof assembleGenerated>["report"]) {
  return {
    status: report.status, validCount: report.validCount, failedCount: report.failedCount,
    errors: report.errors.slice(0, 10), warnings: report.warnings.slice(0, 3),
    ...(report.errors.length > 10 ? { moreErrors: report.errors.length - 10 } : {}),
    unusedSenseIds: report.unusedSenseIds,
  };
}

/** Ready-made requests a client lists for the user to pick, so nobody has to know what to type. */
const PROMPTS = [
  { name: "make_questions", title: "幫我出題", description: "看現有題目和練習狀況，用選項問想練什麼再出題", text: (set: string) => `幫我的單字集${set}出題。先看現有的題目和練習狀況，再用選項問我想練哪種題型、出幾題、多難，附上你的建議。` },
  { name: "mock_exam", title: "湊一份學測模擬考", description: "照正式考卷的題數補齊缺的題型", text: (set: string) => `用我的單字集${set}湊一份學測模擬考，缺哪些題型就補哪些，題數照正式考卷。` },
  { name: "review_mistakes", title: "針對錯題出題", description: "看最近答錯的，換題型再練一次", text: (set: string) => `看我${set}最近答錯哪些，說明我卡在哪裡，再挑最常錯的字換一種題型各出一題。` },
  { name: "correct_writing", title: "批改翻譯和作文", description: "照學測評分標準改最近寫的中譯英和作文", text: (set: string) => `改我${set}最近寫的中譯英和作文，照學測評分標準給分，指出每個錯誤和改法，並把分數和評語存回去。` },
];

export async function handleAgentMcp(request: Request, tools: AgentTools): Promise<Response> {
  const server = new McpServer({ name: "Lexiro", version: "3.0.0" }, { instructions: AGENT_INSTRUCTIONS });
  const register = (name: string, description: string, inputSchema: z.ZodRawShape, run: (args: any) => Promise<unknown>, hints: { readOnly?: boolean; destructive?: boolean } = {}) =>
    server.registerTool(name, {
      description, inputSchema,
      annotations: { readOnlyHint: !!hints.readOnly, destructiveHint: !!hints.destructive, openWorldHint: false, idempotentHint: !!hints.readOnly },
    }, async (args) => {
      try {
        const result = await run(args);
        const text = JSON.stringify(result);
        const rejected = !!result && typeof result === "object" && (result as { status?: string }).status === "rejected";
        return {
          ...(rejected ? { isError: true } : {}),
          content: [{ type: "text" as const, text: text.length > 128_000 ? JSON.stringify({ error: { code: "response_too_large", message: "Narrow the request: use a smaller limit or summary view." } }) : text }],
        };
      } catch (reason) {
        const code = reason instanceof HttpError ? reason.code : reason instanceof z.ZodError ? "invalid_input" : "invalid_content";
        return { isError: true, content: [{ type: "text" as const, text: JSON.stringify({ error: { code, message: issueText(reason, "Operation failed") } }) }] };
      }
    });
  const action = z.object({ type: z.string() }).passthrough();
  register("read", READ, { requests: z.array(readRequest).min(1).max(10) }, (args) => tools.read(args.requests), { readOnly: true });
  register("create_set", "Create an empty vocabulary set; returns set.id. Add content with write.", { name: z.string(), folderId: z.string().optional() }, (args) => tools.createSet(args.name, args.folderId));
  register("write", WRITE, { setId: z.string().optional().describe("Required except for folder actions, score_written and save_preferences"), action }, (args) => tools.write(args.setId, args.action));
  register("validate", VALIDATE, { setId: z.string(), kind, difficulty: difficulty.default(2), senseIds: z.array(z.string()).optional(), output: z.record(z.string(), z.unknown()) }, (args) => tools.validate(args.setId, args), { readOnly: true });
  register("delete", DELETE, { setId: z.string().optional(), action }, (args) => tools.remove(args.setId, args.action), { destructive: true });
  for (const { name, title, description, text } of PROMPTS)
    server.registerPrompt(name, { title, description, argsSchema: { set: z.string().optional().describe("單字集名稱") } }, ({ set }) => ({
      messages: [{ role: "user", content: { type: "text", text: text(set ? `「${set}」` : "") } }],
    }));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: 1_000_000 });
  await server.connect(transport);
  const response = await transport.handleRequest(request);
  await server.close();
  return response;
}
