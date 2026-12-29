"use client";
// The country and the money: used by the setup page and by Settings. Picking a country fills in the other boxes,
// and every box can be changed after that. No rule of a country is in the code.
import { useMemo } from "react";
import { Field, Input, Select } from "@/components/ui";
import { KNOWN_COUNTRIES } from "@/lib/countries";
import { currencyDecimals, formatMoney } from "@/lib/money";
import type { Settings } from "@/lib/settings";

export type CountryBoxes = {
  country: string;
  currency: string;
  decimals: string;
  timeZone: string;
  phoneCode: string;
  phoneLength: string;
  phoneLengthMax: string;
};

export const toBoxes = (p: Settings["pharmacy"]): CountryBoxes => ({
  country: p.country,
  currency: p.currency,
  decimals: String(p.decimals),
  timeZone: p.timeZone,
  phoneCode: p.phoneCode,
  phoneLength: String(p.phoneLength),
  phoneLengthMax: p.phoneLengthMax ? String(p.phoneLengthMax) : "",
});

const number = (v: string) => (v.trim() === "" ? null : Number(v));
export const fromBoxes = (b: CountryBoxes) => ({
  country: b.country,
  currency: b.currency.trim().toUpperCase(),
  decimals: number(b.decimals),
  timeZone: b.timeZone,
  phoneCode: b.phoneCode.trim(),
  phoneLength: number(b.phoneLength),
  phoneLengthMax: number(b.phoneLengthMax),
});

export function CountryForm({ value: f, onChange }: { value: CountryBoxes; onChange: (v: CountryBoxes) => void }) {
  const zones = useMemo(() => {
    const all = Intl.supportedValuesOf("timeZone");
    return f.timeZone && !all.includes(f.timeZone) ? [f.timeZone, ...all] : all;
  }, [f.timeZone]);
  const pick = (code: string) => {
    const c = KNOWN_COUNTRIES.find((x) => x.code === code);
    if (!c) return onChange({ ...f, country: "" });
    onChange({
      country: code,
      currency: c.currencies[0],
      decimals: String(currencyDecimals(c.currencies[0])),
      timeZone: c.timeZone,
      phoneCode: c.phoneCode,
      phoneLength: String(c.phoneLength),
      phoneLengthMax: c.phoneLengthMax ? String(c.phoneLengthMax) : "",
    });
  };
  const set = (k: keyof CountryBoxes) => (e: { target: { value: string } }) => onChange({ ...f, [k]: e.target.value });
  const decimals = Number(f.decimals);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Country" hint="This fills in the boxes below. You can change them." className="sm:col-span-2">
        <Select data-field="country" value={f.country} onChange={(e) => pick(e.target.value)}>
          <option value="">— Pick a country —</option>
          {KNOWN_COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Kind of money" hint="3 letters, like USD.">
        <Input
          data-field="currency"
          value={f.currency}
          maxLength={3}
          onChange={(e) => {
            const currency = e.target.value.toUpperCase();
            onChange({
              ...f,
              currency,
              decimals: /^[A-Z]{3}$/.test(currency) ? String(currencyDecimals(currency)) : f.decimals,
            });
          }}
        />
      </Field>
      <Field
        label="Numbers after the dot"
        hint={
          decimals >= 0 && decimals <= 3
            ? `A price looks like this: ${formatMoney(1250.375, { currency: f.currency, decimals })}`
            : undefined
        }
      >
        <Select data-field="decimals" value={f.decimals} onChange={set("decimals")}>
          <option value="0">0 (only whole numbers)</option>
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">3</option>
        </Select>
      </Field>
      <Field label="Time zone" className="sm:col-span-2">
        <Select data-field="timeZone" value={f.timeZone} onChange={set("timeZone")}>
          <option value="UTC">UTC</option>
          {zones
            .filter((z) => z !== "UTC")
            .map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, " ")}
              </option>
            ))}
        </Select>
      </Field>
      <Field label="Phone code" hint="Like +1.">
        <Input data-field="phoneCode" value={f.phoneCode} onChange={set("phoneCode")} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Numbers in a phone" hint="After the phone code.">
          <Input
            data-field="phoneLength"
            type="number"
            min={4}
            max={14}
            value={f.phoneLength}
            onChange={set("phoneLength")}
          />
        </Field>
        <Field label="At most" hint="Empty = always the same.">
          <Input
            data-field="phoneLengthMax"
            type="number"
            min={4}
            max={14}
            value={f.phoneLengthMax}
            onChange={set("phoneLengthMax")}
          />
        </Field>
      </div>
    </div>
  );
}
