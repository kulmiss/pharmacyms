"use client";
import { useState } from "react";
import { Banknote } from "lucide-react";
import { useApp } from "@/components/app-context";
import { DataTable } from "@/components/data-table";
import { Badge, Button, Confirm, Empty, Field, Textarea, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText } from "@/lib/client";
import { useServerTable } from "@/lib/use-server-table";
import type { GET as PaymentsGet } from "@/app/api/v1/suppliers/[id]/payments/route";

type Payment = ApiData<typeof PaymentsGet>["payments"][number];

export function PaymentsTable({ supplierId, onChanged }: { supplierId: string; onChanged: () => void }) {
  const { cash, when } = useApp();
  const toast = useToast();
  const t = useServerTable<ApiData<typeof PaymentsGet>>("supplier-payments", `/suppliers/${supplierId}/payments`);
  const [back, setBack] = useState<Payment | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <DataTable
        id="supplier-payments"
        rows={t.data?.payments}
        state={t.state}
        server={{ ...t.server, onSort: undefined }}
        empty={<Empty icon={<Banknote />} title="No payments yet" />}
        columns={[
          {
            key: "amount",
            label: "How much",
            mobile: "title",
            canHide: false,
            render: (p) => <span className={p.removedAt ? "line-through" : "font-medium"}>{cash(p.amount)}</span>,
          },
          { key: "at", label: "When", mobile: "sub", render: (p) => when(p.at) },
          { key: "how", label: "How", render: (p) => [p.name, p.number].filter(Boolean).join(" · ") },
          {
            key: "for",
            label: "For",
            render: (p) => (p.delivery ? `Bill ${p.delivery.billNo || p.delivery.number}` : "The oldest bills"),
          },
          { key: "who", label: "Who", render: (p) => p.userName },
          { key: "note", label: "Note", wide: true, render: (p) => p.note || "–" },
          {
            key: "do",
            label: "",
            wide: true,
            render: (p) =>
              p.removedAt ? (
                <span className="text-xs text-slate-500">
                  <Badge color="gray">Taken back</Badge> {p.removedBy}: {p.removedWhy}
                </span>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setReason("");
                    setBack(p);
                  }}
                >
                  Take back
                </Button>
              ),
          },
        ]}
      />
      <Confirm
        open={!!back}
        title="Take this payment back?"
        text={`Only when it was typed wrong. ${back ? cash(back.amount) : ""} is then not paid any more. The line stays in the list.`}
        yes="Yes, take back"
        danger
        loading={busy}
        onNo={() => setBack(null)}
        onYes={async () => {
          setBusy(true);
          try {
            await api(`/supplier-payments/${back!.id}/remove`, { body: { reason } });
            setBack(null);
            toast.ok("Taken back.");
            void t.mutate();
            onChanged();
          } catch (e) {
            toast.error(errorText(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Why?">
          <Textarea data-field="reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Confirm>
    </>
  );
}
