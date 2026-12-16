// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
import { customStep, type CustomStep } from "./custom";
import {
  itemOptions,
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
  type VocabularyQuestion,
  type CustomQuestion,
} from "@/core/contract";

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
  /** Per option, shown once answered: the word a meaning belongs to, or a word's meaning. */
  glosses?: (string | undefined)[];
  /** Per option, the part of speech of the word behind it, when known. */
  poses?: (string | undefined)[];
}

/** One card of a round: a word task, a sentence question, or a passage with several steps. */
export type PracticeItem =
  | { kind: "meaning" | "reverse"; word: string; sense: Sense; steps: [Step] }
  | { kind: "vocabulary"; questionId: string; steps: [Step] }
  | { kind: Exclude<QuestionKind, "vocabulary">; questionId: string; title?: string; passage: string; bank?: string[]; steps: Step[] }
  | { kind: "custom"; questionId: string; label: string; instructions?: string; passage?: string; steps: CustomStep[] };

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
function wordStep(kind: "meaning" | "reverse", entry: Entry, all: Entry[], random: () => number): Step | null {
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
  if (question.kind === "custom") {
    const q = question as CustomQuestion;
    const steps = q.items.map((item) => {
      const wordId = wordIds.get(item.senseId);
      return wordId ? customStep(item, wordId, random) : null;
    });
    if (steps.some((step) => !step)) return null;
    return { kind: "custom", questionId: q.id, label: q.label, instructions: q.instructions, passage: q.passage, steps: steps as CustomStep[] };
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

/** The tasks the chosen sets can offer: word tasks need four meanings, question kinds need a question. */
export function availableTasks(contents: SetContent[]): PracticeTask[] {
  const words = contents.reduce((sum, content) => sum + content.words.length, 0);
  const kinds = new Set(contents.flatMap((content) => content.questions.map((question) => question.kind)));
  return [
    ...(words >= 2 ? (["meaning", "reverse"] as const) : []),
    ...(["vocabulary", "cloze", "wordBank", "discourse", "reading", "custom"] as const).filter((kind) => kinds.has(kind)),
  ];
}

const WORD_TASKS = new Set<PracticeTask>(["meaning", "reverse"]);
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
  const questions = tasks.filter((task) => !WORD_TASKS.has(task)).map((task) => shuffle(
    contents.flatMap((content) => content.questions).filter((question) =>
      question.kind === task && sensesOf(question).some((id) => inPool.has(id)) && sensesOf(question).every((id) => wordIds.has(id))),
    random,
  ).sort((a, b) => first(a) - first(b)));
  return { pool, wordTasks: tasks.filter((task) => WORD_TASKS.has(task)), questions, wordIds };
}

/**
 * How many cards a round of these tasks can hold without asking anything
 * twice: every sense once, whichever word task asks it, and every question.
 */
export function roundCapacity(options: Omit<RoundOptions, "amount" | "random">): number {
  const { pool, wordTasks, questions } = sources({ ...options, random: () => 0 });
  return (wordTasks.length ? pool.length : 0) + questions.reduce((sum, lane) => sum + lane.length, 0);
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
  // The pool is dealt out to the word tasks in turn; a task that cannot ask a sense hands it to another.
  function* wordLane(lane: number): Generator<PracticeItem> {
    for (let at = lane; at < pool.length; at += wordTasks.length) {
      const entry = pool[at];
      for (const task of [...wordTasks.slice(lane), ...wordTasks.slice(0, lane)] as ("meaning" | "reverse")[]) {
        const step = wordStep(task, entry, all, random);
        if (step) { yield { kind: task, word: entry.word, sense: entry.sense, steps: [step] }; break; }
      }
    }
  }
  function* questionLane(lane: Question[]): Generator<PracticeItem> {
    for (const question of lane) {
      const item = questionItem(question, wordIds, gloss, random);
      if (item) yield item;
    }
  }
  const lanes = [...wordTasks.map((_, lane) => wordLane(lane)), ...questions.map(questionLane)];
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
      const senses = (next.value.steps as { senseId: string }[]).map((step) => step.senseId);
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
