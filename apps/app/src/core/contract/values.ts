// Synced from the lexiro web repo by scripts/sync-core.mjs; edit there, not here.
import type { Prefs } from "./schema";

/**
 * Fixed values with no schema library behind them. Pages import these and the
 * types; only the Worker loads zod.
 */

export const SET_HUES = ["rose", "amber", "mint", "sky", "violet"] as const;
export const SET_ICONS = ["books", "graduation-cap", "briefcase", "bookmark-simple", "airplane-tilt", "newspaper"] as const;
export type SetHue = (typeof SET_HUES)[number];
export type SetIcon = (typeof SET_ICONS)[number];

export const RELATION_KINDS = ["phrase", "derivative", "synonym", "antonym"] as const;
export type RelationKind = (typeof RELATION_KINDS)[number];

/** What a preference is until the learner changes it. */
export const DEFAULT_PREFS = {
  practiceSize: 20,
  showMeanings: true,
  theme: "system",
  passageCheck: "whole",
  autoNext: false,
  agentNote: "",
} as const;
export const defaultPrefs = (): Prefs => ({ ...DEFAULT_PREFS });
