// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
import { ROUND_ITEM_LIMIT, ROUND_SIZE_LIMIT, type PracticeTask, type RoundRecord, type RoundSummary } from "@/core/contract";
import { isCustomStep, isRight, isUnscored, isWritten, type Choice, type CustomStep } from "./custom";
import { isWordItem, type PracticeItem, type Step } from "./practice";

/** A mock exam: every card open until it is handed in, against the clock. */
export interface Exam {
  minutes: number;
  /** Seconds used so far; the clock stands still while the exam is closed. */
  spent: number;
}

/** A round in progress: which card and step, and every choice made so far. */
export interface Round {
  id: string;
  setIds: string[];
  items: PracticeItem[];
  index: number;
  /** The step being answered; on a passage, the blank or question picked out. */
  step: number;
  /** choices[card][step]: what was answered, or null when skipped or still open. */
  choices: (Choice | null)[][];
  revealed: boolean;
  /** Steps of the current passage already checked and closed, when it is checked blank by blank. */
  shown: number[];
  check?: "whole" | "each";
  exam?: Exam;
  /** Words starred during the round, kept for its review. */
  marked?: string[];
  startedAt: string;
}

export const newRound = (items: PracticeItem[], setIds: string[], options: Pick<Round, "check" | "exam"> = {}): Round => ({
  id: crypto.randomUUID(),
  setIds,
  items,
  index: 0,
  step: 0,
  choices: items.map(() => []),
  revealed: false,
  shown: [],
  ...options,
  startedAt: new Date().toISOString(),
});

export const finished = (round: Pick<Round, "index" | "items">) => round.index >= round.items.length;
export const currentStep = (round: Round) => round.items[round.index]?.steps[round.step];
const stepsOf = (item: PracticeItem) => item.steps as (Step | CustomStep)[];

/**
 * A card answered as a whole, its steps in any order: a passage with its
 * questions, and in an exam anything with several steps. Other cards go one
 * step at a time.
 */
export const isPaper = (item: PracticeItem, exam = false) => item.steps.length > 1 && (exam || ("passage" in item && !!item.passage));
const onPaper = (round: Round, index = round.index) => isPaper(round.items[index], !!round.exam);

/** The shared options of a passage, each usable once. */
export const bankOf = (item: PracticeItem) => ("bank" in item ? item.bank : undefined);

const setCard = (round: Round, card: (Choice | null)[]): Round => ({ ...round, choices: round.choices.map((entry, index) => (index === round.index ? card : entry)) });
const isOption = (step: Step | CustomStep) => !isCustomStep(step) || step.mode === "single" || step.mode === "spot";
export const isOpen = (choice: Choice | null | undefined) => choice === null || choice === undefined;

/** Steps of the current card nothing was answered on yet. */
export const openSteps = (round: Round) => {
  const card = round.choices[round.index] ?? [];
  return (round.items[round.index]?.steps ?? []).flatMap((_, at) => (isOpen(card[at]) ? [at] : []));
};

/** The next step without an answer after `from`, going round; `from` itself when all have one. */
function nextOpen(round: Round, from: number) {
  const open = openSteps(round);
  return open.find((at) => at > from) ?? open[0] ?? from;
}

/** Whether the step can no longer change. */
const closed = (round: Round, at: number) => round.revealed || round.shown.includes(at);

/** Picks out a step of the card. */
export const goToStep = (round: Round, step: number): Round => (step === round.step ? round : { ...round, step });

/**
 * Answers a step without checking it, or clears it with null. A shared option
 * already used elsewhere moves here. With `onward`, the next open step is
 * picked out. Checked blank by blank, an option closes its step at once.
 */
