"use client";
import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { Banknote, ChevronLeft, Pencil, Power } from "lucide-react";
import { useApp } from "@/components/app-context";
import { Badge, Button, Empty, LinkButton, PageHeader, Skeleton, Stat, Tabs, useToast } from "@/components/ui";
import { setAddress, useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, fetcher } from "@/lib/client";
import { many } from "@/lib/plural";
import { BillsTable } from "@/modules/buying/ui/bills-table";
import { OldBillForm } from "@/modules/buying/ui/old-bill-form";
import { OrdersTable } from "@/modules/buying/ui/orders-table";
import { PayForm } from "@/modules/buying/ui/pay-form";
import { PaymentsTable } from "@/modules/buying/ui/payments-table";
import { ReturnsTable } from "@/modules/buying/ui/returns-table";
import { SupplierForm } from "@/modules/buying/ui/supplier-form";
import type { GET as SupplierGet } from "@/app/api/v1/suppliers/[id]/route";

export default function SupplierPage() {
  const { id } = useParams<{ id: string }>();
  const { can, cash, user } = useApp();
  const toast = useToast();
  const { data, error, mutate } = useSWR<ApiData<typeof SupplierGet>>(`/suppliers/${id}`, fetcher);
  const seeDebt = can("buying.pay");
  const [tab, setTab] = useAddress("tab", seeDebt ? "bills" : "orders", ["bills", "payments", "orders", "returns"]);
  const [open, setOpen] = useState<"change" | "pay" | "old" | null>(null);
  const [version, setVersion] = useState(0); // the lists load again after a change
  if (error && !data) return <Empty title="This supplier did not open" text={errorText(error)} />;
  if (!data) return <Skeleton rows={8} />;
  const { supplier: s, owe } = data;
  const changed = () => {
    setOpen(null);
    setVersion((v) => v + 1);
    void mutate();
  };
  const facts = [
    ["Phone", s.phone],
    ["Email", s.email],
    ["Address", s.address],
    ["Tax number", s.taxNumber],
    ["Note", s.note],
  ].filter(([, v]) => v);
  const tabs: { key: typeof tab; label: string }[] = [
    ...(seeDebt
      ? [
          { key: "bills" as const, label: "Bills" },
          { key: "payments" as const, label: "Payments" },
        ]
      : []),
    { key: "orders", label: "Orders" },
    { key: "returns", label: "Given back" },
  ];
  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/buying/suppliers"
          className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:underline"
        >
          <ChevronLeft className="h-4 w-4" /> Suppliers
        </Link>
        <PageHeader
          title={s.name}
          sub={!s.active && <Badge color="gray">Turned off</Badge>}
          actions={
            <>
              {can("buying.manage") && (
                <>
                  <Button
                    variant="secondary"
                    icon={<Power className="h-4 w-4" />}
                    onClick={async () => {
                      try {
                        await api(`/suppliers/${id}`, { method: "PATCH", body: { active: !s.active } });
                        void mutate();
                      } catch (e) {
                        toast.error(errorText(e));
                      }
                    }}
                  >
                    {s.active ? "Turn off" : "Turn on"}
                  </Button>
                  <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setOpen("change")}>
                    Change
                  </Button>
                </>
              )}
              {seeDebt && user.allBranches && (
                <Button icon={<Banknote className="h-4 w-4" />} onClick={() => setOpen("pay")}>
                  Pay
                </Button>
              )}
            </>
          }
        />
      </div>
      {owe && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label={owe.debt < 0 ? "They owe us" : "We owe"}
            value={cash(Math.abs(owe.debt))}
            sub={owe.bills ? many(owe.bills, "bill") : undefined}
            tone={owe.debt < 0 ? "green" : undefined}
          />
          <Stat label="Too late" value={cash(owe.overdue)} tone={owe.overdue ? "red" : undefined} />
        </div>
      )}
      {facts.length > 0 && (
        <dl className="card grid grid-cols-2 gap-3 p-4 text-sm md:grid-cols-4">
          {facts.map(([label, v]) => (
            <div key={label}>
              <dt className="text-slate-500">{label}</dt>
              <dd className="break-words font-medium">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0 max-w-full">
          <Tabs
            value={tab}
            onChange={(t) => {
              // Each list starts at its first page, without the search words of the list before.
              setAddress((query) => ["page", "q", "sort", "order"].forEach((k) => query.delete(k)));
              setTab(t);
            }}
            tabs={tabs}
          />
        </div>
        {tab === "bills" && (
          <Button size="sm" variant="secondary" onClick={() => setOpen("old")}>
            Add an old bill
          </Button>
        )}
        {tab === "orders" && can("buying.manage") && s.active && (
          <LinkButton size="sm" variant="secondary" href={`/buying/orders/new?supplier=${id}`}>
            Make an order
          </LinkButton>
        )}
        {tab === "returns" && can("buying.manage") && (
          <LinkButton size="sm" variant="secondary" href={`/buying/returns/new?supplier=${id}`}>
            Give products back
          </LinkButton>
        )}
      </div>
      <div key={`${tab}|${version}`}>
        {tab === "bills" && <BillsTable supplierId={id} onChanged={() => void mutate()} />}
        {tab === "payments" && <PaymentsTable supplierId={id} onChanged={() => void mutate()} />}
        {tab === "orders" && <OrdersTable supplierId={id} />}
        {tab === "returns" && <ReturnsTable supplierId={id} />}
      </div>
      {open === "change" && <SupplierForm supplier={s} onClose={() => setOpen(null)} onSaved={changed} />}
      {open === "pay" && (
        <PayForm supplier={s} owe={Math.max(0, owe?.debt ?? 0)} onClose={() => setOpen(null)} onSaved={changed} />
      )}
      {open === "old" && <OldBillForm supplier={s} onClose={() => setOpen(null)} onSaved={changed} />}
    </div>
  );
}
