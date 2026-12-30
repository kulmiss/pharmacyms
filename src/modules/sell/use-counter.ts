"use client";
import { useEffect, useMemo, useState } from "react";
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
 * mine: null = we do not know yet. Nobody can sell until we know.
 */
export function useOnlyWindow() {
  const [mine, setMine] = useState<boolean | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let left = false;
    let free = () => {};
    const say = (v: boolean) => !left && setMine(v);
    if (!navigator.locks) {
      const t = setTimeout(() => say(true));
      return () => clearTimeout(t);
    }
    const hold = () => new Promise<void>((ok) => (left ? ok() : (free = ok)));
    // The other window sold something in the meantime: first read everything again.
    const after = async () => {
      if (left) return;
      await loadAgain();
      say(true);
      await hold();
    };
    const ask = async () => {
      if (turn) return navigator.locks.request("pharmacyms-counter", { steal: true }, after);
      const got = await navigator.locks.request("pharmacyms-counter", { ifAvailable: true }, async (lock) => {
        if (!lock) return false;
        say(true);
        await hold();
        return true;
      });
      // Maybe it is only this page from before, that is closing now.
      if (!got && !left)
        await navigator.locks.request("pharmacyms-counter", { signal: AbortSignal.timeout(1500) }, after);
    };
    ask().catch(() => say(false)); // another window has it, or took it
    return () => {
      left = true;
      free();
    };
  }, [turn]);
  return { mine, here: () => setTurn((n) => n + 1) };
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
      noDiscount: s.discounts === false,
    };
    return viewCart(cart, index.byId, pending, today, rules);
  }, [cart, index, pending, today, s, start.worker.maxDiscount]);
  return { cart, view, today, cash: (n: number) => formatMoney(n, s.money) };
}
