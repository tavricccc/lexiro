// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
import { customStep, matchColumns, type CustomStep } from "./custom";
import {
  COMPOSED_KINDS,
  QUESTION_KINDS,
  WORD_TASKS,
  isComposed,
  itemOptions,
  normalizeExample,
  normalizeWord,
  type Learning,
  type PassageItem,
  type PassageQuestion,
  type PracticeTask,
  type Question,
  type QuestionKind,
  type Relation,
  type RelationKind,
  type Sense,
  type SetContent,
  type Step,
  type VocabularyQuestion,
  type ComposedKind,
  type WordTask,
} from "@/core/contract";

export type { Step };

/** One card of a round: a word task, a sentence question, or a passage with several steps. */
export type PracticeItem =
  | { kind: "meaning" | "reverse"; word: string; sense: Sense; steps: [Step] }
  | { kind: "listening" | "context"; word: string; sense: Sense; steps: [Step] }
  | { kind: "spelling"; word: string; sense: Sense; steps: [CustomStep] }
  /** Several words to pair with their meanings. */
  | { kind: "match"; steps: [CustomStep] }
  | { kind: "vocabulary"; questionId: string; steps: [Step] }
  | { kind: Exclude<QuestionKind, "vocabulary">; questionId: string; title?: string; passage: string; bank?: string[]; steps: Step[] }
  | { kind: ComposedKind; questionId: string; label?: string; title?: string; instructions?: string; passage?: string; steps: CustomStep[] };

export type WordItem = Extract<PracticeItem, { word: string }>;
export type PassageCard = Extract<PracticeItem, { kind: Exclude<QuestionKind, "vocabulary"> }>;
export type ComposedCard = Extract<PracticeItem, { kind: ComposedKind }>;
/** A card about one word of a set. */
export const isWordItem = (item: PracticeItem): item is WordItem => "word" in item;

export type Focus = "all" | "weak" | "starred";

export interface RoundOptions {
  contents: SetContent[];
  tasks: PracticeTask[];
  amount: number;
  focus: Focus;
  learning: Learning;
  /** Also practise derivatives and phrases attached to headwords. */
  includeRelations?: boolean;
  random?: () => number;
}

export function shuffle<T>(values: readonly T[], random: () => number = Math.random): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

const PRACTISABLE_RELATIONS = new Set<RelationKind>(["phrase", "derivative"]);

/** Whether any selected set has derivatives or phrases that can join word practice. */
export function hasPractisableRelations(contents: SetContent[]): boolean {
  return contents.some((content) => content.words.some((word) => (word.relations ?? []).some((rel) => PRACTISABLE_RELATIONS.has(rel.kind))));
}

interface Entry { wordId: string; word: string; ownMeanings: string[]; sense: Sense }

function relationAsSense(rel: Relation): Sense {
  return {
    id: rel.id,
    pos: rel.pos ?? (rel.kind === "phrase" ? "phr." : ""),
    meaning: rel.meaning,
    examples: rel.examples ?? [],
    description: rel.note,
    supplementary: false,
  };
}

function entriesOf(contents: SetContent[], focus: Focus, includeRelations: boolean): Entry[] {
  return contents.flatMap((content) =>
    content.words
      .filter((word) => focus !== "starred" || word.starred)
      .flatMap((word): Entry[] => {
        const ownMeanings = word.senses.map((sense) => sense.meaning);
        const main: Entry[] = word.senses.map((sense) => ({ wordId: word.id, word: word.word, ownMeanings, sense }));
        if (!includeRelations) return main;
        const rels: Entry[] = (word.relations ?? [])
          .filter((rel) => PRACTISABLE_RELATIONS.has(rel.kind))
          .map((rel) => ({ wordId: word.id, word: rel.word, ownMeanings: [rel.meaning], sense: relationAsSense(rel) }));
        return [...main, ...rels];
      }),
  );
}

/** Every sense (and optional derivative/phrase) the round may practise, in the order it should come up. */
function poolOf(contents: SetContent[], focus: Focus, learning: Learning, random: () => number, includeRelations = false): Entry[] {
  const entries = entriesOf(contents, focus, includeRelations);
  const shuffled = shuffle(entries, random);
  if (focus !== "weak") return shuffled;
  // Least familiar first; among equals, the one practised longest ago.
  const rank = (entry: Entry) => learning.senses[entry.sense.id];
  return shuffled.sort((a, b) => (rank(a)?.level ?? -1) - (rank(b)?.level ?? -1) || (rank(a)?.lastDay ?? "").localeCompare(rank(b)?.lastDay ?? ""));
}

