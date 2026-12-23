import { describe, expect, it } from "vitest";
import { emptyLearning, type SetContent, type Word } from "@lexiro/contract";
import { availableTasks, buildRound, passageParts, roundCapacity, type PracticeItem, type Step } from "@/domain/practice";
import type { CustomStep } from "@/domain/custom";

const first = (item: PracticeItem) => item.steps[0] as Step;

let seed = 1;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const word = (id: string, text: string, senses: [string, string][], starred = false, relations: Word["relations"] = []): Word => ({
  id, setId: "s", word: text, starred, updatedAt: "",
  senses: senses.map(([pos, meaning], index) => ({ id: `${id}-${index}`, pos, meaning, examples: [], description: undefined, supplementary: false })),
  relations,
});
const content = (words: Word[], questions: SetContent["questions"] = []): SetContent => ({
  set: { id: "s", name: "S", folderId: null, hue: "mint", icon: "books", order: null, createdAt: "", updatedAt: "", wordCount: words.length, questionCount: questions.length },
  words, questions,
});
const five = content([
  word("w1", "bank", [["n.", "銀行"], ["n.", "河岸"]]),
  word("w2", "river", [["n.", "河流"]]),
  word("w3", "shore", [["n.", "岸邊"]], true),
  word("w4", "run", [["v.", "跑"]]),
  word("w5", "swim", [["v.", "游泳"]]),
]);
const vocabularyOn = (id: string, senseId: string, answer: string) => ({
  id, setId: "s", kind: "vocabulary", difficulty: 1, prompt: `The _____ is here.`, options: [answer, "x", "y", "z"], answer: 0, senseId, createdAt: "", updatedAt: "",
}) as SetContent["questions"][number];
const withQuestions = content(five.words, [vocabularyOn("q1", "w1-0", "bank"), vocabularyOn("q2", "w3-0", "shore")]);
const round = (overrides: Partial<Parameters<typeof buildRound>[0]> = {}) =>
  buildRound({ contents: [five], tasks: ["meaning"], amount: 50, focus: "all", learning: emptyLearning(), random, ...overrides });

