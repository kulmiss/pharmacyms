"use client";
import { useState } from "react";
import { Button, Field, Input, Modal, Textarea, useToast } from "@/components/ui";
import { api, errorText, onlyChanged } from "@/lib/client";
import { useFormKey } from "@/lib/use-form-key";

export type Supplier = {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  taxNumber: string;
  note: string;
};

/** Add or change a supplier. */
export function SupplierForm({
  supplier,
  onClose,
  onSaved,
}: {
  supplier?: Supplier;
  onClose: () => void;
  onSaved: (s: Supplier) => void;
}) {
  const toast = useToast();
  const once = useFormKey();
  const [f, setF] = useState({
    name: supplier?.name ?? "",
    phone: supplier?.phone ?? "",
    email: supplier?.email ?? "",
    address: supplier?.address ?? "",
    taxNumber: supplier?.taxNumber ?? "",
    note: supplier?.note ?? "",
  });
  const [start] = useState(f);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ supplier: Supplier }>(supplier ? `/suppliers/${supplier.id}` : "/suppliers", {
        method: supplier ? "PUT" : "POST",
        body: supplier ? onlyChanged(f, start) : f,
        ...(supplier ? {} : { once }),
      });
      toast.ok("Saved.");
      onSaved(r.supplier);
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };
  const box = (key: keyof typeof f, label: string, more: React.ComponentProps<typeof Input> = {}) => (
    <Field label={label}>
      <Input data-field={key} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} {...more} />
    </Field>
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={supplier ? "Change supplier" : "Add supplier"}
      cancel
      footer={
        <Button loading={busy} onClick={save}>
          Save
        </Button>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">{box("name", "Name", { autoFocus: true })}</div>
        {box("phone", "Phone", { inputMode: "tel" })}
        {box("email", "Email", { inputMode: "email" })}
        <div className="sm:col-span-2">{box("address", "Address")}</div>
        {box("taxNumber", "Tax number")}
        <div className="sm:col-span-2">
          <Field label="Note">
            <Textarea data-field="note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
