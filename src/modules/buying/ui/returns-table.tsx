"use client";
import { Undo2 } from "lucide-react";
import { useApp } from "@/components/app-context";
import { DataTable } from "@/components/data-table";
import { Empty, type Column } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { formatStock } from "@/lib/units";
import { useServerTable } from "@/lib/use-server-table";
import type { GET as ReturnsGet } from "@/app/api/v1/supplier-returns/route";

type Row = ApiData<typeof ReturnsGet>["returns"][number];

/** Products that went back to a supplier. */
export function ReturnsTable({ supplierId }: { supplierId: string }) {
  const { cash, when, can } = useApp();
  const t = useServerTable<ApiData<typeof ReturnsGet>>("supplier-returns", "/supplier-returns", { supplierId });
  const columns: Column<Row>[] = [
    {
      key: "products",
      label: "Products",
      mobile: "title",
      canHide: false,
      wide: true,
      render: (r) => (
        <ul>
          {r.lines.map((l) => (
            <li key={l.batchId}>
              <span className="font-medium">{l.name}</span>, {formatStock(l.qty, l.units)}
            </li>
          ))}
        </ul>
      ),
    },
    { key: "why", label: "Why", wide: true, render: (r) => r.reason },
    ...(can("costs.view") ? [{ key: "total", label: "We got back", render: (r: Row) => cash(r.total) }] : []),
    { key: "at", label: "When", render: (r) => when(r.at) },
    { key: "who", label: "Who", render: (r) => r.userName },
  ];
  return (
    <DataTable
      id="supplier-returns"
      rows={t.data?.returns}
      state={t.state}
      server={{ ...t.server, onSort: undefined }}
      empty={<Empty icon={<Undo2 />} title="Nothing given back yet" />}
      columns={columns}
    />
  );
}
