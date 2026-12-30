"use client";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Check, ChevronLeft, Plus, Send } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import {
  Alert,
  Badge,
  Button,
  Confirm,
  Empty,
  Field,
  Input,
  Modal,
  PageHeader,
  Stat,
  Tabs,
  Textarea,
  useToast,
  type Column,
} from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { readExpiry } from "@/lib/batches";
import { api, errorText } from "@/lib/client";
import { formatStock } from "@/lib/units";
import { useServerTable } from "@/lib/use-server-table";
import { fullName } from "@/modules/products/rules";
import type { Product } from "@/modules/products/ui/product-form";
import { ProductPick } from "@/modules/products/ui/product-pick";
import { looksScanned, useScanInBox, type ScanInBox } from "@/modules/products/ui/scan-in-box";
import { COUNT_STATUS } from "@/modules/stock/rules";
import { ExpiryBadge, ExpiryInput } from "@/modules/stock/ui/expiry";
import { many } from "@/lib/plural";
import { QtyBoxes, readQty, toQtyText, type QtyText } from "@/modules/stock/ui/qty";
import type { GET as CountGet } from "@/app/api/v1/stock/counts/[id]/route";

type Data = ApiData<typeof CountGet>;
type Line = Data["lines"][number];

export default function CountPage() {
  const { id } = useParams<{ id: string }>();
  const { can, cash, when, user } = useApp();
  const { nameOf } = useBranches();
  const toast = useToast();
  const [show, setShow] = useAddress("show", "", ["", "todo", "diff"]);
  const t = useServerTable<Data>("count-lines", `/stock/counts/${id}`, { show });
  const [window, setWindow] = useState<"found" | "send" | "yes" | "again" | "stop" | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  /** Every box with a number on the screen: how to save it now. false = it did not work. */
  const [boxes] = useState(() => new Set<() => Promise<boolean>>());
  // Scan, type the number, scan the next one: a scan searches the product, and the cursor goes to its number.
  const [goTo, setGoTo] = useState("");
  const scan = useScanInBox((p, code) => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); // saves the number of the line before
    t.search.onChange(code);
    setGoTo(p.id);
  });
  const here = !!goTo && !t.server.loading && t.data?.lines.length && t.data.lines.every((l) => l.product.id === goTo);
  useEffect(() => {
    if (!here) return;
    setGoTo("");
    [...document.querySelectorAll<HTMLElement>("[data-count] input")].find((x) => x.offsetParent)?.focus();
  }, [here]);
  const back = (
    <Link href="/stock/counts" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:underline">
      <ChevronLeft className="h-4 w-4" /> Stock count
    </Link>
  );
  if (t.error && !t.data)
    return (
      <div>
        {back}
        <Empty title="This count did not open" text={errorText(t.error)} />
      </div>
    );
  const c = t.data?.count;
  const open = c?.status === "OPEN";
  const boss = can("stock.approve");
  const left = (t.data?.all ?? 0) - (t.data?.counted ?? 0);
  const act = async (path: string, body: object, done: string, needsAll = true) => {
    setBusy(true);
    try {
      // The last number can still be on its way, or it did not save at all.
      if (needsAll && (await Promise.all([...boxes].map((save) => save()))).includes(false)) {
        setWindow(null);
        return toast.error("A number is not saved yet. Please look at the numbers and try again.");
      }
      await api(`/stock/counts/${id}/${path}`, { body });
      toast.ok(done);
      setWindow(null);
      setNote("");
      void t.mutate();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const columns: Column<Line>[] = [
    {
      key: "name",
      label: "Product",
      mobile: "title",
      canHide: false,
      wide: true,
      render: (l) => (
        <span>
          <span className="font-medium">{fullName(l.product)}</span>
          <span className="block text-xs font-normal text-slate-500">
            {[l.product.shelf && `Shelf ${l.product.shelf}`, l.batch.batchNo && `Batch ${l.batch.batchNo}`]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
      ),
    },
    { key: "expiry", label: "Expiry date", render: (l) => <ExpiryBadge expiry={l.batch.expiry} /> },
    {
      key: "counted",
      label: "Counted",
      wide: true,
      render: (l) =>
        open ? (
          <CountBox key={l.id} countId={id} line={l} boxes={boxes} onScan={scan} onSaved={() => void t.mutate()} />
        ) : l.counted === null ? (
          <span className="text-slate-500">Not counted</span>
        ) : (
          formatStock(l.counted, l.product.units)
        ),
    },
    {
      key: "diff",
      label: "Difference",
      wide: true,
      render: (l) => {
        if (l.counted === null || l.expected === null) return "–";
        const d = l.counted - l.expected;
        if (!d) return <Badge color="green">The same</Badge>;
        return (
          <span className={d < 0 ? "font-medium text-red-600" : "font-medium text-amber-600"}>
            {d < 0 ? "– " : "+ "}
            {formatStock(Math.abs(d), l.product.units)}
            <span className="block text-xs font-normal text-slate-500">
              In the system: {formatStock(l.expected, l.product.units)}
            </span>
          </span>
        );
      },
    },
  ];
  return (
    <div
      className="space-y-4"
      onKeyDown={(e) => {
        const box = e.target as HTMLInputElement;
        if (open && e.key === "Enter" && box.closest("[data-search]") && looksScanned(box.value))
          void scan(box.value, () => {});
      }}
    >
      <div>
        {back}
        <PageHeader
          title={c ? `${c.number}. ${c.title}` : "Stock count"}
          sub={c && `${nameOf(c.branchId)} · ${c.userName} · ${when(c.createdAt)}`}
          actions={
            c && (
              <>
                {(open || c.status === "WAITING") && (boss || (open && c.userId === user.id)) && (
                  <Button variant="secondary" onClick={() => setWindow("stop")}>
                    Stop
                  </Button>
                )}
                {c.status === "WAITING" && boss && (
                  <Button variant="secondary" onClick={() => setWindow("again")}>
                    Count again
                  </Button>
                )}
                {open && !boss && (
                  <Button icon={<Send className="h-4 w-4" />} onClick={() => setWindow("send")}>
                    Send to the manager
                  </Button>
                )}
                {(open || c.status === "WAITING") && boss && (
                  <Button icon={<Check className="h-4 w-4" />} onClick={() => setWindow("yes")}>
                    Yes, change the stock
                  </Button>
                )}
              </>
            )
          }
        />
      </div>
      {c && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge color={COUNT_STATUS[c.status]?.color}>{COUNT_STATUS[c.status]?.label}</Badge>
          {c.decidedName && (
            <span className="text-slate-500">
              {c.decidedName}
              {c.decidedAt && `, ${when(c.decidedAt)}`}
              {c.decidedNote && `: ${c.decidedNote}`}
            </span>
          )}
        </div>
      )}
      {t.data && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Counted" value={`${t.data.counted} of ${t.data.all}`} />
          <Stat label="Different" value={t.data.different} tone={t.data.different ? "amber" : undefined} />
          {t.data.differenceValue !== null && (
            <Stat
              label="Difference in money"
              value={cash(t.data.differenceValue)}
              sub="At buying prices"
              tone={t.data.differenceValue < 0 ? "red" : undefined}
            />
          )}
        </div>
      )}
      {open && (
        <Alert>
          Type the number and press Enter. It is saved at once. You can sell while you count: the system knows the time
          of each number.
        </Alert>
      )}
      <DataTable
        id="count-lines"
        rows={t.data?.lines}
        state={t.state}
        server={{ ...t.server, onSort: undefined }}
        search={{ ...t.search, placeholder: "Search or scan" }}
        top={
          <Tabs
            value={show}
            onChange={setShow}
            tabs={[
              { key: "", label: "All" },
              { key: "todo", label: `Not counted (${left})` },
              { key: "diff", label: `Different (${t.data?.different ?? 0})` },
            ]}
          />
        }
        actions={
          open && (
            <Button
              size="sm"
              variant="secondary"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => setWindow("found")}
            >
              Not in the list
            </Button>
          )
        }
        empty={<Empty title={show === "todo" ? "Everything is counted" : "Nothing here"} />}
        columns={columns}
      />
      {window === "found" && (
        <Found
          countId={id}
          onClose={() => setWindow(null)}
          onSaved={() => {
            setWindow(null);
            void t.mutate();
          }}
        />
      )}
      <Confirm
        open={window === "send"}
        title="Send to the manager?"
        text={
          left
            ? `${many(left, "line is", "lines are")} not counted. The stock there stays the same. After this you cannot change the numbers.`
            : "After this you cannot change the numbers."
        }
        yes="Yes, send"
        loading={busy}
        onNo={() => setWindow(null)}
        onYes={() => act("send", {}, "Sent to the manager.")}
      />
      <Confirm
        open={window === "yes"}
        title="Change the stock?"
        text={`${many(t.data?.different ?? 0, "line is", "lines are")} different. The stock gets the counted numbers.${left ? ` ${many(left, "line is", "lines are")} not counted: nothing changes there.` : ""}`}
        yes="Yes, change the stock"
        loading={busy}
        onNo={() => setWindow(null)}
        onYes={() => act("decide", { answer: "yes" }, "The stock is changed.")}
      />
      <Confirm
        open={window === "again" || window === "stop"}
        title={window === "stop" ? "Stop this count?" : "Count again?"}
        text={
          window === "stop"
            ? "The stock does not change. The numbers stay here to read."
            : "The worker can change the numbers and send them again."
        }
        yes={window === "stop" ? "Yes, stop" : "Yes, count again"}
        danger={window === "stop"}
        loading={busy}
        onNo={() => setWindow(null)}
        onYes={() =>
          act("decide", { answer: window, note }, window === "stop" ? "Stopped." : "The worker can count again.", false)
        }
      >
        <Field label="Note (you can leave it empty)">
          <Textarea data-field="note" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </Confirm>
    </div>
  );
}

