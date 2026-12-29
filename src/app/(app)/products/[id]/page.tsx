"use client";
import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { ChevronLeft, Pencil, Power } from "lucide-react";
import { useApp } from "@/components/app-context";
import { Alert, Badge, Button, Confirm, Empty, PageHeader, Skeleton, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, fetcher } from "@/lib/client";
import { unitCount } from "@/lib/units";
import { fullName, KINDS, type Kind } from "@/modules/products/rules";
import { ProductPhoto } from "@/modules/products/ui/photo-box";
import { PriceHistory } from "@/modules/products/ui/price-history";
import { ProductForm } from "@/modules/products/ui/product-form";
import { ProductStock } from "@/modules/stock/ui/product-stock";
import type { GET as ProductGet } from "@/app/api/v1/products/[id]/route";

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const { can, cash, tax } = useApp();
  const toast = useToast();
  const { data, error, mutate } = useSWR<ApiData<typeof ProductGet>>(`/products/${id}`, fetcher);
  const [window, setWindow] = useState<"edit" | "off" | null>(null);
  const back = (
    <Link href="/products" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:underline">
      <ChevronLeft className="h-4 w-4" /> Products
    </Link>
  );
  if (error && !data)
    return (
      <div>
        {back}
        <Empty title="This product did not open" text={errorText(error)} />
      </div>
    );
  if (!data) return <Skeleton rows={8} />;
  const p = data.product;
  const small = p.units.at(-1)!.name;
  const facts: [string, string][] = [
    ["Type", KINDS[p.kind as Kind] ?? p.kind],
    ["General medicine name", p.generic],
    ["Brand", p.brand],
    ["Strength", p.strength],
    ["Form", p.form],
    ["Group", p.groupName],
    ["Maker", p.maker],
    ["Shelf place", p.shelf],
    ["Lowest stock", p.lowStock ? unitCount(p.lowStock, small) : ""],
    ...(tax.on
      ? ([[tax.name || "Tax", `${p.taxPercent ?? tax.percent}%${p.taxPercent === null ? " (normal)" : ""}`]] as [
          string,
          string,
        ][])
      : []),
  ];
  const flip = async () => {
    try {
      await api(`/products/${id}`, { method: "PATCH", body: { active: !p.active } });
      toast.ok(p.active ? "Product turned off." : "Product turned on.");
      setWindow(null);
      void mutate();
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  return (
    <div className="space-y-4">
      <div>
        {back}
        <PageHeader
          title={fullName(p)}
          sub={[p.generic, p.form].filter(Boolean).join(" · ")}
          actions={
            can("products.manage") && (
              <>
                <Button variant="secondary" icon={<Power className="h-4 w-4" />} onClick={() => setWindow("off")}>
                  {p.active ? "Turn off" : "Turn on"}
                </Button>
                <Button icon={<Pencil className="h-4 w-4" />} onClick={() => setWindow("edit")}>
                  Change
                </Button>
              </>
            )
          }
        />
      </div>
      {!p.active && <Alert kind="warn">This product is turned off. Nobody can sell it.</Alert>}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-4">
          <div className="flex gap-4">
            <ProductPhoto url={p.photoUrl} className="h-24 w-24" />
            <div className="min-w-0 flex-1">
              {p.needsPaper && (
                <div className="mb-2">
                  <Badge color="blue">Needs a doctor&apos;s paper</Badge>
                </div>
              )}
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                {facts
                  .filter(([, v]) => v)
                  .map(([label, v]) => (
                    <div key={label} className="contents">
                      <dt className="text-slate-500">{label}</dt>
                      <dd className="break-words font-medium">{v}</dd>
                    </div>
                  ))}
              </dl>
            </div>
          </div>
        </section>
        <section className="card p-4">
          <h2 className="mb-2 font-semibold">Units and prices</h2>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {p.units.map((u, i) => {
              const next = p.units[i + 1];
              return (
                <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span>
                    <span className="font-medium">1 {u.name}</span>
                    {next && (
                      <span className="text-sm text-slate-500"> = {unitCount(u.size / next.size, next.name)}</span>
                    )}
                    {u.barcode && <span className="block text-xs text-slate-500">Barcode {u.barcode}</span>}
                  </span>
                  <span className="text-right">
                    <span className="font-semibold">{u.price ? cash(u.price) : "No price yet"}</span>
                    {!u.sell && <span className="block text-xs text-slate-500">Not for customers</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      {can("stock.view") && <ProductStock product={p} />}
      <section>
        <h2 className="mb-2 font-semibold">Price history</h2>
        <PriceHistory key={String(p.updatedAt)} productId={p.id} />
      </section>
      {window === "edit" && (
        <ProductForm
          product={p}
          onClose={() => setWindow(null)}
          onSaved={() => {
            setWindow(null);
            void mutate();
          }}
        />
      )}
      {window === "off" && (
        <Confirm
          open
          onNo={() => setWindow(null)}
          title={p.active ? "Turn off this product?" : "Turn on this product?"}
          text={
            p.active
              ? "Nobody can sell it, and it is not in the lists. Old sales and the stock stay saved."
              : "Workers can sell it again."
          }
          yes={p.active ? "Yes, turn off" : "Yes, turn on"}
          onYes={flip}
        />
      )}
    </div>
  );
}
