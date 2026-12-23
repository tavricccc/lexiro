import { useEffect, useState, type ReactNode } from "react";
import { takeDownloaded, updateBehind, watchUpdates } from "./update";

/** Opens the app at once, in the newest version already downloaded, and looks for a newer one behind it. */
export function UpdateGate({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(!import.meta.env.PROD || !navigator.serviceWorker?.controller);
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    let cancelled = false;
    void takeDownloaded().catch(() => undefined).then(() => {
      if (cancelled) return;
      setOpen(true);
      watchUpdates();
      void updateBehind().catch(() => undefined);
    });
    return () => { cancelled = true; };
  }, []);
  if (open) return children;
  return (
    <div className="launch-canvas fixed inset-0 grid place-items-center">
      <img alt="Lexiro" className="update-mark size-24 rounded-[22.37%]" src="/icons/icon-192.png" />
    </div>
  );
}
