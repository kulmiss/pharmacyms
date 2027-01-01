"use client";
import { useState } from "react";
import useSWR from "swr";
import { CalendarDays, Download, FileSpreadsheet } from "lucide-react";
import { useApp } from "@/components/app-context";
import { BranchFilter, useBranches } from "@/components/branch-pick";
import { BarChart } from "@/components/charts";
import { DateBox } from "@/components/date-box";
import {
  Alert,
  Empty,
  Field,
  LinkButton,
  OldRows,
  PageHeader,
  Select,
  SideScroll,
  Skeleton,
  clsx,
} from "@/components/ui";
import type { GET as ReportGet } from "@/app/api/v1/reports/[type]/route";
import type { GET as ReportsGet } from "@/app/api/v1/reports/route";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { errorText, fetcher } from "@/lib/client";
import { datesProblem, dayKey, moveDay } from "@/lib/dates";
import { formatAmount } from "@/lib/money";
import { useList } from "@/lib/use-list";
import { reportKind } from "@/modules/reports/kinds";
import type { Report, ReportColumn, ReportRow } from "@/modules/reports/types";

const RANGES = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "7", label: "Last 7 days" },
  { key: "30", label: "Last 30 days" },
  { key: "90", label: "Last 90 days" },
  { key: "365", label: "Last 365 days" },
  { key: "custom", label: "Pick dates" },
];

