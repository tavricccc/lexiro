import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { D1Database } from "@cloudflare/workers-types";
import { AgentTools, handleAgentMcp } from "../src/agent/mcp";
import { STORED_KINDS } from "../src/contract";
import { Library } from "../src/library/repository";
import { libraryDb, rejection } from "./d1";

let runtime: Awaited<ReturnType<typeof libraryDb>>["runtime"];
let db: D1Database;
beforeAll(async () => ({ runtime, db } = await libraryDb()));
afterAll(() => runtime.dispose());

/** An account with one set of two words, and its tools as an Agent gets them. */
async function account() {
  const uid = randomUUID(), lib = new Library(db, { unlimited: true });
  const set = await lib.putSet(uid, undefined, { name: "Unit 3" });
  const { words } = await lib.putWords(uid, set.id, ["rescue", "estimate"].map((word) => ({ word, senses: [{ pos: "v.", meaning: `${word} 的意思` }] })));
  const tools = (setId?: string) => new AgentTools(lib, { uid, email: "", ...(setId ? { setId } : {}) });
  return { uid, lib, set, words, tools };
}
type Account = Awaited<ReturnType<typeof account>>;
const read = async <T>(tools: AgentTools, request: Parameters<AgentTools["read"]>[0][number]) => (await tools.read([request])).results[0] as T;

const translation = { mode: "write", prompt: "他救了那隻狗。", reference: ["He rescued the dog."], rubric: ["過去式"] };
/** A finished round: a vocabulary miss, a passage with blank 2 wrong, and a translation nobody scored. */
async function finishRound({ uid, lib, set, words }: Account) {
  const [rescue, estimate] = words.map((word) => ({ senseId: word.senses[0].id, wordId: word.id }));
  const id = randomUUID();
  await lib.putRound(uid, {
    id, setIds: [set.id], tasks: ["vocabulary", "cloze", "translation"], startedAt: "2026-12-20T10:00:00.000Z", endedAt: "2026-12-20T10:20:00.000Z",
    total: 4, correct: 1, marked: [],
    items: [
      { kind: "vocabulary", questionId: "q1", steps: [{ prompt: "They _____ him.", options: ["rescue", "borrow"], answer: 0, ...rescue }] },
      { kind: "cloze", questionId: "q2", passage: "First __1__ here. Then we __2__ the cost.", steps: [
        { prompt: "", blank: 1, options: ["go", "went"], answer: 1, ...rescue },
        { prompt: "", blank: 2, options: ["estimate", "borrow"], answer: 0, ...estimate },
      ] },
      { kind: "translation", questionId: "q3", steps: [{ ...translation, ...rescue }] },
    ],
    choices: [[1], [1, null], [{ text: "He rescue the dog.", score: null }]],
  });
  return id;
}
const written = (roundId: string, extra: Record<string, unknown> = {}) => ({ type: "score_written", roundId, card: 2, step: 0, points: 3, ...extra });

describe("read menu", () => {
  it("offers every stored question type with how many the set has", async () => {
    const { uid, lib, set, words, tools } = await account();
    await lib.putQuestions(uid, set.id, [{ kind: "translation", difficulty: 2, items: [{ ...translation, senseId: words[0].senses[0].id }] }]);
    const menu = await read<{ exam: { kind: string; inSet: number }[]; custom: { kind: string; inSet: number } }>(tools(), { resource: "menu", setId: set.id });
    expect(Object.fromEntries([...menu.exam, menu.custom].map((entry) => [entry.kind, entry.inSet]))).toEqual(Object.fromEntries(STORED_KINDS.map((kind) => [kind, kind === "translation" ? 1 : 0])));
  });

  it("carries the preference an Agent saved earlier", async () => {
    const { tools } = await account();
    await tools().write(undefined, { type: "save_preferences", note: "每次 10 題，不要作文" });
    expect((await read<{ userPreference: string }>(tools(), { resource: "menu" })).userPreference).toBe("每次 10 題，不要作文");
  });
});

describe("read progress", () => {
  it("lists the least familiar sense first", async () => {
    const { uid, lib, set, words, tools } = await account();
    await lib.recordAnswers(uid, { batchId: randomUUID(), answers: [{ senseId: words[0].senses[0].id, wordId: words[0].id, task: "meaning", correct: true, day: "2026-12-20" }] });
    const { items } = await read<{ items: { word: string }[] }>(tools(), { resource: "progress", setId: set.id });
    expect(items.map((item) => item.word)).toEqual([words[1].word, words[0].word]);
  });
});

