import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PracticeItem } from "@/domain/practice";
import { newRound, type Round } from "@/domain/round";

const recorded = vi.hoisted(() => [] as { correct: boolean }[]);
vi.mock("@/data/auth", () => ({ currentAccount: () => ({ uid: "u" }) }));
vi.mock("@/data/learning", () => ({ recordAnswer: (answer: { correct: boolean }) => recorded.push(answer) }));

const bank = ["alpha", "beta", "gamma"];
const passage: PracticeItem = {
  kind: "wordBank", questionId: "q", passage: "One __1__ two __2__ three.", bank,
  steps: [0, 1].map((answer) => ({ prompt: "", options: bank, answer, blank: answer + 1, senseId: "s", wordId: "w", explanation: `because ${answer + 1}` })),
};

async function run(options: Parameters<typeof newRound>[2] = {}) {
  localStorage.setItem("lexiro:round:u", JSON.stringify(newRound([passage, passage], ["set"], options)));
  const { default: RunPage } = await import("@/features/practice/run-page");
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter([{ path: "/", Component: RunPage }, { path: "/app/practice", Component: () => null }])} /></QueryClientProvider>);
}
const blank = (number: number) => screen.getByRole("button", { name: new RegExp(`^第 ${number} 格`) });
const option = (word: string) => within(screen.getByRole("group", { name: "選項" })).getByRole("button", { name: new RegExp(word) });
const saved = () => JSON.parse(localStorage.getItem("lexiro:round:u")!) as Round;

beforeEach(() => { recorded.length = 0; localStorage.clear(); });
afterEach(cleanup);

test("blanks are filled in any order and checked together", async () => {
  await run();
  fireEvent.click(blank(2));
  fireEvent.click(option("beta"));
  expect(screen.getByRole("button", { name: "還有 1 格" })).toBeDisabled();
  fireEvent.click(option("alpha"));
  fireEvent.click(screen.getByRole("button", { name: "對答案" }));
  expect(await screen.findByText("2 / 2")).toBeInTheDocument();
  expect(recorded.map((answer) => answer.correct)).toEqual([true, true]);
});

test("tapping the option a blank holds takes it out again", async () => {
  await run();
  fireEvent.click(option("alpha"));
  fireEvent.click(blank(1));
  fireEvent.click(option("alpha"));
  expect(blank(1)).toHaveAccessibleName("第 1 格");
});

test("letters fill the picked blank and Enter checks", async () => {
  await run();
  fireEvent.keyDown(document.body, { key: "b" });
  fireEvent.keyDown(document.body, { key: "a" });
  fireEvent.keyDown(document.body, { key: "Enter" });
  expect(await screen.findByText("0 / 2")).toBeInTheDocument();
});

test("a half-filled passage is there after a reload", async () => {
  await run();
  fireEvent.click(option("gamma"));
  expect(saved().choices[0]).toEqual([2, null]);
});

test("checked blank by blank, a wrong pick shows its answer at once", async () => {
  await run({ check: "each" });
  fireEvent.click(option("gamma"));
  expect(blank(1)).toHaveTextContent("alpha");
  expect(recorded.map((answer) => answer.correct)).toEqual([false]);
});

test("an exam shows no answer until it is handed in", async () => {
  await run({ exam: { minutes: 10, spent: 0 } });
  fireEvent.click(option("alpha"));
  expect(screen.queryByRole("button", { name: "看答案" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "交卷" }));
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "交卷" }));
  expect(await screen.findByText("模擬考")).toBeInTheDocument();
  expect(recorded.map((answer) => answer.correct)).toEqual([true]);
});
