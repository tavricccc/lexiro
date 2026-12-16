import { describe, expect, it } from "vitest";
import { advance, choose, finished, fitRecord, lookBack, newRound, recordSteps, result, toRecord, usedBankOptions } from "@/domain/round";
import type { PracticeItem, Step } from "@/domain/practice";

const step = (answer: number) => ({ prompt: "p", options: ["a", "b", "c", "d"], answer, senseId: "s", wordId: "w" });
const items: PracticeItem[] = [
  { kind: "vocabulary", questionId: "q1", steps: [step(0)] },
  { kind: "wordBank", questionId: "q2", passage: "__1__ __2__", bank: ["a", "b", "c", "d"], steps: [step(1), step(2)] },
];

describe("a practice round", () => {
  it("reveals the answer once an option is picked", () => {
    expect(choose(newRound(items, []), 0).revealed).toBe(true);
  });

  it("keeps the first pick when picked again", () => {
    expect(choose(choose(newRound(items, []), 0), 3).choices[0]).toEqual([0]);
  });

  it("moves through a passage's steps before the next card", () => {
    let round = advance(choose(newRound(items, []), 0));
    round = advance(choose(round, 1));
    expect([round.index, round.step]).toEqual([1, 1]);
  });

  it("finishes after the last step", () => {
    let round = newRound(items, []);
    for (const pick of [0, 1, 2]) round = advance(choose(round, pick));
    expect(finished(round)).toBe(true);
  });

  it("counts right steps and lists cards with a miss", () => {
    let round = newRound(items, []);
    for (const pick of [0, 1, null]) round = advance(choose(round, pick));
    const outcome = result(round);
    expect([outcome.correct, outcome.total, outcome.missed.map((item) => item.kind)]).toEqual([2, 3, ["wordBank"]]);
  });

  it("marks bank options used on earlier blanks", () => {
    const round = advance(choose(advance(choose(newRound(items, []), 0)), 1));
    expect([...usedBankOptions(round)]).toEqual([1]);
  });
});

it("looking back walks answered steps and leaves the round alone", () => {
  const items = [{ steps: [{}, {}] }, { steps: [{}] }] as unknown as PracticeItem[];
  const round = { ...newRound(items, []), index: 1, choices: [[0, 1], []] };
  expect(lookBack(round, 0)).toBe(round);
  expect(lookBack(round, 1)).toMatchObject({ index: 0, step: 1, revealed: true });
  expect(lookBack(round, 2)).toMatchObject({ index: 0, step: 0, revealed: true });
  expect(lookBack(round, 9)).toMatchObject({ index: 0, step: 0 });
  expect(round).toMatchObject({ index: 1, step: 0, revealed: false });
});

describe("history record", () => {
  it("keeps the score, the marks and what was answered", () => {
    const played = advance(choose(advance(choose({ ...newRound(items, ["s"]), marked: ["shore"] }, 0)), 2));
    const record = toRecord(played, new Date("2026-12-07T10:00:00Z"));
    expect([record.total, record.correct, record.marked, record.choices, record.endedAt]).toEqual([3, 1, ["shore"], [[0], [2]], "2026-12-07T10:00:00.000Z"]);
  });

  it("keeps only the example a word card's review shows", () => {
    const word = { kind: "meaning" as const, word: "bank", sense: { id: "x", pos: "n.", meaning: "銀行", examples: [{ en: "one", zh: "一" }, { en: "two" }], description: undefined, supplementary: false }, steps: [{ prompt: "bank", options: ["銀行", "河"], answer: 0, senseId: "x", wordId: "w" }] as [Step] };
    const record = toRecord(newRound([word], []), new Date());
    expect(record.items[0].kind === "meaning" && record.items[0].sense.examples).toEqual([{ en: "one", zh: "一" }]);
  });
});

describe("fitting a record", () => {
  const many = (count: number, wrong: (index: number) => boolean) => {
    let played = newRound(Array.from({ length: count }, (_, index): PracticeItem => ({ kind: "vocabulary", questionId: `q${index}`, steps: [step(0)] })), []);
    for (let index = 0; index < count; index++) played = advance(choose(played, wrong(index) ? 1 : 0));
    return toRecord(played, new Date());
  };

  it("keeps a round that fits as it is", () => {
    const record = many(30, (index) => index % 3 === 0);
    expect(fitRecord(record)).toBe(record);
  });

  it("keeps the missed cards of a round too big to keep whole", () => {
    const fitted = fitRecord(many(450, (index) => index % 3 === 0));
    expect([fitted.items.length, fitted.total, recordSteps(fitted)]).toEqual([150, 450, 150]);
  });

  it("keeps the first cards of a round too big to keep whole with nothing missed", () => {
    const fitted = fitRecord(many(450, () => false));
    expect(fitted.items.length).toBe(200);
  });
});
