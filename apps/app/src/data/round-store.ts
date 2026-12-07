import type { PracticeItem } from "@/core/domain/practice";
import type { Round } from "@/core/domain/round";
import { syncStorage } from "@/platform/install";
import { currentAccount } from "./auth";

/**
 * The round in progress, kept on this device so a relaunch resumes it. Its
 * cards are written once, when it starts; every answer rewrites only where
 * the round stands, so a round of a whole set stays quick to answer.
 */
const uid = () => currentAccount()?.uid ?? "";
const stateKey = () => `lexiro:round:${uid()}`;
const cardsKey = () => `lexiro:round-cards:${uid()}`;

type State = Omit<Round, "items"> & { items?: PracticeItem[] };
interface Cards {
  id: string;
  items: PracticeItem[];
}

const parse = <T>(text: string | null): T | null => {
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
  const found = parse<Cards>(syncStorage.getItem(cardsKey()));
  if (found?.id !== id || !Array.isArray(found.items)) return null;
  cards = { ...found, key: cardsKey() };
  return found.items;
}

export function loadRound(): Round | null {
  const state = parse<State>(syncStorage.getItem(stateKey()));
  if (!state?.id) return null;
  // A round saved whole, before the cards were kept apart.
  const items = Array.isArray(state.items) ? state.items : cardsOf(state.id);
  return items?.length ? { ...state, items } : null;
}

export function saveRound(round: Round): void {
  const { items, ...state } = round;
  if (cards?.id !== round.id || cards.key !== cardsKey()) {
    syncStorage.setItem(cardsKey(), JSON.stringify({ id: round.id, items }));
    cards = { id: round.id, items, key: cardsKey() };
  }
  syncStorage.setItem(stateKey(), JSON.stringify(state));
}

export function clearRound(): void {
  syncStorage.removeItem(stateKey());
  syncStorage.removeItem(cardsKey());
  cards = null;
}
