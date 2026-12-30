"use client";
// Settings, tabs: Country and money, Tax, Payments, Receipt and Selling.
import { useState } from "react";
import { Plus } from "lucide-react";
import { Alert, Button, Field, Input, Select, Textarea, Toggle } from "@/components/ui";
import { useApp } from "@/components/app-context";
import { DATE_STYLES } from "@/lib/dates";
import { newKey } from "@/lib/client";
import { numberOrEmpty, useSave, type Settings } from "./shared";
import { CountryForm, fromBoxes, toBoxes } from "./country-form";
import { fromTaxBoxes, TaxForm, toTaxBoxes } from "./tax-form";

type Props = { s: Settings["settings"]; onSaved: () => void };

const Save = ({ busy, onClick }: { busy: boolean; onClick: () => void }) => (
  <div className="flex justify-end">
    <Button loading={busy} onClick={onClick}>
      Save
    </Button>
  </div>
);

export function CountryAndMoney({ s, onSaved }: Props) {
  const [f, setF] = useState(toBoxes(s.pharmacy));
  const [calendar, setCalendar] = useState(s.calendar);
  const { busy, save } = useSave(s, onSaved);
  return (
    <div className="card max-w-2xl space-y-4 p-5">
      <CountryForm value={f} onChange={setF} />
      <Field label="How dates look">
        <Select data-field="calendar" value={calendar} onChange={(e) => setCalendar(e.target.value as typeof calendar)}>
          {DATE_STYLES.map((d) => (
            <option key={d.key} value={d.key}>
              {d.label}
            </option>
          ))}
        </Select>
      </Field>
      <Save
        busy={busy}
        onClick={() => save({ pharmacy: { ...fromBoxes(f), setupDone: s.pharmacy.setupDone }, calendar }, true)}
      />
    </div>
  );
}

export function Tax({ s, onSaved }: Props) {
  const [f, setF] = useState(toTaxBoxes(s.tax));
  const { busy, save } = useSave(s, onSaved);
  const { money } = useApp();
  return (
    <div className="card max-w-2xl space-y-4 p-5">
      <TaxForm value={f} onChange={setF} money={money} />
      <Alert>A change is only for new sales. Old sales keep the tax of their day.</Alert>
      <Save busy={busy} onClick={() => save({ tax: fromTaxBoxes(f) }, true)} />
    </div>
  );
}

type Place = Settings["settings"]["payments"]["mobile"][number];
export function Payments({ s, onSaved }: Props) {
  const [f, setF] = useState(s.payments);
  const { busy, save } = useSave(s, onSaved);
  return (
    <div className="card max-w-2xl space-y-6 p-5">
      <p className="text-sm text-slate-500">
        Cash is always there. Type the names of your mobile money services and banks. The worker picks one when a
        customer pays.
      </p>
      <Places
        title="Mobile money"
        add="Add a mobile money service"
        list={f.mobile}
        saved={s.payments.mobile}
        onChange={(mobile) => setF({ ...f, mobile })}
      />
      <Places
        title="Banks"
        add="Add a bank"
        list={f.bank}
        saved={s.payments.bank}
        onChange={(bank) => setF({ ...f, bank })}
      />
      <Save busy={busy} onClick={() => save({ payments: f })} />
    </div>
  );
}