describe("practice rounds", () => {
  it("glosses every option of a word task with its word or meaning", () => {
    const owner = new Map(five.words.flatMap((w) => w.senses.map((sense) => [sense.meaning, w.word] as const)));
    for (const item of round()) first(item).options.forEach((option, index) => expect(first(item).glosses?.[index]).toBe(owner.get(option)));
    for (const item of round({ tasks: ["reverse"] })) first(item).glosses?.forEach((gloss, index) => expect(five.words.find((w) => w.word === first(item).options[index])?.senses.map((sense) => sense.meaning)).toContain(gloss));
  });

  it("gives every option of a word task the part of speech of the word behind it", () => {
    const posOf = new Map(five.words.flatMap((w) => w.senses.map((sense) => [sense.meaning, sense.pos] as const)));
    for (const item of round()) first(item).options.forEach((option, index) => expect(first(item).poses?.[index]).toBe(posOf.get(option)));
  });

  it("asks each sense once per word task", () => {
    expect(round().length).toBe(6);
  });

  it("never offers another meaning of the same word as a wrong option", () => {
    const item = round().find((entry) => first(entry).prompt === "bank")!;
    expect(first(item).options.filter((option) => option === "銀行" || option === "河岸")).toHaveLength(1);
  });

  it("puts the right answer among the options", () => {
    expect(round().every((item) => first(item).options[first(item).answer] !== undefined)).toBe(true);
  });

  it("does not offer two words sharing the asked meaning in a reverse task", () => {
    const shared = content([word("a", "big", [["adj.", "大的"]]), word("b", "large", [["adj.", "大的"]]), word("c", "red", [["adj.", "紅的"]])]);
    const items = round({ contents: [shared], tasks: ["reverse"] });
    const big = items.find((item) => first(item).prompt === "大的")!;
    expect(first(big).options.filter((option) => option === "big" || option === "large")).toHaveLength(1);
  });

  it("practises only starred words when asked to", () => {
    expect(round({ focus: "starred" }).map((item) => first(item).prompt)).toEqual(["shore"]);
  });

  it("brings the least familiar senses first", () => {
    const learning = emptyLearning();
    for (const id of ["w1-0", "w1-1", "w2-0", "w4-0", "w5-0"]) learning.senses[id] = { wordId: "", level: 3, answered: 3, correct: 3, lastDay: "2026-01-01" };
    expect(first(round({ focus: "weak", learning })[0]).senseId).toBe("w3-0");
  });

  it("interleaves tasks instead of running them in blocks", () => {
    expect(round({ tasks: ["meaning", "reverse"], amount: 4 }).map((item) => item.kind)).toEqual(["meaning", "reverse", "meaning", "reverse"]);
  });

  it("stops at the amount asked for", () => {
    expect(round({ amount: 3 })).toHaveLength(3);
  });

  it("offers question kinds only when the sets have such questions", () => {
    expect(availableTasks([five])).toEqual(["meaning", "reverse", "listening", "spelling", "match"]);
  });

  it("offers sentences to fill only when an example uses a word as it is spelled", () => {
    const withExample = (en: string) => content([word("w1", "run", [["v.", "跑"]]), word("w2", "swim", [["v.", "游泳"]])].map((entry, index) => (index ? entry : { ...entry, senses: [{ ...entry.senses[0], examples: [{ en }] }] })));
    expect([availableTasks([withExample("I run daily.")]).includes("context"), availableTasks([withExample("She was running.")]).includes("context")]).toEqual([true, false]);
  });

  it("cuts the word out of its example and says what the sentence means", () => {
    const set = content([word("w1", "run", [["v.", "跑"]]), word("w2", "swim", [["v.", "游泳"]])].map((entry) => ({ ...entry, senses: [{ ...entry.senses[0], examples: [{ en: `I ${entry.word} daily.`, zh: "每天" }] }] })));
    const [card] = round({ contents: [set], tasks: ["context"], amount: 1 });
    expect([first(card).prompt, first(card).hint, first(card).options.length]).toEqual(["I _____ daily.", "每天", 2]);
  });

  it("asks to spell the word from its meaning", () => {
    const [card] = round({ tasks: ["spelling"], amount: 1 });
    expect(card.kind === "spelling" && card.steps[0].mode === "input" && card.steps[0].accepted).toEqual([card.kind === "spelling" && card.word]);
  });

  it("pairs several words on one match card without repeating a word or a sense", () => {
    const cards = round({ tasks: ["match"] });
    const step = cards[0].steps[0] as Extract<CustomStep, { mode: "match" }>;
    expect([cards.length, new Set(step.left).size, step.left.length]).toEqual([1, 5, 5]);
  });

  it("asks every sense once when match is mixed with another word task", () => {
    const cards = round({ tasks: ["match", "meaning"] });
    const senses = cards.flatMap((card) => (card.kind === "match" ? (card.steps[0] as Extract<CustomStep, { mode: "match" }>).senses!.map((sense) => sense.senseId) : [first(card).senseId]));
    expect([...senses].sort()).toEqual(["w1-0", "w1-1", "w2-0", "w3-0", "w4-0", "w5-0"]);
  });

  it("counts match cards, not words, as what a round can hold", () => {
    expect(roundCapacity({ contents: [five], tasks: ["match"], focus: "all", learning: emptyLearning() })).toBe(1);
  });

  it("turns a shared-bank passage into one card with a step per blank", () => {
    const bank = ["bank", "river", "shore", "run", "swim", "a", "b", "c", "d", "e"];
    const withPassage = content(five.words, [{
      id: "q", setId: "s", kind: "wordBank", difficulty: 1, passage: "The __1__ and the __2__.", bank, createdAt: "", updatedAt: "",
      items: [{ id: "i1", blank: 1, answer: 0, senseId: "w1-0" }, { id: "i2", blank: 2, answer: 1, senseId: "w2-0" }],
    } as SetContent["questions"][number]]);
    const [item] = round({ contents: [withPassage], tasks: ["wordBank"] });
    expect((item.steps as Step[]).map((step) => [step.blank, step.options.length, step.options[step.answer]])).toEqual([[1, 10, "bank"], [2, 10, "river"]]);
  });

  it("asks each sense once when both word tasks are chosen", () => {
    const senses = round({ tasks: ["meaning", "reverse"] }).map((item) => first(item).senseId);
    expect([senses.length, new Set(senses).size]).toEqual([6, 6]);
  });

  it("deals no more cards than there are senses and questions, however many are asked for", () => {
    expect(round({ tasks: ["meaning", "reverse", "vocabulary"], contents: [withQuestions], amount: 50 })).toHaveLength(8);
  });

  it("deals every question when asked for all of them", () => {
    const ids = round({ tasks: ["vocabulary"], contents: [withQuestions], amount: Infinity }).map((item) => "questionId" in item && item.questionId);
    expect(ids.sort()).toEqual(["q1", "q2"]);
  });

  it("brings a new sense before a question about one already asked", () => {
    // w1-0 is the least familiar, so its word card and its question both come first in their tasks.
    const learning = emptyLearning();
    for (const id of ["w1-1", "w2-0", "w3-0", "w4-0", "w5-0"]) learning.senses[id] = { wordId: "", level: 3, answered: 3, correct: 3, lastDay: "2026-01-01" };
    const items = round({ tasks: ["meaning", "vocabulary"], contents: [withQuestions], amount: 6, focus: "weak", learning });
    expect(new Set(items.map((item) => first(item).senseId)).size).toBe(6);
  });

  it("counts how many cards the chosen tasks can deal", () => {
    expect([
      roundCapacity({ contents: [withQuestions], tasks: ["meaning", "reverse"], focus: "all", learning: emptyLearning() }),
      roundCapacity({ contents: [withQuestions], tasks: ["meaning", "vocabulary"], focus: "all", learning: emptyLearning() }),
      roundCapacity({ contents: [withQuestions], tasks: ["vocabulary"], focus: "starred", learning: emptyLearning() }),
    ]).toEqual([6, 8, 1]);
  });

  it("splits a passage into text and blank numbers", () => {
    expect(passageParts("A __1__ b __2__.")).toEqual(["A ", 1, " b ", 2, "."]);
  });

  it("includes derivatives and phrases only when includeRelations is enabled", () => {
    const textbook = content([
      word("w1", "mercy", [["n.", "仁慈"]], false, [
        { id: "r1", kind: "phrase", word: "have mercy on sb", meaning: "饒了某人", examples: [] },
        { id: "r2", kind: "derivative", word: "merciful", pos: "adj.", meaning: "仁慈的", examples: [] },
        { id: "r3", kind: "synonym", word: "kindness", pos: "n.", meaning: "仁慈", examples: [] },
        { id: "r4", kind: "antonym", word: "merciless", pos: "adj.", meaning: "無情的", examples: [] },
      ]),
      word("w2", "mineral", [["n.", "礦物"]]),
    ]);
    const without = round({ contents: [textbook], includeRelations: false }).map((item) => first(item).senseId).sort();
    const withRels = round({ contents: [textbook], includeRelations: true }).map((item) => first(item).senseId).sort();
    expect(without).toEqual(["w1-0", "w2-0"]);
    expect(withRels).toEqual(["r1", "r2", "w1-0", "w2-0"]);
  });
});