export function fill(round: Round, at: number, choice: Choice | null, onward = false): Round {
  if (finished(round) || closed(round, at)) return round;
  const item = round.items[round.index];
  const card = Array.from({ length: item.steps.length }, (_, index) => round.choices[round.index][index] ?? null);
  if (choice !== null && bankOf(item)) {
    const holder = card.indexOf(choice);
    if (holder !== -1 && holder !== at) {
      if (closed(round, holder)) return round;
      card[holder] = null;
    }
  }
  card[at] = choice;
  let next = setCard(round, card);
  if (round.check === "each" && !round.exam && onPaper(round) && choice !== null && isOption(stepsOf(item)[at])) {
    const shown = [...round.shown, at];
    next = { ...next, shown, revealed: shown.length === item.steps.length };
    if (next.revealed) return { ...next, step: at };
  }
  return { ...next, step: onward && choice !== null ? nextOpen(next, at) : at };
}

/** Moves what one step holds to another; what was there comes back in exchange. */
export function swap(round: Round, from: number, to: number): Round {
  if (from === to || closed(round, from) || closed(round, to)) return round;
  const card = round.items[round.index].steps.map((_, index) => round.choices[round.index][index] ?? null);
  [card[from], card[to]] = [card[to], card[from]];
  return { ...setCard(round, card), step: to };
}

/** Shows the answers: of the whole passage, or of the step. What is still open counts as skipped. */
export function check(round: Round): Round {
  if (round.revealed || round.exam || finished(round)) return round;
  const card = [...round.choices[round.index]];
  const steps = stepsOf(round.items[round.index]);
  const paper = onPaper(round);
  const at = paper ? steps.map((_, index) => index) : [round.step];
  for (const index of at) card[index] = card[index] ?? null;
  // A checked passage opens on its first miss.
  const miss = paper ? steps.findIndex((step, index) => !isRight(step, card[index])) : -1;
  return { ...setCard(round, card), revealed: true, step: miss === -1 ? round.step : miss };
}

/** Answers the step (or skips with null) and shows the answer. Answering twice changes nothing. */
export function choose(round: Round, option: Choice | null): Round {
  if (round.revealed || finished(round)) return round;
  return check(fill(round, round.step, option));
}

/** On to the next step of the card, or the next card. */
export function advance(round: Round): Round {
  if (!round.revealed) return round;
  if (!onPaper(round) && round.step + 1 < round.items[round.index].steps.length) return { ...round, step: round.step + 1, revealed: false };
  return { ...round, index: round.index + 1, step: 0, revealed: false, shown: [] };
}

/** To any card of an exam. */
export const goToCard = (round: Round, index: number): Round =>
  !round.exam || index < 0 || index >= round.items.length || index === round.index ? round : { ...round, index, step: 0 };

/** Hands the exam in. */
export const handIn = (round: Round): Round => (round.exam ? { ...round, index: round.items.length, step: 0, revealed: false } : round);

/** The round as it stood so many answered cards or steps ago, for another look. The round itself stays where it is. */
export function lookBack(round: Round, steps: number): Round {
  let { index, step } = round;
  const within = () => (index < round.items.length && !onPaper(round, index) ? step : 0);
  for (let left = steps; left > 0 && (index > 0 || within() > 0); left -= 1) {
    if (within() > 0) step -= 1;
    else {
      index -= 1;
      step = onPaper(round, index) ? 0 : round.items[index].steps.length - 1;
    }
  }
  return index === round.index && step === round.step ? round : { ...round, index, step, revealed: true, shown: [] };
}

/** A round saved before passages were answered as a whole: what it had answered on one stays checked. */
export function resume(round: Round): Round {
  if (round.shown || finished(round)) return round.shown ? round : { ...round, shown: [] };
  if (!onPaper(round)) return { ...round, shown: [] };
  const shown = Array.from({ length: round.step + (round.revealed ? 1 : 0) }, (_, index) => index);
  const revealed = shown.length === round.items[round.index].steps.length;
  return { ...round, shown, revealed, step: revealed ? round.step : shown.length };
}

// ---- what counts as answered ----

export interface Answered { task: PracticeTask; senseId: string; wordId: string; correct: boolean }

