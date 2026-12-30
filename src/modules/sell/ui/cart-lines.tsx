"use client";
import { useRef, useState } from "react";
import { AlertTriangle, FileText, Minus, Plus, X } from "lucide-react";
import { Button, Modal, clsx } from "@/components/ui";
import { expiryState, expiryText, sellOrder } from "@/lib/batches";
import { markAll } from "@/lib/cursor";
import { formatAmount, typedNumber } from "@/lib/money";
import { bigFirst, formatStock } from "@/lib/units";
import { changeLine, removeLine, type LineView } from "../cart";
import { setCart, useSell, type Start } from "../engine";
import { scannedIn } from "../search";

type After = {
  /** A product was scanned while the cursor was in the box for the number. */
  onScan: (code: string) => void;
  /** Enter in the box for the number: back to the search box. */
  onReady: () => void;
};
export function CartLines({
  lines,
  today,
  settings,
  ...more
}: {
  lines: LineView[];
  today: string;
  settings: Start["settings"];
} & After) {
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800" aria-label="Products in this sale">
      {lines.map((l) => (
        <Line key={l.line.key} l={l} today={today} settings={settings} {...more} />
      ))}
    </ul>
  );
}

const MAX = 100_000;
function Line({
  l,
  today,
  settings,
  onScan,
  onReady,
}: { l: LineView; today: string; settings: Start["settings"] } & After) {
  const { line, product: p, unit } = l;
  const [batches, setBatches] = useState(false);
  const change = (patch: Parameters<typeof changeLine>[2]) => setCart((c) => changeLine(c, line.key, patch));
  const remove = () => setCart((c) => removeLine(c, line.key));
  const money = (n: number) => formatAmount(n, settings.money.decimals);
  const batch = l.parts[0]?.batch;
  const state = batch ? expiryState(batch.expiry, today, settings.expiryDays) : "none";
  return (
    <li data-testid="cart-line" className={clsx("px-3 py-2.5", l.expired && "bg-red-50 dark:bg-red-950/30")}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-sm font-medium">
            <span className="min-w-0 break-words">{p?.name ?? "This product cannot be sold any more"}</span>
            {p?.paper && <FileText className="h-4 w-4 shrink-0 text-amber-600" aria-label="Needs a doctor's paper" />}
          </div>
          {unit && (
            <div className="mt-0.5 text-xs text-slate-500">
              {money(l.price)} for 1 {unit.name}
              {batch && (
                <>
                  {" · "}
                  <button
                    type="button"
                    onClick={() => setBatches(true)}
                    title="Take another batch"
                    className={clsx(
                      "tap underline decoration-dotted underline-offset-2",
                      state === "soon" && "font-medium text-amber-700 dark:text-amber-400",
                    )}
                  >
                    {batch.expiry ? expiryText(batch.expiry, today, settings.calendar) : "No expiry date"}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        <div className="shrink-0 text-right text-sm font-semibold tabular-nums">{money(l.price * line.qty)}</div>
        <button
          type="button"
          onClick={remove}
          aria-label={`Take out ${p?.name ?? "this line"}`}
          className="tap -mr-1 shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {p && unit && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <Qty
            qty={line.qty}
            onChange={(qty) => change({ qty })}
            onZero={remove}
            onScan={onScan}
            onReady={onReady}
            label={`${p.name}: how many`}
          />
          <div className="flex flex-wrap gap-1" role="group" aria-label="Unit">
            {bigFirst(p.units.filter((u) => u.sell && u.price > 0)).map((u) => (
              <button
                key={u.size}
                type="button"
                aria-pressed={u.size === line.size}
                onClick={() => change({ size: u.size })}
                className={clsx(
                  "h-8 rounded-md border px-2 text-xs font-medium pointer-coarse:h-9 pointer-coarse:px-3",
                  u.size === line.size
                    ? "border-brand bg-brand-50 text-brand dark:bg-slate-800"
                    : "border-slate-200 text-slate-600 hover:border-slate-400 dark:border-slate-700 dark:text-slate-300",
                )}
              >
                {u.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {l.missing > 0 && p && (
        <p className="mt-1.5 text-xs font-medium text-red-600 dark:text-red-400">
          Not enough in stock.{" "}
          {line.qty * line.size > l.missing
            ? `Only ${formatStock(line.qty * line.size - l.missing, p.units)} left.`
            : "Nothing is left."}
        </p>
      )}
      {l.stop === "price" && <p className="mt-1.5 text-xs font-medium text-red-600">This product has no price yet.</p>}
      {l.expired && (
        <div className="mt-2 rounded-lg border border-red-300 bg-red-100 p-2 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100">
          <p className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {expiryText(l.expired, today, settings.calendar)}! Look at
            the box before you sell it.
          </p>
          {l.stop === "blocked" ? (
            <p className="mt-1">The pharmacy does not allow to sell expired products.</p>
          ) : line.expiredOk ? (
            <p className="mt-1">You said: sell it anyway. Your name is saved.</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={remove}>
                Take it out
              </Button>
              <Button size="sm" variant="danger" onClick={() => change({ expiredOk: true })}>
                Sell it anyway
              </Button>
            </div>
          )}
        </div>
      )}
      {p && (
        <Modal open={batches} onClose={() => setBatches(false)} title={`Which ${p.name}?`} cancel="Close">
          <p className="mb-2 text-sm text-slate-500">
            The system takes what expires first. Pick another one if you took it from the shelf.
          </p>
          <div className="space-y-2">
            {sellOrder(
              p.batches.filter((b) => b.qty > 0),
              today,
            ).map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  change({ batchId: b.id, expiredOk: false });
                  setBatches(false);
                }}
                className={clsx(
                  "flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm hover:border-brand",
                  batch?.id === b.id ? "border-brand" : "border-slate-200 dark:border-slate-700",
                )}
              >
                <span>
                  <span
                    className={clsx(
                      "block font-medium",
                      expiryState(b.expiry, today, settings.expiryDays) === "expired" && "text-red-600",
                    )}
                  >
                    {expiryText(b.expiry, today, settings.calendar)}
                  </span>
                  <span className="text-xs text-slate-500">{b.no ? `Batch ${b.no}` : "No batch number"}</span>
                </span>
                <span className="text-slate-600 dark:text-slate-300">{formatStock(b.qty, p.units)}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </li>
  );
}

/** The box can be empty while somebody types. The number changes only when it is a good one. */
function Qty({
  qty,
  onChange,
  onZero,
  label,
  onScan,
  onReady,
}: {
  qty: number;
  onChange: (n: number) => void;
  onZero: () => void;
  label: string;
} & After) {
  const { index } = useSell();
  const first = useRef(qty); // the number before the person typed here
  const [text, setText] = useState<string | null>(null);
  // Without this, a scan made 1 box of the last product 12,345 boxes.
  const ready = () => {
    const scan = text === null ? null : scannedIn(index, text);
    setText(null);
    if (!scan) return;
    const before = typedNumber(scan.before);
    onChange(before && Number.isInteger(before) && before > 0 && before <= MAX ? before : first.current);
    onScan(scan.code);
  };
  const btn =
    "grid h-8 w-8 place-items-center text-slate-600 hover:bg-slate-100 pointer-coarse:h-9 pointer-coarse:w-10 dark:text-slate-300 dark:hover:bg-slate-800";
  const n = text === null ? qty : typedNumber(text);
  const wrong = text !== null && !(n && Number.isInteger(n) && n > 0 && n <= MAX);
  return (
    <span className="inline-flex items-center overflow-hidden rounded-md border border-slate-300 dark:border-slate-700">
      <button
        type="button"
        className={btn}
        aria-label="One less"
        onClick={() => (qty > 1 ? onChange(qty - 1) : onZero())}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <input
        data-qty
        inputMode="numeric"
        aria-label={label}
        aria-invalid={wrong || undefined}
        value={text ?? String(qty)}
        onFocus={(e) => {
          first.current = qty;
          markAll(e);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          const scanned = text !== null && scannedIn(index, text);
          e.currentTarget.blur(); // this does ready(), one time
          if (!scanned) onReady();
        }}
        onChange={(e) => {
          setText(e.target.value);
          const v = typedNumber(e.target.value);
          if (v && Number.isInteger(v) && v > 0 && v <= MAX) onChange(v);
        }}
        onBlur={ready}
        className={clsx(
          "h-8 w-12 border-x border-slate-300 bg-transparent text-center text-sm font-semibold outline-none focus:bg-brand-50 pointer-coarse:h-9 pointer-coarse:text-base dark:border-slate-700 dark:focus:bg-slate-800",
          wrong && "text-red-600",
        )}
      />
      <button type="button" className={btn} aria-label="One more" onClick={() => qty < MAX && onChange(qty + 1)}>
        <Plus className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}
