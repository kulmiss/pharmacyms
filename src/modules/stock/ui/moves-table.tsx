"use client";
import Link from "next/link";
import { useApp } from "@/components/app-context";
import { useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Empty, type Column } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { formatStock } from "@/lib/units";
import { useServerTable } from "@/lib/use-server-table";
import { MOVE_KINDS } from "../rules";
import type { GET as MovesGet } from "@/app/api/v1/stock/moves/route";

type Move = ApiData<typeof MovesGet>["moves"][number];

/** Every change of the stock: who, when, why and how much. For one product, or for all. */
export function MovesTable({ productId, filters }: { productId?: string; filters?: Record<string, string> }) {
  const { user, when } = useApp();
  const { nameOf } = useBranches();
  const t = useServerTable<ApiData<typeof MovesGet>>(
    "stock-moves",
    "/stock/moves",
    { ...filters, ...(productId ? { productId } : {}) },
    !!productId,
  );
  const columns: Column<Move>[] = [
    { key: "at", label: "When", mobile: "sub", render: (m) => <span className="whitespace-nowrap">{when(m.at)}</span> },
    ...(productId
      ? []
      : [
          {
            key: "product",
            label: "Product",
            mobile: "title" as const,
            wide: true,
            render: (m: Move) => (
              <Link href={`/products/${m.productId}`} className="font-medium hover:underline">
                {m.product}
              </Link>
            ),
          },
        ]),
    {
      key: "kind",
      label: "What",
      wide: true,
      ...(productId ? { mobile: "title" as const } : {}),
      render: (m) => (
        <span>
          {MOVE_KINDS[m.kind] ?? m.kind}
          {m.reason && <span className="block text-xs text-slate-500">{m.reason}</span>}
        </span>
      ),
    },
    {
      key: "qty",
      label: "Change",
      wide: true,
      render: (m) => (
        <span className={m.qty < 0 ? "text-red-600" : "text-green-700 dark:text-green-500"}>
          {m.qty < 0 ? "– " : "+ "}
          {formatStock(Math.abs(m.qty), m.units)}
        </span>
      ),
    },
    { key: "after", label: "Stock after", wide: true, render: (m) => formatStock(m.after, m.units) },
    { key: "batch", label: "Batch", hidden: true, render: (m) => m.batchNo || "–" },
    ...(user.allBranches ? [{ key: "branch", label: "Branch", render: (m: Move) => nameOf(m.branchId) }] : []),
    { key: "who", label: "Who", render: (m) => m.userName },
  ];
  return (
    <DataTable
      id="stock-moves"
      rows={t.data?.moves}
      state={t.state}
      server={{ ...t.server, onSort: undefined }}
      search={productId ? undefined : { ...t.search, placeholder: "Search by product" }}
      empty={<Empty title="Nothing yet" text="Every change of the stock is saved here." />}
      columns={columns}
    />
  );
}
