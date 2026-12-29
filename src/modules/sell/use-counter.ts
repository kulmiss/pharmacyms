"use client";
import { useEffect, useMemo } from "react";
import { useApp } from "@/components/app-context";
import { dayKey } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { viewCart, type Rules } from "./cart";
import { loadCounter, nowHere, sync, useSell, type Start } from "./engine";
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
