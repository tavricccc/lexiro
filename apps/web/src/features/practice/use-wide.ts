import { useSyncExternalStore } from "react";

const WIDE = "(min-width: 768px)";

/** Room for the question beside its answers (Tailwind's md). */
export function useWide() {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia?.(WIDE);
      query?.addEventListener("change", changed);
      return () => query?.removeEventListener("change", changed);
    },
    () => window.matchMedia?.(WIDE)?.matches ?? false,
  );
}