function Places(p: { title: string; add: string; list: Place[]; saved: Place[]; onChange: (l: Place[]) => void }) {
  const change = (id: string, patch: Partial<Place>) =>
    p.onChange(p.list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  return (
    <div className="space-y-2">
      <h2 className="font-semibold">{p.title}</h2>
      {!p.list.length && <p className="text-sm text-slate-500">None yet.</p>}
      {p.list.map((x) => (
        <div key={x.id} className="flex items-center gap-3">
          <Input
            data-field="name"
            aria-label={`Name (${p.title})`}
            value={x.name}
            maxLength={40}
            onChange={(e) => change(x.id, { name: e.target.value })}
          />
          <Toggle checked={x.on} onChange={(on) => change(x.id, { on })} label={`Use ${x.name || "this"}`} />
          {!p.saved.some((o) => o.id === x.id) && (
            <Button variant="ghost" size="sm" onClick={() => p.onChange(p.list.filter((o) => o.id !== x.id))}>
              Remove
            </Button>
          )}
        </div>
      ))}
      <Button
        variant="secondary"
        size="sm"
        data-change
        icon={<Plus className="h-4 w-4" />}
        onClick={() => p.onChange([...p.list, { id: newKey(), name: "", on: true }])}
      >
        {p.add}
      </Button>
    </div>
  );
}

export function Receipt({ s, onSaved }: Props) {
  const [f, setF] = useState(s.receipt);
  const { busy, save } = useSave(s, onSaved);
  return (
    <div className="card max-w-2xl space-y-4 p-5">
      <Field label="Width of the paper" hint="Look at your printer or at the paper roll.">
        <Select
          data-field="paper"
          value={String(f.paper)}
          onChange={(e) => setF({ ...f, paper: Number(e.target.value) as 80 | 58 })}
        >
          <option value="80">80 mm (normal)</option>
          <option value="58">58 mm (small)</option>
        </Select>
      </Field>
      <Field label="Extra text at the top" hint="It comes under the name, address and phone of the branch.">
        <Textarea data-field="top" rows={2} value={f.top} onChange={(e) => setF({ ...f, top: e.target.value })} />
      </Field>
      <Field label="Text at the bottom" hint="Like a thank you, or your rules for returns.">
        <Textarea
          data-field="bottom"
          rows={3}
          value={f.bottom}
          onChange={(e) => setF({ ...f, bottom: e.target.value })}
        />
      </Field>
      <Switch label="Show the logo" on={f.showLogo} onChange={(showLogo) => setF({ ...f, showLogo })} />
      <Switch
        label="Show the name of the worker"
        on={f.showWorker}
        onChange={(showWorker) => setF({ ...f, showWorker })}
      />
      <Save busy={busy} onClick={() => save({ receipt: f })} />
    </div>
  );
}

function Switch({
  label,
  text,
  on,
  onChange,
}: {
  label: string;
  text?: string;
  on: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div>
      <div className="flex items-center gap-3">
        <Toggle checked={on} onChange={onChange} label={label} />
        <span className="text-sm font-medium">{label}</span>
      </div>
      {text && <p className="mt-1 text-xs text-slate-500">{text}</p>}
    </div>
  );
}

export function Selling({ s, onSaved }: Props) {
  const [f, setF] = useState({
    scanner: s.scanner,
    blockExpired: s.blockExpired,
    days: s.expiryDays.map(String),
    returnDays: String(s.returnDays),
    offlineDays: String(s.offlineDays),
    bigDiscount: String(s.bigDiscount),
    manyReturns: String(s.manyReturns),
  });
  const { busy, save } = useSave(s, onSaved);
  const box = (key: "returnDays" | "offlineDays" | "bigDiscount" | "manyReturns", label: string, hint: string) => (
    <Field label={label} hint={hint}>
      <Input
        data-field={key}
        inputMode="numeric"
        value={f[key]}
        onChange={(e) => setF({ ...f, [key]: e.target.value })}
      />
    </Field>
  );
  return (
    <div className="card max-w-2xl space-y-5 p-5">
      <Switch
        label="We use a barcode scanner"
        text="The counter is ready for the scanner all the time. You can still search by name."
        on={f.scanner}
        onChange={(scanner) => setF({ ...f, scanner })}
      />
      <Switch
        label="Block expired medicine"
        text="Off: the worker sees a red warning and can go on. This is saved in the history. On: expired medicine can not be sold."
        on={f.blockExpired}
        onChange={(blockExpired) => setF({ ...f, blockExpired })}
      />
      <div>
        <div className="mb-1 text-sm font-medium">Warn this many days before the expiry date</div>
        <div className="grid grid-cols-3 gap-2">
          {f.days.map((d, i) => (
            <Input
              key={i}
              data-field="expiryDays"
              inputMode="numeric"
              aria-label={`Days, number ${i + 1}`}
              value={d}
              onChange={(e) => setF({ ...f, days: f.days.map((x, n) => (n === i ? e.target.value : x)) })}
            />
          ))}
        </div>
        <p className="mt-1 text-xs text-slate-500">These are the lists on the Expiry page.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {box(
          "returnDays",
          "Days to bring medicine back",
          "A customer can bring it back this many days after the sale.",
        )}
        {box(
          "bigDiscount",
          "Alert for a big discount (percent)",
          "The owner gets an alert when a discount is bigger than this.",
        )}
        {box(
          "manyReturns",
          "Alert for many returns",
          "The managers get an alert when one worker takes medicine back this many times on one day.",
        )}
        {box(
          "offlineDays",
          "Days to sell without internet",
          "After this many days without internet, the computer must go online one time before it can sell again.",
        )}
      </div>
      <Save
        busy={busy}
        onClick={() =>
          save(
            {
              scanner: f.scanner,
              blockExpired: f.blockExpired,
              expiryDays: f.days.map(numberOrEmpty),
              returnDays: numberOrEmpty(f.returnDays),
              offlineDays: numberOrEmpty(f.offlineDays),
              bigDiscount: numberOrEmpty(f.bigDiscount),
              manyReturns: numberOrEmpty(f.manyReturns),
            },
            true,
          )
        }
      />
    </div>
  );
}
