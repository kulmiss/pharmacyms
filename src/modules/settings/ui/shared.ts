"use client";
// Used by more than one tab of the Settings page.
import { useRef, useState } from "react";
import { api, errorText, onlyChanged } from "@/lib/client";
import { useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import type { GET as SettingsGet } from "@/app/api/v1/settings/route";

export type Settings = ApiData<typeof SettingsGet>;

type Values = Record<string, unknown>;
const isGroup = (v: unknown): v is Values => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * What to save: only what this person changed, on top of what is saved now. start = how it was when the page opened.
 * Before, a page that was open for a long time put back everything that a coworker had changed in the meantime.
 */
export function mergeSettings(form: Values, start: Values, now: Values): Values {
  return Object.fromEntries(
    Object.entries(onlyChanged(form, start)).map(([k, v]) => {
      const [was, saved] = [start[k], now[k]];
      return [k, isGroup(v) && isGroup(was) && isGroup(saved) ? { ...saved, ...onlyChanged(v, was) } : v];
    }),
  );
}

export function useSave(s: Settings["settings"], onSaved: () => void) {
  const [busy, setBusy] = useState(false);
  const start = useRef<Values>(s);
  const toast = useToast();
  const save = async (form: Values, reload = false) => {
    setBusy(true);
    try {
      const now: Values = (await api<Settings>("/settings")).settings;
      const body = mergeSettings(form, start.current, now);
      await api("/settings", { method: "PATCH", body });
      // A coworker changed something too: show it.
      const other = Object.keys(form).some((k) => JSON.stringify(now[k]) !== JSON.stringify(s[k as keyof typeof s]));
      start.current = { ...start.current, ...form };
      toast.ok("Saved.");
      onSaved();
      if (reload || other) setTimeout(() => location.reload(), 400);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, save };
}

// An empty box is sent as "nothing" (null), so the server asks for a number. Before, Number("") made it 0:
// an empty "Auto logout" box quietly turned auto logout off.
// Letters stay letters: NaN would arrive as "nothing" too, and "nothing" is a good answer in some boxes.
export const numberOrEmpty = (v: number | string) => {
  const n = String(v).trim() === "" ? null : Number(v);
  return Number.isNaN(n) ? v : n;
};
