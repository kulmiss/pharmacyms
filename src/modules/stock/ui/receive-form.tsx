"use client";
import { memo, useCallback, useState, type ReactNode } from "react";
import { Trash2, TrendingUp } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useLeaveGuard } from "@/components/leave-guard";
import { Alert, Button, Checkbox, Field, Input, Select, Textarea, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { readExpiry } from "@/lib/batches";
import { cursorTo } from "@/lib/cursor";
import { api, errorText, newKey } from "@/lib/client";
import { BAD_NUMBER, roundTo, typedNumber } from "@/lib/money";
import { unitCount, type Unit } from "@/lib/units";
import { useFormKey } from "@/lib/use-form-key";
import { fullName } from "@/modules/products/rules";
import type { Product } from "@/modules/products/ui/product-form";
import { ProductPick } from "@/modules/products/ui/product-pick";
import { looksScanned, useScanInBox, type ScanInBox } from "@/modules/products/ui/scan-in-box";
import { ExpiryInput } from "./expiry";
import type { GET as ProductStock } from "@/app/api/v1/stock/product/[id]/route";

export type Line = {
  key: string;
  product: Pick<Product, "id" | "name" | "strength" | "kind"> & { units: (Unit & { price?: number })[] };
  size: number;
  qty: string;
  cost: string;
  batchNo: string;
  expiry: string;
  noExpiry: boolean;
  /** Buying price of one smallest unit, the last time. */
  last: number | null;
};

export const newLine = (product: Line["product"], more: Partial<Line> = {}): Line => ({
  key: newKey(),
  product,
  size: product.units[0].size,
  qty: "",
  cost: "",
  batchNo: "",
  expiry: "",
  noExpiry: false,
  last: null,
  ...more,
});

type Extra = {
  kind: "BUY" | "START";
  supplierId?: string;
  orderId?: string;
  seen?: number;
  billNo?: string;
  dueDate?: string | null;
};

export function ReceiveForm({
  branchId,
  head,
  start = [],
  extra,
  onSaved,
}: {
  branchId: string;
  /** The boxes above the products (branch, supplier, bill). */
  head?: ReactNode;
  start?: Line[];
  extra: Extra;
  onSaved: (d: { id: string; number: number }) => void;
}) {
  const { can, cash, calendar, money } = useApp();
  const toast = useToast();
  const once = useFormKey();
  const seeCost = can("costs.view");
  const [lines, setLines] = useState<Line[]>(start);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const guard = useLeaveGuard("The delivery is not saved yet.", saved || !lines.length, lines.length > start.length);
  const set = useCallback(
    (key: string, patch: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l))),
    [],
  );
  const drop = useCallback((key: string) => setLines((all) => all.filter((l) => l.key !== key)), []);

  const add = async (p: Product) => {
    const line = newLine(p);
    setLines((all) => [...all, line]);
    // The cursor goes to the number of the new line.
    cursorTo(`[data-line="${line.key}"] [data-field=qty]`);
    if (!seeCost) return;
    try {
      const r = await api<ApiData<typeof ProductStock>>(`/stock/product/${p.id}?branchId=${branchId}`);
      if (r.lastCost !== null)
        setLines((all) =>
          all.map((l) =>
            l.key === line.key
              ? { ...l, last: r.lastCost, cost: l.cost || String(roundTo(r.lastCost! * l.size, money.decimals)) }
              : l,
          ),
        );
    } catch {} // only a help: the worker can type the price
  };

  const scan = useScanInBox(add);
  const total = lines.reduce(
    (n, l) => n + roundTo((typedNumber(l.qty) || 0) * (typedNumber(l.cost, money.decimals) || 0), money.decimals),
    0,
  );

  const save = async () => {
    const out = [];
    for (const l of lines) {
      const name = fullName(l.product);
      const [qty, cost, expiry] = [
        typedNumber(l.qty),
        typedNumber(l.cost, money.decimals),
        readExpiry(l.expiry, calendar),
      ];
      const wrong =
        !qty || !Number.isInteger(qty) || qty < 1
          ? "please type how many came (a whole number)."
          : expiry === "wrong"
            ? "please type the expiry date like 03/2027."
            : Number.isNaN(cost)
              ? `buying price: ${BAD_NUMBER}`
              : "";
      if (wrong) return toast.error(`${name}: ${wrong}`);
      out.push({
        productId: l.product.id,
        unitSize: l.size,
        qty,
        cost: seeCost ? cost : null,
        batchNo: l.batchNo,
        expiry,
        noExpiry: l.noExpiry,
      });
    }
    setBusy(true);
    try {
      const r = await api<{ delivery: { id: string; number: number } }>("/deliveries", {
        body: { branchId, note, ...extra, lines: out },
        once,
      });
      setSaved(true);
      toast.ok("Saved. The products are in stock.");
      onSaved(r.delivery);
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4" {...guard.watch}>
      {guard.dialog}
      {head && <section className="card p-4">{head}</section>}
      <section className="card space-y-3 p-4">
        <h2 className="font-semibold">Products</h2>
        <ProductPick onPick={add} autoFocus={!start.length} />
        {!lines.length && (
          <p className="py-4 text-center text-sm text-slate-500">
            Scan or search each product that came. It is added here.
          </p>
        )}
        <ol className="space-y-3">
          {lines.map((l, i) => (
            <ReceiveRow key={l.key} l={l} i={i} set={set} drop={drop} scan={scan} />
          ))}
        </ol>
      </section>
      {!seeCost && lines.length > 0 && (
        <Alert>You do not type buying prices. The system takes the last price, and a manager checks it.</Alert>
      )}
      <section className="card space-y-3 p-4">
        <Field label="Note (you can leave it empty)">
          <Textarea data-field="note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {seeCost ? (
            <span className="text-lg">
              Total <b>{cash(total)}</b>
            </span>
          ) : (
            <span />
          )}
          <Button size="lg" loading={busy} disabled={!lines.length || !branchId} onClick={save}>
            Put in stock
          </Button>
        </div>
      </section>
    </div>
  );
}

