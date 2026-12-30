"use client";
import { useId } from "react";
import { ArrowDown, Plus, Trash2 } from "lucide-react";
import { useApp } from "@/components/app-context";
import { Alert, Button, Checkbox, Field, Input } from "@/components/ui";
import { BAD_NUMBER, roundTo, typedNumber } from "@/lib/money";
import { formatStock, unitCount, unitsName, type Unit } from "@/lib/units";
import { MAX_UNITS, UNIT_NAMES, type UnitInput } from "../rules";

/** One line of the form, from the biggest unit to the smallest. has = how many of the NEXT unit are in it. */
export type UnitBox = { id?: string; name: string; has: string; price: string; sell: boolean; barcode: string };

export const emptyUnit = (name = "", has = ""): UnitBox => ({ name, has, price: "", sell: true, barcode: "" });

type Ready = { label: string; units: () => UnitBox[] };
export const READY: Ready[] = [
  { label: "Box, strip, pill", units: () => [emptyUnit("box", "10"), emptyUnit("strip", "10"), emptyUnit("pill")] },
  { label: "Box, piece", units: () => [emptyUnit("box", "10"), emptyUnit("piece")] },
  { label: "Only bottle", units: () => [emptyUnit("bottle")] },
  { label: "Only piece", units: () => [emptyUnit("piece")] },
];

export function toUnitBoxes(units: (Unit & { id: string; price: number; sell: boolean; barcode: string | null })[]) {
  return units.map((u, i): UnitBox => {
    const next = units[i + 1];
    return {
      id: u.id,
      name: u.name,
      has: next ? String(u.size / next.size) : "",
      price: u.price ? String(u.price) : "",
      sell: u.sell,
      barcode: u.barcode ?? "",
    };
  });
}

/** The boxes -> units with their size in the smallest unit. Or what is wrong, in easy words. */
export function fromUnitBoxes(boxes: UnitBox[], decimals: number): { units: UnitInput[] } | { wrong: string } {
  const units: UnitInput[] = [];
  let size = 1;
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i];
    if (!b.name.trim()) return { wrong: "Please type a name for each unit, like box, strip or pill." };
    if (i < boxes.length - 1) {
      const has = typedNumber(b.has);
      if (has === null || !Number.isInteger(has) || has < 2)
        return {
          wrong: `How many "${boxes[i + 1].name}" are in one "${b.name}"? Please type a whole number, 2 or more.`,
        };
      size *= has;
    }
    const price = typedNumber(b.price, decimals);
    if (Number.isNaN(price)) return { wrong: `Price of "${b.name}": ${BAD_NUMBER}` };
    units.unshift({
      ...(b.id ? { id: b.id } : {}),
      name: b.name.trim(),
      size,
      price: price ?? 0,
      sell: b.sell,
      barcode: b.barcode.trim() || null,
    });
  }
  return { units };
}

/**
 * Takes one unit out. The others keep their size: a box of 10 strips of 10 pills, without the strip, has 100 pills.
 * Before, the box had only 10 pills then, and with "Save" the counter took 10 pills for each box.
 */
export function withoutUnit(boxes: UnitBox[], i: number): UnitBox[] {
  const inside = typedNumber(boxes[i].has);
  return boxes.flatMap((u, j) => {
    if (j === i) return [];
    if (j !== i - 1) return [u];
    const has = typedNumber(u.has);
    // The last one is now the smallest: nothing is inside it.
    return [{ ...u, has: i === boxes.length - 1 ? "" : has && inside ? String(has * inside) : u.has }];
  });
}