/** The counted number of one line. Saved with Enter, or when the person goes to the next line. */
function CountBox({
  countId,
  line,
  boxes,
  onScan,
  onSaved,
}: {
  countId: string;
  line: Line;
  boxes: Set<() => Promise<boolean>>;
  onScan: ScanInBox;
  onSaved: () => void;
}) {
  const toast = useToast();
  const units = line.product.units;
  const textOf = (n: number | null): QtyText => (n === null ? {} : n === 0 ? { 1: "0" } : toQtyText(n, units));
  const [q, setQ] = useState(() => textOf(line.counted));
  const me = useRef<HTMLSpanElement>(null);
  // now = what is in the boxes. saved = what the server has. going = a number is on its way to the server now.
  const r = useRef({ now: q, saved: line.counted, going: null as Promise<void> | null }).current;
  const type = (next: QtyText) => {
    r.now = next;
    setQ(next);
  };
  useEffect(() => {
    // Someone else counted this line too. A person who is typing here is not disturbed.
    if (r.going || line.counted === r.saved || me.current?.contains(document.activeElement)) return;
    r.saved = line.counted;
    type(textOf(line.counted));
  }, [line.counted]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (): Promise<boolean> => {
    // The worker left the boxes one more time while the last number was still on its way: the newest number goes too.
    if (r.going) {
      await r.going;
      return save();
    }
    const counted = readQty(r.now, units);
    if (counted === r.saved) return true;
    if (Number.isNaN(counted)) {
      toast.error("Please type whole numbers.");
      return false;
    }
    let ok = false;
    r.going = (async () => {
      try {
        await api(`/stock/counts/${countId}/lines`, { method: "PUT", body: { lineId: line.id, counted } });
        r.saved = counted;
        ok = true;
        onSaved();
      } catch (e) {
        toast.error(errorText(e));
      }
      r.going = null;
    })();
    await r.going;
    return ok;
  };
  const saveNow = useRef(save);
  useEffect(() => {
    saveNow.current = save;
  });
  useEffect(() => {
    const now = () => saveNow.current();
    boxes.add(now);
    return () => void boxes.delete(now);
  }, [boxes]);
  // Enter goes to the next product. Leaving this one saves it.
  const next = (e: HTMLElement | null) => {
    const all = [...document.querySelectorAll<HTMLElement>("[data-count]")].filter((x) => x.offsetParent);
    const after = all[all.findIndex((x) => x === e) + 1]?.querySelector("input");
    if (after) after.focus();
    else void save();
  };
  return (
    <span
      ref={me}
      data-count
      className="block"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) void save();
      }}
    >
      <QtyBoxes
        label={fullName(line.product)}
        units={units}
        value={q}
        onChange={type}
        onScan={onScan}
        onEnter={() => next(me.current)}
      />
    </span>
  );
}