/**
 * The options of a word task: the right one and up to three others. Others
 * never repeat it or name another meaning of the same word, and the same part
 * of speech is preferred, so the right answer is never ambiguous.
 */
function optionStep(kind: "meaning" | "reverse", entry: Entry, all: Entry[], random: () => number): Step | null {
  const { wordId, word, ownMeanings, sense } = entry;
  const norm = normalizeWord(word);
  let right: string, rightGloss: string, candidates: { text: string; gloss: string; pos: string; samePos: boolean }[];
  if (kind === "meaning") {
    right = sense.meaning;
    rightGloss = word;
    const own = new Set(ownMeanings);
    candidates = all.filter((other) => normalizeWord(other.word) !== norm && !own.has(other.sense.meaning)).map((other) => ({ text: other.sense.meaning, gloss: other.word, pos: other.sense.pos, samePos: !!sense.pos && other.sense.pos === sense.pos }));
  } else {
    right = word;
    rightGloss = sense.meaning;
    // A word that also carries this meaning would be a second right answer.
    const sharing = new Set(all.filter((other) => other.sense.meaning === sense.meaning).map((other) => normalizeWord(other.word)));
    candidates = all.filter((other) => !sharing.has(normalizeWord(other.word))).map((other) => ({ text: other.word, gloss: other.sense.meaning, pos: other.sense.pos, samePos: !!sense.pos && other.sense.pos === sense.pos }));
  }
  const seen = new Set([right.toLocaleLowerCase()]);
  const pick: string[] = [];
  const glossFor = new Map([[right, rightGloss]]);
  const posFor = new Map([[right, sense.pos]]);
  for (const group of [candidates.filter((c) => c.samePos), candidates.filter((c) => !c.samePos)])
    for (const candidate of shuffle(group, random)) {
      if (pick.length === 3) break;
      const key = candidate.text.toLocaleLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      pick.push(candidate.text);
      glossFor.set(candidate.text, candidate.gloss);
      posFor.set(candidate.text, candidate.pos);
    }
  if (pick.length < 1) return null;
  const options = shuffle([right, ...pick], random);
  return {
    prompt: kind === "meaning" ? word : sense.meaning,
    options,
    answer: options.indexOf(right),
    senseId: sense.id,
    wordId,
    explanation: sense.description,
    glosses: options.map((option) => glossFor.get(option)),
    poses: options.map((option) => posFor.get(option)),
  };
}

/** Words a match card pairs, and the fewest worth pairing. */
const MATCH_SIZE = 5;
const MATCH_MIN = 3;

/** The first example that uses the word as it is spelled, and the sentence with it cut out. */
function contextOf({ word, sense }: Entry): { prompt: string; zh?: string } | null {
  const pattern = new RegExp(`(?<![A-Za-z'’-])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z'’-])`, "i");
  for (const example of sense.examples) {
    const { en, zh } = normalizeExample(example);
    if (pattern.test(en)) return { prompt: en.replace(pattern, "_____"), zh };
  }
  return null;
}

/** A card that asks one word this way, or null when the word does not allow it. */
function wordCard(task: Exclude<WordTask, "match">, entry: Entry, all: Entry[], random: () => number): PracticeItem | null {
  const { word, sense, wordId } = entry;
  switch (task) {
    case "spelling":
      return { kind: task, word, sense, steps: [{ mode: "input", prompt: sense.meaning, accepted: [word], senseId: sense.id, wordId }] };
    case "context": {
      const context = contextOf(entry);
      const step = context && optionStep("reverse", entry, all, random);
      return context && step ? { kind: task, word, sense, steps: [{ ...step, prompt: context.prompt, hint: context.zh ?? sense.meaning }] } : null;
    }
    default: {
      const step = optionStep(task === "reverse" ? "reverse" : "meaning", entry, all, random);
      return step ? { kind: task, word, sense, steps: [step] } : null;
    }
  }
}

function matchCard(entries: Entry[], random: () => number): PracticeItem {
  const pairs = entries.map(({ word, sense }) => [word, sense.meaning] as const);
  return { kind: "match", steps: [{ ...matchColumns(pairs, random), prompt: "", senseId: entries[0].sense.id, wordId: entries[0].wordId, senses: entries.map(({ sense, wordId }) => ({ senseId: sense.id, wordId })) }] };
}

interface Deal { task: WordTask; entries: Entry[] }

