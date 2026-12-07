// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
import { ROUND_ITEM_LIMIT, ROUND_SIZE_LIMIT, type PracticeTask, type RoundRecord, type RoundSummary } from "@/core/contract";
import { isCustomStep, isRight, type Choice } from "./custom";
import type { PracticeItem } from "./practice";

/** A round in progress: which card and step, and every choice made so far. */
export interface Round {
  id: string;
  setIds: string[];
  items: PracticeItem[];
  index: number;
  step: number;
  /** choices[card][step]: what was answered, or null when skipped. */
  choices: (Choice | null)[][];
  revealed: boolean;
  /** Words starred during the round, kept for its review. */
  marked?: string[];
  startedAt: string;
}

export const newRound = (items: PracticeItem[], setIds: string[]): Round => ({
  id: crypto.randomUUID(),
  setIds,
  items,
  index: 0,
  step: 0,
  choices: items.map(() => []),
  revealed: false,
  startedAt: new Date().toISOString(),
});

export const finished = (round: Round) => round.index >= round.items.length;
export const currentStep = (round: Round) => round.items[round.index]?.steps[round.step];

/** Answers the step (or skips with null) and reveals the answer. Answering twice changes nothing. */
export function choose(round: Round, option: Choice | null): Round {
  if (round.revealed || finished(round)) return round;
  const choices = round.choices.map((card, index) => (index === round.index ? Object.assign([...card], { [round.step]: option }) : card));
  return { ...round, choices, revealed: true };
}

/** On to the next step of the card, or the next card. */
export function advance(round: Round): Round {
  if (!round.revealed) return round;
  const item = round.items[round.index];
  if (round.step + 1 < item.steps.length) return { ...round, step: round.step + 1, revealed: false };
  return { ...round, index: round.index + 1, step: 0, revealed: false };
}

/** The round as it stood so many answered steps ago, for another look. The round itself stays where it is. */
export function lookBack(round: Round, steps: number): Round {
  let { index, step } = round;
  for (let left = steps; left > 0 && (index > 0 || step > 0); left -= 1) {
    if (step > 0) step -= 1;
    else {
      index -= 1;
      step = round.items[index].steps.length - 1;
    }
  }
  return index === round.index && step === round.step ? round : { ...round, index, step, revealed: true };
}

export interface RoundResult {
  total: number;
  correct: number;
  /** Cards with at least one wrong or skipped step. */
  missed: PracticeItem[];
}

export function result(round: Pick<Round, "items" | "choices">): RoundResult {
  let total = 0, correct = 0;
  const missed: PracticeItem[] = [];
  round.items.forEach((item, index) => {
    let clean = true;
    item.steps.forEach((step, at) => {
      total += 1;
      if (isRight(step, round.choices[index][at])) correct += 1;
      else clean = false;
    });
    if (!clean) missed.push(item);
  });
  return { total, correct, missed };
}

/** Options already used on earlier blanks of a shared bank, which this blank cannot take. */
export function usedBankOptions(round: Round): Set<number> {
  const item = round.items[round.index];
  if (!item || !("bank" in item) || !item.bank) return new Set();
  return new Set(round.choices[round.index].slice(0, round.step).filter((choice): choice is number => typeof choice === "number"));
}

/** A typed answer the learner says was right after all: it counts as the accepted answer. */
export function acceptTyped(round: Round): Round {
  const step = currentStep(round);
  if (!round.revealed || !step || !isCustomStep(step) || step.mode !== "input") return round;
  if (typeof round.choices[round.index][round.step] !== "string") return round;
  const choices = round.choices.map((card, index) => (index === round.index ? Object.assign([...card], { [round.step]: step.accepted[0] }) : card));
  return { ...round, choices };
}

/** A finished round as the practice history keeps it. */
export type PracticeRecord = RoundRecord<PracticeItem, Choice>;

/**
 * The history entry of a finished round. A word card keeps only the example
 * its review shows, so the entry stays small.
 */
export function toRecord(round: Round, endedAt: Date): PracticeRecord {
  const { total, correct } = result(round);
  const items = round.items.map((item): PracticeItem =>
    item.kind === "meaning" || item.kind === "reverse" ? { ...item, sense: { ...item.sense, examples: item.sense.examples.slice(0, 1) } } : item);
  return {
    id: round.id,
    setIds: round.setIds,
    tasks: [...new Set(round.items.map((item) => item.kind as PracticeTask))],
    startedAt: round.startedAt,
    endedAt: endedAt.toISOString(),
    total,
    correct,
    marked: round.marked ?? [],
    items,
    choices: round.choices.map((card) => card.map((choice) => choice ?? null)),
  };
}

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/**
 * A record the history can keep. A round past its limits (a whole set at
 * once) keeps its missed cards, what its review is for, as many as fit; a
 * round with none missed keeps its first cards. Its score stays the whole
 * round's, so fewer steps than `total` means some were left out.
 */
export function fitRecord(record: PracticeRecord): PracticeRecord {
  if (record.items.length <= ROUND_ITEM_LIMIT && bytes(record) <= ROUND_SIZE_LIMIT) return record;
  const missed = new Set(result(record).missed);
  const indices = record.items.map((_, index) => index);
  const wanted = missed.size ? indices.filter((index) => missed.has(record.items[index])) : indices;
  let keep = wanted.slice(0, ROUND_ITEM_LIMIT);
  const pick = (chosen: number[]) => ({ ...record, items: chosen.map((index) => record.items[index]), choices: chosen.map((index) => record.choices[index] ?? []) });
  let fitted = pick(keep);
  while (keep.length > 1 && bytes(fitted) > ROUND_SIZE_LIMIT) {
    keep = keep.slice(0, Math.max(1, Math.floor(keep.length * 0.8)));
    fitted = pick(keep);
  }
  return fitted;
}

/** Steps a record holds; fewer than its `total` when `fitRecord` left some out. */
export const recordSteps = (record: Pick<PracticeRecord, "items">) => record.items.reduce((sum, item) => sum + item.steps.length, 0);

/** The list entry of a record. */
export const summaryOf = ({ items: _items, choices: _choices, ...summary }: PracticeRecord): RoundSummary => summary;
