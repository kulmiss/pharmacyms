"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useApp } from "@/components/app-context";
import { dayKey } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { viewCart, type Rules } from "./cart";
import { loadAgain, loadCounter, nowHere, sync, useSell, type Start } from "./engine";
import type { ReceiptLook } from "./receipt";

/** Loads the counter, and asks the server for news again and again. Faster when a sale waits here. */
export function useCounterNews() {
  const waits = useSell().waiting.some((w) => !w.error);
  const { user } = useApp();
  useEffect(() => {
    void loadCounter().then(() => sync().catch(() => {}));
  }, [user.id]);
  useEffect(() => {
    const go = () => {
      if (!document.hidden) void sync().catch(() => {});
    };
    const t = setInterval(go, waits ? 10_000 : 30_000);
    window.addEventListener("online", go);
    window.addEventListener("logged-in", go);
    document.addEventListener("visibilitychange", go);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", go);
      window.removeEventListener("logged-in", go);
      document.removeEventListener("visibilitychange", go);
    };
  }, [waits]);
}

/**
 * Only one window of this computer sells at a time. Two windows would show the same open sale, and without internet
 * one does not know what the other one did. "here" takes it from the other window.
 */
export function useOnlyWindow() {
  const [mine, setMine] = useState(true);
  const take = useCallback((steal: boolean) => {
    if (!navigator.locks) return () => {};
    let free = () => {};
    let left = false;
    navigator.locks
      .request("pharmacyms-counter", steal ? { steal: true } : { signal: AbortSignal.timeout(1500) }, () => {
        if (left) return;
        setMine(true);
        return new Promise<void>((ok) => (free = ok));
      })
      .catch(() => !left && setMine(false)); // another window has it, or took it
    return () => {
      left = true;
      free();
    };
  }, []);
  const [turn, setTurn] = useState(0);
  useEffect(() => take(turn > 0), [take, turn]);
  const here = async () => {
    await loadAgain();
    setTurn((n) => n + 1);
  };
  return { mine, here };
}

export const lookOf = (s: Start["settings"], logo = s.logoUrl): ReceiptLook => ({
  money: s.money,
  timeZone: s.timeZone,
  calendar: s.calendar,
  taxNumber: s.tax.number,
  taxOn: s.tax.on,
  receipt: s.receipt,
  logo,
});

/** The open sale with all its money, counted with the settings of the counter. */
export function useCart(start: Start) {
  const { cart, index, pending } = useSell();
  const s = start.settings;
  const today = dayKey(nowHere(), s.timeZone);
  const view = useMemo(() => {
    const rules: Rules = {
      tax: s.tax,
      decimals: s.money.decimals,
      blockExpired: s.blockExpired,
      maxDiscount: start.worker.maxDiscount,
    };
    return viewCart(cart, index.byId, pending, today, rules);
  }, [cart, index, pending, today, s, start.worker.maxDiscount]);
  return { cart, view, today, cash: (n: number) => formatMoney(n, s.money) };
}
