// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
/**
 * What a practice card asks, how it is answered, and when an answer is right.
 * Shared, so the Worker reads a kept round by the same rules the clients
 * graded it with.
 */

/** One choice to make: a prompt, its options and the right one. */
export interface Step {
  /** What to ask, already filled for display. */
  prompt: string;
  options: string[];
  answer: number;
  senseId: string;
  wordId: string;
  /** For a passage: the blank this step fills (1-based), or none for reading. */
  blank?: number;
  explanation?: string;
  whyWrong?: Record<string, string>;
  /** Shown under the question: what the sentence says, in Chinese. */
  hint?: string;
  /** Per option, shown once answered: the word a meaning belongs to, or a word's meaning. */
  glosses?: (string | undefined)[];
  /** Per option, the part of speech of the word behind it, when known. */
  poses?: (string | undefined)[];
}

interface Base {
  prompt: string;
  senseId: string;
  wordId: string;
  explanation?: string;
}

/** One composed item ready to answer: orders and right columns already shuffled. */
export type CustomStep = Base & (
  | { mode: "single"; options: string[]; answer: number; whyWrong?: Record<string, string> }
  | { mode: "multiple"; options: string[]; answers: number[]; whyWrong?: Record<string, string> }
  | { mode: "input"; accepted: string[] }
  /** `pieces` as shown; `order` is the right sequence of their indices. */
  | { mode: "order"; pieces: string[]; order: number[] }
  /** `right` as shown; `match[i]` is the index in `right` that pairs with `left[i]`. `senses[i]` is what pair i practises, when each pair has its own word. */
  | { mode: "match"; left: string[]; right: string[]; match: number[]; senses?: { senseId: string; wordId: string }[] }
  /** `answer` is the segment that is wrong. */
  | { mode: "spot"; segments: string[]; answer: number; fix?: string }
  /** `entries` as shown; `sort[i]` is the group entry i belongs to. */
  | { mode: "sort"; groups: string[]; entries: string[]; sort: number[] }
  | { mode: "write"; reference: string[]; rubric?: string[]; minWords?: number }
);

/** A free answer, with the score (0 to 1) the learner or their Agent gave it, and what the Agent said about it. */
export interface Written { text: string; score: number | null; feedback?: string }

/**
 * What a learner answered: an option or segment index, a set of indices
 * (multiple), typed text (input), a sequence of indices (order: pieces in the
 * chosen order; match and sort: for each left or entry, what was picked, -1
 * while open), or a written answer. `null` is a skip.
 */
export type Choice = number | number[] | string | Written;

export const isCustomStep = (step: Step | CustomStep): step is CustomStep => "mode" in step;
export const isWritten = (choice: Choice | null | undefined): choice is Written => typeof choice === "object" && choice !== null && !Array.isArray(choice);

/** Typed answers compare without case, extra spaces, curly quotes or a final full stop. */
export const normalizeTyped = (value: string) =>
  value.normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().replace(/[.!?。]$/, "").toLocaleLowerCase();

/** The score from which a written answer counts as right: an essay in the top two bands, a translation without a slip. */
const WRITTEN_PASS = 0.75;

const sameSequence = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((value, index) => value === b[index]);

/** Whether an answer still being given has everything it needs to be checked. */
export function isComplete(step: Step | CustomStep, choice: Choice | null | undefined): boolean {
  if (choice === null || choice === undefined) return false;
  if (typeof choice === "string") return !!choice.trim();
  if (isWritten(choice)) return !!choice.text.trim();
  if (!Array.isArray(choice)) return true;
  if (!isCustomStep(step)) return false;
  switch (step.mode) {
    case "order": return choice.length === step.pieces.length;
    case "match": return choice.length === step.left.length && !choice.includes(-1);
    case "sort": return choice.length === step.entries.length && !choice.includes(-1);
    default: return choice.length > 0;
  }
}

export function isRight(step: Step | CustomStep, choice: Choice | null | undefined): boolean {
  if (choice === null || choice === undefined) return false;
  if (!isCustomStep(step) || step.mode === "single" || step.mode === "spot") return choice === step.answer;
  switch (step.mode) {
    case "multiple":
      return Array.isArray(choice) && sameSequence([...choice].sort((a, b) => a - b), [...step.answers].sort((a, b) => a - b));
    case "input":
      return typeof choice === "string" && step.accepted.some((answer) => normalizeTyped(answer) === normalizeTyped(choice));
    case "order":
      return Array.isArray(choice) && sameSequence(choice, step.order);
    case "match":
      return Array.isArray(choice) && sameSequence(choice, step.match);
    case "sort":
      return Array.isArray(choice) && sameSequence(choice, step.sort);
    case "write":
      return isWritten(choice) && (choice.score ?? 0) >= WRITTEN_PASS;
  }
}

/** The right answer in words, for feedback and the list of missed cards. */
export function rightAnswerText(step: Step | CustomStep): string {
  if (!isCustomStep(step) || step.mode === "single") return step.options[step.answer];
  switch (step.mode) {
    case "multiple": return step.answers.map((index) => step.options[index]).join("、");
    case "input": return step.accepted[0];
    case "order": return step.order.map((index) => step.pieces[index]).join(" ");
    case "match": return step.left.map((left, index) => `${left} → ${step.right[step.match[index]]}`).join("、");
    case "spot": return step.fix ? `${step.segments[step.answer]} → ${step.fix}` : step.segments[step.answer];
    case "sort": return step.groups.map((group, index) => `${group}：${step.entries.filter((_, at) => step.sort[at] === index).join("、")}`).join("；");
    case "write": return step.reference[0];
  }
}

/** What the learner answered on a step, as text. */
export function answeredText(step: Step | CustomStep, choice: Choice | null | undefined): string {
  if (choice === null || choice === undefined) return "沒作答";
  if (typeof choice === "string") return choice.trim() || "沒作答";
  if (isWritten(choice)) return choice.text.trim() || "沒作答";
  if (!Array.isArray(choice)) return (isCustomStep(step) && step.mode === "spot" ? step.segments : (step as { options: string[] }).options)[choice] ?? "沒作答";
  if (!isCustomStep(step)) return "沒作答";
  switch (step.mode) {
    case "order": return choice.map((index) => step.pieces[index]).join(" ");
    case "match": return step.left.map((left, index) => `${left} → ${step.right[choice[index]] ?? "—"}`).join("、");
    case "sort": return step.groups.map((group, index) => `${group}：${step.entries.filter((_, at) => choice[at] === index).join("、") || "—"}`).join("；");
    case "multiple": return choice.map((index) => step.options[index]).join("、");
    default: return "沒作答";
  }
}
