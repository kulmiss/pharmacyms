"use client";
import { useState } from "react";
import { useApp } from "@/components/app-context";
import { DateBox } from "@/components/date-box";
import { Button, Field, Input, Modal, SearchBox, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, onlyChanged } from "@/lib/client";
import { BAD_NUMBER, typedNumber } from "@/lib/money";
import { unitCount } from "@/lib/units";
import { SupplierPick } from "./supplier-pick";
import type { GET as DeliveryGet } from "@/app/api/v1/deliveries/[id]/route";

type Delivery = ApiData<typeof DeliveryGet>["delivery"];

/** The first stock from Excel can have thousands of lines. So many boxes at once would stop the browser. */
const SHOW = 50;

/** Correct the supplier, the bill number, the last day to pay and the buying prices of a delivery. */
export function BillForm({
  delivery,
  onClose,
  onSaved,
}: {
  delivery: Delivery;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { on, money, cash } = useApp();
  const toast = useToast();
  // How it was when the window opened: only what this person changes is saved.
  const [d] = useState(delivery);
  const [f, setF] = useState({ supplierId: d.supplierId ?? "", billNo: d.billNo, dueDate: d.dueDate ?? "" });
  const [cost, setCost] = useState<Record<string, string>>(() =>
    Object.fromEntries(d.lines.map((l) => [l.id, String(l.cost ?? "")])),
  );
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const word = q.trim().toLowerCase();
  const found = d.lines.filter((l) => !word || `${l.name} ${l.batchNo}`.toLowerCase().includes(word));
  const total = d.lines.reduce((n, l) => n + l.qty * (typedNumber(cost[l.id], money.decimals) || 0), 0);
  const save = async () => {
    const lines = [];
    for (const l of d.lines) {
      const n = typedNumber(cost[l.id], money.decimals);
      if (n === null) return toast.error(`${l.name}: please type the buying price. Type 0 when it was free.`);
      if (Number.isNaN(n)) return toast.error(`${l.name}: ${BAD_NUMBER}`);
      if (n !== l.cost) lines.push({ id: l.id, cost: n });
    }
    setBusy(true);
    try {
      await api(`/deliveries/${d.id}`, {
        method: "PATCH",
        body: {
          ...onlyChanged(
            { supplierId: f.supplierId || null, billNo: f.billNo, dueDate: f.dueDate || null },
            { supplierId: d.supplierId, billNo: d.billNo, dueDate: d.dueDate },
          ),
          lines,
        },
      });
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
      wide
      onClose={onClose}
      title={d.kind === "OLD" ? "Correct this bill" : "Check the bill and the prices"}
      cancel
      footer={
        <Button loading={busy} onClick={save}>
          Save
        </Button>
      }
    >
      <div className="space-y-4">
        {d.kind !== "START" && on("buying") && (
          <div className="grid gap-3 sm:grid-cols-3">
            <SupplierPick
              value={f.supplierId}
              onChange={(supplierId) => setF((now) => ({ ...now, supplierId }))}
              none={d.kind === "OLD" ? undefined : "No supplier"}
              disabled={!!d.orderId}
            />
            <Field label="Bill number">
              <Input data-field="billNo" value={f.billNo} onChange={(e) => setF({ ...f, billNo: e.target.value })} />
            </Field>
            <Field label="Last day to pay">
              <DateBox
                data-field="dueDate"
                value={f.dueDate}
                onChange={(e) => setF({ ...f, dueDate: e.target.value })}
              />
            </Field>
          </div>
        )}
        {d.lines.length > 0 && (
          <>
            {d.lines.length > SHOW && (
              <div className="space-y-1">
                <SearchBox value={q} onChange={setQ} placeholder="Search a product or batch" />
                {found.length > SHOW && (
                  <p className="text-xs text-slate-500">
                    You see {SHOW} of {found.length} lines. Search to find the others.
                  </p>
                )}
                {!found.length && <p className="text-sm text-slate-500">Nothing found.</p>}
              </div>
            )}
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {found.slice(0, SHOW).map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <span className="text-sm">
                    <span className="font-medium">{l.name}</span>
                    <span className="block text-xs text-slate-500">
                      {unitCount(l.qty, l.unitName)}
                      {l.batchNo && ` · Batch ${l.batchNo}`}
                    </span>
                  </span>
                  <label className="flex items-center gap-2 text-sm">
                    <Input
                      className="input w-28"
                      inputMode="decimal"
                      aria-label={`${l.name}: buying price for 1 ${l.unitName}`}
                      value={cost[l.id]}
                      onChange={(e) => setCost({ ...cost, [l.id]: e.target.value })}
                    />
                    <span className="text-slate-500">
                      {money.currency} for 1 {l.unitName}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="text-right">
              Total <b className="font-semibold">{cash(total)}</b>
            </p>
            <p className="text-xs text-slate-500">
              A new price goes to the products that are still in stock. Sales from before keep the old price.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
