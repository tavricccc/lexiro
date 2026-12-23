import { describe, expect, it } from "vitest";
import { advance, check, choose, fill, finished, fitRecord, goToCard, handIn, lookBack, newAnswers, newRound, openSteps, recordSteps, result, resume, scoreWritten, swap, toRecord, type Round } from "@/domain/round";
import type { Choice } from "@/domain/custom";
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

  it("goes on to the next card once a passage is checked", () => {
    const round = advance(check(advance(choose(newRound(items, []), 0))));
    expect(finished(round)).toBe(true);
  });

  it("counts right steps and lists cards with a miss", () => {
    const outcome = result(check(fill(advance(choose(newRound(items, []), 0)), 0, 1)));
    expect([outcome.correct, outcome.total, outcome.missed.map((item) => item.kind)]).toEqual([2, 3, ["wordBank"]]);
  });

  it("counts a written answer without a score as waiting, neither right nor missed", () => {
    const write = { mode: "write" as const, prompt: "p", senseId: "s", wordId: "w", reference: ["r"] };
    const items = [{ kind: "translation" as const, questionId: "t", steps: [write, write] }];
    expect(result({ items, choices: [[{ text: "x", score: 1 }, { text: "y", score: null }]] })).toEqual({ total: 2, correct: 1, waiting: 1, missed: [] });
  });
});

describe("a passage answered as a whole", () => {
  const passage = (check?: "each") => newRound([items[1]], [], { check });
  const held = (round: Round) => round.choices[0];

  it("takes its blanks in any order", () => {
    const round = fill(fill(passage(), 1, 2), 0, 1);
    expect([held(round), round.revealed]).toEqual([[1, 2], false]);
  });

  it("moves an option already used to the blank it is put in", () => {
    expect(held(fill(fill(passage(), 0, 3), 1, 3))).toEqual([null, 3]);
  });

  it("swaps what two blanks hold", () => {
    expect(held(swap(fill(fill(passage(), 0, 2), 1, 1), 0, 1))).toEqual([1, 2]);
  });

  it("picks out the next open blank, going round to the first", () => {
    expect(fill(passage(), 1, 2, true).step).toBe(0);
  });

  it("counts what is still open as skipped when the answers are shown", () => {
    const round = check(fill(passage(), 1, 2));
    expect([held(round), round.step]).toEqual([[null, 2], 0]);
  });

  it("closes each blank as it is filled when checked one by one", () => {
    const round = fill(passage("each"), 0, 3);
    expect([held(fill(round, 0, 1)), held(fill(round, 1, 3))]).toEqual([[3, null], [3, null]]);
  });

  it("is looked back at as one step", () => {
    const round = advance(check(passage()));
    expect(lookBack({ ...round, items: [...round.items, items[0]], choices: [...round.choices, []] }, 1)).toMatchObject({ index: 0, revealed: true });
  });

  it("goes on from where a round saved by an older version stood", () => {
    const { shown: _shown, ...old } = passage();
    const round = resume({ ...old, step: 1, choices: [[0]] } as unknown as Round);
    expect([round.step, openSteps(round), held(fill(round, 0, 1))]).toEqual([1, [1], [0]]);
  });
});

describe("what a round records", () => {
  const written = { mode: "write" as const, prompt: "p", senseId: "s", wordId: "w", reference: ["r"] };
  const play = (round: Round, ...changes: ((round: Round) => Round)[]) => {
    const recorded: boolean[] = [];
    for (const change of changes) {
      const after = change(round);
      recorded.push(...newAnswers(round, after).map((answer) => answer.correct));
      round = after;
    }
    return recorded;
  };

  it("records every blank of a passage once, when it is checked", () => {
    expect(play(newRound([items[1]], []), (round) => fill(round, 0, 1), check, advance)).toEqual([true, false]);
  });

  it("does not record again what an older version already recorded", () => {
    const { shown: _shown, ...old } = newRound([items[1]], []);
    expect(play(resume({ ...old, step: 1, choices: [[1]] } as unknown as Round), check, advance)).toEqual([false]);
  });

  it("records each word of a match card by its own pair", () => {
    const step = { mode: "match" as const, prompt: "", senseId: "a", wordId: "wa", left: ["a", "b"], right: ["B", "A"], match: [1, 0], senses: [{ senseId: "a", wordId: "wa" }, { senseId: "b", wordId: "wb" }] };
    expect(play(newRound([{ kind: "match", steps: [step] }], []), (round) => choose(round, [1, 1]))).toEqual([true, false]);
  });

  it("records a written answer only once it has a score", () => {
    const round = newRound([{ kind: "translation", questionId: "q", steps: [written] }], []);
    const answer: Choice = { text: "hello", score: null };
    expect(play(round, (current) => choose(current, answer), (current) => scoreWritten(current, 0, 0, 1), advance)).toEqual([true]);
  });
});

describe("a mock exam", () => {
  const exam = () => newRound(items, [], { exam: { minutes: 10, spent: 0 } });

  it("lets every answer be changed and shows none", () => {
    const round = goToCard(fill(goToCard(fill(exam(), 0, 3), 1), 0, 1), 0);
    const changed = fill(round, 0, 0);
    expect([changed.choices[0], changed.revealed]).toEqual([[0], false]);
  });

  it("records only what was answered, once it is handed in", () => {
    const round = fill(exam(), 0, 0);
    expect([newAnswers(exam(), round), newAnswers(round, handIn(round)).map((answer) => answer.correct)]).toEqual([[], [true]]);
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
    const played = advance(check(fill(advance(choose({ ...newRound(items, ["s"]), marked: ["shore"] }, 0)), 0, 2)));
    const record = toRecord(played, new Date("2026-12-07T10:00:00Z"));
    expect([record.total, record.correct, record.marked, record.choices, record.endedAt]).toEqual([3, 1, ["shore"], [[0], [2, null]], "2026-12-07T10:00:00.000Z"]);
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
