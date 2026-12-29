"use client";
import { useState } from "react";
import { useApp } from "@/components/app-context";
import { Button, Checkbox, Field, Input, Modal, Select, Textarea, useToast } from "@/components/ui";
import { api, errorText } from "@/lib/client";
import { BAD_NUMBER, typedNumber } from "@/lib/money";
import { useFormKey } from "@/lib/use-form-key";
import { CashBox, type PickedBox } from "@/modules/sales/ui/cash-box";
import type { PayKind } from "../rules";

/** Write down a payment to a supplier: for one bill, or for the oldest bills. */
export function PayForm({
  supplier,
  bill,
  owe,
  onClose,
  onSaved,
}: {
  supplier: { id: string; name: string };
  bill?: { id: string; name: string };
  /** What we owe: for this bill, or all together. */
  owe: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { payPlaces, cash, money } = useApp();
  const toast = useToast();
  const once = useFormKey();
  const [f, setF] = useState({ amount: owe > 0 ? String(owe) : "", way: "CASH|", number: "", note: "", more: false });
  const [box, setBox] = useState<PickedBox>();
  const [busy, setBusy] = useState(false);
  const [kind, placeId] = f.way.split("|") as [PayKind, string];
  const amount = typedNumber(f.amount, money.decimals);
  const tooMuch = !!amount && amount > owe;
  const save = async () => {
    if (Number.isNaN(amount)) return toast.error(BAD_NUMBER);
    setBusy(true);
    try {
      await api(`/suppliers/${supplier.id}/payments`, {
        body: {
          deliveryId: bill?.id ?? null,
          amount,
          kind,
          placeId,
          number: f.number,
          note: f.note,
          more: f.more,
          shiftId: kind === "CASH" ? box : null,
        },
        once,
      });
      toast.ok("Payment saved.");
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
      title={`Payment to ${supplier.name}`}
      cancel
      footer={
        <Button loading={busy || (kind === "CASH" && box === undefined)} onClick={save}>
          Save payment
        </Button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-500">
          {bill ? `${bill.name}. ` : "The money goes to the bills that must be paid first. "}
          Still to pay: <b className="font-medium text-slate-900 dark:text-slate-100">{cash(owe)}</b>
        </p>
        <Field label={`How much (${money.currency})`}>
          <Input
            data-field="amount"
            inputMode="decimal"
            autoFocus
            value={f.amount}
            onChange={(e) => setF({ ...f, amount: e.target.value })}
          />
        </Field>
        {tooMuch && (
          <Checkbox
            checked={f.more}
            onChange={(more) => setF({ ...f, more })}
            label="Yes, we pay more than this. The rest is for the next bills."
          />
        )}
        <Field label="How did you pay?">
          <Select data-field="kind" value={f.way} onChange={(e) => setF({ ...f, way: e.target.value })}>
            <option value="CASH|">Cash</option>
            {payPlaces.mobile.map((p) => (
              <option key={p.id} value={`MOBILE|${p.id}`}>
                {p.name}
              </option>
            ))}
            {payPlaces.bank.map((p) => (
              <option key={p.id} value={`BANK|${p.id}`}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        {kind === "CASH" && <CashBox value={box} onChange={setBox} />}
        {kind !== "CASH" && (
          <Field label="Payment number">
            <Input data-field="number" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} />
          </Field>
        )}
        <Field label="Note (you can leave it empty)">
          <Textarea data-field="note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
