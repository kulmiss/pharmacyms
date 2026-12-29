"use client";
import Link from "next/link";
import { CheckCircle2, ChevronRight, Circle } from "lucide-react";
import { useApp } from "@/components/app-context";
import { BranchFilter } from "@/components/branch-pick";
import { useCanOpen } from "@/components/can-open";
import { BarChart } from "@/components/charts";
import { Alert, OldRows, Skeleton, Stat, clsx } from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { errorText } from "@/lib/client";
import { useList } from "@/lib/use-list";
import type { GET } from "@/app/api/v1/dashboard/route";

type Data = ApiData<typeof GET>;

/** The top of Home: what waits for this person, and the sales of today. */
export function Today() {
  const { cash, can } = useApp();
  const canOpen = useCanOpen();
  const [branchId, setBranch] = useAddress("branch", "");
  const { data, error, loading } = useList<Data>(`/dashboard${branchId ? `?branchId=${branchId}` : ""}`);
  if (error && !data) return <Alert kind="warn">{errorText(error)}</Alert>;
  if (!data)
    return (
      <div className="card">
        <Skeleton rows={4} />
      </div>
    );
  const s = data.sales;
  return (
    <div className="space-y-4">
      <div className="empty:hidden sm:max-w-60">
        <BranchFilter value={branchId} onChange={setBranch} />
      </div>
      <OldRows on={loading} className="space-y-4">
        {data.start && <Start steps={data.start.filter((x) => canOpen(x.link))} />}
        {(!data.start || data.waits.length > 0) && (
          <Waits waits={data.waits} canOpen={canOpen} link={branchId ? `branch=${branchId}` : ""} />
        )}
        {s && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat
                label={data.mine ? "You sold today" : "Sold today"}
                value={cash(s.today.net)}
                sub={`Yesterday: ${cash(s.yesterday.net)}`}
              />
              <Stat
                label="Sales today"
                value={s.today.sales.toLocaleString("en-US")}
                sub={`Yesterday: ${s.yesterday.sales.toLocaleString("en-US")}`}
              />
              {s.today.profit !== null && (
                <Stat
                  label="Profit today"
                  value={cash(s.today.profit)}
                  sub={`Yesterday: ${cash(s.yesterday.profit)}`}
                />
              )}
              <Stat
                label="Discounts today"
                value={cash(s.today.discount)}
                sub={`Brought back: ${cash(s.today.returned)}`}
              />
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="card p-4 lg:col-span-2">
                <h2 className="mb-3 font-semibold">{data.mine ? "Your sales, last 14 days" : "Sales, last 14 days"}</h2>
                <BarChart labels={s.days.map((d) => d.day)} values={s.days.map((d) => d.net)} format={cash} />
              </div>
              <div className="card p-4">
                <h2 className="mb-2 font-semibold">Paid with, today</h2>
                <Lines rows={s.pays.map((p) => ({ key: p.name, name: p.name, value: cash(p.net) }))} />
              </div>
              {!data.mine && (
                <div className="card p-4 lg:col-span-3">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h2 className="font-semibold">Most money, last 7 days</h2>
                    {can("reports.view") && canOpen("/reports") && (
                      <Link
                        href="/reports?report=sales_product&days=7"
                        className="tap text-sm font-medium text-brand hover:underline"
                      >
                        All products
                      </Link>
                    )}
                  </div>
                  <Lines rows={s.best.map((p) => ({ key: p.id, name: p.name, sub: p.qty, value: cash(p.net) }))} />
                </div>
              )}
            </div>
          </>
        )}
      </OldRows>
    </div>
  );
}

function Lines({ rows }: { rows: { key: string; name: string; sub?: string; value: string }[] }) {
  if (!rows.length) return <p className="text-sm text-slate-500">No sales yet.</p>;
  return (
    <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
      {rows.map((r) => (
        <li key={r.key} className="flex justify-between gap-3 py-2">
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {r.name} {r.sub && <span className="text-slate-500">({r.sub})</span>}
          </span>
          <span className="shrink-0 font-medium tabular-nums">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

function Start({ steps }: { steps: NonNullable<Data["start"]> }) {
  return (
    <section className="card overflow-hidden" data-testid="start">
      <h2 className="border-b border-slate-100 px-4 py-3 font-semibold dark:border-slate-800">
        First steps for your new pharmacy
      </h2>
      <ol className="divide-y divide-slate-100 dark:divide-slate-800">
        {steps.map((x) => (
          <li key={x.key}>
            <Link
              href={x.link}
              className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60"
            >
              {x.done ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              ) : (
                <Circle className="h-5 w-5 shrink-0 text-slate-400" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">
                  {x.label}
                  {x.done && <span className="ml-2 font-normal text-slate-500">Done</span>}
                </span>
                <span className="block text-sm text-slate-500">{x.help}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Waits({ waits, canOpen, link }: { waits: Data["waits"]; canOpen: (a: string) => boolean; link: string }) {
  if (!waits.length)
    return (
      <p className="card flex items-center gap-2 p-3 text-sm">
        <CheckCircle2 className="h-5 w-5 text-emerald-600" /> All good. Nothing waits for you.
      </p>
    );
  return (
    <section className="card overflow-hidden" data-testid="waits">
      <h2 className="border-b border-slate-100 px-4 py-3 font-semibold dark:border-slate-800">Needs you now</h2>
      <ul className="grid divide-slate-100 max-sm:divide-y sm:grid-cols-2 dark:divide-slate-800">
        {waits.map((w) => {
          const inside = (
            <>
              <span
                className={clsx(
                  "min-w-9 rounded-lg px-2 py-1 text-center text-sm font-bold tabular-nums",
                  w.level === "danger"
                    ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                    : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
                )}
              >
                {w.count.toLocaleString("en-US")}
              </span>
              <span className="min-w-0 flex-1 text-sm">{w.label}</span>
            </>
          );
          const box = "flex min-h-12 items-center gap-3 px-4 py-2";
          return (
            <li key={w.key}>
              {canOpen(w.link) ? (
                <Link
                  href={link ? `${w.link}${w.link.includes("?") ? "&" : "?"}${link}` : w.link}
                  className={clsx(box, "hover:bg-slate-50 dark:hover:bg-slate-800/60")}
                >
                  {inside}
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </Link>
              ) : (
                <div className={box}>{inside}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
