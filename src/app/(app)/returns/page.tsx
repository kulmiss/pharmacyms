"use client";
import { useState } from "react";
import Link from "next/link";
import { Undo2 } from "lucide-react";
import { useApp } from "@/components/app-context";
import { BranchFilter, useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { DateBox } from "@/components/date-box";
import { Button, Confirm, Empty, Field, PageHeader, Select, useToast, type Column } from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { api, errorText } from "@/lib/client";
import { datesProblem } from "@/lib/dates";
import { formatStock } from "@/lib/units";
import { useServerTable } from "@/lib/use-server-table";
import { ReturnState } from "@/modules/sales/ui/return-state";
import type { GET as ReturnsGet } from "@/app/api/v1/returns/route";

type Row = ApiData<typeof ReturnsGet>["lines"][number];
const STATE = { "": "All", WAITING: "Waits for a decision", BACK: "On sale again", GONE: "Thrown away" };

export default function ReturnsPage() {
  const { cash, when, user } = useApp();
  const { nameOf } = useBranches();
  const toast = useToast();
  const [branchId, setBranch] = useAddress("branch", "");
  const [state, setState] = useAddress("state", "", Object.keys(STATE));
  const [from, setFrom] = useAddress("from", "");
  const [to, setTo] = useAddress("to", "");
  const t = useServerTable<ApiData<typeof ReturnsGet>>("returns", "/returns", { branchId, state, from, to });
  const [ask, setAsk] = useState<{ row: Row; to: "BACK" | "GONE" } | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await api(`/returns/${ask!.row.id}`, { body: { state: ask!.to } });
      toast.ok(ask!.to === "BACK" ? "On sale again." : "Saved.");
      setAsk(null);
      void t.mutate();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const columns: Column<Row>[] = [
    {
      key: "name",
      label: "Product",
      mobile: "title",
      canHide: false,
      render: (r) => (
        <span className="font-medium">
          {r.name}
          <span className="block text-xs font-normal text-slate-500">{formatStock(r.baseQty, r.units)}</span>
        </span>
      ),
    },
    { key: "at", label: "When", mobile: "sub", render: (r) => when(r.at) },
    {
      key: "sale",
      label: "Sale",
      render: (r) => (
        <Link href={`/sales/${r.saleId}`} className="whitespace-nowrap text-brand hover:underline">
          {r.sale}
        </Link>
      ),
    },
    { key: "amount", label: "Given back", render: (r) => cash(r.amount) },
    { key: "reason", label: "Why", wide: true, render: (r) => r.reason },
    {
      key: "who",
      label: "Who",
      render: (r) => (
        <>
          {r.userName}
          {r.approvedName && r.approvedName !== r.userName && (
            <span className="block text-xs text-slate-500">{r.approvedName} said yes</span>
          )}
        </>
      ),
    },
    ...(user.allBranches ? [{ key: "branch", label: "Branch", render: (r: Row) => nameOf(r.branchId) }] : []),
    {
      key: "state",
      label: "The product",
      wide: true,
      canHide: false,
      render: (r) =>
        r.state === "WAITING" && t.data?.mayDecide ? (
          <span className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="secondary" onClick={() => setAsk({ row: r, to: "BACK" })}>
              Sell again
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAsk({ row: r, to: "GONE" })}>
              Throw away
            </Button>
          </span>
        ) : (
          <span>
            <ReturnState state={r.state} />
            {r.decidedName && <span className="block text-xs text-slate-500">{r.decidedName}</span>}
          </span>
        ),
    },
  ];
  return (
    <div className="space-y-3">
      <PageHeader title="Returns" sub="What customers brought back. To take something back, open the sale." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:max-w-4xl">
        <Field label="From">
          <DateBox value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To" error={datesProblem(from, to)}>
          <DateBox value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label="Show">
          <Select value={state} onChange={(e) => setState(e.target.value)}>
            {Object.entries(STATE).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <BranchFilter value={branchId} onChange={setBranch} />
      </div>
      {!!t.data?.total && (
        <p className="text-sm text-slate-500">
          Given back in this list: <b className="text-slate-900 dark:text-slate-100">{cash(t.data.sum)}</b>
        </p>
      )}
      <DataTable
        id="returns"
        rows={t.data?.lines}
        state={t.state}
        server={{ ...t.server, onSort: undefined }}
        search={{ ...t.search, placeholder: "Search by product, receipt or worker" }}
        columns={columns}
        empty={
          <Empty
            icon={<Undo2 />}
            title="No returns here"
            text='A customer brings medicine back? Find the receipt on the page Sales and press "Take back".'
          />
        }
      />
      <Confirm
        open={!!ask}
        title={ask?.to === "BACK" ? "Sell it again?" : "Throw it away?"}
        text={
          ask
            ? ask.to === "BACK"
              ? `${formatStock(ask.row.baseQty, ask.row.units)} ${ask.row.name} go back in the stock. Only do this when the pack is closed and it was kept well.`
              : `${formatStock(ask.row.baseQty, ask.row.units)} ${ask.row.name} do not go back in the stock.`
            : ""
        }
        yes={ask?.to === "BACK" ? "Sell again" : "Throw away"}
        danger={ask?.to === "GONE"}
        loading={busy}
        onNo={() => setAsk(null)}
        onYes={go}
      />
    </div>
  );
}