describe("read mistakes", () => {
  it("returns wrong, skipped and unscored answers but not the right one", async () => {
    const user = await account();
    await finishRound(user);
    const { items } = await read<{ items: { answered: string; right?: string }[] }>(user.tools(), { resource: "mistakes" });
    expect(items.map((item) => [item.answered, item.right])).toEqual([["borrow", "rescue"], ["沒作答", "estimate"], ["He rescue the dog.", undefined]]);
  });

  it("shows the text around a missed blank", async () => {
    const user = await account();
    await finishRound(user);
    const { items } = await read<{ items: { question: string }[] }>(user.tools(), { resource: "mistakes", kind: "cloze" });
    expect(items.map((item) => item.question)).toEqual(["First __1__ here. Then we __2__ the cost."]);
  });

  it("keeps to the granted set's words", async () => {
    const user = await account();
    await finishRound(user);
    const other = await user.lib.putSet(user.uid, undefined, { name: "Other" });
    expect((await read<{ total: number }>(user.tools(other.id), { resource: "mistakes" })).total).toBe(0);
  });
});

describe("score_written", () => {
  it("keeps the score and the feedback on the round", async () => {
    const user = await account(), id = await finishRound(user);
    await user.tools().write(undefined, written(id, { feedback: "rescue 要用過去式" }));
    expect((await user.lib.round(user.uid, id)).choices[2]).toEqual([{ text: "He rescue the dog.", score: 0.75, feedback: "rescue 要用過去式" }]);
  });

  it("counts a passing answer as right in the round", async () => {
    const user = await account(), id = await finishRound(user);
    await user.tools().write(undefined, written(id));
    expect((await user.lib.round(user.uid, id)).correct).toBe(2);
  });

  it("counts towards progress once, however often it is scored", async () => {
    const user = await account(), id = await finishRound(user);
    await user.tools().write(undefined, written(id));
    await user.tools().write(undefined, written(id, { points: 1 }));
    expect((await user.lib.learning(user.uid)).tasks.translation).toEqual({ answered: 1, correct: 1 });
  });

  it("refuses more points than the answer is worth", async () => {
    const user = await account(), id = await finishRound(user);
    expect((await rejection(user.tools().write(undefined, written(id, { points: 5 })))).code).toBe("points_out_of_range");
  });

  it("refuses an answer that was not written", async () => {
    const user = await account(), id = await finishRound(user);
    expect((await rejection(user.tools().write(undefined, written(id, { card: 0, points: 1 })))).code).toBe("written_answer_not_found");
  });

  it("refuses a word outside the granted set", async () => {
    const user = await account(), id = await finishRound(user);
    const other = await user.lib.putSet(user.uid, undefined, { name: "Other" });
    expect((await rejection(user.tools(other.id).write(undefined, written(id)))).code).toBe("set_outside_scope");
  });
});

describe("read prompt", () => {
  it("explains only written answers for a translation", async () => {
    const { tools } = await account();
    const { rules } = await read<{ rules: string }>(tools(), { resource: "prompt", kind: "translation" });
    expect([rules.includes("- write:"), rules.includes("- match:")]).toEqual([true, false]);
  });
});

describe("preferences", () => {
  it("keeps what a client did not send", async () => {
    const { uid, lib, tools } = await account();
    await tools().write(undefined, { type: "save_preferences", note: "多一點改錯題" });
    await lib.putPrefs(uid, { practiceSize: 30, showMeanings: true, theme: "dark" });
    const { prefs } = await lib.prefs(uid);
    expect([prefs.agentNote, prefs.practiceSize]).toEqual(["多一點改錯題", 30]);
  });
});

describe("MCP", () => {
  const call = async (method: string, params: Record<string, unknown> = {}) => {
    const { tools } = await account();
    const response = await handleAgentMcp(new Request("https://agent.test/mcp", {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }), tools());
    return ((await response.json()) as { result: Record<string, unknown> }).result;
  };

  it("keeps the tool descriptions short enough to send on every connection", async () => {
    const { tools } = await call("tools/list") as { tools: { description: string }[] };
    expect(tools.reduce((sum, tool) => sum + tool.description.length, 0)).toBeLessThan(9000);
  });

  it("offers ready-made requests that name the set the user gave", async () => {
    const { messages } = await call("prompts/get", { name: "mock_exam", arguments: { set: "Unit 3" } }) as { messages: { content: { text: string } }[] };
    expect(messages[0].content.text).toContain("「Unit 3」");
  });
});
