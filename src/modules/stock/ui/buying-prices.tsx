"use client";
import Link from "next/link";
import useSWR from "swr";
import { useApp } from "@/components/app-context";
import { DataTable } from "@/components/data-table";
import { Empty } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { fetcher } from "@/lib/client";
import { unitCount } from "@/lib/units";
import type { GET as BuyingGet } from "@/app/api/v1/stock/product/[id]/buying/route";

/** What we paid for a product before, and if the price went up. */
export function BuyingPrices({ productId }: { productId: string }) {
  const { cash, date } = useApp();
  const { data } = useSWR<ApiData<typeof BuyingGet>>(`/stock/product/${productId}/buying`, fetcher);
  return (
    <DataTable
      id="buying-prices"
      rows={data?.lines}
      empty={<Empty title="No deliveries yet" />}
      columns={[
        {
          key: "cost",
          label: "Buying price",
          mobile: "title",
          canHide: false,
          render: (l) => (
            <span className="font-medium">
              {cash(l.cost)} for 1 {l.unitName}
            </span>
          ),
        },
        {
          key: "change",
          label: "Change",
          render: (l) =>
            !l.change ? (
              "–"
            ) : (
              <span className={l.change > 0 ? "font-medium text-red-600" : "font-medium text-emerald-600"}>
                {l.change > 0 ? "Up" : "Down"} {Math.abs(l.change)}%
              </span>
            ),
        },
        { key: "at", label: "Date", mobile: "sub", render: (l) => date(l.at) },
        { key: "supplier", label: "Supplier", render: (l) => l.supplier?.name ?? "–" },
        { key: "qty", label: "How many", render: (l) => unitCount(l.qty, l.unitName) },
        {
          key: "delivery",
          label: "Delivery",
          render: (l) => (
            <Link href={`/stock/deliveries/${l.deliveryId}`} className="text-brand hover:underline">
              {l.number}
            </Link>
          ),
        },
      ]}
    />
  );
}
