/** How long the switch to a downloaded version may take before the page opens as it is. */
const SWITCH_LIMIT_MS = 3_000;
/** A page left this long may be reloaded when it is looked at again. */
const AWAY_MS = 10 * 60_000;

const supported = () => import.meta.env.PROD && "serviceWorker" in navigator;

/** Resolves once the worker has finished installing, or failed to. */
function installed(worker: ServiceWorker) {
  return new Promise<void>((resolve) => {
    const settle = () => {
      if (worker.state === "installing") return;
      worker.removeEventListener("statechange", settle);
      resolve();
    };
    worker.addEventListener("statechange", settle);
    settle();
  });
}

/** The waiting version takes over; `then` runs once it has. */
export function applyUpdate(waiting: ServiceWorker, then = () => window.location.reload()) {
  navigator.serviceWorker.addEventListener("controllerchange", then, { once: true });
  waiting.postMessage({ type: "SKIP_WAITING" });
}

/**
 * Moves into a version that was already downloaded, before anything is drawn.
 * Without one this is a local read, so it does not hold the page back.
 * Resolves when the page should open as it is.
 */
export async function takeDownloaded(): Promise<void> {
  if (!supported() || !navigator.serviceWorker.controller) return;
  const waiting = (await navigator.serviceWorker.getRegistration())?.waiting;
  if (!waiting) return;
  applyUpdate(waiting);
  await new Promise((resolve) => setTimeout(resolve, SWITCH_LIMIT_MS));
}

/**
 * Looks for a newer version behind the page and downloads it. When it is ready
 * and the page has not been touched since it opened, the page moves to it;
 * otherwise it waits for the next opening.
 */
export async function updateBehind(): Promise<void> {
  if (!supported()) return;
  const replacing = !!navigator.serviceWorker.controller;
  let touched = false;
  const touch = () => { touched = true; };
  const events = ["pointerdown", "keydown"] as const;
  for (const event of events) window.addEventListener(event, touch, { capture: true, once: true });
  try {
    const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    if (!replacing) return;
    if (!registration.installing) await registration.update();
    if (registration.installing) await installed(registration.installing);
    if (registration.waiting && !touched) applyUpdate(registration.waiting);
  } finally {
    for (const event of events) window.removeEventListener(event, touch, { capture: true });
  }
}

/** Keeps a page that stays open for days up to date, never while it is being used. */
export function watchUpdates() {
  if (!supported()) return;
  let hiddenAt = Date.now();
  // Another tab may have moved to a newer version, whose files this page no longer has.
  let stale = false;
  let controlled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (controlled) stale = true;
    controlled = true;
  });
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (stale) { window.location.reload(); return; }
    if (Date.now() - hiddenAt < AWAY_MS) return;
    const registration = await navigator.serviceWorker.getRegistration();
    if (registration?.waiting) applyUpdate(registration.waiting);
    else void registration?.update().catch(() => undefined);
  });
}
