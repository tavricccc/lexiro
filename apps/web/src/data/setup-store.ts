import { PRACTICE_TASKS, type PracticeTask } from "@lexiro/contract";
import type { Focus } from "@/domain/practice";

/** What was last practised on this device, so the next round starts from it. */
export interface Setup { tasks: PracticeTask[]; focus: Focus; includeRelations: boolean }

const KEY = "lexiro:setup";

export function loadSetup(): Setup {
  let stored: Partial<Setup> = {};
  try { stored = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { /* a setup that cannot be read is chosen again */ }
  return {
    tasks: Array.isArray(stored.tasks) ? stored.tasks.filter((task) => PRACTICE_TASKS.includes(task)) : [],
    // Starred words come and go; a round of them is asked for each time.
    focus: stored.focus === "weak" ? "weak" : "all",
    includeRelations: stored.includeRelations === true,
  };
}

export const saveSetup = (setup: Setup) => localStorage.setItem(KEY, JSON.stringify(setup));
