import {
  answeredText,
  answerPoints,
  CUSTOM_MODES,
  EXAM_PAPER,
  isCustomStep,
  isRight,
  isWritten,
  KIND_LABELS,
  rightAnswerText,
  type Choice,
  type CustomStep,
  type Learning,
  type PracticeTask,
  type RoundRecord,
  type SetContent,
  type Step,
  type StoredKind,
} from "../contract";
import { httpError } from "../http";
import type { Library } from "../library/repository";

/** What an Agent can learn from practice: what there is to choose from, what is weak, what went wrong. */

/** A card as the clients keep it in a round; only what is read here. */
interface Card { kind: PracticeTask; label?: string; passage?: string; questionId?: string; steps: (Step | CustomStep)[] }
const cardsOf = (round: RoundRecord) => round.items as unknown as Card[];
const choiceAt = (round: RoundRecord, card: number, step: number) => (round.choices[card]?.[step] ?? null) as Choice | null;
const fullPoints = (card: Card, step: Step | CustomStep) => answerPoints(card.kind, isCustomStep(step) ? step.mode : undefined);
const sensesOf = (step: Step | CustomStep) => (isCustomStep(step) && step.mode === "match" && step.senses ? step.senses.map((sense) => sense.senseId) : [step.senseId]);

/** The learner's calendar day of a round: it stores UTC, and learners are in Taiwan. */
const dayOf = (round: RoundRecord) => new Date(Date.parse(round.endedAt) + 8 * 3_600_000).toISOString().slice(0, 10);
/** Everything in a set that practice counts: its senses, and the relations practised like one. */
export const practisedIds = (content: SetContent) => new Set(content.words.flatMap((word) => [...word.senses, ...word.relations].map((entry) => entry.id)));

const CONTEXT_CHARS = 180;
/** What a step asked; for a blank, the text around it instead of the whole passage. */
function questionText(card: Card, step: Step | CustomStep): string {
  const blank = isCustomStep(step) ? undefined : step.blank;
  if (!card.passage || !blank) return step.prompt;
  const marker = `__${blank}__`;
  const at = card.passage.indexOf(marker);
  return at < 0 ? step.prompt : card.passage.slice(Math.max(0, at - CONTEXT_CHARS), at + marker.length + CONTEXT_CHARS);
}

/** Every type a learner can be offered, with what the set already has of it. */
export function menu(content: SetContent | null, learning: Learning, agentNote: string) {
  const have = (kind: StoredKind) => content?.questions.filter((question) => question.kind === kind).length ?? 0;
  const rate = (task: PracticeTask) => {
    const tally = learning.tasks[task];
    return tally?.answered ? { answered: tally.answered, correct: tally.correct } : undefined;
  };
  const entry = (kind: StoredKind) => ({ kind, name: KIND_LABELS[kind], ...(content ? { inSet: have(kind) } : {}), practised: rate(kind) });
  return {
    ...(agentNote ? { userPreference: agentNote } : {}),
    exam: EXAM_PAPER.map(({ kind, count }) => ({ ...entry(kind), perPaper: count })),
    custom: { ...entry("custom"), modes: CUSTOM_MODES, ideas: ["改錯", "搭配詞", "句子重組", "用法分類", "同義替換", "字形變化"] },
    /** Made by the app from the words themselves; nobody has to write them. */
    alreadyBuiltIn: ["看單字選意思", "看意思選單字", "聽音選意思", "拼字", "例句填空", "配對"],
    ...(content ? { set: { name: content.set.name, words: content.words.length, starred: content.words.filter((word) => word.starred).length } } : {}),
  };
}

/** The set's senses, least familiar first; among equals, the one practised longest ago. */
export function weakest(content: SetContent, learning: Learning) {
  return content.words
    .flatMap((word) => word.senses.map((sense) => {
      const seen = learning.senses[sense.id];
      return { senseId: sense.id, word: word.word, meaning: sense.meaning, level: seen?.level ?? 0, answered: seen?.answered ?? 0, correct: seen?.correct ?? 0, ...(seen ? { lastDay: seen.lastDay } : {}) };
    }))
    .sort((a, b) => a.level - b.level || Number(!a.answered) - Number(!b.answered) || (a.lastDay ?? "").localeCompare(b.lastDay ?? ""));
}

/** Rounds looked through for mistakes: enough to see a pattern, few enough to stay cheap. */
export const MISTAKE_ROUNDS = 10;

/** Answers that were wrong, skipped or still wait for a score, newest first. */
export function mistakes(rounds: RoundRecord[], filter: { kind?: StoredKind; senseIds?: ReadonlySet<string> }) {
  return rounds.flatMap((round) => cardsOf(round).flatMap((card, cardIndex) => {
    if (filter.kind && card.kind !== filter.kind) return [];
    return card.steps.flatMap((step, at) => {
      const choice = choiceAt(round, cardIndex, at);
      if (isRight(step, choice) || (filter.senseIds && !sensesOf(step).some((id) => filter.senseIds!.has(id)))) return [];
      const written = isCustomStep(step) && step.mode === "write" ? {
        fullPoints: fullPoints(card, step),
        needsScore: isWritten(choice) && choice.score === null,
        reference: step.reference,
        ...(step.rubric ? { rubric: step.rubric } : {}),
        ...(isWritten(choice) && choice.feedback ? { feedback: choice.feedback } : {}),
      } : null;
      return [{
        roundId: round.id, card: cardIndex, step: at, day: dayOf(round), kind: card.kind, ...(card.label ? { label: card.label } : {}),
        question: questionText(card, step), answered: answeredText(step, choice),
        ...(written ?? { right: rightAnswerText(step) }),
        senseId: step.senseId,
        ...(card.questionId ? { questionId: card.questionId } : {}),
      }];
    });
  }));
}

export interface WrittenScore { roundId: string; card: number; step: number; points: number; feedback?: string }

/**
 * Gives a written answer in a kept round its score and what to say about it.
 * The first score is also the first time the answer counts towards the
 * learner's progress; scoring again only changes the round.
 */
export async function scoreWritten(lib: Library, uid: string, args: WrittenScore, inScope: (senseId: string) => Promise<boolean>) {
  const round = await lib.round(uid, args.roundId);
  const card = cardsOf(round)[args.card];
  const step = card?.steps[args.step];
  const choice = choiceAt(round, args.card, args.step);
  if (!step || !isWritten(choice)) throw httpError(404, "written_answer_not_found", "No written answer there; copy roundId, card and step from read mistakes");
  if (!(await inScope(step.senseId))) throw httpError(403, "set_outside_scope", "This authorization covers one other set");
  const full = fullPoints(card, step);
  if (args.points > full) throw httpError(400, "points_out_of_range", `points: 0 to ${full} for ${KIND_LABELS[card.kind as StoredKind]}`);
  const scored = { ...choice, score: args.points / full, ...(args.feedback ? { feedback: args.feedback } : {}) };
  const right = isRight(step, scored);
  if (choice.score === null)
    await lib.recordAnswers(uid, {
      batchId: `${round.id}:${args.card}:${args.step}`,
      answers: [{ senseId: step.senseId, wordId: step.wordId, task: card.kind, correct: right, day: dayOf(round) }],
    });
  await lib.putRound(uid, {
    ...round,
    correct: round.correct + Number(right) - Number(isRight(step, choice)),
    choices: round.choices.map((row, at) => (at === args.card ? row.map((value, index) => (index === args.step ? scored : value)) : row)),
  });
  return { scored: `${args.points}/${full}` };
}
