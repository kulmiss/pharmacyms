"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, Trash2 } from "lucide-react";
import { useBranches, useWorkBranch } from "@/components/branch-pick";
import { useLeaveGuard } from "@/components/leave-guard";
import { Alert, Button, Field, PageHeader, Select, Textarea, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { sellOrder } from "@/lib/batches";
import { api, errorText } from "@/lib/client";
import { formatStock } from "@/lib/units";
import { useFormKey } from "@/lib/use-form-key";
import { fullName } from "@/modules/products/rules";
import type { Product } from "@/modules/products/ui/product-form";
import { ProductPick } from "@/modules/products/ui/product-pick";
import { ExpiryBadge, useToday } from "@/modules/stock/ui/expiry";
import { QtyBoxes, readQty, type QtyText } from "@/modules/stock/ui/qty";
import type { GET as ProductStock } from "@/app/api/v1/stock/product/[id]/route";
import type { POST as TransferPost } from "@/app/api/v1/transfers/route";

type Batch = ApiData<typeof ProductStock>["batches"][number];
type Item = { product: Product; batches: Batch[]; qty: Record<string, QtyText> };

export default function NewTransferPage() {
  const { branchId, box } = useWorkBranch();
  // Another branch = other batches: start again with an empty list.
  return <Form key={branchId} branchId={branchId} box={box} />;
}

function Form({ branchId, box }: { branchId: string; box: React.ReactNode }) {
  const toast = useToast();
  const once = useFormKey();
  const router = useRouter();
  const today = useToday();
  const { open } = useBranches();
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const guard = useLeaveGuard("The list is not sent yet.", saved || !items.length, items.length > 0);
  const others = open.filter((b) => b.id !== branchId);
  const add = async (p: Product) => {
    if (items.some((i) => i.product.id === p.id)) return toast.info(`${fullName(p)} is in the list already.`);
    try {
      const r = await api<ApiData<typeof ProductStock>>(`/stock/product/${p.id}?branchId=${branchId}`);
      const batches = sellOrder(
        r.batches.filter((b) => b.qty > 0),
        today,
      );
      if (!batches.length) return toast.error(`${fullName(p)} is not in stock here.`);
      setItems((all) => [...all, { product: p, batches, qty: {} }]);
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  const send = async () => {
    const out: { batchId: string; qty: number }[] = [];
    for (const i of items) {
      let any = false;
      for (const b of i.batches) {
        const n = readQty(i.qty[b.id] ?? {}, i.product.units);
        if (Number.isNaN(n)) return toast.error(`${fullName(i.product)}: please type whole numbers.`);
        if (!n) continue;
        if (n > b.qty)
          return toast.error(`${fullName(i.product)}: there are only ${formatStock(b.qty, i.product.units)}.`);
        any = true;
        out.push({ batchId: b.id, qty: n });
      }
      if (!any) return toast.error(`${fullName(i.product)}: please type how many you send.`);
    }
    if (!to) return toast.error("Please pick the branch that gets the products.");
    setBusy(true);
    try {
      const r = await api<ApiData<typeof TransferPost>>("/transfers", {
        body: { fromBranchId: branchId, toBranchId: to, note, items: out },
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
      <section className="card space-y-3 p-4">
        <h2 className="font-semibold">Products</h2>
        <ProductPick onPick={add} />
        {!items.length && (
          <p className="py-4 text-center text-sm text-slate-500">Scan or search the products that you send.</p>
        )}
        {items.map((i) => (
          <div key={i.product.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <div className="flex items-start justify-between gap-2">
              <span className="font-medium">{fullName(i.product)}</span>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Take ${fullName(i.product)} off the list`}
                onClick={() => setItems((all) => all.filter((x) => x !== i))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {i.batches.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <span className="text-sm">
                    <ExpiryBadge expiry={b.expiry} />
                    <span className="block text-xs text-slate-500">
                      {b.batchNo && `Batch ${b.batchNo} · `}
                      {formatStock(b.qty, i.product.units)}
                    </span>
                  </span>
                  <QtyBoxes
                    label={`${fullName(i.product)} ${b.batchNo}`}
                    units={i.product.units}
                    value={i.qty[b.id] ?? {}}
                    onChange={(q) =>
                      setItems((all) =>
                        all.map((x) => (x.product.id === i.product.id ? { ...x, qty: { ...x.qty, [b.id]: q } } : x)),
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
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
