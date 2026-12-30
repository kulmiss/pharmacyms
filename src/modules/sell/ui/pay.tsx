"use client";
import { useState } from "react";
import { Banknote, Landmark, Smartphone, X } from "lucide-react";
import { Alert, Button, Field, Input, Modal, clsx, useToast } from "@/components/ui";
import { errorText } from "@/lib/client";
import { markAll } from "@/lib/cursor";
import { formatAmount, formatMoney, typedNumber } from "@/lib/money";
import { cashIdeas, payPlan, SCANNED, type CartView, type PlacePay } from "../cart";
import { finishSale, newId, sellState, SoldAlready, useSell, type Start } from "../engine";
import type { SavedReceipt } from "../idb";

/** Enter in a text box does the main thing of the window. */
export const onEnter = (go: () => void) => (e: React.KeyboardEvent) => {
  if (e.key !== "Enter" || e.nativeEvent.isComposing || !(e.target instanceof HTMLInputElement)) return;
  e.preventDefault();
  go();
};

export type Finished = { receipt: SavedReceipt; change: number };

/** Cash is ready at once: type what the customer gives, press Enter. Mobile money and bank: one tap, then the number. */
export function PayWindow({
  view,
  start,
  stop,
  onClose,
  onDone,
}: {
  view: CartView;
  start: Start;
  /** Why this sale cannot be paid now. News can come while this window is open: the owner turned the product off. */
  stop: string | null;
  onClose: () => void;
  onDone: (f: Finished) => void;
}) {
  const s = start.settings;
  const { decimals } = s.money;
  const { money } = view;
  const [places, setPlaces] = useState<PlacePay[]>([]);
  const [given, setGiven] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const { index } = useSell();
  const plan = payPlan(money.total, places, given, decimals);
  const show = (n: number) => formatMoney(n, s.money);
  const all = [
    ...s.places.mobile.map((p) => ({ ...p, kind: "MOBILE" as const })),
    ...s.places.bank.map((p) => ({ ...p, kind: "BANK" as const })),
  ];
  const addPlace = (p: (typeof all)[number]) => {
    setError(null);
    setPlaces((l) => [
      ...l,
      {
        key: newId(),
        kind: p.kind,
        placeId: p.id,
        name: p.name,
        amount: String(payPlan(money.total, l, "", decimals).cash || ""),
        number: "",
      },
    ]);
  };
  const setPlace = (key: string, patch: Partial<PlacePay>) =>
    setPlaces((l) => l.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  const finish = async () => {
    if (busy) return;
    if (stop) return setError(stop);
    if (plan.cash > 0 && index.byBarcode.has(given.trim())) return setError(SCANNED);
    if (plan.problem) return setError(plan.problem);
    setBusy(true);
    setError(null);
    try {
      const { cart } = sellState();
      const payments = [
        ...(plan.cash > 0
          ? [{ kind: "CASH" as const, name: "Cash", amount: plan.cash, given: plan.given, number: "" }]
          : []),
        ...places.map((p) => ({
          kind: p.kind,
          placeId: p.placeId,
          name: p.name,
          amount: typedNumber(p.amount, decimals)!, // as payPlan reads it: "1,000" is a thousand
          number: p.number.trim(),
        })),
      ];
      const done = await finishSale(
        {
          lines: view.lines.map((l) => ({
            productId: l.line.productId,
            unitSize: l.line.size,
            qty: l.line.qty,
            price: l.price,
            taxPercent: l.taxPercent,
            name: l.product!.name,
            unitName: l.unit!.name,
            batchId: l.line.batchId,
            expiredOk: !!l.line.expiredOk && !!l.expired,
          })),
          discount: money.discount,
          discountWhy: money.discount ? cart.off.why.trim() : "",
          approval: view.approved
            ? { id: cart.approval!.id, token: cart.approval!.token, sealed: cart.approval!.sealed }
            : null,
          tax: { name: s.tax.on ? s.tax.name : "", inside: s.tax.inside },
          total: money.total,
          payments,
        },
        {
          worker: start.worker.name,
          pharmacy: s.name,
          branch: start.branch,
          lines: view.lines.map((l, i) => ({
            name: l.product!.name,
            unitName: l.unit!.name,
            qty: l.line.qty,
            price: l.price,
            gross: money.lines[i].gross,
          })),
          subtotal: money.subtotal,
          discount: money.discount,
          tax: money.tax,
          taxName: s.tax.on ? s.tax.name : "",
          taxInside: s.tax.inside,
          total: money.total,
          payments: payments.map((p) => ({
            name: p.name,
            amount: p.amount,
            given: "given" in p ? p.given! : 0,
            number: p.number,
          })),
        },
      );
      onDone({ receipt: done.receipt, change: plan.change });
    } catch (e) {
      // There is nothing to pay any more, so this window closes. The words must stay on the screen.
      if (e instanceof SoldAlready) {
        toast.error(e.message);
        return onClose();
      }
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      title="Payment"
      cancel="Back"
      footer={
        <Button size="lg" loading={busy} onClick={finish} data-testid="finish">
          Finish the sale
        </Button>
      }
    >
      {/* data-now: what is typed here is not lost work, so Esc closes at once. Enter finishes the sale. */}
      <div className="space-y-4" data-now onKeyDown={onEnter(finish)}>
        <div className="rounded-xl bg-slate-100 px-4 py-3 text-center dark:bg-slate-800">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500">To pay</div>
          <div className="text-3xl font-bold tabular-nums" data-testid="to-pay">
            {show(money.total)}
          </div>
        </div>
        {view.papers.length > 0 && (
          <Alert kind="warn">
            Look at the doctor&apos;s paper for: <b>{view.papers.join(", ")}</b>
          </Alert>
        )}
        {error && <Alert kind="danger">{error}</Alert>}
        {plan.cash > 0 && (
          <div>
            <Field
              label={
                places.length ? `The rest in cash: ${show(plan.cash)}. The customer gives:` : "Cash: the customer gives"
              }
            >
              <Input
                key={places.length ? "rest" : "all"}
                autoFocus
                inputMode="decimal"
                data-testid="given"
                className="input h-14! text-2xl! font-semibold"
                placeholder={formatAmount(plan.cash, decimals)}
                value={given}
                onChange={(e) => {
                  setGiven(e.target.value);
                  setError(null);
                }}
              />
            </Field>
            <div className="mt-2 flex flex-wrap gap-2">
              <Idea onClick={() => setGiven("")} on={!given.trim()}>
                Exact
              </Idea>
              {cashIdeas(plan.cash).map((n) => (
                <Idea key={n} onClick={() => setGiven(String(n))} on={plan.given === n}>
                  {formatAmount(n, decimals)}
                </Idea>
              ))}
            </div>
            {plan.change > 0 && (
              <div className="mt-3 flex items-center justify-between rounded-xl border-2 border-emerald-500 px-4 py-2">
                <span className="font-medium">Give back</span>
                <span className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {show(plan.change)}
                </span>
              </div>
            )}
          </div>
        )}
        {places.map((p) => (
          <div key={p.key} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <div className="mb-2 flex items-center gap-2 font-medium">
              {p.kind === "BANK" ? <Landmark className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <button
                type="button"
                aria-label={`Take out ${p.name}`}
                onClick={() => setPlaces((l) => l.filter((x) => x.key !== p.key))}
                className="tap rounded p-1 text-slate-400 hover:text-red-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="How much">
                <Input
                  inputMode="decimal"
                  value={p.amount}
                  onFocus={markAll}
                  onChange={(e) => setPlace(p.key, { amount: e.target.value })}
                />
              </Field>
              <Field label="Payment number">
                <Input
                  autoFocus
                  maxLength={60}
                  autoComplete="off"
                  value={p.number}
                  onChange={(e) => setPlace(p.key, { number: e.target.value })}
                />
              </Field>
            </div>
          </div>
        ))}
        {all.length > 0 && plan.cash > 0 && money.total > 0 && (
          <div>
            <div className="label">{places.length ? "Pay the rest another way" : "Or pay with"}</div>
            <div className="flex flex-wrap gap-2">
              {all.map((p) => (
                <Button
                  key={p.id}
                  type="button"
                  variant="secondary"
                  icon={p.kind === "BANK" ? <Landmark className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
                  onClick={() => addPlace(p)}
                >
                  {p.name}
                </Button>
              ))}
            </div>
          </div>
        )}
        {places.length === 0 && all.length === 0 && (
          <p className="flex items-center gap-1.5 text-xs text-slate-500">
            <Banknote className="h-4 w-4" /> Mobile money and banks: add them in Settings.
          </p>
        )}
      </div>
    </Modal>
  );
}

function Idea({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={clsx(
        "h-10 rounded-lg border px-4 text-sm font-semibold tabular-nums",
        on ? "border-brand text-brand" : "border-slate-200 hover:border-slate-400 dark:border-slate-700",
      )}
    >
      {children}
    </button>
  );
}
