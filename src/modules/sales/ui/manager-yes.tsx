"use client";
import { Field, Input, Select } from "@/components/ui";

export type Yes = { id: string; pin: string };
/** A manager picks the own name and types the PIN. The worker stays logged in. */
export function ManagerYes({
  approvers,
  value,
  onChange,
}: {
  approvers: { id: string; name: string }[];
  value: Yes;
  onChange: (y: Yes) => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/40">
      <p className="text-sm font-medium">A manager must say yes.</p>
      {approvers.length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Manager">
            <Select value={value.id} onChange={(e) => onChange({ ...value, id: e.target.value })}>
              <option value="">Pick a name</option>
              {approvers.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="PIN of the manager">
            <Input
              data-field="pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={value.pin}
              onChange={(e) => onChange({ ...value, pin: e.target.value.replace(/\D/g, "") })}
            />
          </Field>
        </div>
      ) : (
        <p className="text-sm">
          No manager has a PIN yet. A manager can set it: press the own name on top, then &quot;My PIN&quot;.
        </p>
      )}
    </div>
  );
}
