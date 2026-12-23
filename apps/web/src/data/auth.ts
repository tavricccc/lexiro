import { useSyncExternalStore } from "react";
import { isConfigured, mockAccount, mockEnabled } from "./config";

export interface Account {
  uid: string;
  name: string;
  email: string;
  photo: string | null;
}
type State = { ready: boolean; account: Account | null };
type Firebase = typeof import("./firebase");

/** Who was signed in when the app was last open, so it opens before Firebase has loaded and answered. */
const REMEMBERED = "lexiro:account";
function remembered(): Account | null {
  try { return JSON.parse(localStorage.getItem(REMEMBERED) ?? "null") as Account | null; } catch { return null; }
}
function remember(account: Account | null) {
  try {
    if (account) localStorage.setItem(REMEMBERED, JSON.stringify(account));
    else localStorage.removeItem(REMEMBERED);
  } catch { /* without storage the next opening waits for Firebase */ }
}

const known = mockEnabled ? mockAccount : isConfigured() ? remembered() : null;
let state: State = { ready: known !== null, account: known };
const listeners = new Set<() => void>();
const sameAccount = (a: Account | null, b: Account | null) => JSON.stringify(a) === JSON.stringify(b);

function settle(account: Account | null) {
  remember(account);
  if (state.ready && sameAccount(state.account, account)) return;
  state = { ready: true, account };
  for (const listener of listeners) listener();
}

let firebase: Firebase | null = null;
let loading: Promise<Firebase | null> | null = null;
/** The Firebase half, loaded once; null when this build has no sign-in configured. */
function loadFirebase(): Promise<Firebase | null> {
  if (!isConfigured()) return Promise.resolve(null);
  loading ??= import("./firebase").then((module) => {
    firebase = module;
    module.watchAccount(settle);
    return module;
  }).catch((reason) => {
    loading = null;
    throw reason;
  });
  return loading;
}

// With nobody remembered the first screen depends on Firebase, so it is fetched right away.
if (!known) loadFirebase().catch(() => undefined);

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!mockEnabled) void loadFirebase().then((module) => { if (!module) settle(null); }, () => undefined);
  return () => listeners.delete(listener);
}

/** The signed-in account, and whether it is known yet. */
export function useAuth(): State {
  return useSyncExternalStore(subscribe, () => state, () => state);
}
export const currentAccount = () => state.account;

export async function signIn(): Promise<void> {
  // Without a wait when it is loaded, so the browser still counts the popup as the click's.
  const target = firebase ?? await loadFirebase();
  if (!target) throw new Error("Lexiro 尚未設定登入服務。");
  await target.signIn();
}

export async function signOut(): Promise<void> {
  await (await loadFirebase())?.signOut();
}

/** An ID token for the Worker; `fresh` forces a new one. */
export async function idToken(fresh = false): Promise<string | null> {
  if (mockEnabled) return "mock";
  return (await (await loadFirebase())?.idToken(fresh)) ?? null;
}

/** Signs in again, runs `erase` and deletes the Firebase user (see firebase.ts). */
export async function deleteAccount(erase: () => Promise<void>): Promise<void> {
  await (await loadFirebase())?.deleteAccount(erase);
}
