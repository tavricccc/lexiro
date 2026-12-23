import { z } from "zod";
import { COMPOSED_KINDS } from "./formats";
import { normalizePos, type Example } from "./words";

const id = z.string().trim().min(1).max(80);
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z.string().trim().max(max).optional().transform((value) => value || undefined);

export const SET_HUES = ["rose", "amber", "mint", "sky", "violet"] as const;
export const SET_ICONS = ["books", "graduation-cap", "briefcase", "bookmark-simple", "airplane-tilt", "newspaper"] as const;
export type SetHue = (typeof SET_HUES)[number];
export type SetIcon = (typeof SET_ICONS)[number];

export const folderInput = z.strictObject({
  name: text(80),
  parentId: id.nullable().default(null),
  order: z.number().finite().default(0),
});
export type FolderInput = z.input<typeof folderInput>;
export interface Folder extends z.output<typeof folderInput> {
  id: string;
  updatedAt: string;
}

export const setInput = z.strictObject({
  name: text(200),
  folderId: id.nullable().default(null),
  hue: z.enum(SET_HUES).default("mint"),
  icon: z.enum(SET_ICONS).default("books"),
  /** Hand-placed position among the folder's sets; null sorts by name. */
  order: z.number().finite().nullable().default(null),
});
export type SetInput = z.input<typeof setInput>;
export interface WordSet extends z.output<typeof setInput> {
  id: string;
  createdAt: string;
  updatedAt: string;
}
export interface SetSummary extends WordSet {
  wordCount: number;
  questionCount: number;
}

export const exampleInput = z.union([
  text(500).transform((en): Example => ({ en })),
  z.strictObject({
    en: text(500),
    zh: optionalText(500),
  }).transform(({ en, zh }): Example => (zh ? { en, zh } : { en })),
]);
export type ExampleInput = z.input<typeof exampleInput>;

export const RELATION_KINDS = ["phrase", "derivative", "synonym", "antonym"] as const;
export type RelationKind = (typeof RELATION_KINDS)[number];

export const relationInput = z.strictObject({
  id: id.optional(),
  kind: z.enum(RELATION_KINDS),
  word: text(200),
  pos: z.string().trim().optional().transform((value, context) => {
    if (!value) return undefined;
    const pos = normalizePos(value);
    if (!pos) context.addIssue({ code: "custom", message: `Unknown part of speech "${value}"` });
    return pos;
  }),
  /** The Chinese meaning: short, shown as an answer option when practised. */
  meaning: text(200),
  /** Optional short note, e.g. "= have pity on sb". */
  note: optionalText(500),
  examples: z.array(exampleInput).max(10).default([]),
});
export type RelationInput = z.input<typeof relationInput>;
export interface Relation {
  id: string;
  kind: RelationKind;
  word: string;
  pos?: string;
  meaning: string;
  note?: string;
  examples: Example[];
}

export const senseInput = z.strictObject({
  id: id.optional(),
  pos: z.string().transform((value, context) => {
    const pos = normalizePos(value);
    if (!pos) context.addIssue({ code: "custom", message: `Unknown part of speech "${value}"` });
    return pos;
  }),
  /** The Chinese meaning: short, it is shown as an answer option. */
  meaning: text(200),
  examples: z.array(exampleInput).max(20).default([]),
  /** Usage notes, one point per line. */
  description: optionalText(2000),
  /** Added later as an extra meaning, not from the word's original source. */
  supplementary: z.boolean().default(false),
});
export type SenseInput = z.input<typeof senseInput>;
export type Sense = Omit<z.output<typeof senseInput>, "id"> & { id: string };

export const wordInput = z.strictObject({
  id: id.optional(),
  word: text(200),
  starred: z.boolean().default(false),
  senses: z.array(senseInput).min(1).max(20),
  relations: z.array(relationInput).max(40).default([]),
});
export type WordInput = z.input<typeof wordInput>;
export interface Word {
  id: string;
  setId: string;
  word: string;
  starred: boolean;
  senses: Sense[];
  relations: Relation[];
  updatedAt: string;
}

const whyWrong = z.record(z.string().max(500), text(1000)).optional();

const item = z.strictObject({
  id: id.optional(),
  /** The 1-based blank this item fills; absent for reading items. */
  blank: z.number().int().positive().max(20).optional(),
  /** The question asked; reading items only. */
  prompt: optionalText(1000),
  /** This item's own options; absent when the passage has a shared bank. */
  options: z.array(text(500)).min(2).max(10).optional(),
  answer: z.number().int().nonnegative(),
  senseId: id,
  explanation: optionalText(4000),
  whyWrong,
});

