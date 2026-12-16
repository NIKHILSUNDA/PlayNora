"use client";
import { useEffect, useRef } from "react";

/** Re-runs fn every few seconds while the tab is visible, and when the user comes back to it. */
export function useLive(fn: () => unknown, ms = 8000) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const run = () => { if (document.visibilityState === "visible") void ref.current(); };
    const t = setInterval(run, ms);
    document.addEventListener("visibilitychange", run);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", run); };
  }, [ms]);
}
