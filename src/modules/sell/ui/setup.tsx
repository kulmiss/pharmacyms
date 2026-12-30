"use client";
import { useState } from "react";
import { Monitor } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useWorkBranch } from "@/components/branch-pick";
import { Alert, Button, Field, Input } from "@/components/ui";
import { errorText } from "@/lib/client";
import { useFormKey } from "@/lib/use-form-key";
import { setupComputer } from "../engine";

/** The first sale on this computer. */
export function SetupComputer() {
  const { can } = useApp();
  const { branchId, box } = useWorkBranch(); // "" = the list of branches is not here yet (slow internet)
  const once = useFormKey();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await setupComputer(branchId || null, name.trim(), once);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  if (!can("sales.sell"))
    return (
      <div className="card mx-auto mt-6 max-w-md p-6 text-center">
        <h1 className="text-lg font-semibold">Nobody sells on this computer yet</h1>
        <p className="mt-2 text-sm text-slate-500">Somebody who may sell must open this page here one time.</p>
      </div>
    );
  return (
    <form onSubmit={go} className="card mx-auto mt-6 max-w-md space-y-4 p-6">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand dark:bg-slate-800">
          <Monitor className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-lg font-semibold">Sell on this computer</h1>
          <p className="mt-1 text-sm text-slate-500">
            You do this only one time. The computer gets its own letter for the receipt numbers.
          </p>
        </div>
      </div>
      {error && <Alert kind="danger">{error}</Alert>}
      {box}
      <Field label="Name of this computer (you can leave it empty)">
        <Input maxLength={60} placeholder="Counter 1" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Button size="lg" className="w-full" loading={busy} disabled={!branchId} type="submit">
        Start
      </Button>
    </form>
  );
}
