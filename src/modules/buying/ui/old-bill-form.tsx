"use client";
import { useState } from "react";
import { useApp } from "@/components/app-context";
import { useWorkBranch } from "@/components/branch-pick";
import { DateBox } from "@/components/date-box";
import { Button, Field, Input, Modal, useToast } from "@/components/ui";
import { api, errorText } from "@/lib/client";
import { BAD_NUMBER, typedNumber } from "@/lib/money";
import { useFormKey } from "@/lib/use-form-key";

/** A bill from before this system: only the money, no products. */
export function OldBillForm({
  supplier,
  onClose,
  onSaved,
}: {
  supplier: { id: string; name: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  const { money } = useApp();
  const { branchId, box } = useWorkBranch();
  const toast = useToast();
  const once = useFormKey();
  const [f, setF] = useState({ billNo: "", total: "", dueDate: "" });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const total = typedNumber(f.total, money.decimals);
    if (Number.isNaN(total)) return toast.error(BAD_NUMBER);
    setBusy(true);
    try {
      await api(`/suppliers/${supplier.id}/old-bill`, {
        body: { branchId, billNo: f.billNo, total, dueDate: f.dueDate || null },
        once,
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
      onClose={onClose}
      title={`Old bill of ${supplier.name}`}
      cancel
      footer={
        <Button loading={busy} onClick={save}>
          Save
        </Button>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-500">
          For a bill from before you used this system. For new products, use Receive products: the bill comes by itself.
        </p>
        {box}
        <Field label="Bill number">
          <Input data-field="billNo" value={f.billNo} onChange={(e) => setF({ ...f, billNo: e.target.value })} />
        </Field>
        <Field label={`Still to pay (${money.currency})`}>
          <Input
            data-field="total"
            inputMode="decimal"
            value={f.total}
            onChange={(e) => setF({ ...f, total: e.target.value })}
          />
        </Field>
        <Field label="Last day to pay (you can leave it empty)">
          <DateBox data-field="dueDate" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
