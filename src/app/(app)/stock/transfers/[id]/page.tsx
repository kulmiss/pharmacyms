"use client";
import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { ChevronLeft } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useBranches } from "@/components/branch-pick";
import { Alert, Badge, Button, Confirm, Empty, Field, PageHeader, Skeleton, Textarea, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, fetcher } from "@/lib/client";
import { formatStock } from "@/lib/units";
import { TRANSFER_STATUS } from "@/modules/stock/rules";
import { ExpiryBadge } from "@/modules/stock/ui/expiry";
import { QtyBoxes, readQty, toQtyText, type QtyText } from "@/modules/stock/ui/qty";
import type { GET as TransferGet } from "@/app/api/v1/transfers/[id]/route";

export default function TransferPage() {
  const { id } = useParams<{ id: string }>();
  const { when } = useApp();
  const { nameOf } = useBranches();
  const toast = useToast();
  const { data, error, mutate } = useSWR<ApiData<typeof TransferGet>>(`/transfers/${id}`, fetcher);
  const [other, setOther] = useState<Record<string, QtyText>>({}); // lines where another number came
  const [note, setNote] = useState("");
  const [stop, setStop] = useState(false);
  const [busy, setBusy] = useState(false);
  if (error && !data) return <Empty title="This transfer did not open" text={errorText(error)} />;
  if (!data) return <Skeleton rows={8} />;
  const { transfer: t, lines, mayReceive, mayCancel } = data;
  const act = async (body: object, done: string) => {
    setBusy(true);
    try {
      await api(`/transfers/${id}`, { body });
      toast.ok(done);
      setStop(false);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
      void mutate();
    }
  };
  const receive = () => {
    const came = [];
    for (const l of lines) {
      if (!other[l.id]) continue;
      const qty = readQty(other[l.id], l.units);
      if (qty === null) return toast.error(`${l.name}: please type how much came. Type 0 when nothing came.`);
      if (Number.isNaN(qty)) return toast.error(`${l.name}: please type whole numbers.`);
      came.push({ lineId: l.id, qty });
    }
    void act({ do: "receive", came, note }, "The products are in your stock.");
  };
  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/stock/transfers"
          className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:underline"
        >
          <ChevronLeft className="h-4 w-4" /> Between branches
        </Link>
        <PageHeader
          title={`Transfer ${t.number}`}
          sub={`${nameOf(t.fromBranchId)} to ${nameOf(t.toBranchId)} · ${t.userName} · ${when(t.createdAt)}`}
          actions={
            <>
              {mayCancel && (
                <Button variant="secondary" onClick={() => setStop(true)}>
                  Stop, products go back
                </Button>
              )}
              {mayReceive && (
                <Button loading={busy} onClick={receive}>
                  Receive
                </Button>
              )}
            </>
          }
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge color={TRANSFER_STATUS[t.status]?.color}>{TRANSFER_STATUS[t.status]?.label}</Badge>
        {t.doneName && (
          <span className="text-slate-500">
            {t.doneName}, {when(t.doneAt)}
            {t.doneNote && `: ${t.doneNote}`}
          </span>
        )}
      </div>
      {t.note && <Alert className="whitespace-pre-line">{t.note}</Alert>}
      {mayReceive && (
        <Alert>Count what came. Is a number different? Press &quot;Other number&quot; and type what really came.</Alert>
      )}
      <ul className="card divide-y divide-slate-100 dark:divide-slate-800">
        {lines.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <span>
              <Link href={`/products/${l.productId}`} className="font-medium hover:underline">
                {l.name}
              </Link>
              <span className="mt-0.5 block text-xs text-slate-500">
                {l.batchNo && `Batch ${l.batchNo} · `}
                <ExpiryBadge expiry={l.expiry} />
              </span>
            </span>
            <span className="text-right text-sm">
              <b className="font-medium">{formatStock(l.qty, l.units)}</b>
              {l.receivedQty !== null && l.receivedQty !== l.qty && (
                <span className="block font-medium text-red-600">Came: {formatStock(l.receivedQty, l.units)}</span>
              )}
              {mayReceive &&
                (other[l.id] ? (
                  <span className="mt-2 block">
                    <QtyBoxes
                      label={`Came: ${l.name}`}
                      units={l.units}
                      value={other[l.id]}
                      onChange={(q) => setOther({ ...other, [l.id]: q })}
                    />
                  </span>
                ) : (
                  <button
                    type="button"
                    className="mt-1 block w-full text-right text-xs font-medium text-brand hover:underline"
                    onClick={() => setOther({ ...other, [l.id]: toQtyText(l.qty, l.units) })}
                  >
                    Other number
                  </button>
                ))}
            </span>
          </li>
        ))}
      </ul>
      {mayReceive && Object.keys(other).length > 0 && (
        <section className="card p-4">
          <Field label="What happened?">
            <Textarea data-field="note" value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </section>
      )}
      <Confirm
        open={stop}
        title="Stop this transfer?"
        text={`The products go back in the stock of ${nameOf(t.fromBranchId)}.`}
        yes="Yes, stop"
        danger
        loading={busy}
        onNo={() => setStop(false)}
        onYes={() => act({ do: "cancel", note: "" }, "Stopped. The products are back in stock.")}
      />
    </div>
  );
}
