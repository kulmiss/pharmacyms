"use client";
import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { Ban, ChevronLeft, Printer, Undo2 } from "lucide-react";
import { useApp } from "@/components/app-context";
import { DataTable } from "@/components/data-table";
import { Alert, Badge, Button, Empty, PageHeader, Skeleton, useToast, type Column } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, fetcher } from "@/lib/client";
import { formatStock, unitCount } from "@/lib/units";
import { CancelSale } from "@/modules/sales/ui/cancel-sale";
import { ReturnState } from "@/modules/sales/ui/return-state";
import { TakeBack } from "@/modules/sales/ui/take-back";
import { printReceipt } from "@/modules/sell/print";
import { ExpiryBadge } from "@/modules/stock/ui/expiry";
import type { GET as SaleGet } from "@/app/api/v1/sales/[id]/route";

type Line = ApiData<typeof SaleGet>["sale"]["lines"][number];

export default function SalePage() {
  const { id } = useParams<{ id: string }>();
  const { can, on, cash, date, branding, money, user, calendar, tax, receipt } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [win, setWin] = useState<"back" | "cancel" | null>(null);
  const { data, error, mutate } = useSWR<ApiData<typeof SaleGet>>(`/sales/${id}`, fetcher);
  if (error && !data) return <Empty title="This sale did not open" text={errorText(error)} />;
  if (!data) return <Skeleton rows={8} />;
  const s = data.sale;
  const change = s.payments.reduce((n, p) => n + Math.max(0, p.given - p.amount), 0);
  // Money that went back is no profit. The product counts again only when it is on sale again.
  const profit = s.total - s.tax - (s.cost ?? 0) - s.returns.reduce((n, r) => n + r.total - r.tax - r.costBack, 0);
  const look = {
    money,
    timeZone: user.timeZone,
    calendar,
    taxNumber: tax.number,
    taxOn: tax.on,
    receipt,
    logo: branding.logoUrl,
  };
  const printReturn = (r: (typeof s.returns)[number]) =>
    printReceipt(
      {
        number: `${s.number} / R${r.number}`,
        at: String(r.at),
        worker: r.userName,
        pharmacy: branding.name,
        branch: s.branch,
        lines: r.lines.map((l) => ({
          name: l.name,
          what: formatStock(l.baseQty, l.units),
          unitName: "",
          qty: 0,
          price: 0,
          gross: l.amount,
        })),
        subtotal: r.total,
        discount: 0,
        tax: r.tax,
        taxName: s.taxName,
        taxInside: true,
        total: r.total,
        payments: r.payments.map((p) => ({ name: p.name, amount: p.amount, given: 0, number: "" })),
        isReturn: true,
        mark: "RETURN",
      },
      look,
    ).catch((e) => toast.error(errorText(e)));
  const print = () =>
    printReceipt(
      {
        number: s.number,
        at: String(s.at),
        worker: s.userName,
        pharmacy: branding.name,
        branch: s.branch,
        lines: s.lines,
        subtotal: s.subtotal,
        discount: s.discount,
        tax: s.tax,
        taxName: s.taxName,
        taxInside: s.taxInside,
        total: s.total,
        payments: s.payments,
        mark: s.status === "CANCELLED" ? "CANCELLED" : "Printed again",
      },
      look,
    ).catch((e) => toast.error(errorText(e)));
  const seen = async () => {
    setBusy(true);
    try {
      await api(`/sales/${s.id}/seen`, { method: "POST" });
      await mutate();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const facts = [
    ["Date", date(s.at, true)],
    ["Who", s.userName],
    ["Branch", s.branch.name],
    ["Computer", [s.register?.letter, s.register?.name].filter(Boolean).join(" · ")],
  ];
  const columns: Column<Line>[] = [
    {
      key: "name",
      label: "Product",
      mobile: "title",
      wide: true,
      canHide: false,
      text: (l) => l.name,
      render: (l) => (
        <span className="font-medium">
          {can("products.view") ? (
            <Link href={`/products/${l.productId}`} className="hover:underline">
              {l.name}
            </Link>
          ) : (
            l.name
          )}{" "}
          {l.expired && <Badge color="red">Was expired</Badge>}
        </span>
      ),
    },
    { key: "qty", label: "How many", render: (l) => unitCount(l.qty, l.unitName) },
    { key: "price", label: "Price", render: (l) => cash(l.price) },
    {
      key: "batch",
      label: "Batch",
      render: (l) => (
        <span className="space-y-0.5">
          {l.batches.map((b) => (
            <span key={b.id} className="block text-xs">
              {b.batchNo || "No number"} · <ExpiryBadge expiry={b.expiry} />
            </span>
          ))}
        </span>
      ),
    },
    { key: "total", label: "Total", render: (l) => <span className="font-medium">{cash(l.gross)}</span> },
  ];
  const sums: [string, number][] = [
    ["Sum", s.subtotal],
    ...(s.discount ? ([["Discount", -s.discount]] as [string, number][]) : []),
    ...(s.tax ? ([[`${s.taxInside ? "With" : "Plus"} ${s.taxName || "tax"}`, s.tax]] as [string, number][]) : []),
  ];
  return (
    <div className="space-y-4">
      <div>
        <Link href="/sales" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:underline">
          <ChevronLeft className="h-4 w-4" /> Sales
        </Link>
        <PageHeader
          title={`Sale ${s.number}`}
          actions={
            <>
              {s.status === "DONE" && on("returns") && can("returns.do") && (
                <Button variant="secondary" icon={<Undo2 className="h-4 w-4" />} onClick={() => setWin("back")}>
                  Take back
                </Button>
              )}
              {!s.noCancel && (can("sales.cancel") || can("sales.sell")) && (
                <Button variant="secondary" icon={<Ban className="h-4 w-4" />} onClick={() => setWin("cancel")}>
                  Cancel the sale
                </Button>
              )}
              <Button variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={print}>
                Print again
              </Button>
            </>
          }
        />
      </div>
      {s.status === "CANCELLED" && (
        <Alert kind="danger">
          {s.cancelledBy} cancelled this sale on {date(s.cancelledAt, true)}: {s.cancelReason}
        </Alert>
      )}
      {s.problem && (
        <Alert kind={s.problemSeen ? "info" : "warn"}>
          <div className="space-y-1">
            {s.problem.split("\n").map((p) => (
              <p key={p}>{p}</p>
            ))}
            {s.problemSeen ? (
              <p className="text-xs">{s.problemSeen} looked at it.</p>
            ) : (
              can("approvals.give") && (
                <Button size="sm" variant="secondary" loading={busy} onClick={seen}>
                  I looked at it
                </Button>
              )
            )}
          </div>
        </Alert>
      )}
      <dl className="card grid grid-cols-2 gap-3 p-4 text-sm md:grid-cols-4">
        {facts.map(([label, v]) => (
          <div key={label}>
            <dt className="text-slate-500">{label}</dt>
            <dd className="break-words font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      <DataTable id="sale-lines" rows={s.lines} columns={columns} />
      {s.returns.map((r) => (
        <div key={r.id} className="card space-y-2 p-4 text-sm" data-testid="return">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">
              Return {r.number}: {cash(r.total)}
            </h2>
            <Button size="sm" variant="secondary" onClick={() => printReturn(r)}>
              Print
            </Button>
          </div>
          <p className="text-slate-500">
            {date(r.at, true)}, {r.userName}
            {r.approvedName && r.approvedName !== r.userName && `. ${r.approvedName} said yes`}. Why: {r.reason}
          </p>
          <ul className="space-y-1">
            {r.lines.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-2">
                {formatStock(l.baseQty, l.units)} {l.name} <ReturnState state={l.state} />
              </li>
            ))}
          </ul>
          <p>Given back: {r.payments.map((p) => `${cash(p.amount)} ${p.name}`).join(", ") || "nothing"}</p>
        </div>
      ))}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-1.5 p-4 text-sm">
          <h2 className="mb-2 font-semibold">Payment</h2>
          {s.payments.map((p) => (
            <div key={p.id} className="flex justify-between gap-3">
              <span>
                {p.name}
                {p.number && <span className="text-slate-500"> · {p.number}</span>}
              </span>
              <span className="tabular-nums">{cash(p.amount)}</span>
            </div>
          ))}
          {change > 0 && (
            <p className="text-slate-500">
              The customer gave {cash(s.payments.reduce((n, p) => n + p.given, 0))} and got {cash(change)} back.
            </p>
          )}
        </div>
        <div className="card space-y-1.5 p-4 text-sm">
          {sums.map(([a, n]) => (
            <div key={a} className="flex justify-between gap-3">
              <span className="text-slate-500">{a}</span>
              <span className="tabular-nums">{cash(n)}</span>
            </div>
          ))}
          <div className="flex justify-between gap-3 border-t border-slate-200 pt-2 text-lg font-semibold dark:border-slate-700">
            <span>Total</span>
            <span className="tabular-nums">{cash(s.total)}</span>
          </div>
          {s.cost !== null && (
            <div className="flex justify-between gap-3 text-slate-500">
              <span>Profit (without tax)</span>
              <span className="tabular-nums">{cash(profit)}</span>
            </div>
          )}
          {s.returns.length > 0 && (
            <div className="flex justify-between gap-3">
              <span>Given back</span>
              <span className="tabular-nums">-{cash(s.returns.reduce((n, r) => n + r.total, 0))}</span>
            </div>
          )}
          {s.approvedName && <p className="text-slate-500">{s.approvedName} said yes to the discount.</p>}
          {s.discountWhy && <p className="text-slate-500">Why: {s.discountWhy}</p>}
        </div>
      </div>
      {win === "back" && (
        <TakeBack
          sale={s}
          onClose={() => setWin(null)}
          onDone={() => {
            setWin(null);
            void mutate();
          }}
        />
      )}
      {win === "cancel" && (
        <CancelSale
          sale={s}
          approvers={s.cancellers}
          onClose={() => setWin(null)}
          onDone={() => {
            setWin(null);
            void mutate();
          }}
        />
      )}
    </div>
  );
}