export default function ReportsPage() {
  const { user, can, dayText } = useApp();
  const { nameOf } = useBranches();
  const [open, setOpen] = useState(false); // phones: the dates and the branch are shown
  const [type, setType] = useAddress("report", "sales_day");
  const [range, setRange] = useAddress(
    "days",
    "30",
    RANGES.map((r) => r.key),
  );
  // Own dates. If not picked, they come from "Last 7 days" and so on.
  const [ownFrom, setFrom] = useAddress("from", "");
  const [ownTo, setTo] = useAddress("to", "");
  const [branchId, setBranch] = useAddress("branch", "");
  const today = dayKey(new Date(), user.timeZone);
  const custom = range === "custom";
  const [from, to] = custom
    ? [ownFrom || today, ownTo || today]
    : range === "today"
      ? [today, today]
      : range === "yesterday"
        ? [moveDay(today, -1), moveDay(today, -1)]
        : [moveDay(today, 1 - Number(range)), today];
  const { data: list, error } = useSWR<ApiData<typeof ReportsGet>>("/reports", fetcher);
  const kind = reportKind(type);
  const noDates = !!kind?.noDates;
  const problem = noDates ? null : datesProblem(from, to);
  const pickRange = (v: string) => {
    // "Pick dates" starts with the dates that are on the screen now.
    setFrom(v === "custom" ? from : "");
    setTo(v === "custom" ? to : "");
    setRange(v);
  };
  const pickDates = (a: string, b: string) => {
    setRange("custom");
    setFrom(a);
    setTo(b);
  };
  const groups = [...new Set(list?.reports.map((r) => r.group))];
  const qs = new URLSearchParams({ from, to, ...(branchId ? { branchId } : {}) }).toString();
  const branch = user.allBranches ? (branchId ? nameOf(branchId) : "All branches") : (user.branchName ?? "");

  return (
    <div>
      <PageHeader title="Reports" sub="Pick a report and the dates. You can save it as Excel or PDF." />
      {error && <Alert kind="danger">{errorText(error)}</Alert>}
      {/* Phone: one list with all reports. */}
      <Field label="Report" className="mb-3 lg:hidden">
        <Select value={type} onChange={(e) => setType(e.target.value)}>
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {list!.reports
                .filter((r) => r.group === g)
                .map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </Select>
      </Field>
      <div className="gap-4 lg:flex lg:items-start">
        <nav aria-label="Reports" className="card w-52 shrink-0 p-2 max-lg:hidden">
          {groups.map((g) => (
            <div key={g} className="mb-2 last:mb-0">
              <p className="px-2 py-1 text-xs font-semibold text-slate-500">{g}</p>
              {list!.reports
                .filter((r) => r.group === g)
                .map((r) => (
                  <button
                    key={r.key}
                    onClick={() => setType(r.key)}
                    aria-current={type === r.key || undefined}
                    className={clsx(
                      "block w-full rounded-lg px-2 py-1.5 text-left text-sm",
                      type === r.key
                        ? "bg-brand/10 font-semibold text-brand"
                        : "hover:bg-slate-100 dark:hover:bg-slate-800",
                    )}
                  >
                    {r.label}
                  </button>
                ))}
            </div>
          ))}
        </nav>
        <div className="min-w-0 flex-1">
          {/* Phone: the dates and the branch are behind one button. */}
          <button
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            className="card mb-3 flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm sm:hidden"
          >
            <CalendarDays className="h-4 w-4 shrink-0 text-brand" />
            <span className="min-w-0 flex-1">
              {[
                !noDates &&
                  (custom ? `${dayText(from)} to ${dayText(to)}` : RANGES.find((r) => r.key === range)?.label),
                branch,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span className="font-medium text-brand">{open ? "Close" : "Change"}</span>
          </button>
          <div className={clsx("card mb-4 grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-4", !open && "max-sm:hidden")}>
            <Field label="Dates">
              <Select disabled={noDates} value={range} onChange={(e) => pickRange(e.target.value)}>
                {RANGES.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="From">
              <DateBox disabled={noDates} value={from} onChange={(e) => pickDates(e.target.value, to)} />
            </Field>
            <Field label="To" error={problem}>
              <DateBox disabled={noDates} value={to} onChange={(e) => pickDates(from, e.target.value)} />
            </Field>
            <BranchFilter value={branchId} onChange={setBranch} />
          </div>
          {!problem && list && <Table type={type} qs={qs} canExport={can("reports.export")} />}
        </div>
      </div>
    </div>
  );
}

function Table({ type, qs, canExport }: { type: string; qs: string; canExport: boolean }) {
  const { data, error, loading } = useList<ApiData<typeof ReportGet>>(`/reports/${type}?${qs}`);
  const { dayText, cash } = useApp();
  if (!data)
    return error ? (
      <Alert kind="danger">{errorText(error)}</Alert>
    ) : (
      <div className="card">
        <Skeleton rows={8} />
      </div>
    );
  const url = (f: string) => `/api/v1/reports/${type}?${qs}&format=${f}`;
  const show = (r: ReportRow, c: ReportColumn) => {
    const v = r[c.key];
    if (v === null || v === undefined || v === "") return "";
    if (c.type === "money") return formatAmount(v, data.decimals);
    if (c.type === "percent") return `${v}%`;
    if (c.type === "number") return Number(v).toLocaleString("en-US");
    return c.day ? dayText(String(v)) : String(v);
  };
  const total = data.rows.find((r) => r._total);
  const rows = data.rows.filter((r) => !r._total);
  const bars = reportKind(data.type)?.bars;
  return (
    <OldRows on={loading}>
      {bars && rows.length > 1 && (
        <div className="card mb-4 p-4">
          <h2 className="mb-2 text-sm font-semibold">Net sales ({data.currency})</h2>
          <BarChart
            labels={rows.map((r) => String(r[data.columns[0].key]))}
            values={rows.map((r) => Number(r[bars]))}
            format={cash}
          />
        </div>
      )}
      <div className="card overflow-hidden" data-testid="report">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3 dark:border-slate-800">
          <div className="min-w-0 flex-1 basis-60">
            <h2 className="font-semibold">{data.title}</h2>
            <p className="text-sm text-slate-500">
              {data.note}{" "}
              {!data.noDates && (
                <span className="whitespace-nowrap">
                  ({dayText(data.from)} to {dayText(data.to)})
                </span>
              )}
            </p>
          </div>
          {canExport && (
            <div className="flex gap-2">
              <LinkButton
                file
                href={url("xlsx")}
                variant="secondary"
                size="sm"
                icon={<FileSpreadsheet className="h-4 w-4" />}
              >
                Excel
              </LinkButton>
              <LinkButton file href={url("pdf")} variant="secondary" size="sm" icon={<Download className="h-4 w-4" />}>
                PDF
              </LinkButton>
            </div>
          )}
        </div>
        {data.warning && (
          <Alert kind="warn" className="m-3">
            {data.warning}
          </Alert>
        )}
        {rows.length ? (
          <Rows columns={data.columns} rows={total ? [...rows, total] : rows} show={show} />
        ) : (
          <Empty
            title="Nothing here"
            text={
              data.noDates
                ? "All good: there is nothing in this list now."
                : "Nothing for these dates. Try other dates."
            }
          />
        )}
      </div>
    </OldRows>
  );
}

/** Money that is lost or missing is red. */
const minus = (r: ReportRow, c: ReportColumn) => ["profit", "diff", "left"].includes(c.key) && Number(r[c.key]) < 0;

function Rows({
  columns,
  rows,
  show,
}: Pick<Report, "columns" | "rows"> & { show: (r: ReportRow, c: ReportColumn) => string }) {
  const [first, ...rest] = columns;
  return (
    <>
      {/* Phone: one card for each line, so nobody has to slide a wide table. The total comes first. */}
      <div className="flex flex-col divide-y divide-slate-100 sm:hidden dark:divide-slate-800">
        {rows.map((r, i) => (
          <div
            key={i}
            className={clsx(
              "p-3 text-sm",
              r._total && "order-first border-b bg-slate-50 font-semibold dark:bg-slate-800/60",
            )}
          >
            <div className="font-semibold [overflow-wrap:anywhere]">{r._total ? "Total" : show(r, first) || "–"}</div>
            <dl className="mt-1 space-y-0.5">
              {rest.map((c) => {
                const v = show(r, c);
                return (
                  v && (
                    <div key={c.key} className="flex justify-between gap-3">
                      <dt className="text-slate-500">{c.label}</dt>
                      <dd
                        className={clsx(
                          "min-w-0 text-right tabular-nums [overflow-wrap:anywhere]",
                          minus(r, c) && "text-red-600",
                        )}
                      >
                        {v}
                      </dd>
                    </div>
                  )
                );
              })}
            </dl>
          </div>
        ))}
      </div>
      <SideScroll outer="max-sm:hidden" className="max-h-[70vh]">
        <table className="w-full">
          <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900">
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={clsx("th whitespace-nowrap", c.type && "text-right")}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r, i) => (
              <tr key={i} className={clsx(r._total && "bg-slate-50 font-semibold dark:bg-slate-800/60")}>
                {columns.map((c, j) => (
                  <td
                    key={c.key}
                    className={clsx(
                      "td",
                      c.type && "whitespace-nowrap text-right tabular-nums",
                      minus(r, c) && "text-red-600",
                    )}
                  >
                    {r._total && j === 0 ? "Total" : show(r, c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </SideScroll>
    </>
  );
}
