"use client";
import { useState } from "react";
import useSWR from "swr";
import { Plus } from "lucide-react";
import { useApp } from "@/components/app-context";
import { Button, Field, Select } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { fetcher } from "@/lib/client";
import { SupplierForm } from "./supplier-form";
import type { GET as SuppliersGet } from "@/app/api/v1/suppliers/route";

/** A list of suppliers, with a button to add a new one. */
export function SupplierPick({
  value,
  onChange,
  none,
  disabled,
}: {
  value: string;
  onChange: (id: string) => void;
  /** The text for "no supplier". Without it, a supplier must be picked. */
  none?: string;
  disabled?: boolean;
}) {
  const { can } = useApp();
  const { data, mutate } = useSWR<ApiData<typeof SuppliersGet>>("/suppliers", fetcher);
  const [adding, setAdding] = useState(false);
  const list = (data?.suppliers ?? []).filter((s) => s.active || s.id === value);
  return (
    <>
      <Field label="Supplier">
        <span className="flex gap-2">
          <Select
            data-field="supplierId"
            aria-label="Supplier"
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
          >
            <option value="">{none ?? "Pick a supplier"}</option>
            {list.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          {can("buying.manage") && !disabled && (
            <Button variant="secondary" aria-label="Add supplier" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" />
            </Button>
          )}
        </span>
      </Field>
      {adding && (
        <SupplierForm
          onClose={() => setAdding(false)}
          onSaved={async (s) => {
            setAdding(false);
            await mutate();
            onChange(s.id);
          }}
        />
      )}
    </>
  );
}