/** Deals the pool out to the word tasks in turn, one card each; every sense goes into one card. */
function* wordDeals(pool: Entry[], tasks: WordTask[]): Generator<Deal> {
  const single = tasks.filter((task) => task !== "match");
  const dealt = new Set<number>();
  let at = 0;
  const skip = () => { while (dealt.has(at)) at += 1; return at < pool.length; };
  for (let turn = 0; skip(); turn++) {
    const task = tasks[turn % tasks.length];
    // Neither side of a match card may repeat.
    const picked: number[] = [];
    if (task === "match") {
      for (let index = at; index < pool.length && picked.length < MATCH_SIZE; index++) {
        if (dealt.has(index)) continue;
        const entry = pool[index];
        if (picked.every((other) => normalizeWord(pool[other].word) !== normalizeWord(entry.word) && pool[other].sense.meaning !== entry.sense.meaning)) picked.push(index);
      }
    }
    if (picked.length < MATCH_MIN) {
      if (!single.length) return;
      picked.splice(0, picked.length, at);
    }
    for (const index of picked) dealt.add(index);
    yield { task: picked.length > 1 ? "match" : task === "match" ? single[0] : task, entries: picked.map((index) => pool[index]) };
  }
}

/** A word's meanings and part of speech in the chosen sets, for glossing the options of a question. */
const meaningsOf = (contents: SetContent[]) => {
  const byWord = new Map<string, { meaning: string; pos?: string }>();
  for (const content of contents) for (const word of content.words) {
    const key = normalizeWord(word.word);
    if (!byWord.has(key)) byWord.set(key, { meaning: word.senses.map((sense) => sense.meaning).join("；"), pos: word.senses[0]?.pos });
    for (const rel of word.relations ?? []) {
      const relKey = normalizeWord(rel.word);
      if (!byWord.has(relKey)) byWord.set(relKey, { meaning: rel.meaning, pos: rel.pos });
    }
  }
  return (options: string[]) => {
    const found = options.map((option) => byWord.get(normalizeWord(option)));
    return { glosses: found.map((entry) => entry?.meaning), poses: found.map((entry) => entry?.pos) };
  };
};

const wordOf = (contents: SetContent[]) => {
  const bySense = new Map<string, string>();
  for (const content of contents) for (const word of content.words) {
    for (const sense of word.senses) bySense.set(sense.id, word.id);
    for (const rel of word.relations ?? []) bySense.set(rel.id, word.id);
  }
  return bySense;
};

function questionItem(question: Question, wordIds: Map<string, string>, gloss: (options: string[]) => Pick<Step, "glosses" | "poses">, random: () => number): PracticeItem | null {
  if (isComposed(question)) {
    const q = question;
    const steps = q.items.map((item) => {
      const wordId = wordIds.get(item.senseId);
      return wordId ? customStep(item, wordId, random) : null;
    });
    if (steps.some((step) => !step)) return null;
    return { kind: q.kind, questionId: q.id, label: q.label, title: q.title, instructions: q.instructions, passage: q.passage, steps: steps as CustomStep[] };
  }
  if (question.kind === "vocabulary") {
    const q = question as VocabularyQuestion;
    const wordId = wordIds.get(q.senseId);
    if (!wordId) return null;
    return { kind: "vocabulary", questionId: q.id, steps: [{ prompt: q.prompt, options: q.options, answer: q.answer, senseId: q.senseId, wordId, explanation: q.explanation, whyWrong: q.whyWrong, ...gloss(q.options) }] };
  }
  const q = question as PassageQuestion;
  const steps = q.items.map((item: PassageItem): Step | null => {
    const wordId = wordIds.get(item.senseId);
    const options = itemOptions(q, item);
    return wordId ? { prompt: item.prompt ?? "", options, ...gloss(options), answer: item.answer, senseId: item.senseId, wordId, blank: item.blank, explanation: item.explanation, whyWrong: item.whyWrong } : null;
  });
  if (steps.some((step) => !step)) return null;
  return { kind: q.kind, questionId: q.id, title: q.title, passage: q.passage, bank: q.bank, steps: steps as Step[] };
}

/** The tasks the chosen sets can offer: word tasks need enough words, question kinds need a question. */
export function availableTasks(contents: SetContent[]): PracticeTask[] {
  const words = contents.reduce((sum, content) => sum + content.words.length, 0);
  const kinds = new Set(contents.flatMap((content) => content.questions.map((question) => question.kind)));
  const context = words >= 2 && entriesOf(contents, "all", false).some((entry) => contextOf(entry));
  const enough: Record<WordTask, boolean> = { meaning: words >= 2, reverse: words >= 2, listening: words >= 2, spelling: words >= 1, context, match: words >= MATCH_MIN };
  return [...WORD_TASKS.filter((task) => enough[task]), ...[...QUESTION_KINDS, ...COMPOSED_KINDS].filter((kind) => kinds.has(kind))];
}

