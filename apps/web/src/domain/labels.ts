import type { PracticeTask, RelationKind, StoredKind } from "@lexiro/contract";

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
  mixed: "混合題",
  translation: "中譯英",
  writing: "英文作文",
  custom: "自由題型",
};

export const TASK_LABELS: Record<PracticeTask, string> = {
  meaning: "看單字選意思",
  reverse: "看意思選單字",
  listening: "聽音選意思",
  spelling: "拼字",
  context: "例句填空",
  match: "配對",
  ...KIND_LABELS,
};

export const TASK_HINTS: Record<PracticeTask, string> = {
  meaning: "從四個中文意思選出正確的一個",
  reverse: "從四個英文單字選出符合意思的一個",
  listening: "按下播放，選出聽到的字",
  spelling: "看意思，自己打出單字",
  context: "單字集裡的例句挖空，選字填回去",
  match: "一次五組，把單字和意思連起來",
  vocabulary: "一句一格，四選一",
  cloze: "一篇短文數格，每格四選一",
  wordBank: "一篇短文十格，共用十個選項",
  discourse: "一篇短文四格，五個句子選四",
  reading: "讀一篇文章，回答理解題",
  mixed: "一篇文章，填充、多選、簡答混著考",
  translation: "看中文寫句子，對照參考譯文評分",
  writing: "看提示寫一篇，對照評分重點評分",
  custom: "AI 自訂的玩法：排序、配對、分類、改錯…",
};

export const FAMILIARITY_LABELS = ["新單字", "見過", "熟悉", "精熟"] as const;
