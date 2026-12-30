"use client";
import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { useApp } from "@/components/app-context";
import { Button, Confirm, Empty, Field, Input, Modal, useToast } from "@/components/ui";
import { errorText } from "@/lib/client";
import { formatMoney } from "@/lib/money";
import { dropHeld, holdCart, openHeld, useSell, type Held, type Start } from "../engine";
import { onEnter } from "./pay";

/** A customer forgot the money, or waits for the pharmacist: the sale waits, and the next customer can pay. */
export function HoldWindow({ total, onClose }: { total: number; onClose: () => void }) {
  const [note, setNote] = useState("");
  const toast = useToast();
  const busy = useRef(false);
  const go = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await holdCart(note.trim(), total);
      toast.ok("The sale is on hold.");
      onClose();
    } catch (e) {
      toast.error(errorText(e));
      busy.current = false;
    }
  };
  return (
    <Modal open onClose={onClose} title="Put this sale on hold" cancel footer={<Button onClick={go}>Hold</Button>}>
      <div data-now onKeyDown={onEnter(go)}>
        <Field label="Note, to find it again (you can leave it empty)">
          <Input
            autoFocus
            maxLength={60}
            placeholder="Man with the blue shirt"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <p className="mt-2 text-xs text-slate-500">
          Please do not write a sickness or a full name. The products stay in stock until the sale is paid.
        </p>
      </div>
    </Modal>
  );
}

export function HeldWindow({ start, total, onClose }: { start: Start; total: number; onClose: () => void }) {
  const { held, index } = useSell();
  const { when } = useApp();
  const toast = useToast();
  const [drop, setDrop] = useState<Held | null>(null);
  const busy = useRef(false);
  const open = async (h: Held) => {
    if (busy.current) return; // the second click of a double click
    busy.current = true;
    try {
      await openHeld(h.id, total);
      onClose();
    } catch (e) {
      toast.error(errorText(e));
      busy.current = false;
    }
  };
  return (
    <Modal open onClose={onClose} title="Sales on hold" cancel="Close">
      {held.length ? (
        <ul className="space-y-2">
          {held.map((h) => (
            <li
              key={h.id}
              className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700"
            >
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-medium">{h.note || "No note"}</div>
                <div className="truncate text-slate-600 dark:text-slate-300">
                  {h.cart.lines.map((l) => index.byId.get(l.productId)?.name ?? "?").join(", ")}
                </div>
                <div className="text-xs text-slate-500">
                  {when(h.at)} · {h.by} · {formatMoney(h.total, start.settings.money)}
                </div>
              </div>
              <Button size="sm" onClick={() => open(h)}>
                Open
              </Button>
              <Button size="sm" variant="ghost" aria-label="Delete this held sale" onClick={() => setDrop(h)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No sales on hold" text="Press Hold when a customer comes back later." />
      )}
      <Confirm
        open={!!drop}
        danger
        title="Delete this held sale?"
        text="Nothing was sold, so the stock does not change."
        yes="Delete"
        onNo={() => setDrop(null)}
        onYes={() => {
          void dropHeld(drop!.id).catch((e) => toast.error(errorText(e)));
          setDrop(null);
        }}
      />
    </Modal>
  );
}
