"use client";
import { useEffect } from "react";

const AGAIN_MS = 30 * 60_000;
/** This computer keeps the page for "no internet". After an update of the system it gets the new one. */
export function useKeepPage(on: boolean) {
  useEffect(() => {
    if (!on || !("serviceWorker" in navigator)) return;
    let first = true;
    const go = async () => {
      if (!navigator.onLine) return;
      const had = await navigator.serviceWorker.getRegistration("/");
      const reg = await navigator.serviceWorker.register("/counter-sw.js", { scope: "/" });
      if (had?.active) had.active.postMessage("keep");
      if (!first) await reg.update();
      first = false;
    };
    const run = () => void go().catch(() => {});
    run();
    const t = setInterval(run, AGAIN_MS);
    return () => clearInterval(t);
  }, [on]);
}
