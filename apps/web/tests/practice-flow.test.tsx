import { cleanup, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, test, expect, vi } from "vitest";
globalThis.IntersectionObserver ??= class { observe() {} disconnect() {} unobserve() {} } as never;
window.scrollTo = () => {};
const content = (id: string) => ({ set: { id, name: id }, words: [1, 2, 3, 4].map((n) => ({ id: `${id}w${n}`, word: `w${n}`, starred: false, senses: [{ id: `${id}s${n}`, pos: "n.", meaning: `m${n}`, description: "", examples: [] }] })), questions: [] });
vi.mock("@/data/api", () => ({ api: vi.fn(async (path: string) => content(path.split("/").pop()!)) }));
vi.mock("@/data/queries", () => ({
  keys: { set: (id: string) => ["set", id] },
  setQuery: (id: string) => ({ queryKey: ["set", id], queryFn: async () => content(id) }),
  useLibrary: () => ({ data: { sets: [{ id: "a", name: "A", wordCount: 4, questionCount: 0 }] } }),
  usePrefs: () => ({ data: { practiceSize: 20 } }),
  useRevisionWatch: () => {},
}));
vi.mock("@/data/prefs", () => ({ useThemeSync: () => {} }));
vi.mock("@/data/learning", () => ({ useLearning: () => ({ learning: { senses: {}, days: {} } }), recordAnswer: () => {}, useAnswerFlush: () => {}, usePendingAnswers: () => 0 }));
vi.mock("@/features/library/library-page", () => ({ orderedSets: (sets: unknown[]) => sets }));
afterEach(cleanup);

// The setup page once re-rendered without end (useQueries gives a new array
// every render), which froze the tap on 開始練習 and 繼續.
test("start goes to the run page", async () => {
  const { WorkspaceShell } = await import("@/app/shell");
  const { default: SetupPage } = await import("@/features/practice/setup-page");
  const { default: RunPage } = await import("@/features/practice/run-page");
  const router = createMemoryRouter([{ path: "/app", Component: WorkspaceShell, children: [{ path: "practice", Component: SetupPage }, { path: "practice/run", Component: RunPage }] }], { initialEntries: ["/app/practice?set=a"] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  const start = await screen.findByRole("button", { name: /開始練習/ });
  await waitFor(() => expect(start).toBeEnabled());
  fireEvent.click(start);
  await waitFor(() => expect(router.state.location.pathname).toBe("/app/practice/run"));
  expect(await screen.findByText("看答案")).toBeInTheDocument();
});

async function renderSetup(entry: string) {
  const { default: SetupPage } = await import("@/features/practice/setup-page");
  const router = createMemoryRouter([{ path: "/app/practice", Component: SetupPage }, { path: "/app/practice/run", Component: () => null }], { initialEntries: [entry] });
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
  return router;
}

// Asking for more cards than a set has once dealt the same card again.
test("the amount never offers more cards than the set holds, and all of them is a choice", async () => {
  await renderSetup("/app/practice?set=a");
  const amounts = await screen.findByRole("tablist", { name: "題數" });
  await waitFor(() => expect(amounts).toHaveTextContent("全部 4"));
  const tabs = Array.from(amounts.querySelectorAll("[role=tab]")).map((tab) => tab.textContent);
  expect(tabs).toEqual(["全部 4"]);
  expect(screen.getByRole("tab", { name: "全部 4" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("button", { name: /開始練習/ })).toBeEnabled();
});

test("a round with nothing to ask says so before it starts", async () => {
  await renderSetup("/app/practice?set=a&focus=starred");
  expect(await screen.findByText("選的單字集裡沒有標星的單字。")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /開始練習/ })).toBeDisabled();
});
