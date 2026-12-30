"use client";
import { memo, useCallback, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useLeaveGuard } from "@/components/leave-guard";
import { Button, Field, Input, Select, Textarea, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, newKey } from "@/lib/client";
import { cursorTo } from "@/lib/cursor";
import { BAD_NUMBER, roundTo, typedNumber } from "@/lib/money";
import { unitCount, type Unit } from "@/lib/units";
import { useFormKey } from "@/lib/use-form-key";
import { fullName } from "@/modules/products/rules";
import type { Product } from "@/modules/products/ui/product-form";
import { ProductPick } from "@/modules/products/ui/product-pick";
import { looksScanned, useScanInBox, type ScanInBox } from "@/modules/products/ui/scan-in-box";
import { SupplierPick } from "./supplier-pick";
import type { GET as ProductStock } from "@/app/api/v1/stock/product/[id]/route";

export type OrderLine = {
  key: string;
  product: Pick<Product, "id" | "name" | "strength" | "kind"> & { units: Unit[] };
  size: number;
  qty: string;
  cost: string;
};
export const orderLine = (product: OrderLine["product"], more: Partial<OrderLine> = {}): OrderLine => ({
  key: newKey(),
  product,
  size: product.units[0].size,
  qty: "",
  cost: "",
  ...more,
});

/** Make a new order, or change one. */
export function OrderForm({
  id,
  branchId,
  branchBox,
  start,
  onSaved,
}: {
  /** The order that is changed. Empty = a new one. */
  id?: string;
  branchId: string;
  branchBox?: ReactNode;
  start?: { supplierId?: string; note?: string; lines?: OrderLine[]; seen?: string };
  onSaved: (id: string) => void;
}) {
  const { can, cash, money } = useApp();
  const toast = useToast();
  const once = useFormKey();
  const seeCost = can("costs.view");
  const [supplierId, setSupplier] = useState(start?.supplierId ?? "");
  const [note, setNote] = useState(start?.note ?? "");
  const [lines, setLines] = useState<OrderLine[]>(start?.lines ?? []);
  const [seen] = useState(start?.seen);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const guard = useLeaveGuard(
    "The order is not saved yet.",
    saved || !lines.length,
    lines.length > (start?.lines?.length ?? 0),
  );
  const set = useCallback(
    (key: string, patch: Partial<OrderLine>) =>
      setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l))),
    [],
  );
  const drop = useCallback((key: string) => setLines((all) => all.filter((l) => l.key !== key)), []);
  const toLine = (key: string) => cursorTo(`[data-line="${key}"] [data-field=qty]`);
  const add = async (p: Product) => {
    const there = lines.find((l) => l.product.id === p.id);
    if (there) return toLine(there.key); // one line for each product
    const line = orderLine(p);
    setLines((all) => [...all, line]);
    toLine(line.key);
    if (!seeCost) return;
    try {
      const r = await api<ApiData<typeof ProductStock>>(`/stock/product/${p.id}?branchId=${branchId}`);
      if (r.lastCost !== null)
        setLines((all) =>
          all.map((l) =>
            l.key === line.key && !l.cost ? { ...l, cost: String(roundTo(r.lastCost! * l.size, money.decimals)) } : l,
          ),
        );
    } catch {} // only a help: the worker can type the price
  };
  const scan = useScanInBox(add);
  const total = lines.reduce((n, l) => n + (typedNumber(l.qty) || 0) * (typedNumber(l.cost, money.decimals) || 0), 0);
  const save = async () => {
    const out = [];
    for (const l of lines) {
      const [qty, cost] = [typedNumber(l.qty), typedNumber(l.cost, money.decimals)];
      if (!qty || !Number.isInteger(qty) || qty < 1)
        return toast.error(`${fullName(l.product)}: please type how many (a whole number).`);
      if (Number.isNaN(cost)) return toast.error(`${fullName(l.product)}: buying price: ${BAD_NUMBER}`);
      out.push({ productId: l.product.id, unitSize: l.size, qty, cost: seeCost ? cost : null });
    }
    setBusy(true);
    try {
      const r = await api<{ order: { id: string } }>(id ? `/orders/${id}` : "/orders", {
        method: id ? "PUT" : "POST",
        body: { branchId, supplierId, note, lines: out, seen },
        ...(id ? {} : { once }),
      });
      setSaved(true);
      toast.ok("Order saved.");
      onSaved(r.order.id);
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4" {...guard.watch}>
      {guard.dialog}
      <section className="card grid gap-3 p-4 sm:grid-cols-2">
        <SupplierPick value={supplierId} onChange={setSupplier} />
        {branchBox}
      </section>
      <section className="card space-y-3 p-4">
        <h2 className="font-semibold">Products</h2>
        <ProductPick onPick={add} />
        {!lines.length && (
          <p className="py-4 text-center text-sm text-slate-500">Scan or search the products that you want to buy.</p>
        )}
        <ol className="space-y-3">
          {lines.map((l, i) => (
            <OrderRow key={l.key} l={l} i={i} set={set} drop={drop} scan={scan} />
          ))}
        </ol>
      </section>
      <section className="card space-y-3 p-4">
        <Field label="Note for the supplier (you can leave it empty)">
          <Textarea data-field="note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {seeCost ? (
            <span className="text-lg">
              Total <b className="font-semibold">{cash(total)}</b>
            </span>
          ) : (
            <span />
          )}
          <Button size="lg" loading={busy} disabled={!lines.length || !branchId} onClick={save}>
            Save order
          </Button>
        </div>
      </section>
    </div>
  );
}

/** One product of the list. memo: with 900 products, each letter that was typed drew all of them again. */
const OrderRow = memo(function OrderRow({
  l,
  i,
  set,
  drop,
  scan,
}: {
  l: OrderLine;
  i: number;
  set: (key: string, patch: Partial<OrderLine>) => void;
  drop: (key: string) => void;
  scan: ScanInBox;
}) {
  const { can, cash, money } = useApp();
  const seeCost = can("costs.view");
  const unit = l.product.units.find((u) => u.size === l.size)!;
  const together = (typedNumber(l.qty) || 0) * (typedNumber(l.cost, money.decimals) || 0);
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
      <div className="grid grid-cols-2 items-end gap-3 md:grid-cols-4">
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
              const cost = typedNumber(l.cost, money.decimals);
              // The price of another unit: the same price for one pill.
              set(l.key, {
                size,
                cost: cost ? String(roundTo((cost / l.size) * size, money.decimals)) : l.cost,
              });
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
        <span className="pb-2 text-sm text-slate-500">
          {l.size > 1 && !!typedNumber(l.qty) && (
            <span className="block">= {unitCount(typedNumber(l.qty)! * l.size, l.product.units.at(-1)!.name)}</span>
          )}
          {seeCost && !!together && <span className="block">Together {cash(together)}</span>}
        </span>
      </div>
    </li>
  );
});
