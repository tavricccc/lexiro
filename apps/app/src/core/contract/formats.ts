// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
/**
 * The five 學測 selection formats, written by an Agent as prose and cut into blanks by the Worker.
 *
 *  - vocabulary 詞彙題：一句一格 `_____`，四選一。
 *  - cloze      綜合測驗：一篇短文數格 `__1__`，每格自己四個選項。
 *  - wordBank   文意選填：一篇十格，共用十個選項，每個只能用一次。
 *  - discourse  篇章結構：一篇四格，五個整句選項擇四。
 *  - reading    閱讀測驗：一篇文章，三到五題理解題。
 */
export const QUESTION_KINDS = ["vocabulary", "cloze", "wordBank", "discourse", "reading"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];
export type PassageKind = Exclude<QuestionKind, "vocabulary">;

/**
 * Kinds built from items that each choose how they are answered:
 *
 *  - mixed       混合題：一篇文章，底下的小題用兩種以上的作答方式（填充、多選、簡答…）。
 *  - translation 中譯英：看中文寫英文句子，對照參考譯文自己評分。
 *  - writing     英文作文：依提示寫一篇短文，對照評分重點自己評分。
 *  - custom      自由題型：Agent 自訂玩法（label），不屬於學測題型。
 *
 * 除了 `write` 都能在本機判分；都不走出題規格與長度範圍，對戰不收。
 */
export const COMPOSED_KINDS = ["mixed", "translation", "writing", "custom"] as const;
export type ComposedKind = (typeof COMPOSED_KINDS)[number];
export const CUSTOM_KIND = "custom";
export const CUSTOM_MODES = ["single", "multiple", "input", "order", "match", "spot", "sort", "write"] as const;
export type CustomMode = (typeof CUSTOM_MODES)[number];
/** Every kind a stored question can have. */
export const STORED_KINDS = [...QUESTION_KINDS, ...COMPOSED_KINDS] as const;
export type StoredKind = (typeof STORED_KINDS)[number];
/** What each kind is called on the paper and in the apps. */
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
export const isComposedKind = (kind: string): kind is ComposedKind => (COMPOSED_KINDS as readonly string[]).includes(kind);
/** Narrows a question, or a card made from one, to the kinds built from items. */
export const isComposed = <Q extends { kind: string }>(question: Q): question is Extract<Q, { kind: ComposedKind }> => isComposedKind(question.kind);

/** The 學測 paper since 115: questions of each kind in paper order (a passage is one). It takes 100 minutes for 100 points. */
export const EXAM_PAPER = [
  { kind: "vocabulary", count: 10 },
  { kind: "cloze", count: 2 },
  { kind: "wordBank", count: 1 },
  { kind: "discourse", count: 1 },
  { kind: "reading", count: 3 },
  { kind: "mixed", count: 1 },
  { kind: "translation", count: 1 },
  { kind: "writing", count: 1 },
] as const satisfies readonly { kind: StoredKind; count: number }[];

/** Points one answer is worth on the 學測 paper. */
export function answerPoints(kind: string, mode?: CustomMode): number {
  switch (kind) {
    case "discourse": case "reading": return 2;
    case "mixed": return mode === "multiple" ? 4 : 2;
    case "translation": return 4;
    case "writing": return 20;
    default: return 1;
  }
}

export type Difficulty = 1 | 2 | 3;

export interface PassageSpec {
  /** Most blanks a passage may have; `reading` has none. */
  blanks: number;
  /** Options per blank, or the size of the shared bank. */
  options: number;
  sharedBank: boolean;
}

export const PASSAGE_SPECS: Record<PassageKind, PassageSpec> = {
  cloze: { blanks: 5, options: 4, sharedBank: false },
  wordBank: { blanks: 10, options: 10, sharedBank: true },
  discourse: { blanks: 4, options: 5, sharedBank: true },
  reading: { blanks: 0, options: 4, sharedBank: false },
};

export const READING_ITEMS = { min: 3, max: 5 } as const;
export const SENTENCE_BLANK = "_____";
export const BLANK_PATTERN = /__(\d+)__/g;

export const isPassageKind = (kind: QuestionKind): kind is PassageKind => kind !== "vocabulary";

/** Blank numbers in a passage, in the order they appear. */
export function blankNumbers(passage: string): number[] {
  return [...passage.matchAll(BLANK_PATTERN)].map((match) => Number(match[1]));
}

/** Contractions and hyphenated forms count once; blank markers do not count. */
export function countEnglishWords(text: string): number {
  return (text.replace(/__\d+__|_____/g, "").match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) ?? []).length;
}

/** Lexiro's editorial length ranges in English words, before blanks are cut. */
export const LENGTH_RANGES: Record<QuestionKind, Record<Difficulty, [number, number]>> = {
  vocabulary: { 1: [18, 32], 2: [24, 40], 3: [28, 48] },
  cloze: { 1: [180, 220], 2: [200, 260], 3: [230, 300] },
  wordBank: { 1: [200, 260], 2: [240, 320], 3: [280, 360] },
  discourse: { 1: [220, 280], 2: [260, 340], 3: [300, 400] },
  reading: { 1: [180, 240], 2: [240, 320], 3: [300, 400] },
};
