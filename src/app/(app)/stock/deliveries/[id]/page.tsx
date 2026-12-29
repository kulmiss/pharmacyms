"use client";
import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { Banknote, ChevronLeft, PackagePlus, Pencil, Undo2 } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Alert, Badge, Button, Empty, LinkButton, PageHeader, Skeleton, type Column } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { errorText, fetcher } from "@/lib/client";
import { roundTo } from "@/lib/money";
import { unitCount } from "@/lib/units";
import { BillForm } from "@/modules/buying/ui/bill-form";
import { billName } from "@/modules/buying/ui/bills-table";
import { PayForm } from "@/modules/buying/ui/pay-form";
import { ExpiryBadge } from "@/modules/stock/ui/expiry";
import type { GET as DeliveryGet } from "@/app/api/v1/deliveries/[id]/route";

type Line = ApiData<typeof DeliveryGet>["delivery"]["lines"][number];

export default function DeliveryPage() {
  const { id } = useParams<{ id: string }>();
  const [open, setOpen] = useState<"bill" | "pay" | null>(null);
  const { can, on, cash, date, dayText } = useApp();
  const { nameOf } = useBranches();
  const { data, error, mutate } = useSWR<ApiData<typeof DeliveryGet>>(`/deliveries/${id}`, fetcher);
  if (error && !data) return <Empty title="This delivery did not open" text={errorText(error)} />;
  if (!data) return <Skeleton rows={8} />;
  const d = data.delivery;
  const seeCost = can("costs.view");
  const buying = can("buying.manage") && on("buying");
  const left = roundTo((d.total ?? 0) - (d.paid ?? 0), 3);
  const saved = () => {
    setOpen(null);
    void mutate();
  };
  const facts = [
    ["Date", date(d.at, true)],
    ["Branch", nameOf(d.branchId)],
    ["Who", d.userName],
    ["Supplier", d.supplier?.name],
    ["Bill number", d.billNo],
    ["Last day to pay", d.dueDate && dayText(d.dueDate)],
    ["Note", d.note],
  ].filter(([, v]) => v);
  const columns: Column<Line>[] = [
    {
      key: "name",
      label: "Product",
      mobile: "title",
      wide: true,
      canHide: false,
      text: (l) => l.name,
      render: (l) => (
        <Link href={`/products/${l.productId}`} className="font-medium hover:underline">
          {l.name}
        </Link>
      ),
    },
    { key: "qty", label: "How many", render: (l) => unitCount(l.qty, l.unitName) },
    { key: "batch", label: "Batch", render: (l) => l.batchNo || "–" },
    { key: "expiry", label: "Expiry date", render: (l) => <ExpiryBadge expiry={l.expiry} /> },
    ...(seeCost
      ? [
          { key: "cost", label: "Buying price", render: (l: Line) => `${cash(l.cost)} for 1 ${l.unitName}` },
          { key: "total", label: "Together", render: (l: Line) => cash(l.total) },
        ]
      : []),
  ];
  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/stock/deliveries"
          className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:underline"
        >
          <ChevronLeft className="h-4 w-4" /> Deliveries
        </Link>
        <PageHeader
          title={
            d.kind === "START" ? `First stock ${d.number}` : d.kind === "OLD" ? `Old bill` : `Delivery ${d.number}`
          }
          actions={
            <>
              {buying && d.supplier && d.lines.some((l) => l.now > 0) && (
                <LinkButton
                  href={`/buying/returns/new?delivery=${d.id}`}
                  variant="secondary"
                  icon={<Undo2 className="h-4 w-4" />}
                >
                  Give back
                </LinkButton>
              )}
              {can("buying.manage") && seeCost && (
                <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setOpen("bill")}>
                  Correct
                </Button>
              )}
              {can("buying.pay") && on("buying") && d.supplier && left > 0 && (
                <Button icon={<Banknote className="h-4 w-4" />} onClick={() => setOpen("pay")}>
                  Pay
                </Button>
              )}
              {can("stock.receive") && (
                <LinkButton href="/stock/receive" variant="secondary" icon={<PackagePlus className="h-4 w-4" />}>
                  Receive more
                </LinkButton>
              )}
            </>
          }
        />
      </div>
      {!d.priced && seeCost && (
        <Alert kind="warn">
          {d.userName} may not see buying prices. The system took the last price. Please check the prices.
        </Alert>
      )}
      <dl className="card grid grid-cols-2 gap-3 p-4 text-sm md:grid-cols-4">
        {facts.map(([label, v]) => (
          <div key={label}>
            <dt className="text-slate-500">{label}</dt>
            <dd className="break-words font-medium">{v}</dd>
          </div>
        ))}
        {seeCost && (
          <div>
            <dt className="text-slate-500">Total</dt>
            <dd className="text-lg font-semibold">{cash(d.total)}</dd>
          </div>
        )}
        {seeCost && d.supplier && (
          <div>
            <dt className="text-slate-500">Still to pay</dt>
            <dd className="text-lg font-semibold">{left > 0 ? cash(left) : <Badge color="green">Paid</Badge>}</dd>
          </div>
        )}
      </dl>
      {d.kind !== "OLD" && (
        <DataTable id="delivery-lines" rows={d.lines} search={{ placeholder: "Search by name" }} columns={columns} />
      )}
      {open === "bill" && <BillForm delivery={d} onClose={() => setOpen(null)} onSaved={saved} />}
      {open === "pay" && (
        <PayForm
          supplier={d.supplier!}
          bill={{ id: d.id, name: billName(d) }}
          owe={left}
          onClose={() => setOpen(null)}
          onSaved={saved}
        />
      )}
    </div>
  );
}
