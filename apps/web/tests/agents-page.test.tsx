import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AGENT_EXAMPLES } from "@/domain/agent-examples";

globalThis.IntersectionObserver ??= class { observe() {} disconnect() {} unobserve() {} } as never;
const request = vi.hoisted(() => vi.fn());
vi.mock("@/data/api", () => ({
  api: request,
  errorMessage: String,
  setRevisionListener: () => {},
  setProgressListener: () => {},
}));
vi.mock("@/ui/offline-banner", () => ({ useOnline: () => true }));

async function open() {
  const { default: Page } = await import("@/features/me/agents-page");
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={createMemoryRouter([{ path: "/app/me/agents", Component: Page }], { initialEntries: ["/app/me/agents"] })} /></QueryClientProvider>);
}

beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (path: string, init?: { json?: object }) => (path === "/prefs" ? { agentNote: "", ...init?.json } : { connections: [] }));
});
afterEach(cleanup);

test("the agent page shows what to say to a newly connected assistant", async () => {
  await open();
  expect(await screen.findByText(AGENT_EXAMPLES[0].prompt)).toBeInTheDocument();
});

test("copying an example puts its exact words on the clipboard", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  await open();
  fireEvent.click(await screen.findByRole("button", { name: `複製「${AGENT_EXAMPLES[1].title}」的說法` }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(AGENT_EXAMPLES[1].prompt));
});

test("a saved preference reaches the account without touching the other settings", async () => {
  await open();
  fireEvent.change(await screen.findByLabelText(/出題偏好/), { target: { value: "多一點改錯" } });
  fireEvent.click(await screen.findByRole("button", { name: "儲存" }));
  await waitFor(() => expect(request).toHaveBeenCalledWith("/prefs", { method: "PUT", json: { agentNote: "多一點改錯" } }));
});