const difficulty = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const customBase = {
  id: id.optional(),
  prompt: text(1000),
  senseId: id,
  explanation: optionalText(4000),
};
/** One item of a composed question; `mode` says how it is answered and graded. */
export const customItem = z.discriminatedUnion("mode", [
  z.strictObject({ ...customBase, mode: z.literal("single"), options: z.array(text(500)).min(2).max(6), answer: z.number().int().nonnegative(), whyWrong }),
  /** Right only when exactly the `answers` are picked. */
  z.strictObject({ ...customBase, mode: z.literal("multiple"), options: z.array(text(500)).min(2).max(8), answers: z.array(z.number().int().nonnegative()).min(1).max(8), whyWrong }),
  /** Typed; right when it equals one of `accepted`, ignoring case and spacing. */
  z.strictObject({ ...customBase, mode: z.literal("input"), accepted: z.array(text(200)).min(1).max(10) }),
  /** `pieces` in their right order; practice shuffles them. */
  z.strictObject({ ...customBase, mode: z.literal("order"), pieces: z.array(text(500)).min(2).max(10) }),
  /** Right pairs; practice shuffles the right column. */
  z.strictObject({ ...customBase, mode: z.literal("match"), pairs: z.array(z.tuple([text(300), text(300)])).min(2).max(8) }),
  /** A text cut into `segments`; right when the learner taps the wrong one. `fix` is how it should read. */
  z.strictObject({ ...customBase, mode: z.literal("spot"), segments: z.array(text(300)).min(2).max(10), answer: z.number().int().nonnegative(), fix: optionalText(300) }),
  /** Each entry goes into the group its number names. */
  z.strictObject({ ...customBase, mode: z.literal("sort"), groups: z.array(text(60)).min(2).max(4), entries: z.array(z.strictObject({ text: text(200), group: z.number().int().nonnegative() })).min(2).max(12) }),
  /** Free writing. The learner compares it with `reference` and `rubric` and scores it. */
  z.strictObject({ ...customBase, mode: z.literal("write"), reference: z.array(text(4000)).min(1).max(5), rubric: z.array(text(300)).max(8).optional(), minWords: z.number().int().min(1).max(400).optional() }),
]);

export const questionInput = z.discriminatedUnion("kind", [
  z.strictObject({
    id: id.optional(),
    kind: z.literal("vocabulary"),
    difficulty,
    prompt: text(1000),
    options: z.array(text(200)).length(4),
    answer: z.number().int().min(0).max(3),
    senseId: id,
    explanation: optionalText(4000),
    whyWrong,
  }),
  z.strictObject({
    id: id.optional(),
    kind: z.enum(["cloze", "wordBank", "discourse", "reading"]),
    difficulty,
    title: optionalText(300),
    passage: text(20000),
    /** The shared options of wordBank and discourse. */
    bank: z.array(text(500)).max(10).optional(),
    items: z.array(item).min(1).max(10),
    explanation: optionalText(4000),
  }),
  z.strictObject({
    id: id.optional(),
    kind: z.enum(COMPOSED_KINDS),
    difficulty,
    /** The Agent's own name for the format, shown on the question; `custom` needs one. */
    label: optionalText(40),
    title: optionalText(300),
    /** How to answer, shown above the items. */
    instructions: optionalText(300),
    passage: optionalText(20000),
    items: z.array(customItem).min(1).max(10),
    explanation: optionalText(4000),
  }),
]);
export type QuestionInput = z.input<typeof questionInput>;
type ParsedQuestion = z.output<typeof questionInput>;
type Stored<T> = T & { id: string; setId: string; createdAt: string; updatedAt: string };
export type VocabularyQuestion = Stored<Extract<ParsedQuestion, { kind: "vocabulary" }>>;
export type PassageItem = Omit<z.output<typeof item>, "id"> & { id: string };
export type PassageQuestion = Stored<Omit<Extract<ParsedQuestion, { kind: "cloze" | "wordBank" | "discourse" | "reading" }>, "items"> & { items: PassageItem[] }>;
export type CustomItem = z.output<typeof customItem> & { id: string };
export type ComposedQuestion = Stored<Omit<Exclude<ParsedQuestion, { kind: "vocabulary" | "cloze" | "wordBank" | "discourse" | "reading" }>, "items"> & { items: CustomItem[] }>;
export type Question = VocabularyQuestion | PassageQuestion | ComposedQuestion;

/** Every sense a question practises. */
export function questionSenseIds(question: Pick<Question, "kind"> & ({ senseId: string } | { items: { senseId: string }[] })): string[] {
  return "items" in question ? [...new Set(question.items.map((entry) => entry.senseId))] : [question.senseId];
}

export const prefsInput = z.strictObject({
  /** Questions per practice round. */
  practiceSize: z.number().int().min(5).max(100).default(20),
  /** Show the Chinese meaning under each word in a set's list. */
  showMeanings: z.boolean().default(true),
  theme: z.enum(["system", "light", "dark"]).default("system"),
  /** When a passage shows its answers: once it is filled, or blank by blank. */
  passageCheck: z.enum(["whole", "each"]).default("whole"),
  /** Go on by itself after a right answer. */
  autoNext: z.boolean().default(false),
  /** What the learner wants from question writing, in their own words; an Agent reads it before asking. */
  agentNote: z.string().trim().max(500).default(""),
});
export type Prefs = z.output<typeof prefsInput>;
export const defaultPrefs = (): Prefs => prefsInput.parse({});

/** GET /library: every folder and set, without their words. */
export interface LibraryIndex {
  revision: number;
  folders: Folder[];
  sets: SetSummary[];
}
/** GET /sets/:id: one set with its words (A to Z) and questions. */
export interface SetContent {
  set: SetSummary;
  words: Word[];
  questions: Question[];
}
export interface QuestionReport {
  saved: string[];
  failed: { index: number; errors: { code: string; field: string; message: string }[] }[];
  warnings: { index: number; warnings: { code: string; field: string; message: string }[] }[];
}
