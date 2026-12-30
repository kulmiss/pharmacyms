"use client";
import { useState } from "react";
import { CalendarCheck2, PackageMinus } from "lucide-react";
import { useApp } from "@/components/app-context";
import { BranchFilter, useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Button, Empty, PageHeader, Tabs, useToast, type Column } from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { formatStock } from "@/lib/units";
import { useServerTable } from "@/lib/use-server-table";
import { fullName } from "@/modules/products/rules";
import { ExpiryBadge } from "@/modules/stock/ui/expiry";
import { TakeOut, type OutBatch } from "@/modules/stock/ui/take-out";
import type { GET as ExpiryGet } from "@/app/api/v1/stock/expiry/route";

type Row = ApiData<typeof ExpiryGet>["batches"][number];

export default function ExpiryPage() {
  const { can, cash, user } = useApp();
  const toast = useToast();
  const { nameOf } = useBranches();
  const [branchId, setBranch] = useAddress("branch", "");
  const [show, setShow] = useAddress("show", "expired");
  const t = useServerTable<ApiData<typeof ExpiryGet>>("expiry", "/stock/expiry", { branchId, show });
  const [picked, setPicked] = useState(new Set<string>());
  const [out, setOut] = useState<{ branchId: string; batches: OutBatch[] } | null>(null);
  const counts = t.data?.counts;
  const seeCost = can("costs.view");
  const mayTake = can("stock.remove");
  const rows = t.data?.batches;
  const take = (list: Row[]) => {
    if (new Set(list.map((b) => b.branchId)).size > 1) return toast.error("Please pick products of one branch only.");
    setOut({
      branchId: list[0].branchId,
      batches: list.map((b) => ({ ...b, name: fullName(b.product), units: b.product.units })),
    });
  };
  // The table shows one page. The batches that were picked on the other pages stay here: before, the bar said
  // "130 picked", but only those of this page were taken out.
  const [known] = useState(() => new Map<string, Row>());
  for (const b of rows ?? []) known.set(b.id, b);
  const chosen = [...picked].flatMap((id) => known.get(id) ?? []);
  const columns: Column<Row>[] = [
    {
      key: "name",
      label: "Product",
      mobile: "title",
      canHide: false,
      wide: true,
      render: (b) => (
        <span>
          <span className="font-medium">{fullName(b.product)}</span>
          <span className="block text-xs font-normal text-slate-500">
            {[b.product.generic, b.product.shelf && `Shelf ${b.product.shelf}`].filter(Boolean).join(" · ")}
          </span>
        </span>
      ),
    },
    { key: "expiry", label: "Expiry date", wide: true, render: (b) => <ExpiryBadge expiry={b.expiry} /> },
    { key: "batch", label: "Batch", render: (b) => b.batchNo || "–" },
    { key: "qty", label: "In stock", wide: true, render: (b) => formatStock(b.qty, b.product.units) },
    ...(seeCost ? [{ key: "value", label: "Buying value", render: (b: Row) => cash((b.cost ?? 0) * b.qty) }] : []),
    ...(user.allBranches ? [{ key: "branch", label: "Branch", render: (b: Row) => nameOf(b.branchId) }] : []),
    ...(mayTake
      ? [
          {
            key: "act",
            label: "",
            mobile: true,
            render: (b: Row) => (
              <Button size="sm" variant="secondary" onClick={() => take([b])}>
                Take out
              </Button>
            ),
          },
        ]
      : []),
  ];
  return (
    <div>
      <PageHeader title="Expiry dates" sub="Expired products, and products that expire soon." />
      <div className="mb-3 max-w-xs">
        <BranchFilter
          value={branchId}
          onChange={(b) => {
            setBranch(b);
            setPicked(new Set()); // else products that are not on the screen are taken out too
          }}
        />
      </div>
      <DataTable
        id="expiry"
        rows={rows}
        state={t.state}
        server={{ ...t.server, onSort: undefined }}
        search={{ ...t.search, placeholder: "Search by name or medicine" }}
        top={
          <Tabs
            value={show}
            onChange={(v) => {
              setShow(v);
              setPicked(new Set());
            }}
            tabs={[
              { key: "expired", label: `Expired${counts ? ` (${counts.expired})` : ""}` },
              ...(counts?.soon.map((s) => ({ key: String(s.days), label: `Next ${s.days} days (${s.count})` })) ?? []),
            ]}
          />
        }
        selection={mayTake ? { ids: picked, onChange: setPicked } : undefined}
        bulkBar={
          <Button
            size="sm"
            variant="danger"
            icon={<PackageMinus className="h-4 w-4" />}
            disabled={!chosen.length}
            onClick={() => take(chosen)}
          >
            Take out of the stock
          </Button>
        }
        empty={
          <Empty
            icon={<CalendarCheck2 />}
            title={show === "expired" ? "No expired products" : "Nothing expires in this time"}
            text="Good. There is nothing to do."
          />
        }
        columns={columns}
      />
      {out && (
        <TakeOut
          branchId={out.branchId}
          batches={out.batches}
          reason={show === "expired" ? "Expired" : ""}
          onClose={() => setOut(null)}
          onDone={() => {
            setOut(null);
            setPicked(new Set());
            void t.mutate();
          }}
        />
      )}
    </div>
  );
}
