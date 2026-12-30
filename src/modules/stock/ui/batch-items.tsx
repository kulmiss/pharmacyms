"use client";
// Pick products and how many of each batch go out: to another branch, or back to the supplier.
import { Trash2 } from "lucide-react";
import { Button, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { sellOrder } from "@/lib/batches";
import { api, errorText } from "@/lib/client";
import { formatStock, type Unit } from "@/lib/units";
import { fullName } from "@/modules/products/rules";
import type { Product } from "@/modules/products/ui/product-form";
import { ProductPick } from "@/modules/products/ui/product-pick";
import { useScanInBox } from "@/modules/products/ui/scan-in-box";
import { ExpiryBadge, useToday } from "./expiry";
import { QtyBoxes, readQty, type QtyText } from "./qty";
import type { GET as ProductStock } from "@/app/api/v1/stock/product/[id]/route";

export type Batch = ApiData<typeof ProductStock>["batches"][number];
export type Item = {
  product: Pick<Product, "id" | "name" | "strength"> & { units: Unit[] };
  batches: Batch[];
  qty: Record<string, QtyText>;
};

/** The list for the server, or the text of what is wrong. */
export function readItems(items: Item[]): { batchId: string; qty: number; cost: number | null }[] | string {
  const out = [];
  for (const i of items) {
    let typed = false;
    for (const b of i.batches) {
      const n = readQty(i.qty[b.id] ?? {}, i.product.units);
      if (Number.isNaN(n)) return `${fullName(i.product)}: please type whole numbers.`;
      if (!n) continue;
      if (n > b.qty) return `${fullName(i.product)}: there are only ${formatStock(b.qty, i.product.units)}.`;
      typed = true;
      out.push({ batchId: b.id, qty: n, cost: b.cost });
    }
    if (!typed) return `${fullName(i.product)}: please type how many.`;
  }
  return out;
}

export function BatchItems({
  branchId,
  items,
  onChange,
  empty,
}: {
  branchId: string;
  items: Item[];
  onChange: (change: (all: Item[]) => Item[]) => void;
  empty: string;
}) {
  const toast = useToast();
  const today = useToday();
  const add = async (p: Product) => {
    if (items.some((i) => i.product.id === p.id)) return toast.info(`${fullName(p)} is in the list already.`);
    try {
      const r = await api<ApiData<typeof ProductStock>>(`/stock/product/${p.id}?branchId=${branchId}`);
      const batches = sellOrder(
        r.batches.filter((b) => b.qty > 0),
        today,
      );
      if (!batches.length) return toast.error(`${fullName(p)} is not in stock here.`);
      onChange((all) => (all.some((i) => i.product.id === p.id) ? all : [...all, { product: p, batches, qty: {} }]));
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  const scan = useScanInBox(add);
  return (
    <section className="card space-y-3 p-4">
      <h2 className="font-semibold">Products</h2>
      <ProductPick onPick={add} />
      {!items.length && <p className="py-4 text-center text-sm text-slate-500">{empty}</p>}
      {items.map((i) => (
        <div key={i.product.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <div className="flex items-start justify-between gap-2">
            <span className="font-medium">{fullName(i.product)}</span>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Take ${fullName(i.product)} off the list`}
              onClick={() => onChange((all) => all.filter((x) => x.product.id !== i.product.id))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {i.batches.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span className="text-sm">
                  <ExpiryBadge expiry={b.expiry} />
                  <span className="block text-xs text-slate-500">
                    {b.batchNo && `Batch ${b.batchNo} · `}
                    {formatStock(b.qty, i.product.units)}
                  </span>
                </span>
                <QtyBoxes
                  onScan={scan}
                  label={`${fullName(i.product)} ${b.batchNo}`}
                  units={i.product.units}
                  value={i.qty[b.id] ?? {}}
                  onChange={(q) =>
                    onChange((all) =>
                      all.map((x) => (x.product.id === i.product.id ? { ...x, qty: { ...x.qty, [b.id]: q } } : x)),
                    )
                  }
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
