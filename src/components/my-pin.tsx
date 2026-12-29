"use client";
import { useState } from "react";
import useSWR from "swr";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, fetcher } from "@/lib/client";
import type { GET as PinGet } from "@/app/api/v1/auth/pin/route";
import { useApp } from "./app-context";
import { Button, Field, Input, Modal, useToast } from "./ui";

/** The own PIN for the counter. */
export function MyPin({ onClose }: { onClose: () => void }) {
  const { can } = useApp();
  const { data } = useSWR<ApiData<typeof PinGet>>("/auth/pin", fetcher);
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const save = async () => {
    if (pin !== again) return toast.error("The two PINs are not the same.");
    setBusy(true);
    try {
      await api("/auth/pin", { body: { password, pin } });
      toast.ok("Your PIN is saved.");
      onClose();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const digits = (set: (s: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) =>
    set(e.target.value.replace(/\D/g, ""));
  return (
    <Modal
      open
      onClose={onClose}
      title={data?.hasPin ? "Change my PIN" : "Set my PIN"}
      cancel
      footer={
        <Button loading={busy} onClick={save}>
          Save
        </Button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-500">
          {can("approvals.give")
            ? "With the PIN you say yes at the counter, for example to a big discount. The cashier stays logged in. Tell it to nobody."
            : "A short number for the counter. Tell it to nobody."}
        </p>
        <Field label="Your password">
          <Input
            data-field="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="New PIN (4 to 8 numbers)">
            <Input
              data-field="pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={pin}
              onChange={digits(setPin)}
            />
          </Field>
          <Field label="New PIN again">
            <Input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              value={again}
              onChange={digits(setAgain)}
            />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
