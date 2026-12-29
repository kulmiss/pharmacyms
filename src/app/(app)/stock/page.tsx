"use client";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { Boxes, PackagePlus } from "lucide-react";
import { useApp } from "@/components/app-context";
import { BranchFilter } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Badge, Empty, Field, LinkButton, PageHeader, Select, Tabs, type Column } from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { fetcher } from "@/lib/client";
import { formatStock } from "@/lib/units";
import { useServerTable } from "@/lib/use-server-table";
import { fullName } from "@/modules/products/rules";
import { ExpiryBadge } from "@/modules/stock/ui/expiry";
import type { GET as StockGet } from "@/app/api/v1/stock/route";
import type { GET as GroupsGet } from "@/app/api/v1/products/groups/route";

type Row = ApiData<typeof StockGet>["products"][number];
const SHOW = ["", "low", "out", "below"] as const;

export default function StockPage() {
  const { can, cash } = useApp();
  const router = useRouter();
  const [branchId, setBranch] = useAddress("branch", "");
  const [group, setGroup] = useAddress("group", "");
  const [show, setShow] = useAddress("show", "", SHOW);
  const t = useServerTable<ApiData<typeof StockGet>>("stock", "/stock", { branchId, group, show });
  const { data: ideas } = useSWR<ApiData<typeof GroupsGet>>("/products/groups", fetcher);
  const seeCost = can("costs.view");
  const columns: Column<Row>[] = [
    {
      key: "name",
      label: "Product",
      mobile: "title",
      canHide: false,
      wide: true,
      sort: true,
      render: (p) => (
        <span>
          <span className="font-medium">{fullName(p)}</span>
          <span className="block text-xs font-normal text-slate-500">
            {[p.generic, p.shelf && `Shelf ${p.shelf}`].filter(Boolean).join(" · ")}
          </span>
        </span>
      ),
    },
    {
      key: "qty",
      label: "In stock",
      wide: true,
      sort: true,
      render: (p) => <span className={p.qty < 0 ? "font-medium text-red-600" : ""}>{formatStock(p.qty, p.units)}</span>,
    },
    {
      key: "expiry",
      label: "First to expire",
      sort: true,
      render: (p) => (p.expiry ? <ExpiryBadge expiry={p.expiry} /> : "–"),
    },
    ...(seeCost
      ? [
          {
            key: "value",
            label: "Buying value",
            sort: true as const,
            render: (p: Row) => (p.value ? cash(p.value) : "–"),
          },
        ]
      : []),
    {
      key: "st",
      label: "Status",
      mobile: "sub",
      render: (p) =>
        p.qty < 0 ? (
          <Badge color="red">Below zero</Badge>
        ) : p.qty === 0 ? (
          <Badge color={p.carried ? "red" : "gray"}>{p.carried ? "Out of stock" : "Never here"}</Badge>
        ) : p.low ? (
          <Badge color="amber">Low</Badge>
        ) : (
          <Badge color="green">OK</Badge>
        ),
    },
  ];
  return (
    <div>
      <PageHeader
        title="Stock"
        sub={
          seeCost && t.data?.stockValue != null
            ? `What is in the shop now. Buying value: ${cash(t.data.stockValue)}.`
            : "What is in the shop now."
        }
        actions={
          can("stock.receive") && (
            <LinkButton href="/stock/receive" icon={<PackagePlus className="h-4 w-4" />}>
              Receive products
            </LinkButton>
          )
        }
      />
      <DataTable
        id="stock"
        rows={t.data?.products}
        state={t.state}
        server={t.server}
        search={{ ...t.search, placeholder: "Search by name, medicine or barcode" }}
        onRowClick={(p) => router.push(`/products/${p.id}`)}
        top={
          <Tabs
            value={show}
            onChange={(v) => setShow(v as typeof show)}
            tabs={[
              { key: "", label: "All" },
              { key: "low", label: "Low" },
              { key: "out", label: "Out of stock" },
              { key: "below", label: "Below zero" },
            ]}
          />
        }
        activeFilters={[branchId, group].filter(Boolean).length}
        onClearFilters={() => {
          setBranch("");
          setGroup("");
        }}
        filters={
          <>
            <BranchFilter value={branchId} onChange={setBranch} />
            <Field label="Group">
              <Select value={group} onChange={(e) => setGroup(e.target.value)}>
                <option value="">All groups</option>
                {ideas?.groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </Select>
            </Field>
          </>
        }
        empty={
          <Empty
            icon={<Boxes />}
            title={show ? "Nothing here" : "No products yet"}
            text={
              show === "below"
                ? "Good. No product is below zero."
                : show
                  ? "Good. There is nothing to do."
                  : "Add products first. Then put the first stock in."
            }
          />
        }
        columns={columns}
      />
    </div>
  );
}
