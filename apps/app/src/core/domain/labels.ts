// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
import type { PracticeTask, RelationKind, StoredKind } from "@/core/contract";

export const RELATION_LABELS: Record<RelationKind, string> = {
  phrase: "片語",
  derivative: "衍生字",
  synonym: "同義字",
  antonym: "反義字",
};

export const RELATION_BADGES: Record<RelationKind, string> = {
  phrase: "片",
  derivative: "衍",
  synonym: "似",
  antonym: "反",
};

export const KIND_LABELS: Record<StoredKind, string> = {
  vocabulary: "詞彙題",
  cloze: "綜合測驗",
  wordBank: "文意選填",
  discourse: "篇章結構",
  reading: "閱讀測驗",
  custom: "自由題型",
};

export const TASK_LABELS: Record<PracticeTask, string> = {
  meaning: "看單字選意思",
  reverse: "看意思選單字",
  ...KIND_LABELS,
};

export const TASK_HINTS: Record<PracticeTask, string> = {
  meaning: "從四個中文意思選出正確的一個",
  reverse: "從四個英文單字選出符合意思的一個",
  vocabulary: "一句一格，四選一",
  cloze: "一篇短文數格，每格四選一",
  wordBank: "一篇短文十格，共用十個選項",
  discourse: "一篇短文四格，五個句子選四",
  reading: "讀一篇文章，回答理解題",
  custom: "AI 自訂的玩法：選擇、輸入、排序、配對",
};

export const FAMILIARITY_LABELS = ["新單字", "見過", "熟悉", "精熟"] as const;
