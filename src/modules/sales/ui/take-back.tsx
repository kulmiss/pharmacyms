"use client";
import { useState } from "react";
import useSWR from "swr";
import { useApp } from "@/components/app-context";
import { Alert, Button, Checkbox, Field, Input, Modal, Skeleton, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, fetcher } from "@/lib/client";
import { roundTo } from "@/lib/money";
import { moneyBack, partOf } from "@/lib/sale";
import { formatStock } from "@/lib/units";
import { useFormKey } from "@/lib/use-form-key";
import { QtyBoxes, readQty, toQtyText, type QtyText } from "@/modules/stock/ui/qty";
import type { GET as ReturnGet } from "@/app/api/v1/sales/[id]/return/route";
import { CashBox, type PickedBox } from "./cash-box";
import { ManagerYes } from "./manager-yes";

/** A customer brings medicine back. The products wait after this: a pharmacist decides if they go on sale again. */
export function TakeBack({
  sale,
  onClose,
  onDone,
}: {
  sale: { id: string; number: string; branchId: string };
  onClose: () => void;
  onDone: (id: string) => void;
}) {
  const { cash, money } = useApp();
  const toast = useToast();
  const once = useFormKey();
  const { data, error } = useSWR<ApiData<typeof ReturnGet>>(`/sales/${sale.id}/return`, fetcher);
  const [qty, setQty] = useState<Record<string, QtyText>>({});
  const [reason, setReason] = useState("");
  const [allCash, setAllCash] = useState(false);
  const [box, setBox] = useState<PickedBox>();
  const [yes, setYes] = useState({ id: "", pin: "" });
  const [busy, setBusy] = useState(false);
  const lines = (data?.lines ?? []).map((l) => ({ ...l, n: readQty(qty[l.id] ?? {}, l.units) ?? 0 }));
  const good = lines.filter((l) => l.n > 0 && l.n <= l.baseQty - l.back);
  const total = roundTo(
    good.reduce((n, l) => n + partOf(l.total, l.baseQty, l.back, l.n, money.decimals), 0),
    money.decimals,
  );
  const pays = data ? moneyBack(data.paid, data.back, total, allCash, money.decimals) : [];
  const needBox = pays.some((p) => p.kind === "CASH");
  const save = async () => {
    for (const l of lines) {
      if (Number.isNaN(l.n)) return toast.error(`${l.name}: please type whole numbers.`);
      if (l.n > l.baseQty - l.back)
        return toast.error(
          `${l.name}: the customer can bring back ${formatStock(l.baseQty - l.back, l.units)} at most.`,
        );
    }
    if (!good.length) return toast.error("Please type how many came back.");
    if (data!.needYes && !yes.id) return toast.error("Please pick the manager who says yes.");
    setBusy(true);
    try {
      const { ret } = await api<{ ret: { id: string } }>(`/sales/${sale.id}/return`, {
        body: {
          reason,
          lines: good.map((l) => ({ lineId: l.id, qty: l.n })),
          cash: allCash,
          shiftId: needBox ? box : null,
          approval: data!.needYes ? yes : null,
        },
        once,
      });
      toast.ok("Saved. Now give the money back.");
      onDone(ret.id);
    } catch (e) {
      toast.error(errorText(e));
      setYes((y) => ({ ...y, pin: "" }));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`Take back: sale ${sale.number}`}
      cancel
      footer={
        !!data &&
        !data.stop && (
          <Button loading={busy || (needBox && box === undefined)} onClick={save} disabled={!total && !good.length}>
            {total ? `Give ${cash(total)} back` : "Take back"}
          </Button>
        )
      }
    >
      {error && !data ? (
        <Alert kind="danger">{errorText(error)}</Alert>
      ) : !data ? (
        <Skeleton rows={4} />
      ) : data.stop ? (
        <Alert kind="warn">{data.stop}</Alert>
      ) : (
        <div className="space-y-4">
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {lines.map((l) => {
              const rest = l.baseQty - l.back;
              return (
                <li key={l.id} className="space-y-2 py-3">
                  <div className="flex flex-wrap justify-between gap-2 text-sm">
                    <span className="font-medium">{l.name}</span>
                    <span className="text-slate-500">
                      {rest ? `Can come back: ${formatStock(rest, l.units)}` : "Everything came back"}
                    </span>
                  </div>
                  {rest > 0 && (
                    <div className="flex flex-wrap items-center gap-3">
                      <QtyBoxes
                        label={l.name}
                        units={l.units}
                        value={qty[l.id] ?? {}}
                        onChange={(q) => setQty((now) => ({ ...now, [l.id]: q }))}
                      />
                      <button
                        type="button"
                        className="text-xs font-medium text-brand hover:underline"
                        onClick={() => setQty((now) => ({ ...now, [l.id]: toQtyText(rest, l.units) }))}
                      >
                        All
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <Field label="Why does it come back?">
            <Input
              data-field="reason"
              maxLength={300}
              placeholder="Wrong medicine, the box was open..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          {total > 0 && (
            <div
              className="space-y-1 rounded-lg bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800"
              data-testid="give-back"
            >
              <div className="font-medium">Give back to the customer:</div>
              {pays.map((p) => (
                <div key={p.kind + p.placeId} className="flex justify-between gap-3">
                  <span>{p.name}</span>
                  <span className="font-semibold tabular-nums">{cash(p.amount)}</span>
                </div>
              ))}
            </div>
          )}
          {data.paid.some((p) => p.kind !== "CASH") && (
            <Checkbox checked={allCash} onChange={setAllCash} label="Give everything back in cash" />
          )}
          {needBox && <CashBox must branchId={sale.branchId} value={box} onChange={setBox} />}
          {data.needYes && <ManagerYes approvers={data.approvers} value={yes} onChange={setYes} />}
          <p className="text-xs text-slate-500">
            The products do not go on sale again by themselves. Put them aside. Then decide on the page Returns.
          </p>
        </div>
      )}
    </Modal>
  );
}
