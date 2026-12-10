import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { D1Database } from "@cloudflare/workers-types";
import { Library } from "../src/library/repository";
import { AGENT_INSTRUCTIONS, AgentTools, handleAgentMcp, type AgentIdentity } from "../src/agent/mcp";
import { libraryDb } from "./d1";

let runtime: Awaited<ReturnType<typeof libraryDb>>["runtime"];
let db: D1Database;
beforeAll(async () => ({ runtime, db } = await libraryDb()));
afterAll(() => runtime.dispose());

interface ToolResult { isError?: boolean; content: { type: string; text: string }[] }
interface ListedTool { name: string; description: string; inputSchema: { properties: Record<string, { properties?: Record<string, { enum?: string[] }> }> } }

/** One JSON-RPC call through the real MCP server, as a client sends it. */
async function rpc<T>(tools: AgentTools, method: string, params: object): Promise<T> {
  const response = await handleAgentMcp(new Request("https://agent.test/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }), tools);
  return ((await response.json()) as { result: T }).result;
}
/** A tool call's result: its JSON body, or its text when the SDK rejected the arguments. */
async function call(tools: AgentTools, name: string, args: object) {
  const result = await rpc<ToolResult>(tools, "tools/call", { name, arguments: args });
  const text = result.content[0].text;
  try { return { isError: !!result.isError, body: JSON.parse(text) }; } catch { return { isError: !!result.isError, body: text }; }
}

/** A fresh account with one set holding "bank" (two senses) and "river". */
async function seeded(scope: Partial<AgentIdentity> = {}) {
  const uid = randomUUID(), lib = new Library(db, { unlimited: true });
  const set = await lib.putSet(uid, undefined, { name: "Unit 1" });
  const { words } = await lib.putWords(uid, set.id, [
    { word: "bank", senses: [{ pos: "n.", meaning: "銀行" }, { pos: "n.", meaning: "河岸" }] },
    { word: "river", senses: [{ pos: "n.", meaning: "河" }] },
  ]);
  const byWord = (word: string) => words.find((w) => w.word === word)!;
  return { uid, lib, setId: set.id, byWord, tools: new AgentTools(lib, { uid, email: "", ...scope }) };
}

describe("tools/list", () => {
  it("offers the five tools", async () => {
    const { tools } = await seeded();
    const { tools: listed } = await rpc<{ tools: ListedTool[] }>(tools, "tools/list", {});
    expect(listed.map((tool) => tool.name)).toEqual(["read", "create_set", "write", "validate", "delete"]);
  });

  it("keeps the tool list and instructions under 9000 characters, since every session sends them to the model", async () => {
    const { tools } = await seeded();
    const listed = await rpc<{ tools: ListedTool[] }>(tools, "tools/list", {});
    expect(JSON.stringify(listed.tools).length + AGENT_INSTRUCTIONS.length).toBeLessThan(9000);
  });

  it("lists write's action types as an enum the model can see", async () => {
    const { tools } = await seeded();
    const { tools: listed } = await rpc<{ tools: ListedTool[] }>(tools, "tools/list", {});
    const write = listed.find((tool) => tool.name === "write")!;
    expect(write.inputSchema.properties.action.properties?.type.enum).toContain("put_words");
  });

  it("lists delete's action types as an enum the model can see", async () => {
    const { tools } = await seeded();
    const { tools: listed } = await rpc<{ tools: ListedTool[] }>(tools, "tools/list", {});
    const remove = listed.find((tool) => tool.name === "delete")!;
    expect(remove.inputSchema.properties.action.properties?.type.enum).toEqual(["delete_words", "delete_questions", "delete_set", "delete_folder"]);
  });
});

describe("write", () => {
  it("renames a set", async () => {
    const { tools, setId } = await seeded();
    await call(tools, "write", { setId, action: { type: "rename_set", name: "Unit 2" } });
    const { body } = await call(tools, "read", { requests: [{ resource: "set", setId }] });
    expect(body.results[0].name).toBe("Unit 2");
  });

  it("moves a set into a folder", async () => {
    const { tools, setId } = await seeded();
    const { body: created } = await call(tools, "write", { action: { type: "create_folder", name: "高一" } });
    await call(tools, "write", { setId, action: { type: "move_set", folderId: created.folder.id } });
    const { body } = await call(tools, "read", { requests: [{ resource: "set", setId }] });
    expect(body.results[0].folderId).toBe(created.folder.id);
  });

  it("rejects a delete action sent to write and names write's actions", async () => {
    const { tools, setId, byWord } = await seeded();
    const { isError, body } = await call(tools, "write", { setId, action: { type: "delete_words", wordIds: [byWord("bank").id] } });
    expect([isError, body.includes("put_words")]).toEqual([true, true]);
  });

  it("counts and lists the words it could not star", async () => {
    const { tools, setId, byWord } = await seeded();
    const { body } = await call(tools, "write", { setId, action: { type: "mark_words", wordIds: [byWord("bank").id, "word_missing"], starred: true } });
    expect(body).toEqual({ marked: 1, starred: true, notFound: ["word_missing"] });
  });

  it("fails a star when no word is in the set", async () => {
    const { tools, setId } = await seeded();
    const { isError, body } = await call(tools, "write", { setId, action: { type: "mark_words", wordIds: ["word_missing"], starred: true } });
    expect([isError, body.error.code]).toEqual([true, "word_not_found"]);
  });

  it("reports a malformed generated question as path and reason, not raw JSON", async () => {
    const { tools, setId } = await seeded();
    const { body } = await call(tools, "write", { setId, action: { type: "generated_questions", kind: "vocabulary", difficulty: 2, output: { questions: [{ prompt: "x" }] } } });
    expect(body.errors.every((error: { message: string }) => !error.message.trimStart().startsWith("["))).toBe(true);
  });
});

describe("delete", () => {
  it("reports the words it deleted and the ones it did not find", async () => {
    const { tools, setId, byWord } = await seeded();
    const { body } = await call(tools, "delete", { setId, action: { type: "delete_words", wordIds: [byWord("river").id, "word_missing"] } });
    expect([body.deleted, body.notFound]).toEqual([[byWord("river").id], ["word_missing"]]);
  });

  it("fails a word delete when no word is in the set", async () => {
    const { tools, setId } = await seeded();
    const { isError, body } = await call(tools, "delete", { setId, action: { type: "delete_words", wordIds: ["word_missing"] } });
    expect([isError, body.error.code]).toEqual([true, "word_not_found"]);
  });

  it("fails a question delete when no question is in the set", async () => {
    const { tools, setId } = await seeded();
    const { isError, body } = await call(tools, "delete", { setId, action: { type: "delete_questions", questionIds: ["question_missing"] } });
    expect([isError, body.error.code]).toEqual([true, "question_not_found"]);
  });

  it("fails a folder delete when the folder does not exist", async () => {
    const { tools } = await seeded();
    const { isError, body } = await call(tools, "delete", { action: { type: "delete_folder", folderId: "folder_missing" } });
    expect([isError, body.error.code]).toEqual([true, "folder_not_found"]);
  });
});

describe("validate", () => {
  it("checks against the granted set when setId is left out", async () => {
    const { tools, setId } = await seeded();
    const scoped = new AgentTools(tools.lib, { ...tools.identity, setId });
    const { body } = await call(scoped, "validate", { kind: "vocabulary", output: { questions: [{ prompt: "x" }] } });
    expect(body.status).toBe("rejected");
  });
});
