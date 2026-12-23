// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
import { z } from "zod";
import { PRACTICE_TASKS, ROUND_ITEM_LIMIT } from "./learning";

/** What the Worker accepts about practice. */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const answerInput = z.strictObject({
  senseId: z.string().min(1).max(80),
  wordId: z.string().min(1).max(80),
  task: z.enum(PRACTICE_TASKS),
  correct: z.boolean(),
  /** The learner's calendar day, so streaks follow their time zone. */
  day,
});
export type LearningAnswer = z.infer<typeof answerInput>;

/** One device's queued answers. The batch id makes a resend harmless. */
export const answerBatch = z.strictObject({
  batchId: z.uuid(),
  answers: z.array(answerInput).min(1).max(500),
});
export type AnswerBatch = z.infer<typeof answerBatch>;

export const goalInput = z.strictObject({ goal: z.union([z.literal(10), z.literal(20), z.literal(30)]) });

/** What was answered on one step: an option, several, typed text, a written answer with the score it was given (0 to 1), or null for a skip. */
const roundChoice = z.union([
  z.number().int(),
  z.array(z.number().int()).max(20),
  z.string().max(1000),
  z.strictObject({ text: z.string().max(6000), score: z.number().min(0).max(1).nullable(), feedback: z.string().max(4000).optional() }),
  z.null(),
]);
export type RoundChoice = z.infer<typeof roundChoice>;

/**
 * A finished round as the history keeps it: a summary, and its cards with
 * what was answered, so it can be reviewed long after its sets changed. The
 * cards are the client's own shape; the Worker stores them as they come.
 */
export const roundInput = z.strictObject({
  id: z.uuid(),
  setIds: z.array(z.string().min(1).max(80)).max(500),
  tasks: z.array(z.enum(PRACTICE_TASKS)).min(1).max(PRACTICE_TASKS.length),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime(),
  /** Steps answered and answered right; a passage counts each blank. */
  total: z.number().int().min(1).max(5000),
  correct: z.number().int().min(0).max(5000),
  /** Words starred during the round, in its sets or not. */
  marked: z.array(z.string().trim().min(1).max(200)).max(500),
  items: z.array(z.record(z.string(), z.unknown())).min(1).max(ROUND_ITEM_LIMIT),
  choices: z.array(z.array(roundChoice).max(40)).max(ROUND_ITEM_LIMIT),
}).refine((round) => round.correct <= round.total, { message: "correct cannot pass total", path: ["correct"] })
  .refine((round) => round.choices.length === round.items.length, { message: "one list of choices per card", path: ["choices"] });

export type RoundInput = z.infer<typeof roundInput>;
