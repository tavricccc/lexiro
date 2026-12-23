// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
import { STORED_KINDS } from "./formats";
import type { LearningAnswer, RoundChoice, RoundInput } from "./learning-schema";

/** What a set's words can be practised with, without anyone writing questions. */
export const WORD_TASKS = ["meaning", "reverse", "listening", "spelling", "context", "match"] as const;
export type WordTask = (typeof WORD_TASKS)[number];
/** What a practice round can ask: the word tasks plus every stored question kind. */
export const PRACTICE_TASKS = [...WORD_TASKS, ...STORED_KINDS] as const;
export type PracticeTask = (typeof PRACTICE_TASKS)[number];

export const DAILY_GOALS = [10, 20, 30] as const;
export type DailyGoal = (typeof DAILY_GOALS)[number];
/** 0 new, 1 seen, 2 familiar, 3 mastered. */
export type Familiarity = 0 | 1 | 2 | 3;

export interface Tally {
  answered: number;
  correct: number;
}
export interface SenseProgress extends Tally {
  wordId: string;
  level: Familiarity;
  lastDay: string;
}
export interface Learning {
  goal: DailyGoal;
  days: Record<string, Tally>;
  senses: Record<string, SenseProgress>;
  tasks: Record<string, Tally>;
  /**
   * The account's progress revision this was read at. It rises with every
   * write outside the library (answers, rounds, goal, prefs), so a client can
   * tell from `/revision` alone whether another device practised since.
   */
  revision?: number;
}

export const emptyLearning = (): Learning => ({ goal: 20, days: {}, senses: {}, tasks: {} });

/** A right answer raises familiarity one step, a wrong one lowers it. */
export const nextLevel = (level: number, correct: boolean): Familiarity =>
  Math.max(0, Math.min(3, level + (correct ? 1 : -1))) as Familiarity;

const add = (tally: Tally | undefined, correct: boolean): Tally => ({
  answered: (tally?.answered ?? 0) + 1,
  correct: (tally?.correct ?? 0) + Number(correct),
});

/** Applies answers in order. The server and the offline queue use the same rule. */
export function applyAnswers(learning: Learning, answers: readonly LearningAnswer[]): Learning {
  if (!answers.length) return learning;
  const next: Learning = { ...learning, days: { ...learning.days }, senses: { ...learning.senses }, tasks: { ...learning.tasks } };
  for (const answer of answers) {
    next.days[answer.day] = add(next.days[answer.day], answer.correct);
    next.tasks[answer.task] = add(next.tasks[answer.task], answer.correct);
    const previous = next.senses[answer.senseId];
    next.senses[answer.senseId] = {
      ...add(previous, answer.correct),
      wordId: answer.wordId,
      level: nextLevel(previous?.level ?? 0, answer.correct),
      lastDay: previous && previous.lastDay > answer.day ? previous.lastDay : answer.day,
    };
  }
  return next;
}

// ---- practice history ----

/** Finished rounds an account keeps; the oldest goes when a new one passes this. */
export const ROUND_HISTORY_LIMIT = 200;
/** Bytes a stored round may take as JSON, and cards it may hold. */
export const ROUND_SIZE_LIMIT = 512_000;
export const ROUND_ITEM_LIMIT = 200;

export type RoundSummary = Omit<RoundInput, "items" | "choices">;
/** A stored round; `Item` and `Choice` are the client's card and answer types. */
export type RoundRecord<Item = Record<string, unknown>, Choice = RoundChoice> = RoundSummary & { items: Item[]; choices: (Choice | null)[][] };
export interface RoundPage {
  rounds: RoundSummary[];
  /** Pass as `before` for the next, older page; null on the last. */
  next: string | null;
}

/** The local calendar day of a date, `YYYY-MM-DD`. */
export function calendarDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Date-only arithmetic in UTC, so DST and time-zone changes do not shift the day. */
export function shiftDay(value: string, amount: number): string {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/** Consecutive days with at least one answer, ending today or yesterday. */
export function streak(days: Record<string, Tally>, today: string): number {
  let cursor = days[today]?.answered ? today : shiftDay(today, -1);
  let count = 0;
  while (days[cursor]?.answered) {
    count += 1;
    cursor = shiftDay(cursor, -1);
  }
  return count;
}
