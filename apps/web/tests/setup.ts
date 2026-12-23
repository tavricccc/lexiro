import "@testing-library/jest-dom/vitest";

// jsdom has no media queries: a wide viewport that asks for less motion.
window.matchMedia ??= ((query: string) => ({ matches: query.includes("reduced-motion"), media: query, addEventListener() {}, removeEventListener() {} })) as never;

// From version 25 Node has a `localStorage` of its own, empty without a file
// to back it, which hides jsdom's.
const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
if (jsdom && !globalThis.localStorage)
  for (const name of ["localStorage", "sessionStorage"] as const)
    Object.defineProperty(globalThis, name, { configurable: true, value: jsdom.window[name] });
