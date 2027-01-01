"use client";
import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { ChevronLeft } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useBranches } from "@/components/branch-pick";
import { Alert, Button, Empty, Field, Input, Modal, PageHeader, Skeleton, Textarea } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, fetcher } from "@/lib/client";
import { BAD_NUMBER, typedNumber } from "@/lib/money";
import { many } from "@/lib/plural";
import { Difference } from "@/modules/sales/ui/difference";
import { isCode } from "@/modules/sell/cart";
import { SalesTable } from "@/modules/sales/ui/sales-table";
import type { GET as ShiftGet } from "@/app/api/v1/shifts/[id]/route";

export default function ShiftPage() {
  const { id } = useParams<{ id: string }>();
  const { can, cash, date } = useApp();
  const { nameOf } = useBranches();
  const [close, setClose] = useState(false);
  const { data, error, mutate } = useSWR<ApiData<typeof ShiftGet>>(`/shifts/${id}`, fetcher);
  if (error && !data) return <Empty title="This shift did not open" text={errorText(error)} />;
  if (!data) return <Skeleton rows={8} />;
  const s = data.shift;
  const facts = [
    ["Opened", date(s.openedAt, true)],
    ["Closed", s.closedAt ? date(s.closedAt, true) : "Open now"],
    ["Branch", nameOf(s.branchId)],
    ["Computer", [s.register?.letter, s.register?.name].filter(Boolean).join(" · ")],
    ["Sales", many(s.sales, "sale")],
    ["Sold", cash(s.total)],
    ["Discounts", cash(s.discount)],
    ...(s.closedName && s.closedName !== s.userName ? [["Closed by", s.closedName]] : []),
  ];
  const c = s.cash;
  const rows: [string, number][] = c
    ? [
        ["At the start", c.open],
        ["Sold in cash", c.sold],
        ...(c.returned ? ([["Given back to customers", -c.returned]] as [string, number][]) : []),
        ...(c.out ? ([["Money out", -c.out]] as [string, number][]) : []),
        ...(c.paid ? ([["Paid to suppliers", -c.paid]] as [string, number][]) : []),
      ]
    : [];
  return (
    <div className="space-y-4">
      <div>
        <Link href="/shifts" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:underline">
          <ChevronLeft className="h-4 w-4" /> Shifts
        </Link>
        <PageHeader
          title={`Shift of ${s.userName}`}
          actions={
            !s.closedAt &&
            can("shifts.view") && (
              <Button variant="secondary" onClick={() => setClose(true)}>
                Close this shift
              </Button>
            )
          }
        />
      </div>
      <dl className="card grid grid-cols-2 gap-3 p-4 text-sm md:grid-cols-4">
        {facts.map(([label, v]) => (
          <div key={label}>
            <dt className="text-slate-500">{label}</dt>
            <dd className="break-words font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      {c && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="card space-y-1.5 p-4 text-sm">
            <h2 className="mb-2 font-semibold">Cash box</h2>
            {rows.map(([a, n]) => (
              <Row key={a} a={a} b={cash(n)} />
            ))}
            <Row a={s.closedAt ? "Must be in the cash box" : "In the cash box now"} b={cash(c.expected)} bold />
            {s.closedAt && <Row a="Counted" b={cash(s.countedCash)} bold />}
            {s.closedAt && (
              <div className="flex justify-between pt-1">
                <span>Difference</span> <Difference n={s.difference} />
              </div>
            )}
            {s.note && <p className="whitespace-pre-line pt-1 text-slate-500">Note: {s.note}</p>}
          </div>
          <div className="card space-y-1.5 p-4 text-sm">
            <h2 className="mb-2 font-semibold">Paid with</h2>
            {s.pays.length ? (
              s.pays.map((p) => <Row key={p.kind + p.name} a={`${p.name} (${p.n})`} b={cash(p.amount)} />)
            ) : (
              <p className="text-slate-500">No sales yet.</p>
            )}
          </div>
        </div>
      )}
      {(can("sales.view") || can("sales.sell")) && <SalesTable id="shift-sales" filters={{ shiftId: s.id }} />}
      {close && (
        <CloseWindow
          id={s.id}
          name={s.userName}
          onClose={() => setClose(false)}
          onDone={() => {
            setClose(false);
            void mutate();
          }}
        />
      )}
    </div>
  );
}

const Row = ({ a, b, bold }: { a: string; b: string; bold?: boolean }) => (
  <div
    className={`flex justify-between gap-3 ${bold ? "border-t border-slate-200 pt-1.5 font-medium dark:border-slate-700" : ""}`}
  >
    <span className={bold ? "" : "text-slate-500"}>{a}</span>
    <span className="tabular-nums">{b}</span>
  </div>
);

function CloseWindow({
  id,
  name,
  onClose,
  onDone,
}: {
  id: string;
  name: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { money } = useApp();
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    const n = typedNumber(text, money.decimals);
    if (isCode(new Set<string>(), text)) return setError("This is a barcode, not money. Please type the money.");
    if (n === null) return setError("Please count the money in the cash box and type it.");
    if (!Number.isFinite(n) || n < 0) return setError(BAD_NUMBER);
    setBusy(true);
    try {
      await api(`/shifts/${id}`, { body: { countedCash: n, note } });
      onDone();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Close the shift of ${name}`}
      cancel
      footer={
        <Button loading={busy} onClick={go}>
          Close the shift
        </Button>
      }
    >
      <div className="space-y-4">
        {error && <Alert kind="danger">{error}</Alert>}
        <Alert>Use this only when the cashier cannot close it. Your name is saved with it.</Alert>
        <Field label={`Money in the cash box (${money.currency})`}>
          <Input autoFocus inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Field label="Note (you can leave it empty)">
          <Textarea maxLength={300} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