/** One product of the list. memo: with 900 products, each letter that was typed drew all of them again. */
const ReceiveRow = memo(function ReceiveRow({
  l,
  i,
  set,
  drop,
  scan,
}: {
  l: Line;
  i: number;
  set: (key: string, patch: Partial<Line>) => void;
  drop: (key: string) => void;
  scan: ScanInBox;
}) {
  const { can, cash, money } = useApp();
  const seeCost = can("costs.view");
  const unit = l.product.units.find((u) => u.size === l.size)!;
  const qty = typedNumber(l.qty) || 0;
  const cost = typedNumber(l.cost, money.decimals) || 0;
  const lastPrice = l.last === null ? null : roundTo(l.last * l.size, money.decimals);
  return (
    <li data-line={l.key} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <div className="mb-2 flex items-start justify-between gap-2">
        <span className="font-medium">
          {i + 1}. {fullName(l.product)}
        </span>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Take ${fullName(l.product)} off the list`}
          onClick={() => drop(l.key)}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Field label="How many">
          <Input
            data-field="qty"
            inputMode="numeric"
            value={l.qty}
            onChange={(e) => set(l.key, { qty: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !looksScanned(l.qty)) return;
              e.preventDefault();
              void scan(l.qty, (qty) => set(l.key, { qty }));
            }}
          />
        </Field>
        <Field label="Unit">
          <Select
            value={l.size}
            onChange={(e) => {
              const size = Number(e.target.value);
              // The last price for the new unit. A price that the worker typed is counted for the new unit.
              const asLast = !l.cost || cost === lastPrice;
              const one = asLast ? l.last : cost / l.size;
              set(l.key, one ? { size, cost: String(roundTo(one * size, money.decimals)) } : { size });
            }}
          >
            {l.product.units.map((u) => (
              <option key={u.size} value={u.size}>
                {u.name}
              </option>
            ))}
          </Select>
        </Field>
        {seeCost && (
          <Field label={`Buying price for 1 ${unit.name}`}>
            <Input
              data-field="cost"
              inputMode="decimal"
              value={l.cost}
              onChange={(e) => set(l.key, { cost: e.target.value })}
            />
          </Field>
        )}
        <Field label="Batch number">
          <Input data-field="batchNo" value={l.batchNo} onChange={(e) => set(l.key, { batchNo: e.target.value })} />
        </Field>
        <Field label="Expiry date">
          <ExpiryInput value={l.expiry} onChange={(expiry) => set(l.key, { expiry, noExpiry: false })} />
        </Field>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
        {qty > 0 && l.size > 1 && <span>= {unitCount(qty * l.size, l.product.units.at(-1)!.name)}</span>}
        {seeCost && qty > 0 && cost > 0 && <span>Together {cash(roundTo(qty * cost, money.decimals))}</span>}
        {l.product.kind === "MEDICINE" && !l.expiry && (
          <Checkbox
            checked={l.noExpiry}
            onChange={(noExpiry) => set(l.key, { noExpiry })}
            label="It has no expiry date"
          />
        )}
        {seeCost && lastPrice !== null && cost > lastPrice && (
          <span className="inline-flex items-center gap-1 font-medium text-amber-600">
            <TrendingUp className="h-3.5 w-3.5" /> The price went up. Last time: {cash(lastPrice)}
          </span>
        )}
        {seeCost && !!unit.price && cost > unit.price && (
          <span className="font-medium text-red-600">
            You sell it for {cash(unit.price)}. That is less than you pay.
          </span>
        )}
      </div>
    </li>
  );
});

/** "3 boxes" for a saved line. */
export const lineCount = (l: { qty: number; unitName: string }) => unitCount(l.qty, l.unitName);
