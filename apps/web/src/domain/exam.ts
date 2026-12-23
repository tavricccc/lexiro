import { answerPoints, EXAM_PAPER, emptyLearning, type SetContent, type StoredKind } from "@lexiro/contract";
import { isCustomStep, isRight, isWritten, type Choice, type CustomStep } from "./custom";
import { buildRound, type PracticeItem, type Step } from "./practice";

/** Scoring and dealing the 學測 way: official points, and as much of the official paper as the sets can fill. */

export const stepPoints = (item: PracticeItem, step: Step | CustomStep) => answerPoints(item.kind, isCustomStep(step) ? step.mode : undefined);

/**
 * The share of its points an answer earns. A 多選 with k of its n options
 * judged wrongly earns (n − 2k) / n, never below zero, and nothing when left
 * open; a written answer earns the score it was given.
 */
export function stepScore(step: Step | CustomStep, choice: Choice | null | undefined): number {
  if (choice === null || choice === undefined) return 0;
  if (isWritten(choice)) return choice.score ?? 0;
  if (isCustomStep(step) && step.mode === "multiple" && Array.isArray(choice)) {
    if (!choice.length) return 0;
    const n = step.options.length;
    const wrong = step.options.filter((_, index) => step.answers.includes(index) !== choice.includes(index)).length;
    return Math.max(0, (n - 2 * wrong) / n);
  }
  return isRight(step, choice) ? 1 : 0;
}

export interface ExamScore {
  points: number;
  earned: number;
  /** Written answers nobody scored yet; their points are not in `earned`. */
  waiting: number;
}

export function examScore({ items, choices }: { items: PracticeItem[]; choices: (Choice | null)[][] }): ExamScore {
  const score: ExamScore = { points: 0, earned: 0, waiting: 0 };
  items.forEach((item, card) => (item.steps as (Step | CustomStep)[]).forEach((step, at) => {
    const choice = choices[card]?.[at];
    const points = stepPoints(item, step);
    score.points += points;
    score.earned += points * stepScore(step, choice);
    if (isWritten(choice) && choice.score === null) score.waiting += 1;
  }));
  score.earned = Math.round(score.earned * 10) / 10;
  return score;
}

export interface ExamPart { kind: StoredKind; count: number; have: number }

/** Each part of the paper with how many questions it takes and how many the sets have for it. */
export function examParts(contents: SetContent[]): ExamPart[] {
  return EXAM_PAPER.map(({ kind, count }) => ({
    kind, count, have: Math.min(count, contents.reduce((sum, content) => sum + content.questions.filter((question) => question.kind === kind).length, 0)),
  }));
}

/** A paper in the official order, with as many questions of each part as the sets have. */
export function buildExam(contents: SetContent[], random: () => number = Math.random): PracticeItem[] {
  return EXAM_PAPER.flatMap(({ kind, count }) => buildRound({ contents, tasks: [kind], amount: count, focus: "all", learning: emptyLearning(), random }));
}

/** The official paper gives 100 minutes for 100 points; a shorter one gets a minute for each of its points. */
export const examMinutes = (items: PracticeItem[]) => Math.max(5, examScore({ items, choices: [] }).points);

/** `m:ss`, or `h:mm:ss` from an hour. */
export function clock(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  const two = (value: number) => String(value).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}
