"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { useApp } from "@/components/app-context";
import { useBranches, useWorkBranch } from "@/components/branch-pick";
import { useLeaveGuard } from "@/components/leave-guard";
import { Button, Empty, Field, Input, PageHeader, Select, Skeleton, Textarea, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, fetcher } from "@/lib/client";
import { BAD_NUMBER, roundTo, typedNumber } from "@/lib/money";
import { useFresh } from "@/lib/use-fresh";
import { useFormKey } from "@/lib/use-form-key";
import { RETURN_REASONS } from "@/modules/buying/rules";
import { SupplierPick } from "@/modules/buying/ui/supplier-pick";
import { BatchItems, readItems, type Item } from "@/modules/stock/ui/batch-items";
import type { GET as DeliveryGet } from "@/app/api/v1/deliveries/[id]/route";

type Delivery = ApiData<typeof DeliveryGet>["delivery"];

/** ?supplier= or ?delivery= : the products of this delivery are in the list already. */
export default function GiveBackPage() {
  return (
    <Suspense>
      <GiveBack />
    </Suspense>
  );
}

function GiveBack() {
  const q = useSearchParams();
  const { can } = useApp();
  const { nameOf } = useBranches();
  const { branchId, box } = useWorkBranch();
  const deliveryId = q.get("delivery");
  const { data, error } = useSWR<ApiData<typeof DeliveryGet>>(
    useFresh(deliveryId && `/deliveries/${deliveryId}`),
    fetcher,
    { revalidateOnFocus: false },
  );
  if (!can("buying.manage"))
    return <Empty title="You are not allowed to open this page" text="Please ask your manager." />;
  if (error && !data) return <Empty title="This delivery did not open" text={errorText(error)} />;
  if (deliveryId && !data) return <Skeleton rows={6} />;
  const d = data?.delivery;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Give products back"
        sub={
          d
            ? `Products of delivery ${d.number} go back to ${d.supplier?.name}. ${nameOf(d.branchId)}.`
            : "Products leave your stock and go back to the supplier. We owe the supplier less."
        }
      />
      <Form
        key={d ? d.branchId : branchId}
        branchId={d ? d.branchId : branchId}
        box={d ? null : box}
        delivery={d}
        supplier={d?.supplier?.id ?? q.get("supplier") ?? ""}
      />
    </div>
  );
}

/** The batches of the delivery that are still in stock. */
function start(d?: Delivery): Item[] {
  const items: Item[] = [];
  for (const l of d?.lines ?? []) {
    if (l.now <= 0) continue;
    let item = items.find((i) => i.product.id === l.productId);
    if (!item) {
      item = { product: { id: l.productId, name: l.name, strength: "", units: l.units }, batches: [], qty: {} };
      items.push(item);
    }
    if (item.batches.some((b) => b.id === l.batchId)) continue;
    item.batches.push({
      id: l.batchId,
      branchId: d!.branchId,
      productId: l.productId,
      batchNo: l.batchNo,
      expiry: l.expiry,
      qty: l.now,
      cost: l.cost === null ? null : l.cost / l.unitSize,
      createdAt: d!.at,
    });
  }
  return items;
}

function Form({
  branchId,
  box,
  delivery,
  supplier,
}: {
  branchId: string;
  box: React.ReactNode;
  delivery?: Delivery;
  supplier: string;
}) {
  const { can, money, cash } = useApp();
  const toast = useToast();
  const once = useFormKey();
  const router = useRouter();
  const [supplierId, setSupplier] = useState(supplier);
  const [items, setItems] = useState<Item[]>(() => start(delivery));
  const [f, setF] = useState({ reason: "", note: "", total: "" });
  const [own, setOwn] = useState(false); // the worker typed another amount
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const guard = useLeaveGuard("This is not saved yet.", saved || !items.length, !delivery && items.length > 0);
  const list = readItems(items.filter((i) => Object.values(i.qty).some((x) => Object.values(x).some(Boolean))));
  const sum =
    typeof list === "string"
      ? null
      : roundTo(
          list.reduce((n, l) => n + l.qty * (l.cost ?? 0), 0),
          money.decimals,
        );
  useEffect(() => {
    if (!own && sum !== null) setF((x) => ({ ...x, total: sum ? String(sum) : "" }));
  }, [sum, own]);
  const save = async () => {
    if (typeof list === "string") return toast.error(list);
    if (!list.length) return toast.error("Please type how many you give back.");
    const total = typedNumber(f.total, money.decimals);
    if (Number.isNaN(total)) return toast.error(BAD_NUMBER);
    // Before, an emptied box was saved as the full sum, and nobody saw that number.
    if (own && total === null)
      return toast.error("Please type how much the supplier gives back. Type 0 when it is nothing.");
    setBusy(true);
    try {
      await api("/supplier-returns", {
        body: {
          branchId,
          supplierId,
          deliveryId: delivery?.id ?? null,
          reason: f.reason,
          note: f.note,
          total: own ? total : null,
          items: list.map(({ batchId, qty }) => ({ batchId, qty })),
        },
        once,
      });
      setSaved(true);
      toast.ok("Saved. The products are out of your stock.");
      router.push(`/buying/suppliers/${supplierId}?tab=returns`);
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4" {...guard.watch}>
      {guard.dialog}
      {!delivery && (
        <section className="card grid gap-3 p-4 sm:grid-cols-2">
          <SupplierPick value={supplierId} onChange={setSupplier} />
          {box}
        </section>
      )}
      <BatchItems
        branchId={branchId}
        items={items}
        onChange={setItems}
        empty="Scan or search the products that go back."
      />
      <section className="card grid gap-3 p-4 sm:grid-cols-2">
        <Field label="Why?">
          <Select data-field="reason" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>
            <option value="">Pick a reason</option>
            {RETURN_REASONS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </Select>
        </Field>
        {can("costs.view") && (
          <Field
            label={`The supplier gives us back (${money.currency})`}
            hint={sum ? `Buying prices together: ${cash(sum)}. This goes off our bills.` : "This goes off our bills."}
          >
            <Input
              data-field="total"
              inputMode="decimal"
              value={f.total}
              onChange={(e) => {
                setOwn(true);
                setF({ ...f, total: e.target.value });
              }}
            />
          </Field>
        )}
        <div className="sm:col-span-2">
          <Field label={f.reason === "Other" ? "What happened?" : "Note (you can leave it empty)"}>
            <Textarea data-field="note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </Field>
        </div>
        <div className="flex justify-end sm:col-span-2">
          <Button size="lg" loading={busy} disabled={!items.length || !branchId} onClick={save}>
            Give back
          </Button>
        </div>
      </section>
    </div>
  );
}