/** What an answer says about each word it practised. */
function answersOf(item: PracticeItem, step: Step | CustomStep, choice: Choice | null | undefined): Answered[] {
  const task = item.kind;
  if (isCustomStep(step) && step.mode === "match" && step.senses)
    return step.senses.map((sense, index) => ({ task, ...sense, correct: Array.isArray(choice) && choice[index] === step.match[index] }));
  return [{ task, senseId: step.senseId, wordId: step.wordId, correct: isRight(step, choice) }];
}

/** Typed and written answers settle on moving on: "我其實答對了" and the learner's own score can still change them. */
const late = (step: Step | CustomStep) => isCustomStep(step) && (step.mode === "input" || step.mode === "write");

function settledSteps(round: Round, card: number): number[] {
  const steps = stepsOf(round.items[card]);
  const every = steps.map((_, at) => at);
  const choices = round.choices[card] ?? [];
  // A written answer nobody scored says nothing yet.
  const scored = (at: number) => !isUnscored(choices[at]);
  if (round.exam) return finished(round) ? every.filter((at) => !isOpen(choices[at]) && scored(at)) : [];
  if (card < round.index) return every.filter(scored);
  if (card > round.index) return [];
  if (onPaper(round)) return round.revealed ? every.filter((at) => round.shown.includes(at) || !late(steps[at])) : round.shown;
  return every.filter((at) => at < round.step || (at === round.step && round.revealed && !late(steps[at])));
}

/** The answers that became final between two states of one round, to be recorded once each. */
export function newAnswers(before: Round, after: Round): Answered[] {
  const from = before.exam ? 0 : before.index;
  const found: Answered[] = [];
  for (let card = from; card <= Math.min(before.exam ? Infinity : after.index, after.items.length - 1); card++) {
    const had = new Set(settledSteps(before, card));
    for (const at of settledSteps(after, card)) if (!had.has(at)) found.push(...answersOf(after.items[card], stepsOf(after.items[card])[at], after.choices[card]?.[at]));
  }
  return found;
}

/** Scores a written answer, on the current card or any card of a finished round. */
export function scoreWritten(round: Round, card: number, at: number, score: number): Round {
  const choice = round.choices[card]?.[at];
  if (!isWritten(choice)) return round;
  return { ...round, choices: round.choices.map((entry, index) => (index === card ? entry.map((value, step) => (step === at ? { ...choice, score } : value)) : entry)) };
}

/** Whether a written answer on the shown card still waits for its score. */
export const needsScore = (round: Round) => round.revealed && !finished(round) && (round.choices[round.index] ?? []).some((choice, at) => isUnscored(choice) && (onPaper(round) || at === round.step));

/** A typed answer the learner says was right after all: it counts as the accepted answer. */
export function acceptTyped(round: Round, at = round.step): Round {
  const step = round.items[round.index] && stepsOf(round.items[round.index])[at];
  if (!round.revealed || !step || !isCustomStep(step) || step.mode !== "input" || typeof round.choices[round.index][at] !== "string") return round;
  return setCard(round, round.choices[round.index].map((choice, index) => (index === at ? step.accepted[0] : choice)));
}

export interface RoundResult {
  total: number;
  correct: number;
  /** Written answers nobody scored yet: neither right nor wrong. */
  waiting: number;
  /** Cards with at least one wrong or skipped step. */
  missed: PracticeItem[];
}

export function result(round: Pick<Round, "items" | "choices">): RoundResult {
  let total = 0, correct = 0, waiting = 0;
  const missed: PracticeItem[] = [];
  round.items.forEach((item, index) => {
    let clean = true;
    item.steps.forEach((step, at) => {
      total += 1;
      const choice = round.choices[index][at];
      if (isUnscored(choice)) waiting += 1;
      else if (isRight(step, choice)) correct += 1;
      else clean = false;
    });
    if (!clean) missed.push(item);
  });
  return { total, correct, waiting, missed };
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
    isWordItem(item) ? { ...item, sense: { ...item.sense, examples: item.sense.examples.slice(0, 1) } } : item);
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
  const wanted = missed.size ? indices.filter((index) => missed.has(record.items[index]) || record.choices[index].some(isUnscored)) : indices;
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
