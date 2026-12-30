"use client";
import { useState } from "react";
import { HandCoins, Plus } from "lucide-react";
import { useApp } from "@/components/app-context";
import { BranchFilter, useBranches, useWorkBranch } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { DateBox } from "@/components/date-box";
import {
  Badge,
  Button,
  Empty,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Stat,
  useToast,
  type Column,
} from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { api, errorText } from "@/lib/client";
import { datesProblem } from "@/lib/dates";
import { BAD_NUMBER, typedNumber } from "@/lib/money";
import { useFormKey } from "@/lib/use-form-key";
import { useServerTable } from "@/lib/use-server-table";
import { CashBox, type PickedBox } from "@/modules/sales/ui/cash-box";
import type { GET as MoneyGet } from "@/app/api/v1/money-out/route";

type Row = ApiData<typeof MoneyGet>["rows"][number];
const KIND = { "": "Everything", COST: "Small costs", BANK: "Taken to the bank" };

export default function MoneyOutPage() {
  const { can, cash, when, user } = useApp();
  const { nameOf } = useBranches();
  const [branchId, setBranch] = useAddress("branch", "");
  const [kind, setKind] = useAddress("kind", "", Object.keys(KIND));
  const [from, setFrom] = useAddress("from", "");
  const [to, setTo] = useAddress("to", "");
  const t = useServerTable<ApiData<typeof MoneyGet>>("money-out", "/money-out", { branchId, kind, from, to });
  const [add, setAdd] = useState(false);
  const [back, setBack] = useState<Row | null>(null);
  const may = can("moneyout.add");
  const columns: Column<Row>[] = [
    {
      key: "amount",
      label: "How much",
      mobile: "title",
      canHide: false,
      render: (r) => (
        <span className={r.removedAt ? "text-slate-500 line-through" : "font-medium"}>{cash(r.amount)}</span>
      ),
    },
    { key: "at", label: "When", mobile: "sub", render: (r) => when(r.at) },
    {
      key: "reason",
      label: "What for",
      wide: true,
      render: (r) => (
        <>
          {r.kind === "BANK" && <Badge color="blue">To the bank</Badge>} {r.reason}
        </>
      ),
    },
    { key: "box", label: "From", render: (r) => (r.box ? `Cash box of ${r.box}` : "Other money") },
    { key: "who", label: "Who", render: (r) => r.userName },
    ...(user.allBranches ? [{ key: "branch", label: "Branch", render: (r: Row) => nameOf(r.branchId) }] : []),
    {
      key: "do",
      label: "",
      wide: true,
      render: (r) =>
        r.removedAt ? (
          <span className="text-xs text-slate-500">
            <Badge color="gray">Taken back</Badge> {r.removedBy}: {r.removedWhy}
          </span>
        ) : (
          may && (
            <Button size="sm" variant="ghost" onClick={() => setBack(r)}>
              Take back
            </Button>
          )
        ),
    },
  ];
  return (
    <div className="space-y-3">
      <PageHeader
        title="Money out"
        sub="Small costs like tea, transport or cleaning, and cash that goes to the bank."
        actions={
          may && (
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdd(true)}>
              Write down money out
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:max-w-4xl">
        <Field label="From">
          <DateBox value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To" error={datesProblem(from, to)}>
          <DateBox value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label="Show">
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(KIND).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <BranchFilter value={branchId} onChange={setBranch} />
      </div>
      {!!t.data?.total && (
        <div className="grid grid-cols-2 gap-3 md:max-w-xl">
          <Stat label="Small costs" value={cash(t.data.costs)} />
          <Stat label="Taken to the bank" value={cash(t.data.bank)} />
        </div>
      )}
      <DataTable
        id="money-out"
        rows={t.data?.rows}
        state={t.state}
        server={{ ...t.server, onSort: undefined }}
        search={{ ...t.search, placeholder: "Search by reason or worker" }}
        columns={columns}
        empty={<Empty icon={<HandCoins />} title="No money out here" />}
      />
      {add && (
        <AddWindow
          onClose={() => setAdd(false)}
          onSaved={() => {
            setAdd(false);
            void t.mutate();
          }}
        />
      )}
      {back && (
        <BackWindow
          row={back}
          onClose={() => setBack(null)}
          onSaved={() => {
            setBack(null);
            void t.mutate();
          }}
        />
      )}
    </div>
  );
}

function AddWindow({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { money } = useApp();
  const { branchId, box: branchBox } = useWorkBranch();
  const toast = useToast();
  const once = useFormKey();
  const [f, setF] = useState({ kind: "COST", amount: "", reason: "" });
  const [box, setBox] = useState<PickedBox>();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const amount = typedNumber(f.amount, money.decimals);
    if (amount === null) return toast.error("Please type how much.");
    if (Number.isNaN(amount)) return toast.error(BAD_NUMBER);
    setBusy(true);
    try {
      await api("/money-out", { body: { ...f, amount, branchId, shiftId: box }, once });
      toast.ok("Saved.");
      onSaved();
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Money out"
      cancel
      footer={
        <Button loading={busy || box === undefined} onClick={save}>
          Save
        </Button>
      }
    >
      <div className="space-y-3">
        {branchBox}
        <Field label={`How much (${money.currency})`}>
          <Input
            data-field="amount"
            autoFocus
            inputMode="decimal"
            value={f.amount}
            onChange={(e) => setF({ ...f, amount: e.target.value })}
          />
        </Field>
        <Field label="What is it?">
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="COST">A small cost</option>
            <option value="BANK">Cash goes to the bank or the safe</option>
          </Select>
        </Field>
        <Field label="What for?">
          <Input
            data-field="reason"
            maxLength={300}
            placeholder={f.kind === "BANK" ? "Cash of this week" : "Tea, transport, cleaning..."}
            value={f.reason}
            onChange={(e) => setF({ ...f, reason: e.target.value })}
          />
        </Field>
        <CashBox branchId={branchId || undefined} value={box} onChange={setBox} />
      </div>
    </Modal>
  );
}

function BackWindow({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: () => void }) {
  const { cash } = useApp();
  const toast = useToast();
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await api(`/money-out/${row.id}`, { method: "DELETE", body: { why } });
      toast.ok("Taken back.");
      onSaved();
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Take this line back?"
      cancel
      footer={
        <Button variant="danger" loading={busy} onClick={go}>
          Yes, take back
        </Button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm">
          Only when it was typed wrong: {cash(row.amount)}, {row.reason}. The line stays in the list.
        </p>
        <Field label="Why?">
          <Input data-field="why" autoFocus maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
