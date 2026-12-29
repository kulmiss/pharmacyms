"use client";
import { useRouter } from "next/navigation";
import { ClipboardPen } from "lucide-react";
import { useApp } from "@/components/app-context";
import { BranchFilter, useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Badge, Empty, Tabs, type Column } from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { many } from "@/lib/plural";
import { useServerTable } from "@/lib/use-server-table";
import { ORDER_STATUS } from "../rules";
import type { GET as OrdersGet } from "@/app/api/v1/orders/route";

type Order = ApiData<typeof OrdersGet>["orders"][number];

/** Orders to one supplier, or to all. */
export function OrdersTable({ supplierId }: { supplierId?: string }) {
  const { cash, when, can, user } = useApp();
  const { nameOf } = useBranches();
  const router = useRouter();
  const [show, setShow] = useAddress("orders", supplierId ? "all" : "open", ["open", "all"]);
  const [branchId, setBranch] = useAddress("branch", "");
  const t = useServerTable<ApiData<typeof OrdersGet>>("orders", "/orders", {
    show: show === "all" ? "" : show,
    branchId,
    ...(supplierId ? { supplierId } : {}),
  });
  const columns: Column<Order>[] = [
    {
      key: "n",
      label: "Number",
      mobile: "title",
      canHide: false,
      render: (o) => <span className="font-medium">Order {o.number}</span>,
    },
    {
      key: "status",
      label: "Status",
      render: (o) => <Badge color={ORDER_STATUS[o.status]?.color}>{ORDER_STATUS[o.status]?.label ?? o.status}</Badge>,
    },
    ...(supplierId
      ? []
      : [{ key: "supplier", label: "Supplier", mobile: "sub" as const, render: (o: Order) => o.supplier.name }]),
    { key: "lines", label: "Products", render: (o) => many(o.lines, "line") },
    ...(can("costs.view") ? [{ key: "total", label: "Total", render: (o: Order) => cash(o.total) }] : []),
    { key: "at", label: "Date", render: (o) => when(o.createdAt) },
    { key: "who", label: "Who", render: (o) => o.userName },
    ...(user.allBranches ? [{ key: "branch", label: "Branch", render: (o: Order) => nameOf(o.branchId) }] : []),
  ];
  return (
    <div className="space-y-3">
      {!supplierId && (
        <div className="max-w-xs">
          <BranchFilter value={branchId} onChange={setBranch} />
        </div>
      )}
      <DataTable
        id="orders"
        rows={t.data?.orders}
        state={t.state}
        server={{ ...t.server, onSort: undefined }}
        search={{ ...t.search, placeholder: "Search by number or supplier" }}
        onRowClick={(o) => router.push(`/buying/orders/${o.id}`)}
        top={
          <Tabs
            value={show}
            onChange={setShow}
            tabs={[
              { key: "open", label: "On the way" },
              { key: "all", label: "All" },
            ]}
          />
        }
        empty={
          <Empty
            icon={<ClipboardPen />}
            title={show === "open" ? "No order is on the way" : "No orders yet"}
            text="Make an order here, or from the page What to buy."
          />
        }
        columns={columns}
      />
    </div>
  );
}