const isWordTask = (task: PracticeTask): task is WordTask => (WORD_TASKS as readonly string[]).includes(task);
const sensesOf = (question: Question) => ("items" in question ? question.items.map((item) => item.senseId) : [question.senseId]);

/**
 * What a round may draw from: the senses for word tasks in the order they
 * should come up, and per question task its questions in that order.
 */
function sources({ contents, tasks, focus, learning, includeRelations = false, random }: Omit<RoundOptions, "amount"> & { random: () => number }) {
  const pool = poolOf(contents, focus, learning, random, includeRelations);
  const inPool = new Set(pool.map((entry) => entry.sense.id));
  const order = new Map(pool.map((entry, index) => [entry.sense.id, index]));
  const wordIds = wordOf(contents);
  // Questions follow the pool's order through their first sense, so "weak" reaches them too.
  const first = (question: Question) => Math.min(...sensesOf(question).map((id) => order.get(id) ?? Infinity));
  const questions = tasks.filter((task) => !isWordTask(task)).map((task) => shuffle(
    contents.flatMap((content) => content.questions).filter((question) =>
      question.kind === task && sensesOf(question).some((id) => inPool.has(id)) && sensesOf(question).every((id) => wordIds.has(id))),
    random,
  ).sort((a, b) => first(a) - first(b)));
  return { pool, wordTasks: tasks.filter(isWordTask), questions, wordIds };
}

/**
 * How many cards a round of these tasks can hold without asking anything
 * twice: every sense once, whichever word task asks it, and every question.
 */
export function roundCapacity(options: Omit<RoundOptions, "amount" | "random">): number {
  const { pool, wordTasks, questions } = sources({ ...options, random: () => 0 });
  const cards = !wordTasks.length ? 0 : wordTasks.includes("match") ? [...wordDeals(pool, wordTasks)].length : pool.length;
  return cards + questions.reduce((sum, lane) => sum + lane.length, 0);
}

/**
 * A round of up to `amount` cards (Infinity for all of them), drawn from the
 * chosen tasks in turn so a mix interleaves instead of coming in blocks. A
 * passage counts as one card. Nothing is asked twice: each sense comes once
 * whichever word task asks it, each question once, and a question whose
 * senses were all asked already waits until no card brings a new one. Cards
 * are built only as they are dealt.
 */
export function buildRound({ contents, tasks, amount, focus, learning, includeRelations = false, random = Math.random }: RoundOptions): PracticeItem[] {
  const { pool, wordTasks, questions, wordIds } = sources({ contents, tasks, focus, learning, includeRelations, random });
  const all = entriesOf(contents, "all", includeRelations);
  const gloss = meaningsOf(contents);
  // Every word task draws from the same deals; a task that cannot ask a sense hands it to another.
  const deals = wordTasks.length ? wordDeals(pool, wordTasks) : null;
  const single = wordTasks.filter((task) => task !== "match");
  function* wordLane(): Generator<PracticeItem> {
    for (let deal = deals!.next(); !deal.done; deal = deals!.next()) {
      const { task, entries } = deal.value;
      if (task === "match") { yield matchCard(entries, random); continue; }
      const from = single.indexOf(task);
      for (const other of [...single.slice(from), ...single.slice(0, from)]) {
        const card = wordCard(other, entries[0], all, random);
        if (card) { yield card; break; }
      }
    }
  }
  function* questionLane(lane: Question[]): Generator<PracticeItem> {
    for (const question of lane) {
      const item = questionItem(question, wordIds, gloss, random);
      if (item) yield item;
    }
  }
  const lanes = [...wordTasks.map(() => wordLane()), ...questions.map(questionLane)];
  const round: PracticeItem[] = [];
  const waiting: PracticeItem[] = [];
  const asked = new Set<string>();
  let open = lanes.length;
  const done = new Set<number>();
  while (round.length < amount && open > 0) {
    lanes.forEach((lane, index) => {
      if (done.has(index) || round.length >= amount) return;
      const next = lane.next();
      if (next.done) { done.add(index); open -= 1; return; }
      const senses = (next.value.steps as (Step | CustomStep)[]).flatMap((step) => ("senses" in step && step.senses ? step.senses.map((sense) => sense.senseId) : [step.senseId]));
      if (senses.every((id) => asked.has(id))) { waiting.push(next.value); return; }
      round.push(next.value);
      for (const id of senses) asked.add(id);
    });
  }
  for (const item of waiting) if (round.length < amount) round.push(item);
  return round;
}

/** Blanks of a passage as text and blank-number parts, for rendering. */
export function passageParts(passage: string): (string | number)[] {
  return passage.split(/__(\d+)__/).map((part, index) => (index % 2 ? Number(part) : part)).filter((part) => part !== "");
}
