"use client";
import { Input } from "@/components/ui";
import { typedNumber } from "@/lib/money";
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
  label,
  autoFocus,
}: {
  units: Unit[];
  value: QtyText;
  onChange: (q: QtyText) => void;
  onEnter?: () => void;
  /** For screen readers: "Painex 500 mg". */
  label: string;
  autoFocus?: boolean;
}) {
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
            onFocus={(e) => e.target.select()}
            onChange={(e) => onChange({ ...value, [u.size]: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !onEnter) return;
              e.preventDefault();
              onEnter();
            }}
          />
          <span className="text-slate-500">{unitsName(u.name)}</span>
        </label>
      ))}
    </span>
  );
}
