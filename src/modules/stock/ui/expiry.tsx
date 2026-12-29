"use client";
import { useState } from "react";
import { useApp } from "@/components/app-context";
import { Badge, Input } from "@/components/ui";
import { expiryState, expiryText, readExpiry, type Day } from "@/lib/batches";
import { dayKey, formatDayKey } from "@/lib/dates";

export function useToday() {
  const { user } = useApp();
  return dayKey(new Date(), user.timeZone);
}

/** The expiry date in color: red = expired, yellow = soon. */
export function ExpiryBadge({ expiry }: { expiry: Day | null }) {
  const { calendar, counter } = useApp();
  const today = useToday();
  const state = expiryState(expiry, today, counter.expiryDays);
  if (state === "none") return <span className="text-slate-500">No date</span>;
  const text = expiryText(expiry, today, calendar);
  if (state === "ok") return <span>{text}</span>;
  return <Badge color={state === "expired" ? "red" : "amber"}>{text}</Badge>;
}

/** Type "03/2027" or "0327" (the last day of March 2027), or a full day. The date that we understood is under the box. */
export function ExpiryInput({
  value,
  onChange,
  field = "expiry",
  label = "Expiry date",
}: {
  value: string;
  onChange: (text: string) => void;
  field?: string;
  label?: string;
}) {
  const { calendar } = useApp();
  const today = useToday();
  const [away, setAway] = useState(false);
  const day = readExpiry(value, calendar);
  const wrong = day === "wrong";
  return (
    <span className="block">
      <Input
        data-field={field}
        aria-label={label}
        inputMode="numeric"
        placeholder="MM/YYYY"
        value={value}
        aria-invalid={(wrong && away) || undefined}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setAway(false)}
        onBlur={() => setAway(true)}
      />
      {value && (!wrong || away) && (
        <span
          className={`mt-1 block text-xs ${wrong || (day && day < today) ? "font-medium text-red-600" : "text-slate-500"}`}
        >
          {wrong
            ? "Please type it like 03/2027."
            : day &&
              (day < today ? `Expired: ${formatDayKey(day, calendar)}` : `Good until ${formatDayKey(day, calendar)}`)}
        </span>
      )}
    </span>
  );
}
