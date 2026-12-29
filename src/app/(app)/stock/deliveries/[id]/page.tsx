"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { ChevronLeft, PackagePlus } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Alert, Empty, LinkButton, PageHeader, Skeleton, type Column } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { errorText, fetcher } from "@/lib/client";
import { unitCount } from "@/lib/units";
import { ExpiryBadge } from "@/modules/stock/ui/expiry";
import type { GET as DeliveryGet } from "@/app/api/v1/deliveries/[id]/route";

type Line = ApiData<typeof DeliveryGet>["delivery"]["lines"][number];

export default function DeliveryPage() {
  const { id } = useParams<{ id: string }>();
  const { can, cash, date, dayText } = useApp();
  const { nameOf } = useBranches();
  const { data, error } = useSWR<ApiData<typeof DeliveryGet>>(`/deliveries/${id}`, fetcher);
  if (error && !data) return <Empty title="This delivery did not open" text={errorText(error)} />;
  if (!data) return <Skeleton rows={8} />;
  const d = data.delivery;
  const seeCost = can("costs.view");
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
          title={d.kind === "START" ? `First stock ${d.number}` : `Delivery ${d.number}`}
          actions={
            can("stock.receive") && (
              <LinkButton href="/stock/receive" variant="secondary" icon={<PackagePlus className="h-4 w-4" />}>
                Receive more
              </LinkButton>
            )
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
      </dl>
      <DataTable id="delivery-lines" rows={d.lines} search={{ placeholder: "Search by name" }} columns={columns} />
    </div>
  );
}
