"use client";
import { useRouter } from "next/navigation";
import { Receipt } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Badge, Empty, type Column } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { useServerTable } from "@/lib/use-server-table";
import type { GET as SalesGet } from "@/app/api/v1/sales/route";

type Row = ApiData<typeof SalesGet>["sales"][number];

export const SALE_BADGES = (s: {
  status: string;
  problem: boolean;
  offline: boolean;
  discount: number;
  returned: boolean;
}) => (
  <span className="inline-flex flex-wrap gap-1">
    {s.status === "CANCELLED" && <Badge color="red">Cancelled</Badge>}
    {s.returned && <Badge color="amber">Returned</Badge>}
    {s.problem && <Badge color="amber">Please check</Badge>}
    {s.offline && <Badge>No internet</Badge>}
    {s.discount > 0 && <Badge color="blue">Discount</Badge>}
  </span>
);

export function SalesTable({ id, filters }: { id: string; filters: Record<string, string> }) {
  const { cash, when, user } = useApp();
  const { nameOf } = useBranches();
  const router = useRouter();
  const t = useServerTable<ApiData<typeof SalesGet>>(id, "/sales", filters);
  const columns: Column<Row>[] = [
    {
      key: "number",
      label: "Receipt",
      mobile: "title",
      canHide: false,
      render: (s) => <span className="whitespace-nowrap font-medium">{s.number}</span>,
    },
    { key: "at", label: "When", mobile: "sub", render: (s) => when(s.at) },
    {
      key: "products",
      label: "Products",
      wide: true,
      render: (s) => (
        <span className="line-clamp-2">
          {s.products.slice(0, 3).join(", ")}
          {s.products.length > 3 && ` and ${s.products.length - 3} more`}
        </span>
      ),
    },
    {
      key: "total",
      label: "Total",
      render: (s) => (
        <span className={s.status === "CANCELLED" ? "text-slate-500 line-through" : "font-medium"}>
          {cash(s.total)}
        </span>
      ),
    },
    { key: "pay", label: "Paid with", render: (s) => s.payments.join(", ") || "–" },
    { key: "who", label: "Who", render: (s) => s.userName },
    ...(user.allBranches ? [{ key: "branch", label: "Branch", render: (s: Row) => nameOf(s.branchId) }] : []),
    { key: "state", label: "", render: (s) => SALE_BADGES(s) },
  ];
  return (
    <DataTable
      id={id}
      rows={t.data?.sales}
      state={t.state}
      server={{ ...t.server, onSort: undefined }}
      search={{ ...t.search, placeholder: "Receipt, product, worker or payment number" }}
      onRowClick={(s) => router.push(`/sales/${s.id}`)}
      top={
        !!t.data?.total && (
          <p className="px-3 pt-3 text-sm text-slate-500">
            Together: <b className="text-slate-900 dark:text-slate-100">{cash(t.data.sum)}</b>
          </p>
        )
      }
      empty={<Empty icon={<Receipt />} title="No sales here" text="Sales from the selling page come here." />}
      columns={columns}
    />
  );
}
