"use client";
import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { ChevronLeft, PackagePlus, Pencil, Printer } from "lucide-react";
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
  LinkButton,
  PageHeader,
  Skeleton,
  Textarea,
  useToast,
  type Column,
} from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, fetcher } from "@/lib/client";
import { roundTo } from "@/lib/money";
import { formatStock, inUnitsOfNow, unitCount, unitsThen } from "@/lib/units";
import { ORDER_STATUS } from "@/modules/buying/rules";
import { OrderForm, orderLine } from "@/modules/buying/ui/order-form";
import type { GET as OrderGet } from "@/app/api/v1/orders/[id]/route";

type Data = ApiData<typeof OrderGet>;
type Line = Data["lines"][number];

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { can, cash, when } = useApp();
  const { nameOf } = useBranches();
  const toast = useToast();
  const router = useRouter();
  const { data, error, mutate } = useSWR<Data>(`/orders/${id}`, fetcher);
  const [change, setChange] = useState(false);
  const [stop, setStop] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (error && !data) return <Empty title="This order did not open" text={errorText(error)} />;
  if (!data) return <Skeleton rows={8} />;
  const { order: o, lines, deliveries } = data;
  const seeCost = can("costs.view");
  const isOpen = o.status === "ORDERED" || o.status === "PART";
  const columns: Column<Line>[] = [
    {
      key: "name",
      label: "Product",
      mobile: "title",
      wide: true,
      canHide: false,
      text: (l) => l.name,
      render: (l) => (
        <Link href={`/products/${l.productId}`} className="font-medium hover:underline">
          {l.name}
        </Link>
      ),
    },
    { key: "qty", label: "Ordered", render: (l) => unitCount(l.qty, l.unitName) },
    {
      key: "got",
      label: "Came",
      wide: true,
      render: (l) => {
        const all = l.qty * l.unitSize;
        if (!l.gotBase) return "–";
        return (
          <span className={l.gotBase < all ? "text-amber-600" : "text-emerald-600"}>
            {formatStock(l.gotBase, unitsThen({ name: l.unitName, size: l.unitSize }, l.product.units))}
          </span>
        );
      },
    },
    ...(seeCost
      ? [
          { key: "cost", label: "Buying price", render: (l: Line) => `${cash(l.cost)} for 1 ${l.unitName}` },
          { key: "total", label: "Together", render: (l: Line) => cash(l.qty * (l.cost ?? 0)) },
        ]
      : []),
  ];
  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/buying/orders"
          className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:underline"
        >
          <ChevronLeft className="h-4 w-4" /> Orders
        </Link>
        <PageHeader
          title={change ? `Change order ${o.number}` : `Order ${o.number}`}
          sub={`${o.supplier.name} · ${nameOf(o.branchId)} · ${o.userName} · ${when(o.createdAt)}`}
          actions={
            change ? (
              <Button variant="secondary" onClick={() => setChange(false)}>
                Do not change
              </Button>
            ) : (
              <>
                {can("buying.view") && (
                  <LinkButton
                    file
                    href={`/api/v1/orders/${id}/pdf`}
                    variant="secondary"
                    icon={<Printer className="h-4 w-4" />}
                  >
                    PDF for the supplier
                  </LinkButton>
                )}
                {isOpen && can("buying.manage") && (
                  <Button variant="secondary" onClick={() => setStop(true)}>
                    {o.status === "PART" ? "The rest does not come" : "Stop"}
                  </Button>
                )}
                {o.status === "ORDERED" && can("buying.manage") && (
                  <Button variant="secondary" icon={<Pencil className="h-4 w-4" />} onClick={() => setChange(true)}>
                    Change
                  </Button>
                )}
                {isOpen && can("stock.receive") && (
                  <Button
                    icon={<PackagePlus className="h-4 w-4" />}
                    onClick={() => router.push(`/stock/receive?order=${id}`)}
                  >
                    Receive
                  </Button>
                )}
              </>
            )
          }
        />
      </div>
      {change ? (
        <OrderForm
          id={id}
          branchId={o.branchId}
          start={{
            supplierId: o.supplierId,
            note: o.note,
            seen: lines[0]?.id,
            // The box of the order can be gone: the maker changed it. Then the same number of pills in the box of now.
            lines: lines.map((l) => {
              const { size, qty } = inUnitsOfNow(l.qty * l.unitSize, l.unitSize, l.product.units);
              const cost = l.cost === null ? "" : String(roundTo((l.cost / l.unitSize) * size, 3));
              return orderLine(l.product, { size, qty: String(qty), cost });
            }),
          }}
          onSaved={() => {
            setChange(false);
            void mutate();
          }}
        />
      ) : (
        <>
          <Badge color={ORDER_STATUS[o.status]?.color}>{ORDER_STATUS[o.status]?.label ?? o.status}</Badge>
          {o.note && <Alert className="whitespace-pre-line">{o.note}</Alert>}
          {deliveries.length > 0 && (
            <p className="text-sm">
              Deliveries:{" "}
              {deliveries.map((d, i) => (
                <span key={d.id}>
                  {i > 0 && ", "}
                  <Link href={`/stock/deliveries/${d.id}`} className="font-medium text-brand hover:underline">
                    {d.number}
                  </Link>{" "}
                  ({when(d.at)}, {d.userName})
                </span>
              ))}
            </p>
          )}
          <DataTable id="order-lines" rows={lines} search={{ placeholder: "Search by name" }} columns={columns} />
          {seeCost && (
            <p className="text-right text-lg">
              Total <b className="font-semibold">{cash(lines.reduce((n, l) => n + l.qty * (l.cost ?? 0), 0))}</b>
            </p>
          )}
        </>
      )}
      <Confirm
        open={stop}
        title={o.status === "PART" ? "The rest does not come?" : "Stop this order?"}
        text={
          o.status === "PART"
            ? "The order is closed. What came already stays in your stock."
            : "Please also tell the supplier. The system does not send a message."
        }
        yes={o.status === "PART" ? "Yes, close the order" : "Yes, stop the order"}
        danger
        loading={busy}
        onNo={() => setStop(false)}
        onYes={async () => {
          setBusy(true);
          try {
            await api(`/orders/${id}/stop`, { body: { reason } });
            setStop(false);
            toast.ok("Saved.");
            void mutate();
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
    </div>
  );
}
