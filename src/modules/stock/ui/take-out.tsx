"use client";
import { useState } from "react";
import { Button, Field, Modal, Select, Textarea, useToast } from "@/components/ui";
import { api, errorText } from "@/lib/client";
import { formatStock, type Unit } from "@/lib/units";
import { useFormKey } from "@/lib/use-form-key";
import { REMOVE_REASONS } from "../rules";
import { ExpiryBadge } from "./expiry";
import { QtyBoxes, readQty, toQtyText } from "./qty";

export type OutBatch = { id: string; name: string; batchNo: string; expiry: string | null; qty: number; units: Unit[] };

/** Take broken, lost or expired products out of the stock. For one batch or for more. */
export function TakeOut({
  branchId,
  batches,
  reason: start = "",
  onClose,
  onDone,
}: {
  branchId: string;
  batches: OutBatch[];
  reason?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const once = useFormKey();
  const [reason, setReason] = useState(start);
  const [note, setNote] = useState("");
  // One batch: the worker types how many. More batches (all expired): everything is filled in.
  const [qty, setQty] = useState(() =>
    Object.fromEntries(
      batches.map((b) => [b.id, start === "Expired" || batches.length > 1 ? toQtyText(b.qty, b.units) : {}]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const items: { batchId: string; qty: number }[] = [];
    for (const b of batches) {
      const n = readQty(qty[b.id], b.units);
      if (Number.isNaN(n)) return toast.error(`${b.name}: please type whole numbers.`);
      if (n && n > b.qty) return toast.error(`${b.name}: there are only ${formatStock(b.qty, b.units)}.`);
      if (n) items.push({ batchId: b.id, qty: n });
    }
    if (!items.length) return toast.error("Please type how many you take out.");
    setBusy(true);
    try {
      await api("/stock/take-out", { body: { branchId, reason, note, items }, once });
      toast.ok("Taken out of the stock.");
      onDone();
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      wide={batches.length > 1}
      onClose={onClose}
      title="Take out of the stock"
      cancel
      footer={
        <Button variant="danger" loading={busy} onClick={save}>
          Take out
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Why?">
          <Select data-field="reason" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="">Pick a reason</option>
            {REMOVE_REASONS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </Select>
        </Field>
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {batches.map((b) => (
            <li key={b.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="font-medium">
                  {b.name}
                  {b.batchNo && <span className="font-normal text-slate-500"> · Batch {b.batchNo}</span>}
                </span>
                <ExpiryBadge expiry={b.expiry} />
              </div>
              <QtyBoxes
                label={b.name}
                units={b.units}
                value={qty[b.id]}
                onChange={(q) => setQty((now) => ({ ...now, [b.id]: q }))}
              />
              <div className="text-xs text-slate-500">
                In stock: {formatStock(b.qty, b.units)}{" "}
                <button
                  type="button"
                  className="font-medium text-brand hover:underline"
                  onClick={() => setQty((now) => ({ ...now, [b.id]: toQtyText(b.qty, b.units) }))}
                >
                  Take all
                </button>
              </div>
            </li>
          ))}
        </ul>
        <Field label={reason === "Other" ? "What happened?" : "Note (you can leave it empty)"}>
          <Textarea data-field="note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
