"use client";
import { useRouter } from "next/navigation";
import { PackagePlus, Truck } from "lucide-react";
import { useApp } from "@/components/app-context";
import { BranchFilter, useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Badge, Empty, LinkButton, PageHeader, type Column } from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { many } from "@/lib/plural";
import { useServerTable } from "@/lib/use-server-table";
import type { GET as DeliveriesGet } from "@/app/api/v1/deliveries/route";

type Row = ApiData<typeof DeliveriesGet>["deliveries"][number];

export default function DeliveriesPage() {
  const { can, cash, when, user } = useApp();
  const { nameOf } = useBranches();
  const router = useRouter();
  const [branchId, setBranch] = useAddress("branch", "");
  const t = useServerTable<ApiData<typeof DeliveriesGet>>("deliveries", "/deliveries", { branchId });
  const columns: Column<Row>[] = [
    {
      key: "number",
      label: "Delivery",
      mobile: "title",
      canHide: false,
      render: (d) => (
        <span className="font-medium">{d.kind === "START" ? `First stock ${d.number}` : `Delivery ${d.number}`}</span>
      ),
    },
    { key: "at", label: "When", mobile: "sub", render: (d) => when(d.at) },
    { key: "supplier", label: "Supplier", render: (d) => d.supplier?.name ?? "–" },
    { key: "bill", label: "Bill", render: (d) => d.billNo || "–" },
    { key: "lines", label: "Products", render: (d) => many(d.lines, "line") },
    ...(can("costs.view")
      ? [
          {
            key: "total",
            label: "Total",
            render: (d: Row) => (
              <span>
                {cash(d.total)} {!d.priced && <Badge color="amber">Check prices</Badge>}
              </span>
            ),
          },
        ]
      : []),
    ...(user.allBranches ? [{ key: "branch", label: "Branch", render: (d: Row) => nameOf(d.branchId) }] : []),
    { key: "who", label: "Who", render: (d) => d.userName },
  ];
  return (
    <div className="space-y-3">
      <PageHeader
        title="Deliveries"
        sub="All products that came in."
        actions={
          can("stock.receive") && (
            <LinkButton href="/stock/receive" icon={<PackagePlus className="h-4 w-4" />}>
              Receive products
            </LinkButton>
          )
        }
      />
      <div className="max-w-xs">
        <BranchFilter value={branchId} onChange={setBranch} />
      </div>
      <DataTable
        id="deliveries"
        rows={t.data?.deliveries}
        state={t.state}
        server={{ ...t.server, onSort: undefined }}
        search={{ ...t.search, placeholder: "Search by number, bill or supplier" }}
        onRowClick={(d) => router.push(`/stock/deliveries/${d.id}`)}
        empty={<Empty icon={<Truck />} title="No deliveries yet" text="When products come, press Receive products." />}
        columns={columns}
      />
    </div>
  );
}
