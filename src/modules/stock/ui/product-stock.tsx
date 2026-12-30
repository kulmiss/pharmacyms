"use client";
import { useState } from "react";
import useSWR from "swr";
import { useApp } from "@/components/app-context";
import { useBranches } from "@/components/branch-pick";
import { Badge, Button, Empty, Field, Input, Modal, Skeleton, Tabs, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { readExpiry } from "@/lib/batches";
import { api, errorText, fetcher, onlyChanged } from "@/lib/client";
import { BAD_NUMBER, typedNumber } from "@/lib/money";
import { formatStock } from "@/lib/units";
import { fullName } from "@/modules/products/rules";
import type { Product } from "@/modules/products/ui/product-form";
import type { GET as StockGet } from "@/app/api/v1/stock/product/[id]/route";
import { ExpiryBadge, ExpiryInput } from "./expiry";
import { MovesTable } from "./moves-table";
import { BuyingPrices } from "./buying-prices";
import { TakeOut } from "./take-out";

type Data = ApiData<typeof StockGet>;
type Batch = Data["batches"][number];

/** On the page of a product: the batches in each branch, and the history. */
export function ProductStock({ product: p }: { product: Product }) {
  const { can, cash, user } = useApp();
  const { branches: all } = useBranches();
  const { data, mutate } = useSWR<Data>(`/stock/product/${p.id}`, fetcher);
  const [tab, setTab] = useState<string>("now");
  const [out, setOut] = useState<Batch | null>(null);
  const [fix, setFix] = useState<Batch | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const done = () => {
    setOut(null);
    setFix(null);
    setPlace(null);
    void mutate();
  };
  // A branch that is turned off can still have stock. The list of all products counts it, so it must be here too.
  const branches = all.filter(
    (b) => (user.allBranches || b.id === user.branchId) && (b.active || data?.batches.some((x) => x.branchId === b.id)),
  );
  const placeOf = (branchId: string) => data?.places.find((x) => x.branchId === branchId);
  return (
    <section>
      <h2 className="mb-2 font-semibold">Stock</h2>
      <div className="card">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { key: "now", label: "Now" },
            { key: "history", label: "History" },
            ...(can("costs.view") ? [{ key: "buying", label: "Buying prices" }] : []),
          ]}
        />
        {tab === "now" && !data && <Skeleton rows={3} />}
        {tab === "now" &&
          data &&
          branches.map((b) => {
            const mine = data.batches.filter((x) => x.branchId === b.id);
            const sum = mine.reduce((n, x) => n + x.qty, 0);
            const own = placeOf(b.id);
            const low = own?.lowStock ?? p.lowStock;
            const shelf = own?.shelf ?? p.shelf;
            return (
              <div key={b.id} className="border-t border-slate-200 p-4 first:border-t-0 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="text-sm text-slate-500">
                      {b.name}
                      {shelf && ` · Shelf ${shelf}`}
                    </span>
                    <span className="block text-lg font-semibold">
                      <span className={sum < 0 ? "text-red-600" : ""}>{formatStock(sum, p.units)}</span>{" "}
                      {b.active && low > 0 && sum <= low && <Badge color="amber">Low</Badge>}
                      {!b.active && <Badge>This branch is turned off</Badge>}
                    </span>
                  </span>
                  {b.active && can("products.manage") && (
                    <Button size="sm" variant="secondary" onClick={() => setPlace(b.id)}>
                      Shelf and lowest stock
                    </Button>
                  )}
                </div>
                <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                  {mine.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
                      <span>
                        <span className="font-medium">{formatStock(x.qty, p.units)}</span>
                        <span className="block text-xs text-slate-500">
                          {x.batchNo ? `Batch ${x.batchNo}` : "No batch number"}
                          {x.cost !== null &&
                            ` · Buying price ${cash(x.cost * p.units[0].size)} for 1 ${p.units[0].name}`}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        <ExpiryBadge expiry={x.expiry} />
                        {b.active && can("stock.receive") && (
                          <Button size="sm" variant="ghost" onClick={() => setFix(x)}>
                            Correct
                          </Button>
                        )}
                        {b.active && can("stock.remove") && x.qty > 0 && (
                          <Button size="sm" variant="ghost" onClick={() => setOut(x)}>
                            Take out
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        {tab === "now" && data && !branches.length && <Empty title="No branch" />}
      </div>
      {tab === "history" && (
        <div className="mt-2">
          <MovesTable productId={p.id} />
        </div>
      )}
      {tab === "buying" && (
        <div className="mt-2">
          <BuyingPrices productId={p.id} />
        </div>
      )}
      {out && (
        <TakeOut
          branchId={out.branchId}
          batches={[{ ...out, name: fullName(p), units: p.units }]}
          onClose={() => setOut(null)}
          onDone={done}
        />
      )}
      {fix && <FixBatch batch={fix} onClose={() => setFix(null)} onDone={done} />}
      {place && (
        <PlaceForm product={p} branchId={place} start={placeOf(place)} onClose={() => setPlace(null)} onDone={done} />
      )}
    </section>
  );
}

/** A typing mistake in the batch number or the expiry date. */
function FixBatch({ batch, onClose, onDone }: { batch: Batch; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { calendar } = useApp();
  const [batchNo, setNo] = useState(batch.batchNo);
  const [text, setText] = useState(batch.expiry ?? "");
  const [start] = useState({ batchNo: batch.batchNo, expiry: batch.expiry });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const expiry = readExpiry(text, calendar);
    if (expiry === "wrong") return toast.error("Please type the expiry date like 03/2027.");
    setBusy(true);
    try {
      await api(`/stock/batches/${batch.id}`, { method: "PATCH", body: onlyChanged({ batchNo, expiry }, start) });
      toast.ok("Saved.");
      onDone();
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Correct this batch"
      cancel
      footer={
        <Button loading={busy} onClick={save}>
          Save
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label="Batch number">
          <Input data-field="batchNo" value={batchNo} onChange={(e) => setNo(e.target.value)} />
        </Field>
        <Field label="Expiry date">
          <ExpiryInput value={text} onChange={setText} />
        </Field>
        <p className="text-xs text-slate-500">Is the number of products wrong? Use Take out, or a stock count.</p>
      </div>
    </Modal>
  );
}

function PlaceForm({
  product: p,
  branchId,
  start,
  onClose,
  onDone,
}: {
  product: Product;
  branchId: string;
  start: Data["places"][number] | undefined;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [shelf, setShelf] = useState(start?.shelf ?? "");
  const [low, setLow] = useState(start?.lowStock == null ? "" : String(start.lowStock));
  const [was] = useState({ shelf: start?.shelf ?? null, lowStock: start?.lowStock ?? null });
  const [busy, setBusy] = useState(false);
  const small = p.units.at(-1)!.name;
  const save = async () => {
    const lowStock = typedNumber(low);
    if (Number.isNaN(lowStock)) return toast.error(`Lowest stock: ${BAD_NUMBER}`);
    setBusy(true);
    try {
      await api(`/stock/product/${p.id}`, {
        method: "PUT",
        body: { branchId, ...onlyChanged({ shelf: shelf || null, lowStock }, was) },
      });
      toast.ok("Saved.");
      onDone();
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Only for this branch"
      cancel
      footer={
        <Button loading={busy} onClick={save}>
          Save
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label="Shelf place" hint={p.shelf ? `Empty = ${p.shelf}, the same as in all branches.` : "Like A3."}>
          <Input data-field="shelf" value={shelf} onChange={(e) => setShelf(e.target.value)} />
        </Field>
        <Field
          label={`Lowest stock (${small})`}
          hint={p.lowStock ? `Empty = ${p.lowStock}, the same as in all branches.` : "Empty = no warning."}
        >
          <Input data-field="lowStock" inputMode="numeric" value={low} onChange={(e) => setLow(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
