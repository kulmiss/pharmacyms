"use client";
import { FileText, MapPin } from "lucide-react";
import { Badge, clsx } from "@/components/ui";
import { expiryState, expiryText } from "@/lib/batches";
import { formatAmount } from "@/lib/money";
import { bigFirst, formatStock } from "@/lib/units";
import type { CounterProduct } from "@/modules/sales/counter-types";
import { nextExpiry, stockOf } from "../cart";
import type { Start } from "../engine";
import { useSell } from "../engine";
import { sameMedicine } from "../search";

type Props = {
  list: CounterProduct[];
  /** The marked one: Enter takes it. */
  at: number;
  /** The marked unit of the marked product. */
  size: number | null;
  today: string;
  settings: Start["settings"];
  onAdd: (p: CounterProduct, size: number) => void;
  onHover: (i: number) => void;
};

export function Results({ list, ...more }: Props) {
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800" aria-label="Products found">
      {list.map((p, i) => (
        <Row key={p.id} p={p} i={i} {...more} />
      ))}
    </ul>
  );
}

function Row({
  p,
  i,
  at,
  size,
  today,
  settings,
  onAdd,
  onHover,
}: Omit<Props, "list"> & { p: CounterProduct; i: number }) {
  const { index, pending } = useSell();
  const marked = i === at;
  const stock = stockOf(p, pending);
  const expiry = nextExpiry(p, pending, today);
  const state = expiryState(expiry, today, settings.expiryDays);
  const others = stock > 0 ? [] : sameMedicine(index, p, (x) => stockOf(x, pending) > 0);
  const about = [p.generic, p.form].filter(Boolean).join(" · ");
  return (
    <li
      data-testid="result"
      aria-current={marked || undefined}
      onMouseMove={() => marked || onHover(i)}
      className={clsx("px-3 py-2.5", marked && "bg-brand-50 dark:bg-slate-800")}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-52">
          <div className="flex items-center gap-1.5 font-medium">
            <span className="min-w-0 break-words">{p.name}</span>
            {p.paper && (
              <span title="Needs a doctor's paper" className="shrink-0 text-amber-600 dark:text-amber-400">
                <FileText className="h-4 w-4" aria-label="Needs a doctor's paper" />
              </span>
            )}
          </div>
          {about && <div className="truncate text-xs text-slate-500">{about}</div>}
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
            {stock > 0 ? (
              <span className="font-medium text-emerald-700 dark:text-emerald-400">{formatStock(stock, p.units)}</span>
            ) : (
              <Badge color="red">Out of stock</Badge>
            )}
            {stock > 0 && expiry && (
              <span
                className={clsx(
                  state === "expired" && "font-semibold text-red-600 dark:text-red-400",
                  state === "soon" && "font-medium text-amber-700 dark:text-amber-400",
                  state === "ok" && "text-slate-500",
                )}
              >
                {state === "expired" ? "" : "Expires "}
                {expiryText(expiry, today, settings.calendar)}
              </span>
            )}
            {p.shelf && (
              <span className="inline-flex items-center gap-0.5 text-slate-500">
                <MapPin className="h-3 w-3" /> {p.shelf}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {bigFirst(p.units.filter((u) => u.sell)).map((u) =>
            u.price > 0 ? (
              <button
                key={u.size}
                type="button"
                tabIndex={-1}
                onClick={() => onAdd(p, u.size)}
                className={clsx(
                  "min-w-20 rounded-lg border px-2.5 py-1.5 text-left leading-tight transition",
                  marked && size === u.size
                    ? "border-brand bg-brand text-white"
                    : "border-slate-200 bg-white hover:border-brand dark:border-slate-700 dark:bg-slate-900",
                )}
              >
                <span
                  className={clsx("block text-[11px]", marked && size === u.size ? "text-white/90" : "text-slate-500")}
                >
                  {u.name}
                </span>
                <span className="text-sm font-semibold">{formatAmount(u.price, settings.money.decimals)}</span>
              </button>
            ) : (
              <span key={u.size} className="px-1 py-2 text-xs text-slate-500">
                No price yet ({u.name})
              </span>
            ),
          )}
        </div>
      </div>
      {others.length > 0 && (
        <div className="mt-2 rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-950/50">
          <span className="text-slate-600 dark:text-slate-300">
            Same medicine ({p.generic}), in stock. The pharmacist decides:
          </span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {others.map((x) => {
              const u = bigFirst(x.units.filter((v) => v.sell && v.price > 0)).at(-1);
              return (
                <button
                  key={x.id}
                  type="button"
                  tabIndex={-1}
                  disabled={!u}
                  onClick={() => u && onAdd(x, u.size)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1 text-left font-medium hover:border-brand dark:border-slate-700 dark:bg-slate-900"
                >
                  {x.name}
                  {x.form && <span className="font-normal text-slate-500"> · {x.form}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </li>
  );
}
