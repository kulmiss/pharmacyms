"use client";
import { useState } from "react";
import Link from "next/link";
import { ReceiptText } from "lucide-react";
import { useApp } from "@/components/app-context";
import { BranchFilter, useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Badge, Button, Empty, Stat, Tabs, type Column } from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { many } from "@/lib/plural";
import { useServerTable } from "@/lib/use-server-table";
import { PayForm } from "./pay-form";
import type { GET as BillsGet } from "@/app/api/v1/bills/route";

type Bill = ApiData<typeof BillsGet>["bills"][number];
export const billName = (b: { kind: string; number: number; billNo: string }) =>
  b.billNo ? `Bill ${b.billNo}` : b.kind === "OLD" ? `Old bill ${b.number}` : `Delivery ${b.number}`;

/** Bills of one supplier, or of all. */
export function BillsTable({ supplierId, onChanged }: { supplierId?: string; onChanged?: () => void }) {
  const { cash, date, dayText, user } = useApp();
  const { nameOf } = useBranches();
  const [show, setShow] = useAddress("bills", "open", ["open", "late", "all"]);
  const [branchId, setBranch] = useAddress("branch", "");
  const t = useServerTable<ApiData<typeof BillsGet>>("bills", "/bills", {
    show: show === "all" ? "" : show,
    branchId,
    ...(supplierId ? { supplierId } : {}),
  });
  const [pay, setPay] = useState<Bill | null>(null);
  const today = t.data?.today ?? "";
  const columns: Column<Bill>[] = [
    {
      key: "bill",
      label: "Bill",
      mobile: "title",
      canHide: false,
      render: (b) => (
        <Link href={`/stock/deliveries/${b.id}`} className="font-medium hover:underline">
          {billName(b)}
        </Link>
      ),
    },
    ...(supplierId
      ? []
      : [
          {
            key: "supplier",
            label: "Supplier",
            mobile: "sub" as const,
            render: (b: Bill) => (
              <Link href={`/buying/suppliers/${b.supplier.id}`} className="hover:underline">
                {b.supplier.name}
              </Link>
            ),
          },
        ]),
    { key: "at", label: "Date", render: (b) => date(b.at) },
    {
      key: "due",
      label: "Last day to pay",
      render: (b) =>
        !b.dueDate ? (
          "–"
        ) : b.left > 0 && b.dueDate < today ? (
          <Badge color="red">{dayText(b.dueDate)}, too late</Badge>
        ) : (
          dayText(b.dueDate)
        ),
    },
    { key: "total", label: "Total", render: (b) => cash(b.total) },
    { key: "paid", label: "Paid", hidden: true, render: (b) => cash(b.paid) },
    {
      key: "left",
      label: "Still to pay",
      render: (b) => (b.left > 0 ? <b className="font-semibold">{cash(b.left)}</b> : <Badge color="green">Paid</Badge>),
    },
    ...(user.allBranches ? [{ key: "branch", label: "Branch", render: (b: Bill) => nameOf(b.branchId) }] : []),
    {
      key: "do",
      label: "",
      render: (b) =>
        b.left > 0 && (
          <Button size="sm" variant="secondary" onClick={() => setPay(b)}>
            Pay
          </Button>
        ),
    },
  ];
  return (
    <div className="space-y-3">
      {!supplierId && t.data && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Still to pay" value={cash(t.data.open.money)} sub={many(t.data.open.bills, "bill")} />
          <Stat
            label="Too late"
            value={cash(t.data.late.money)}
            sub={many(t.data.late.bills, "bill")}
            tone={t.data.late.bills ? "red" : undefined}
          />
        </div>
      )}
      {!supplierId && (
        <div className="max-w-xs">
          <BranchFilter value={branchId} onChange={setBranch} />
        </div>
      )}
      <DataTable
        id="bills"
        rows={t.data?.bills}
        state={t.state}
        server={{ ...t.server, onSort: undefined }}
        search={{
          ...t.search,
          placeholder: supplierId ? "Search by bill number" : "Search by supplier or bill number",
        }}
        top={
          <Tabs
            value={show}
            onChange={setShow}
            tabs={[
              { key: "open", label: "Not paid" },
              { key: "late", label: "Too late" },
              { key: "all", label: "All" },
            ]}
          />
        }
        empty={
          <Empty
            icon={<ReceiptText />}
            title={show === "all" ? "No bills yet" : "Nothing to pay"}
            text={show === "all" ? "A bill comes here when you receive products from a supplier." : undefined}
          />
        }
        columns={columns}
      />
      {pay && (
        <PayForm
          supplier={pay.supplier}
          bill={{ id: pay.id, name: billName(pay) }}
          owe={pay.left}
          onClose={() => setPay(null)}
          onSaved={() => {
            setPay(null);
            void t.mutate();
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}
