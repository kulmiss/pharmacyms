"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { FileSpreadsheet, History, Pill, Plus } from "lucide-react";
import { useApp } from "@/components/app-context";
import { DataTable } from "@/components/data-table";
import { Badge, Button, Empty, Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { fetcher } from "@/lib/client";
import { useServerTable } from "@/lib/use-server-table";
import { fullName, KINDS, type Kind } from "@/modules/products/rules";
import { ProductPhoto } from "@/modules/products/ui/photo-box";
import { ProductForm } from "@/modules/products/ui/product-form";
import type { GET as ProductsGet } from "@/app/api/v1/products/route";
import type { GET as GroupsGet } from "@/app/api/v1/products/groups/route";

export default function ProductsPage() {
  const { can, cash } = useApp();
  const router = useRouter();
  const [kind, setKind] = useAddress("kind", "");
  const [group, setGroup] = useAddress("group", "");
  const [show, setShow] = useAddress("show", "", ["", "paper", "noprice", "off"]);
  const t = useServerTable<ApiData<typeof ProductsGet>>("products", "/products", { kind, group, show });
  const { data: ideas } = useSWR<ApiData<typeof GroupsGet>>("/products/groups", fetcher);
  const [adding, setAdding] = useState(false);
  const manage = can("products.manage");
  return (
    <div>
      <PageHeader
        title="Products"
        sub="Everything you sell, with units and prices."
        actions={
          <>
            <LinkButton href="/products/prices" variant="secondary" icon={<History className="h-4 w-4" />}>
              Price changes
            </LinkButton>
            {manage && (
              <LinkButton href="/products/import" variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />}>
                Excel
              </LinkButton>
            )}
            {manage && (
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
                Add product
              </Button>
            )}
          </>
        }
      />
      <DataTable
        id="products"
        rows={t.data?.products}
        state={t.state}
        server={t.server}
        search={{ ...t.search, placeholder: "Search by name, medicine or barcode" }}
        onRowClick={(p) => router.push(`/products/${p.id}`)}
        activeFilters={[kind, group, show].filter(Boolean).length}
        onClearFilters={() => {
          setKind("");
          setGroup("");
          setShow("");
        }}
        filters={
          <>
            <Field label="Type">
              <Select value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="">All types</option>
                {Object.entries(KINDS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Group">
              <Select value={group} onChange={(e) => setGroup(e.target.value)}>
                <option value="">All groups</option>
                {ideas?.groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </Select>
            </Field>
            <Field label="Show">
              <Select value={show} onChange={(e) => setShow(e.target.value as typeof show)}>
                <option value="">All that are on</option>
                <option value="paper">Needs a doctor&apos;s paper</option>
                <option value="noprice">Without a price</option>
                <option value="off">Turned off</option>
              </Select>
            </Field>
          </>
        }
        empty={
          <Empty
            title="No products yet"
            icon={<Pill />}
            text={
              manage ? "Add your first product, or bring all products with Excel." : "Your manager adds the products."
            }
          />
        }
        columns={[
          {
            key: "name",
            label: "Name",
            mobile: "title",
            canHide: false,
            wide: true,
            sort: true,
            render: (p) => (
              <span className="flex items-center gap-3">
                <ProductPhoto url={p.photoUrl} />
                <span className="min-w-0">
                  <span className="block font-medium">{fullName(p)}</span>
                  <span className="block text-xs font-normal text-slate-500">
                    {[p.generic, p.form].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </span>
            ),
          },
          { key: "group", label: "Group", sort: true, render: (p) => p.groupName || KINDS[p.kind as Kind] },
          { key: "maker", label: "Maker", sort: true, hidden: true, render: (p) => p.maker || "–" },
          { key: "shelf", label: "Shelf", sort: true, render: (p) => p.shelf || "–" },
          {
            key: "prices",
            label: "Prices",
            wide: true,
            render: (p) => (
              <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm">
                {p.units
                  .filter((u) => u.sell)
                  .map((u) => (
                    <span key={u.id} className="whitespace-nowrap">
                      <span className="text-slate-500">{u.name}</span>{" "}
                      {u.price ? (
                        <b className="font-medium">{cash(u.price)}</b>
                      ) : (
                        <span className="text-amber-600">no price</span>
                      )}
                    </span>
                  ))}
              </span>
            ),
          },
          {
            key: "st",
            label: "Notes",
            mobile: "sub",
            render: (p) => (
              <span className="flex flex-wrap gap-1">
                {!p.active && <Badge dot>Turned off</Badge>}
                {p.needsPaper && <Badge color="blue">Doctor&apos;s paper</Badge>}
              </span>
            ),
          },
        ]}
      />
      {adding && (
        <ProductForm
          product={null}
          onClose={() => setAdding(false)}
          onSaved={(p) => {
            setAdding(false);
            void t.mutate();
            router.push(`/products/${p.id}`);
          }}
        />
      )}
    </div>
  );
}
