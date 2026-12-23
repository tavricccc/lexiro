import { describe, expect, it } from "vitest";
import type { Question, SetContent } from "@lexiro/contract";
import type { CustomStep } from "@/domain/custom";
import { buildExam, clock, examMinutes, examParts, examScore, stepScore } from "@/domain/exam";
import type { PracticeItem } from "@/domain/practice";

const stamp = { setId: "set", difficulty: 2 as const, createdAt: "", updatedAt: "", explanation: undefined };
const vocabulary = (index: number): Question => ({ ...stamp, id: `v${index}`, kind: "vocabulary", prompt: "a _____ b", options: ["a", "b", "c", "d"], answer: 0, senseId: "s1" });
const reading: Question = { ...stamp, id: "r", kind: "reading", title: undefined, passage: "text", items: ["i1", "i2", "i3"].map((id) => ({ id, prompt: "q", options: ["a", "b", "c", "d"], answer: 1, senseId: "s1", explanation: undefined })) };
const content = (questions: Question[]): SetContent => ({
  set: { id: "set", name: "S", folderId: null, hue: "mint", icon: "books", order: null, createdAt: "", updatedAt: "", wordCount: 1, questionCount: questions.length },
  words: [{ id: "w1", setId: "set", word: "word", starred: false, updatedAt: "", senses: [{ id: "s1", pos: "n.", meaning: "字", examples: [], description: undefined, supplementary: false }], relations: [] }],
  questions,
});
const twelve = content([reading, ...Array.from({ length: 12 }, (_, index) => vocabulary(index))]);

describe("a mock exam paper", () => {
  it("takes the official number of each part, in paper order", () => {
    expect(buildExam([twelve]).map((item) => item.kind)).toEqual([...Array.from({ length: 10 }, () => "vocabulary"), "reading"]);
  });

  it("says what the sets still lack", () => {
    const parts = examParts([twelve]);
    expect([parts.find((part) => part.kind === "vocabulary"), parts.find((part) => part.kind === "reading"), parts.find((part) => part.kind === "writing")])
      .toEqual([{ kind: "vocabulary", count: 10, have: 10 }, { kind: "reading", count: 3, have: 1 }, { kind: "writing", count: 1, have: 0 }]);
  });

  it("gives a minute for each point", () => {
    expect(examMinutes(buildExam([twelve]))).toBe(16);
  });
});

describe("official scoring", () => {
  const multiple: CustomStep = { mode: "multiple", prompt: "p", senseId: "s", wordId: "w", options: ["a", "b", "c", "d", "e"], answers: [0, 1] };

  it("takes two fifths off a five-option 多選 for each option judged wrongly", () => {
    expect([stepScore(multiple, [0, 1]), stepScore(multiple, [0]), stepScore(multiple, [0, 2]), stepScore(multiple, [2, 3, 4])]).toEqual([1, 0.6, 0.2, 0]);
  });

  it("gives nothing for a 多選 left open", () => {
    expect(stepScore(multiple, null)).toBe(0);
  });

  it("adds up points by part and tells what still waits for a score", () => {
    const writing: PracticeItem = { kind: "translation", questionId: "t", steps: [0, 1].map(() => ({ mode: "write" as const, prompt: "p", senseId: "s", wordId: "w", reference: ["r"] })) };
    expect(examScore({ items: [{ kind: "mixed", questionId: "m", steps: [multiple] }, writing], choices: [[[0]], [{ text: "x", score: 0.5 }, { text: "y", score: null }]] })).toEqual({ points: 12, earned: 4.4, waiting: 1 });
  });
});

it("shows hours only when there are some", () => {
  expect([clock(59), clock(6000)]).toEqual(["0:59", "1:40:00"]);
});
