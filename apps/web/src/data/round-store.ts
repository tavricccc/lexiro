import { useSyncExternalStore } from "react";
import type { PracticeItem } from "@/domain/practice";
import type { Round } from "@/domain/round";
import { currentAccount } from "./auth";

/**
 * The round in progress, kept on this device so a reload or a crash resumes
 * it. Its cards are written once, when it starts; every answer rewrites only
 * where the round stands, so a round of a whole set stays quick to answer.
 */
const uid = () => currentAccount()?.uid ?? "";
const stateKey = () => `lexiro:round:${uid()}`;
const cardsKey = () => `lexiro:round-cards:${uid()}`;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

type State = Omit<Round, "items"> & { items?: PracticeItem[] };
interface Cards { id: string; items: PracticeItem[] }

const stored = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const parse = <T,>(text: string | null): T | null => {
  try {
    return JSON.parse(text ?? "null") as T | null;
  } catch {
    return null;
  }
};

/** The cards last read or written, so answering never parses them again. */
let cards: (Cards & { key: string }) | null = null;
function cardsOf(id: string): PracticeItem[] | null {
  if (cards?.id === id && cards.key === cardsKey()) return cards.items;
  const found = parse<Cards>(stored(cardsKey()));
  if (found?.id !== id || !Array.isArray(found.items)) return null;
  cards = { ...found, key: cardsKey() };
  return found.items;
}

function assemble(text: string | null): Round | null {
  const state = parse<State>(text);
  if (!state?.id) return null;
  // A round saved whole, before the cards were kept apart.
  const items = Array.isArray(state.items) ? state.items : cardsOf(state.id);
  return items?.length ? { ...state, items } : null;
}

export const loadRound = () => assemble(stored(stateKey()));

export function saveRound(round: Round) {
  const { items, ...state } = round;
  if (cards?.id !== round.id || cards.key !== cardsKey()) {
    localStorage.setItem(cardsKey(), JSON.stringify({ id: round.id, items }));
    cards = { id: round.id, items, key: cardsKey() };
  }
  localStorage.setItem(stateKey(), JSON.stringify(state));
  changed();
}

export function clearRound() {
  localStorage.removeItem(stateKey());
  localStorage.removeItem(cardsKey());
  cards = null;
  changed();
}

// One assembled round per stored state, so a screen that has nothing new does not render again.
let seen: { text: string | null; round: Round | null } = { text: null, round: null };
function current() {
  const text = stored(stateKey());
  if (text !== seen.text) seen = { text, round: assemble(text) };
  return seen.round;
}

/** The round in progress as it stands, for screens that stay open beneath it. */
export const useSavedRound = () => useSyncExternalStore((listener) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}, current);
