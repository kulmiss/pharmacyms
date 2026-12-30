"use client";
import { useState } from "react";
import { Alert, Button, Field, Input, Modal, Textarea, clsx } from "@/components/ui";
import { errorText } from "@/lib/client";
import { BAD_NUMBER, formatMoney, typedNumber } from "@/lib/money";
import { isCode } from "../cart";
import { closeRead, closeShiftHere, openShiftHere, useSell, type LocalShift, type Start } from "../engine";

const SCANNED = "This is a barcode, not money. Please count the money in the cash box and type it.";

export function OpenShift({ start }: { start: Start }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { index } = useSell();
  if (!start.worker.shifts)
    return (
      <div className="card mx-auto mt-6 max-w-md p-6 text-center">
        <h1 className="text-lg font-semibold">No shift is open</h1>
        <p className="mt-2 text-sm text-slate-500">You are not allowed to open a shift. Please ask your manager.</p>
      </div>
    );
  const open = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCode(index.byBarcode, text)) {
      setText("");
      return setError(SCANNED);
    }
    const n = typedNumber(text, start.settings.money.decimals) ?? 0;
    if (!Number.isFinite(n) || n < 0) return setError(BAD_NUMBER);
    setBusy(true);
    setError(null);
    try {
      await openShiftHere(n);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <form onSubmit={open} className="card mx-auto mt-6 max-w-md space-y-4 p-6">
      <div>
        <h1 className="text-lg font-semibold">Open your shift</h1>
        <p className="mt-1 text-sm text-slate-500">Count the money in the cash box before you start.</p>
      </div>
      {error && <Alert kind="danger">{error}</Alert>}
      <Field label={`Money in the cash box now (${start.settings.money.currency})`}>
        <Input
          autoFocus
          inputMode="decimal"
          placeholder="0"
          className="input h-12! text-xl! font-semibold"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <Button size="lg" className="w-full" loading={busy} type="submit">
        Open the shift
      </Button>
    </form>
  );
}

export function CloseShift({
  start,
  shift,
  held,
  onClose,
}: {
  start: Start;
  shift: LocalShift;
  held: number;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { index } = useSell();
  const close = async () => {
    if (isCode(index.byBarcode, text)) {
      setText("");
      return setError(SCANNED);
    }
    const n = typedNumber(text, start.settings.money.decimals);
    if (n === null) return setError("Please count the money in the cash box and type it.");
    if (!Number.isFinite(n) || n < 0) return setError(BAD_NUMBER);
    setBusy(true);
    setError(null);
    try {
      await closeShiftHere(n, note);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Close the shift of ${shift.userName}`}
      cancel
      footer={
        <Button loading={busy} onClick={close}>
          Close the shift
        </Button>
      }
    >
      <div className="space-y-4">
        {error && <Alert kind="danger">{error}</Alert>}
        {held > 0 && (
          <Alert kind="warn">
            {held === 1 ? "1 sale is" : `${held} sales are`} still on hold. You can close the shift: they stay here.
          </Alert>
        )}
        <Field label={`Count all the money in the cash box (${start.settings.money.currency})`}>
          <Input
            autoFocus
            inputMode="decimal"
            className="input h-12! text-xl! font-semibold"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        <Field label="Note (you can leave it empty)">
          <Textarea maxLength={300} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/** After the counting: the cashier sees if the money was right. */
export function ShiftClosed({ start }: { start: Start }) {
  const { closed } = useSell();
  if (!closed) return null;
  const r = closed.result;
  const show = (n: number) => formatMoney(n, start.settings.money);
  const diff = r?.difference ?? 0;
  return (
    <Modal open onClose={closeRead} title="The shift is closed" footer={<Button onClick={closeRead}>OK</Button>}>
      {!r || r.expected === undefined ? (
        <Alert>
          There is no internet. The shift is saved on this computer. The system counts the difference when the internet
          is back.
        </Alert>
      ) : (
        <div className="space-y-3">
          <dl className="space-y-1.5 text-sm">
            {[
              ["At the start", r.open!],
              ["Sold in cash", r.sold!],
              ["Given back to customers", -r.returned!],
              ["Money out", -r.out!],
              ["Paid to suppliers", -r.paid!],
            ]
              .filter(([, n], i) => i < 2 || n)
              .map(([a, n]) => (
                <div key={a} className="flex justify-between">
                  <dt className="text-slate-500">{a}</dt>
                  <dd className="tabular-nums">{show(Number(n))}</dd>
                </div>
              ))}
            <div className="flex justify-between border-t border-slate-200 pt-1.5 font-medium dark:border-slate-700">
              <dt>Must be in the cash box</dt>
              <dd className="tabular-nums">{show(r.expected)}</dd>
            </div>
            <div className="flex justify-between font-medium">
              <dt>You counted</dt>
              <dd className="tabular-nums">{show(r.counted!)}</dd>
            </div>
          </dl>
          <div
            className={clsx(
              "rounded-xl px-4 py-3 text-center text-lg font-bold",
              diff
                ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200"
                : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
            )}
            data-testid="difference"
          >
            {diff ? `${show(Math.abs(diff))} ${diff < 0 ? "too little" : "too much"}` : "The cash is right"}
          </div>
        </div>
      )}
    </Modal>
  );
}
