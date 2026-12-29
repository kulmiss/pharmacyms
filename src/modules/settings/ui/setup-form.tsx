"use client";
import { useState, type ReactNode } from "react";
import { Store } from "lucide-react";
import { Button, Field, Input, Select, useToast } from "@/components/ui";
import { api, errorText } from "@/lib/client";
import { DATE_STYLES } from "@/lib/dates";
import type { Settings } from "@/lib/settings";
import { useFormKey } from "@/lib/use-form-key";
import { CountryForm, fromBoxes, toBoxes } from "./country-form";
import { fromTaxBoxes, TaxForm, toTaxBoxes } from "./tax-form";

type Start = Pick<Settings, "branding" | "pharmacy" | "tax" | "calendar">;

/** The first page of a new pharmacy. One short form, then the work can start. */
export function SetupForm({ s }: { s: Start }) {
  const toast = useToast();
  const once = useFormKey();
  const [name, setName] = useState("");
  const [color, setColor] = useState(s.branding.brandColor);
  const [country, setCountry] = useState(toBoxes(s.pharmacy));
  const [calendar, setCalendar] = useState(s.calendar);
  const [tax, setTax] = useState(toTaxBoxes(s.tax));
  const [branch, setBranch] = useState({ name: "", address: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const money = { currency: country.currency, decimals: Number(country.decimals) || 0 };
  const save = async () => {
    setBusy(true);
    try {
      await api("/setup", {
        once,
        body: {
          branding: { name, brandColor: color },
          pharmacy: { ...fromBoxes(country), setupDone: true },
          calendar,
          tax: fromTaxBoxes(tax),
          branch,
        },
      });
      location.href = "/";
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };
  return (
    <main className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
      <div className="mb-6 flex items-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-xl bg-brand text-white">
          <Store className="h-6 w-6" />
        </span>
        <div>
          <h1 className="text-2xl font-bold">Set up your pharmacy</h1>
          <p className="text-sm text-slate-500">It takes 2 minutes. You can change everything later in Settings.</p>
        </div>
      </div>
      <div className="space-y-4">
        <Part n={1} title="Your pharmacy">
          <Field label="Name of the pharmacy">
            <Input
              data-field="branding.name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              autoFocus
            />
          </Field>
          <Field label="Color">
            <div className="flex flex-wrap gap-2">
              {["#0f766e", "#2563eb", "#15803d", "#7c3aed", "#be123c", "#c2410c"].map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  aria-pressed={color === c}
                  onClick={() => setColor(c)}
                  className={`h-10 w-10 rounded-full border-4 ${color === c ? "border-slate-900 dark:border-white" : "border-transparent"}`}
                  style={{ background: c }}
                />
              ))}
            </div>
          </Field>
        </Part>
        <Part n={2} title="Country and money">
          <CountryForm value={country} onChange={setCountry} />
          <Field label="How dates look">
            <Select value={calendar} onChange={(e) => setCalendar(e.target.value as typeof calendar)}>
              {DATE_STYLES.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.label}
                </option>
              ))}
            </Select>
          </Field>
        </Part>
        <Part n={3} title="Tax">
          <TaxForm value={tax} onChange={setTax} money={money} />
        </Part>
        <Part n={4} title="Your first branch">
          <Field label="Name of the branch" hint="Only one shop? Type the name of the street or the town.">
            <Input
              data-field="branch.name"
              value={branch.name}
              onChange={(e) => setBranch({ ...branch, name: e.target.value })}
            />
          </Field>
          <Field label="Address">
            <Input
              data-field="branch.address"
              value={branch.address}
              onChange={(e) => setBranch({ ...branch, address: e.target.value })}
            />
          </Field>
          <Field label="Phone">
            <Input
              data-field="branch.phone"
              type="tel"
              value={branch.phone}
              onChange={(e) => setBranch({ ...branch, phone: e.target.value })}
            />
          </Field>
        </Part>
        <Button size="lg" className="w-full" loading={busy} onClick={save}>
          Save and start
        </Button>
      </div>
    </main>
  );
}

function Part({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="card space-y-4 p-5">
      <h2 className="flex items-center gap-2 font-semibold">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-brand text-xs font-bold text-white">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}
