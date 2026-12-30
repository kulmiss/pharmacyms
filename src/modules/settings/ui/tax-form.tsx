"use client";
// The tax: used by the setup page and by Settings.
import { Field, Input, Select, Toggle } from "@/components/ui";
import { formatMoney, type Money } from "@/lib/money";
import { taxOfLine } from "@/lib/tax";
import type { Settings } from "@/lib/settings";

export type TaxBoxes = { on: boolean; name: string; percent: string; number: string; inside: boolean };
export const toTaxBoxes = (t: Settings["tax"]): TaxBoxes => ({ ...t, percent: t.percent ? String(t.percent) : "" });
export const fromTaxBoxes = (t: TaxBoxes) => {
  const percent = t.percent.trim() === "" ? null : Number(t.percent.replace(",", "."));
  // No tax: the box is not on the screen, so a wrong text in it must not stop the saving.
  return { ...t, percent: t.on ? percent : percent || 0 };
};

export function TaxForm({
  value: f,
  onChange,
  money,
}: {
  value: TaxBoxes;
  onChange: (v: TaxBoxes) => void;
  money: Money;
}) {
  const percent = Number(f.percent.replace(",", "."));
  const example = f.on && percent > 0 && percent <= 100 ? taxOfLine(100, percent, f.inside, money.decimals) : null;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Toggle checked={f.on} onChange={(on) => onChange({ ...f, on })} label="We take tax on sales" />
        <span className="text-sm font-medium">We take tax on sales</span>
      </div>
      {f.on && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name of the tax" hint="Like VAT, GST or Sales tax.">
            <Input
              data-field="name"
              value={f.name}
              maxLength={20}
              onChange={(e) => onChange({ ...f, name: e.target.value })}
            />
          </Field>
          <Field label="Percent" hint="A product can have its own percent, or no tax.">
            <Input
              data-field="percent"
              inputMode="decimal"
              value={f.percent}
              onChange={(e) => onChange({ ...f, percent: e.target.value })}
              placeholder="15"
            />
          </Field>
          <Field label="Your prices" className="sm:col-span-2">
            <Select
              data-field="inside"
              value={f.inside ? "in" : "out"}
              onChange={(e) => onChange({ ...f, inside: e.target.value === "in" })}
            >
              <option value="in">The tax is in the prices already</option>
              <option value="out">The tax is added at the end of the sale</option>
            </Select>
          </Field>
          <Field
            label="Your tax number (you can leave it empty)"
            hint="It is on the receipt."
            className="sm:col-span-2"
          >
            <Input data-field="number" value={f.number} onChange={(e) => onChange({ ...f, number: e.target.value })} />
          </Field>
          {example && (
            <p className="rounded-lg bg-slate-100 p-3 text-sm sm:col-span-2 dark:bg-slate-800">
              Example: a product has the price {formatMoney(100, money)}. The customer pays{" "}
              <b>{formatMoney(example.total, money)}</b>. {formatMoney(example.tax, money)} of this is {f.name || "tax"}
              .
            </p>
          )}
        </div>
      )}
      <p className="text-xs text-slate-500">
        Not sure about the percent, or which products have no tax? Please ask a local tax expert. Every country has
        other rules.
      </p>
    </div>
  );
}
