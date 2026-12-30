"use client";
import Link from "next/link";
import { ArrowRight, TrendingDown, TrendingUp } from "lucide-react";
import { useApp } from "@/components/app-context";
import { DataTable } from "@/components/data-table";
import { Empty, type Column } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { useServerTable } from "@/lib/use-server-table";
import type { GET as PricesGet } from "@/app/api/v1/products/prices/route";

type Change = ApiData<typeof PricesGet>["changes"][number];

/** Who changed which price, when, the old and the new one. For one product, or for all. */
export function PriceHistory({ productId, filters }: { productId?: string; filters?: Record<string, string> }) {
  const { cash, when } = useApp();
  const t = useServerTable<ApiData<typeof PricesGet>>(
    "prices",
    "/products/prices",
    { ...filters, ...(productId ? { productId } : {}) },
    !!productId,
  );
  const price = (n: number | null) => (n === null ? "no price" : cash(n));
  const columns: Column<Change>[] = [
    { key: "at", label: "When", mobile: "sub", render: (c) => when(c.at) },
    ...(productId
      ? []
      : [
          {
            key: "product",
            label: "Product",
            mobile: "title" as const,
            wide: true,
            render: (c: Change) => (
              <Link href={`/products/${c.productId}`} className="font-medium hover:underline">
                {c.product}
              </Link>
            ),
          },
        ]),
    { key: "unit", label: "Unit", ...(productId ? { mobile: "title" as const } : {}), render: (c) => c.unitName },
    {
      key: "price",
      label: "Price",
      wide: true,
      render: (c) => (
        <span className="inline-flex flex-wrap items-center gap-1.5 whitespace-nowrap">
          <span className="text-slate-500">{price(c.oldPrice)}</span>
          <ArrowRight className="h-3.5 w-3.5 text-slate-400" aria-label="to" />
          <b className="font-medium">{price(c.newPrice)}</b>
          {c.oldPrice !== null &&
            c.newPrice !== null &&
            (c.newPrice > c.oldPrice ? (
              <TrendingUp className="h-4 w-4 text-amber-600" aria-label="Higher" />
            ) : (
              <TrendingDown className="h-4 w-4 text-green-600" aria-label="Lower" />
            ))}
        </span>
      ),
    },
    { key: "who", label: "Who", render: (c) => c.userName },
  ];
  return (
    <DataTable
      id="prices"
      rows={t.data?.changes}
      state={t.state}
      server={{ ...t.server, onSort: undefined }}
      search={productId ? undefined : { ...t.search, placeholder: "Search by product" }}
      empty={<Empty title="No price changes" text="Every new price is saved here." />}
      columns={columns}
    />
  );
}
