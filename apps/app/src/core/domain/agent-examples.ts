// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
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
  { title: "出學測題型", prompt: "用「Unit 3」出 10 題詞彙題和 1 篇綜合測驗，難度中等。" },
  { title: "加強標星的字", prompt: "把「Unit 3」裡標星的字各再出兩題，題型你挑，出完告訴我出了幾題。" },
  { title: "自己設計題型", prompt: "幫「Unit 3」設計一種拼字題：看中文意思，打出英文單字。" },
];