function Found({ countId, onClose, onSaved }: { countId: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const { calendar } = useApp();
  const [p, setP] = useState<Product | null>(null);
  const [f, setF] = useState({ batchNo: "", expiry: "" });
  const [q, setQ] = useState<QtyText>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => setQ({}), [p]);
  const save = async () => {
    if (!p) return toast.error("Please pick a product.");
    const expiry = readExpiry(f.expiry, calendar);
    if (expiry === "wrong") return toast.error("Please type the expiry date like 03/2027.");
    const counted = readQty(q, p.units);
    if (counted === null || Number.isNaN(counted)) return toast.error("Please type how many you counted.");
    setBusy(true);
    try {
      await api(`/stock/counts/${countId}/lines`, { body: { productId: p.id, batchNo: f.batchNo, expiry, counted } });
      toast.ok("Added to the count.");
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
      title="A product that is not in the list"
      cancel
      footer={
        <Button loading={busy} onClick={save}>
          Add
        </Button>
      }
    >
      <div className="space-y-3">
        {p ? (
          <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
            <span className="font-medium">{fullName(p)}</span>
            <Button size="sm" variant="ghost" onClick={() => setP(null)}>
              Other product
            </Button>
          </div>
        ) : (
          <ProductPick onPick={setP} autoFocus />
        )}
        {p && (
          <>
            <Field label="Batch number">
              <Input
                data-field="batchNo"
                value={f.batchNo}
                autoFocus
                onChange={(e) => setF({ ...f, batchNo: e.target.value })}
              />
            </Field>
            <Field label="Expiry date">
              <ExpiryInput value={f.expiry} onChange={(expiry) => setF({ ...f, expiry })} />
            </Field>
            <div>
              <span className="label">Counted</span>
              <QtyBoxes label="Counted" units={p.units} value={q} onChange={setQ} />
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
