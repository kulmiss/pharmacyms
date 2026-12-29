"use client";
import { useState } from "react";
import { useApp } from "@/components/app-context";
import { Alert, Button, Field, Input, Modal, useToast } from "@/components/ui";
import { api, errorText } from "@/lib/client";
import { ManagerYes } from "./manager-yes";

/** The sale was a mistake. It stays in the list with the reason and the name. */
export function CancelSale({
  sale,
  approvers,
  onClose,
  onDone,
}: {
  sale: { id: string; number: string; total: number };
  approvers: { id: string; name: string }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { can, cash } = useApp();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [yes, setYes] = useState({ id: "", pin: "" });
  const [busy, setBusy] = useState(false);
  const own = can("sales.cancel");
  const go = async () => {
    if (!own && !yes.id) return toast.error("Please pick the manager who says yes.");
    setBusy(true);
    try {
      await api(`/sales/${sale.id}/cancel`, { body: { reason, approval: own ? null : yes } });
      toast.ok("The sale is cancelled.");
      onDone();
    } catch (e) {
      toast.error(errorText(e));
      setYes((y) => ({ ...y, pin: "" }));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Cancel sale ${sale.number}?`}
      cancel="Keep the sale"
      footer={
        <Button variant="danger" loading={busy} onClick={go}>
          Cancel the sale
        </Button>
      }
    >
      <div className="space-y-4">
        <Alert kind="warn">
          Use this only for a mistake, when the products did not leave the pharmacy. They go back in the stock. If the
          customer paid, give {cash(sale.total)} back the same way.
        </Alert>
        <Field label="Why?">
          <Input
            data-field="reason"
            autoFocus
            maxLength={300}
            placeholder="Typed two times, wrong product..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        {!own && <ManagerYes approvers={approvers} value={yes} onChange={setYes} />}
      </div>
    </Modal>
  );
}
