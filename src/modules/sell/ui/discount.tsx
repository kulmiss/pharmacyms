"use client";
import { useState } from "react";
import { Alert, Button, Field, Input, Modal, Select, clsx } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, ClientError, errorText } from "@/lib/client";
import { formatMoney } from "@/lib/money";
import type { POST as ApprovePost } from "@/app/api/v1/sell/approve/route";
import type { Cart, CartView } from "../cart";
import { sellState, setCart, useSell, type Start } from "../engine";
import { discountOf } from "@/modules/sales/rules";
import { canSeal, seal } from "../seal";
import { onEnter } from "./pay";

/** A discount in percent or in money. Over the limit of the worker, a manager types the PIN here. */
export function DiscountWindow({
  view,
  cart,
  start,
  onClose,
  onOk,
}: {
  view: CartView;
  cart: Cart;
  start: Start;
  onClose: () => void;
  onOk: () => void;
}) {
  const { money, needsManager, badDiscount } = view;
  const { settings, worker, approvers } = start;
  const [who, setWho] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const off = cart.off;
  const { online } = useSell();
  const set = (patch: Partial<Cart["off"]>) => {
    setError(null);
    setCart((c) => ({ ...c, off: { ...c.off, ...patch } }));
  };
  const show = (n: number) => formatMoney(n, settings.money);
  // Only managers who may give so much.
  const percent = money.subtotal ? (money.discount / money.subtotal) * 100 : 0;
  const bosses = approvers.filter(
    (a) => a.maxDiscount >= percent - 0.01 && (a.id !== worker.id || !worker.maxDiscount),
  );
  // The picked manager can be gone from the list while this window is open (turned off a moment ago).
  const boss = bosses.some((b) => b.id === who) ? who : bosses.length === 1 ? bosses[0].id : "";
  const ok = async () => {
    if (badDiscount)
      return setError(
        off.kind === "percent" ? "Please type a percent from 0 to 100." : "This discount is more than the sale.",
      );
    if (!needsManager) return onOk();
    if (!boss) return setError("Please pick the manager.");
    if (!pin) return setError("Please type the PIN.");
    setBusy(true);
    setError(null);
    try {
      const { register } = sellState();
      const name = bosses.find((b) => b.id === boss)!.name;
      const { approval } = await api<ApiData<typeof ApprovePost>>("/sell/approve", {
        body: { saleId: cart.id, approverId: boss, pin, subtotal: money.subtotal, discount: money.discount },
        headers: { "x-register": register!.id, "x-register-secret": register!.secret },
        stay: true,
      }).catch(async (e) => {
        // No internet: the PIN goes with the sale, locked. The server checks it later.
        const away = e instanceof ClientError && (e.status === 0 || e.status >= 500);
        if (!away || !settings.offline || !canSeal()) throw e;
        if (!/^\d{4,8}$/.test(pin)) throw new Error("The PIN must have 4 to 8 numbers.");
        const what = discountOf(cart.id, money.subtotal, money.discount);
        return { approval: { id: boss, name, token: "", sealed: await seal({ pin, what }, settings.lock) } };
      });
      setCart((c) => ({ ...c, approval: { ...approval, subtotal: money.subtotal, discount: money.discount } }));
      onOk();
    } catch (e) {
      setPin("");
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Discount"
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => {
              setCart((c) => ({ ...c, off: { kind: "percent", text: "", why: "" }, approval: undefined }));
              onClose();
            }}
          >
            No discount
          </Button>
          <Button loading={busy} onClick={ok}>
            {needsManager ? "Manager says yes" : "OK"}
          </Button>
        </>
      }
    >
      <div className="space-y-4" data-now onKeyDown={onEnter(ok)}>
        {error && <Alert kind="danger">{error}</Alert>}
        <div className="flex gap-2">
          <Input
            autoFocus
            inputMode="decimal"
            aria-label="Discount"
            className="input h-12! text-xl! font-semibold"
            value={off.text}
            onChange={(e) => set({ text: e.target.value })}
          />
          <div className="flex shrink-0 overflow-hidden rounded-lg border border-slate-300 dark:border-slate-700">
            {(["percent", "money"] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={off.kind === k}
                onClick={() => set({ kind: k })}
                className={clsx("min-w-14 px-3 font-semibold", off.kind === k && "bg-brand text-white")}
              >
                {k === "percent" ? "%" : settings.money.currency}
              </button>
            ))}
          </div>
        </div>
        <Field label="Why (you can leave it empty)">
          <Input maxLength={200} value={off.why} onChange={(e) => set({ why: e.target.value })} />
        </Field>
        <div className="space-y-1 rounded-lg bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800">
          <Row a="Sum" b={show(money.subtotal)} />
          <Row a="Discount" b={`-${show(money.discount)}`} />
          <Row a="To pay" b={show(money.total)} bold />
        </div>
        {needsManager && (
          <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/40">
            <p className="text-sm font-medium">
              {worker.maxDiscount
                ? `You can give ${worker.maxDiscount}% at most. For more, a manager must say yes.`
                : "A manager must say yes to a discount."}
            </p>
            {!online && bosses.length > 0 && (
              <p className="text-sm">
                No internet: the system checks the PIN later. If it is wrong, the managers see this sale and your name.
              </p>
            )}
            {bosses.length ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Manager">
                  <Select value={boss} onChange={(e) => setWho(e.target.value)}>
                    <option value="">Pick a name</option>
                    {bosses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="PIN of the manager">
                  <Input
                    type="password"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                  />
                </Field>
              </div>
            ) : (
              <p className="text-sm">
                Nobody with a PIN may give so much. A manager can set a PIN: press the own name on top, then &quot;My
                PIN&quot;.
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

const Row = ({ a, b, bold }: { a: string; b: string; bold?: boolean }) => (
  <div className={clsx("flex justify-between gap-3", bold && "font-semibold")}>
    <span>{a}</span>
    <span className="tabular-nums">{b}</span>
  </div>
);
