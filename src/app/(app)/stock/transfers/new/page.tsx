"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { useBranches, useWorkBranch } from "@/components/branch-pick";
import { useLeaveGuard } from "@/components/leave-guard";
import { Alert, Button, Field, PageHeader, Select, Textarea, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText } from "@/lib/client";
import { useFormKey } from "@/lib/use-form-key";
import { BatchItems, readItems, type Item } from "@/modules/stock/ui/batch-items";
import type { POST as TransferPost } from "@/app/api/v1/transfers/route";

export default function NewTransferPage() {
  const { branchId, box } = useWorkBranch();
  // Another branch = other batches: start again with an empty list.
  return <Form key={branchId} branchId={branchId} box={box} />;
}

function Form({ branchId, box }: { branchId: string; box: React.ReactNode }) {
  const toast = useToast();
  const once = useFormKey();
  const router = useRouter();
  const { open } = useBranches();
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const guard = useLeaveGuard("The list is not sent yet.", saved || !items.length, items.length > 0);
  const others = open.filter((b) => b.id !== branchId);
  const send = async () => {
    const out = readItems(items);
    if (typeof out === "string") return toast.error(out);
    if (!to) return toast.error("Please pick the branch that gets the products.");
    setBusy(true);
    try {
      const r = await api<ApiData<typeof TransferPost>>("/transfers", {
        body: {
          fromBranchId: branchId,
          toBranchId: to,
          note,
          items: out.map(({ batchId, qty }) => ({ batchId, qty })),
        },
        once,
      });
      setSaved(true);
      toast.ok("Sent. The other branch can receive it now.");
      router.push(`/stock/transfers/${r.transfer.id}`);
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4" {...guard.watch}>
      {guard.dialog}
      <div>
        <Link
          href="/stock/transfers"
          className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:underline"
        >
          <ChevronLeft className="h-4 w-4" /> Between branches
        </Link>
        <PageHeader
          title="Send products"
          sub="The products leave your stock now. The other branch says when they are there."
        />
      </div>
      {!others.length && open.length > 0 && (
        <Alert kind="warn">There is only one branch. Add another branch first.</Alert>
      )}
      <section className="card grid gap-3 p-4 sm:grid-cols-2">
        {box}
        <Field label="To branch">
          <Select data-field="toBranchId" value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Pick a branch</option>
            {others.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
      </section>
      <BatchItems
        branchId={branchId}
        items={items}
        onChange={setItems}
        empty="Scan or search the products that you send."
      />
      <section className="card space-y-3 p-4">
        <Field label="Note (you can leave it empty)">
          <Textarea data-field="note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex justify-end">
          <Button size="lg" loading={busy} disabled={!items.length} onClick={send}>
            Send
          </Button>
        </div>
      </section>
    </div>
  );
}
