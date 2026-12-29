"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { Plus, Truck } from "lucide-react";
import { useApp } from "@/components/app-context";
import { DataTable } from "@/components/data-table";
import { Badge, Button, Empty, PageHeader, type Column } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { fetcher } from "@/lib/client";
import { SupplierForm } from "@/modules/buying/ui/supplier-form";
import type { GET as SuppliersGet } from "@/app/api/v1/suppliers/route";

type Row = ApiData<typeof SuppliersGet>["suppliers"][number];

export default function SuppliersPage() {
  const { can, cash } = useApp();
  const router = useRouter();
  const { data } = useSWR<ApiData<typeof SuppliersGet>>("/suppliers", fetcher);
  const [adding, setAdding] = useState(false);
  const columns: Column<Row>[] = [
    {
      key: "name",
      label: "Name",
      mobile: "title",
      canHide: false,
      wide: true,
      sort: (s) => s.name,
      text: (s) => `${s.name} ${s.phone} ${s.address} ${s.taxNumber}`,
      render: (s) => (
        <span className="font-medium">
          {s.name} {!s.active && <Badge color="gray">Off</Badge>}
        </span>
      ),
    },
    { key: "phone", label: "Phone", render: (s) => s.phone || "–" },
    { key: "address", label: "Address", wide: true, render: (s) => s.address || "–" },
    ...(can("buying.pay")
      ? [
          {
            key: "debt",
            label: "We owe",
            sort: (s: Row) => s.owe?.debt ?? 0,
            render: (s: Row) =>
              !s.owe?.debt ? "–" : s.owe.debt < 0 ? `They owe us ${cash(-s.owe.debt)}` : cash(s.owe.debt),
          },
          {
            key: "late",
            label: "Too late",
            sort: (s: Row) => s.owe?.overdue ?? 0,
            render: (s: Row) => (s.owe?.overdue ? <Badge color="red">{cash(s.owe.overdue)}</Badge> : "–"),
          },
        ]
      : []),
  ];
  return (
    <div className="space-y-3">
      <PageHeader
        title="Suppliers"
        sub="The companies that bring your products."
        actions={
          can("buying.manage") && (
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
              Add supplier
            </Button>
          )
        }
      />
      <DataTable
        id="suppliers"
        rows={data?.suppliers}
        search={{ placeholder: "Search by name or phone" }}
        onRowClick={(s) => can("buying.view") && router.push(`/buying/suppliers/${s.id}`)}
        empty={<Empty icon={<Truck />} title="No suppliers yet" text="Add the first one with the button above." />}
        columns={columns}
      />
      {adding && (
        <SupplierForm
          onClose={() => setAdding(false)}
          onSaved={(s) => {
            setAdding(false);
            router.push(`/buying/suppliers/${s.id}`);
          }}
        />
      )}
    </div>
  );
}
