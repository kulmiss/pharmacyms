"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { ClipboardPen, ShoppingBasket } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useWorkBranch } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Button, Empty, PageHeader, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { fetcher } from "@/lib/client";
import { formatStock, unitCount } from "@/lib/units";
import { keepPicked } from "@/modules/buying/picked";
import { MAX_ORDER_LINES } from "@/modules/buying/rules";
import { fullName } from "@/modules/products/rules";
import type { GET as BuyGet } from "@/app/api/v1/stock/buy/route";

export default function BuyPage() {
  const { branchId, box } = useWorkBranch();
  const { can, on } = useApp();
  const router = useRouter();
  const toast = useToast();
  const [picked, setPicked] = useState(new Set<string>());
  // Another branch has another list. Before, the picked products of the old one still counted.
  useEffect(() => setPicked(new Set()), [branchId]);
  const { data } = useSWR<ApiData<typeof BuyGet>>(branchId ? `/stock/buy?branchId=${branchId}` : null, fetcher);
  return (
    <div className="space-y-4">
      <PageHeader
        title="What to buy"
        sub="Products that are low, or that will be gone in 7 days. The number is enough for about 30 days."
      />
      {box && <div className="max-w-xs">{box}</div>}
      <DataTable
        id="buy"
        selection={can("buying.manage") && on("buying") ? { ids: picked, onChange: setPicked } : undefined}
        bulkBar={
          <Button
            size="sm"
            icon={<ClipboardPen className="h-4 w-4" />}
            onClick={() => {
              if (picked.size > MAX_ORDER_LINES)
                return toast.error("One order can have 1,000 products at most. Please pick less.");
              keepPicked(picked);
              router.push("/buying/orders/new?buy=picked");
            }}
          >
            Make an order
          </Button>
        }
        rows={data?.products}
        search={{ placeholder: "Search by name" }}
        empty={<Empty icon={<ShoppingBasket />} title="Nothing to buy now" text="There is enough of every product." />}
        columns={[
          {
            key: "name",
            label: "Product",
            mobile: "title",
            wide: true,
            canHide: false,
            sort: (p) => p.name,
            text: (p) => `${p.name} ${p.strength} ${p.generic}`,
            render: (p) => (
              <Link href={`/products/${p.id}`} className="font-medium hover:underline">
                {fullName(p)}
              </Link>
            ),
          },
          {
            key: "stock",
            label: "In stock",
            wide: true,
            sort: (p) => p.stock,
            render: (p) => formatStock(p.stock, p.units),
          },
          {
            key: "low",
            label: "Lowest stock",
            hidden: true,
            render: (p) => (p.low ? formatStock(p.low, p.units) : "–"),
          },
          {
            key: "sold",
            label: "Sold in a day",
            sort: (p) => p.soldPerDay,
            render: (p) =>
              p.soldPerDay ? `about ${unitCount(Math.max(1, Math.round(p.soldPerDay)), p.units.at(-1)!.name)}` : "–",
          },
          { key: "coming", label: "On the way", render: (p) => (p.coming ? formatStock(p.coming, p.units) : "–") },
          {
            key: "buy",
            label: "Buy",
            wide: true,
            sort: (p) => p.buy,
            render: (p) => (
              <b className="font-semibold text-brand">
                {unitCount(Math.ceil(p.buy / p.units[0].size), p.units[0].name)}
              </b>
            ),
          },
        ]}
      />
    </div>
  );
}
