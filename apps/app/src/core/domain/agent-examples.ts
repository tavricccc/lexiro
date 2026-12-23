// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
import type { CustomStep } from "./custom";
import { stepPoints, type ExamPart } from "./exam";
import { TASK_LABELS } from "./labels";
import type { PracticeItem } from "./practice";

/**
 * What to say to an AI assistant once it is connected, shown on the Agent
 * connections page so a first-time user knows where to start. Each one is
 * something the MCP tools can do today.
 */
export interface AgentExample {
  /** A few words on what the request gets done. */
  title: string;
  /** The words to paste into the assistant. */
  prompt: string;
}

export const AGENT_EXAMPLES: readonly AgentExample[] = [
  { title: "從講義建單字集", prompt: "把這張講義上的單字建成一組「Unit 3」，每個字附詞性、中文意思和一個例句。" },
  { title: "不知道要出什麼", prompt: "幫「Unit 3」出題。先看我現有的題目和練習狀況，再用選項問我想練哪種題型、出幾題、多難。" },
  { title: "湊一份模擬考", prompt: "用「Unit 3」湊一份學測模擬考，缺哪些題型就補哪些，題數照正式考卷。" },
  { title: "針對弱點出題", prompt: "看我最近答錯哪些，挑最常錯的字各出一題新的，題型不要跟上次一樣。" },
  { title: "改翻譯和作文", prompt: "看我最近寫的中譯英和作文，照學測評分標準改，告訴我扣分的地方。" },
  { title: "自己設計題型", prompt: "幫「Unit 3」設計一種改錯題：一句話裡有一個地方用錯，讓我點出來。" },
];

/** What to paste into any assistant, connected or not, to have a written answer corrected. */
export function gradingPrompt(item: PracticeItem, step: Extract<CustomStep, { mode: "write" }>, text: string): string {
  const points = stepPoints(item, step);
  return [
    `請照台灣學測英文的評分標準批改這題${TASK_LABELS[item.kind]}${points > 1 ? `（滿分 ${points} 分）` : ""}，用繁體中文說明：給幾分、每個錯誤怎麼改、可以怎麼寫得更好。`,
    `題目：\n${step.prompt}`,
    `我的答案：\n${text}`,
    `參考答案：\n${step.reference.join("\n\n")}`,
    ...(step.rubric?.length ? [`評分重點：\n${step.rubric.map((point) => `- ${point}`).join("\n")}`] : []),
  ].join("\n\n");
}

/** Asks an assistant for the parts of a mock exam the sets do not have yet. */
export function missingPartsPrompt(sets: string[], missing: ExamPart[]): string {
  const wanted = missing.map(({ kind, count, have }) => `${TASK_LABELS[kind]} ${count - have} ${kind === "vocabulary" ? "題" : "大題"}`).join("、");
  return `我要用 Lexiro 的單字集${sets.length === 1 ? `「${sets[0]}」` : "（先問我用哪一組）"}湊一份學測模擬考，請補上缺的題型：${wanted}。難度照學測，出完告訴我每種各存了幾題。`;
}
