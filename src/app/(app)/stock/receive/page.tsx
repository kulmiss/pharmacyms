"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { FileSpreadsheet } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useWorkBranch } from "@/components/branch-pick";
import { DateBox } from "@/components/date-box";
import { Alert, Checkbox, Empty, Field, Input, LinkButton, PageHeader, Skeleton } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { errorText, fetcher } from "@/lib/client";
import { useFresh } from "@/lib/use-fresh";
import { formatStock, inUnitsOfNow, unitsThen } from "@/lib/units";
import { SupplierPick } from "@/modules/buying/ui/supplier-pick";
import { newLine, ReceiveForm, type Line } from "@/modules/stock/ui/receive-form";
import type { GET as OrderGet } from "@/app/api/v1/orders/[id]/route";

type Order = ApiData<typeof OrderGet>;

export default function ReceivePage() {
  return (
    <Suspense>
      <Receive />
    </Suspense>
  );
}

/** ?first=1 : the first stock. ?order= : the products of this order that did not come yet are in the list already. */
function Receive() {
  const orderId = useSearchParams().get("order");
  const { can } = useApp();
  const { data, error } = useSWR<Order>(useFresh(orderId && `/orders/${orderId}`), fetcher, {
    revalidateOnFocus: false,
  });
  if (error && !data) return <Empty title="This order did not open" text={errorText(error)} />;
  if (orderId && !data) return <Skeleton rows={8} />;
  return (
    <div className="space-y-4">
      <PageHeader
        title={data ? `Receive order ${data.order.number}` : "Receive products"}
        sub={
          data
            ? `From ${data.order.supplier.name}. Change the numbers when less or more came.`
            : "New products go in the stock with batch number and expiry date."
        }
        actions={
          !data && (
            <>
              {can("costs.view") && (
                <LinkButton href="/stock/first" variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />}>
                  First stock with Excel
                </LinkButton>
              )}
              <LinkButton href="/stock/deliveries" variant="secondary">
                All deliveries
              </LinkButton>
            </>
          )
        }
      />
      {data && data.order.status !== "ORDERED" && data.order.status !== "PART" ? (
        <Empty title="This order is closed" text="Nothing more comes for this order." />
      ) : (
        <Form key={orderId ?? ""} order={data} />
      )}
    </div>
  );
}

/** What did not come yet, in the unit of the order. When that does not fit, or is not there any more, in another. */
function openLines(o: Order): Line[] {
  return o.lines.flatMap((l) => {
    const left = l.qty * l.unitSize - l.gotBase;
    if (left <= 0) return [];
    const { size, qty } = inUnitsOfNow(left, l.unitSize, l.product.units);
    return newLine(l.product, {
      size,
      qty: String(qty),
      cost: l.cost === null ? "" : String(Math.round((l.cost / l.unitSize) * size * 1000) / 1000),
    });
  });
}

function Form({ order }: { order?: Order }) {
  const { branchId, box } = useWorkBranch();
  const { on } = useApp();
  const router = useRouter();
  const asked = useSearchParams().get("first") === "1"; // the link on Home of a new pharmacy
  const [first, setFirst] = useState(asked && !order);
  const [f, setF] = useState({ supplierId: order?.order.supplierId ?? "", billNo: "", dueDate: "" });
  const [start] = useState(() => (order ? openLines(order) : []));
  const [deliveries] = useState(order?.deliveries.length);
  const buying = on("buying") && !first;
  const came = order?.lines.filter((l) => l.gotBase) ?? [];
  return (
    <ReceiveForm
      branchId={order?.order.branchId ?? branchId}
      start={start}
      extra={
        first
          ? { kind: "START" }
          : {
              kind: "BUY",
              ...(buying
                ? {
                    supplierId: f.supplierId || undefined,
                    orderId: order?.order.id,
                    seen: deliveries,
                    billNo: f.billNo,
                    dueDate: f.dueDate || null,
                  }
                : {}),
            }
      }
      onSaved={(d) => router.push(order ? `/buying/orders/${order.order.id}` : `/stock/deliveries/${d.id}`)}
      head={
        <div className="space-y-3">
          {!order && (
            <div className="grid items-end gap-3 sm:grid-cols-2">
              {box}
              <Checkbox
                checked={first}
                onChange={setFirst}
                label="This is our first stock (it was in the shop already)"
              />
            </div>
          )}
          {buying && (
            <div className="grid gap-3 sm:grid-cols-3">
              <SupplierPick
                value={f.supplierId}
                onChange={(supplierId) => setF((now) => ({ ...now, supplierId }))}
                none="No supplier"
                disabled={!!order}
              />
              <Field label="Bill number">
                <Input data-field="billNo" value={f.billNo} onChange={(e) => setF({ ...f, billNo: e.target.value })} />
              </Field>
              <Field label="Last day to pay">
                <DateBox
                  data-field="dueDate"
                  value={f.dueDate}
                  onChange={(e) => setF({ ...f, dueDate: e.target.value })}
                />
              </Field>
            </div>
          )}
          {came.length > 0 && (
            <Alert>
              Here already:{" "}
              {came
                .slice(0, 5)
                .map(
                  (l) =>
                    `${l.name} ${formatStock(l.gotBase, unitsThen({ name: l.unitName, size: l.unitSize }, l.product.units))}`,
                )
                .join(", ")}
              {came.length > 5 && ` and ${came.length - 5} more`}.{" "}
              <Link href={`/buying/orders/${order!.order.id}`} className="font-medium underline">
                See the order
              </Link>
            </Alert>
          )}
        </div>
      }
    />
  );
}
