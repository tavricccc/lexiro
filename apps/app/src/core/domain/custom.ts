// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
import { isWritten, type Choice, type CustomItem, type CustomStep } from "@/core/contract";
import { shuffle } from "./practice";

export { answeredText, isComplete, isCustomStep, isRight, isWritten, normalizeTyped, rightAnswerText } from "@/core/contract";
export type { Choice, CustomStep, Written } from "@/core/contract";

/** A written answer nobody gave a score yet: neither right nor wrong. */
export const isUnscored = (choice: Choice | null | undefined) => isWritten(choice) && choice.score === null;

/** Shuffles a list so that, with two or more entries, it never comes out in its original order. */
export function scramble<T>(values: readonly T[], random: () => number): number[] {
  const indices = values.map((_, index) => index);
  if (indices.length < 2) return indices;
  for (let attempt = 0; attempt < 8; attempt++) {
    const order = shuffle(indices, random);
    if (order.some((value, index) => value !== index)) return order;
  }
  return [...indices.slice(1), indices[0]];
}

/** A match step from right pairs, its right column shuffled. */
export function matchColumns(pairs: readonly (readonly [string, string])[], random: () => number) {
  const shown = scramble(pairs, random);
  return { mode: "match" as const, left: pairs.map(([left]) => left), right: shown.map((index) => pairs[index][1]), match: pairs.map((_, original) => shown.indexOf(original)) };
}

export function customStep(item: CustomItem, wordId: string, random: () => number): CustomStep {
  const base = { prompt: item.prompt, senseId: item.senseId, wordId, explanation: item.explanation };
  switch (item.mode) {
    case "single": return { ...base, mode: "single", options: item.options, answer: item.answer, whyWrong: item.whyWrong };
    case "multiple": return { ...base, mode: "multiple", options: item.options, answers: item.answers, whyWrong: item.whyWrong };
    case "input": return { ...base, mode: "input", accepted: item.accepted };
    case "order": {
      // shown[k] is the original index of the k-th piece shown; the right sequence lists shown positions in original order.
      const shown = scramble(item.pieces, random);
      return { ...base, mode: "order", pieces: shown.map((index) => item.pieces[index]), order: item.pieces.map((_, original) => shown.indexOf(original)) };
    }
    case "match": return { ...base, ...matchColumns(item.pairs, random) };
    case "spot": return { ...base, mode: "spot", segments: item.segments, answer: item.answer, fix: item.fix };
    case "sort": {
      const shown = shuffle(item.entries, random);
      return { ...base, mode: "sort", groups: item.groups, entries: shown.map((entry) => entry.text), sort: shown.map((entry) => entry.group) };
    }
    case "write": return { ...base, mode: "write", reference: item.reference, rubric: item.rubric, minWords: item.minWords };
  }
}