export function UnitsBox({ value, onChange }: { value: UnitBox[]; onChange: (v: UnitBox[]) => void }) {
  const { can, cash, money } = useApp();
  const names = useId();
  const mayPrice = can("prices.manage");
  const set = (i: number, patch: Partial<UnitBox>) => onChange(value.map((u, j) => (j === i ? { ...u, ...patch } : u)));
  const remove = (i: number) => onChange(withoutUnit(value, i));
  const done = fromUnitBoxes(value, money.decimals);
  const units = "units" in done ? done.units : null;
  return (
    <div className="space-y-3">
      <div className={value.some((u) => u.id) ? "hidden" : "flex flex-wrap items-center gap-2 text-sm"}>
        <span className="text-slate-500">Quick start:</span>
        {READY.map((r) => (
          <Button key={r.label} size="sm" variant="secondary" onClick={() => onChange(r.units())}>
            {r.label}
          </Button>
        ))}
      </div>
      <datalist id={names}>
        {UNIT_NAMES.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <ol className="space-y-2">
        {value.map((u, i) => {
          const next = value[i + 1];
          return (
            <li key={i} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_1fr_1.3fr]">
                <Field
                  label={
                    value.length === 1 ? "Unit" : i === 0 ? "Biggest unit" : next ? "Unit inside" : "Smallest unit"
                  }
                >
                  <Input
                    data-field="units"
                    list={names}
                    value={u.name}
                    onChange={(e) => set(i, { name: e.target.value })}
                    placeholder={["box", "strip", "pill"][i] ?? "piece"}
                  />
                </Field>
                {next ? (
                  <Field label={`How many ${next.name ? unitsName(next.name) : "small ones"} in it`}>
                    <Input inputMode="numeric" value={u.has} onChange={(e) => set(i, { has: e.target.value })} />
                  </Field>
                ) : (
                  <div className="self-center pt-5 text-xs text-slate-500">
                    The system counts the stock in this unit.
                  </div>
                )}
                <Field label={`Price (${money.currency})`}>
                  <Input
                    inputMode="decimal"
                    value={u.price}
                    disabled={!mayPrice}
                    onChange={(e) => set(i, { price: e.target.value })}
                    placeholder={mayPrice ? "" : "The owner sets it"}
                  />
                </Field>
                <div data-now>
                  <Field label="Barcode (you can leave it empty)">
                    <Input
                      data-field="barcode"
                      value={u.barcode}
                      onChange={(e) => set(i, { barcode: e.target.value })}
                    />
                  </Field>
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <Checkbox
                  checked={u.sell}
                  onChange={(sell) => set(i, { sell })}
                  label={`Customers can buy one ${u.name || "of this"}`}
                />
                {value.length > 1 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Take away ${u.name || "this unit"}`}
                    onClick={() => remove(i)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {value.length < MAX_UNITS && (
        <Button
          size="sm"
          variant="secondary"
          icon={value.length ? <ArrowDown className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          onClick={() => onChange([...value, emptyUnit()])}
        >
          Add a smaller unit
        </Button>
      )}
      {units && units.length > 1 ? (
        <Alert>
          {`1 ${units[0].name} = ${units
            .slice(1)
            .map((x) => unitCount(units[0].size / x.size, x.name))
            .join(" = ")}. `}
          {`Example: ${units[0].size * 3 + units.slice(1).reduce((n, x) => n + x.size * 2, 0)} is shown as "${formatStock(units[0].size * 3 + units.slice(1).reduce((n, x) => n + x.size * 2, 0), units)}".`}
          {cheaper(units).map((x) => (
            <span key={x.name} className="mt-1 block font-medium">
              {`Please check: 1 ${x.name} costs ${cash(x.price)}, but ${unitCount(x.n, x.small)} cost ${cash(x.sum)}.`}
            </span>
          ))}
        </Alert>
      ) : (
        "wrong" in done && value.length > 1 && <p className="text-xs text-slate-500">{done.wrong}</p>
      )}
    </div>
  );
}

/** A big unit that costs more than its parts is often a typing mistake. */
export function cheaper(units: UnitInput[]) {
  return units.flatMap((u, i) => {
    const s = units[i + 1];
    if (!s || !u.price || !s.price) return [];
    const n = u.size / s.size;
    const sum = roundTo(n * s.price, 3); // 100 * 1.15 is 114.99999999999999 for a computer
    return u.price > sum ? [{ name: u.name, price: u.price, n, small: s.name, sum }] : [];
  });
}
