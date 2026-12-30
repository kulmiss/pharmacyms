"use client";
import { useRef } from "react";
import { Input, useToast } from "@/components/ui";
import { markAll } from "@/lib/cursor";
import { typedNumber } from "@/lib/money";
import { looksScanned, type ScanInBox } from "@/modules/products/ui/scan-in-box";
import { bigFirst, splitUnits, unitsName, type Unit } from "@/lib/units";

/** One small box for each unit: [3] boxes [2] strips [4] pills. The texts are kept, so an empty box stays empty. */
export type QtyText = Record<number, string>;

export const toQtyText = (base: number, units: Unit[]): QtyText =>
  Object.fromEntries(splitUnits(base, units).map((p) => [p.unit.size, String(p.n)]));

/** The number in the smallest unit. null = all boxes are empty. NaN = something is no whole number. */
export function readQty(q: QtyText, units: Unit[]): number | null {
  let sum: number | null = null;
  for (const u of units) {
    const n = typedNumber(q[u.size] ?? "");
    if (n === null) continue;
    if (!Number.isInteger(n) || n < 0) return NaN;
    sum = (sum ?? 0) + n * u.size;
  }
  return sum;
}

export function QtyBoxes({
  units,
  value,
  onChange,
  onEnter,
  onScan,
  label,
  autoFocus,
}: {
  units: Unit[];
  value: QtyText;
  onChange: (q: QtyText) => void;
  onEnter?: () => void;
  /** A product was scanned while the cursor was in a box. Without it, the box only says what is wrong. */
  onScan?: ScanInBox;
  /** For screen readers: "Painex 500 mg". */
  label: string;
  autoFocus?: boolean;
}) {
  const toast = useToast();
  const now = useRef(value);
  now.current = value;
  const first = useRef(""); // what was in the box before the person came into it
  const scanned = (size: number) => {
    const text = value[size];
    const put = (typed: string) => onChange({ ...now.current, [size]: typed || first.current });
    if (onScan) return void onScan(text, put);
    put("");
    toast.error("This is a barcode, not a number.");
  };
  return (
    <span className="flex flex-wrap items-center gap-2" data-now={onEnter ? true : undefined}>
      {bigFirst(units).map((u, i) => (
        <label key={u.size} className="inline-flex items-center gap-1.5 text-sm">
          <Input
            className="input w-16 px-2 text-center"
            inputMode="numeric"
            aria-label={`${label}: ${unitsName(u.name)}`}
            value={value[u.size] ?? ""}
            autoFocus={autoFocus && i === 0}
            onFocus={(e) => {
              first.current = e.target.value;
              markAll(e);
            }}
            onChange={(e) => onChange({ ...value, [u.size]: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              if (looksScanned(value[u.size] ?? "")) {
                e.preventDefault();
                return scanned(u.size);
              }
              if (!onEnter) return;
              e.preventDefault();
              // This number is ready. When the cursor stays here, a scan must not change it.
              first.current = e.currentTarget.value;
              e.currentTarget.select();
              onEnter();
            }}
          />
          <span className="text-slate-500">{unitsName(u.name)}</span>
        </label>
      ))}
    </span>
  );
}
