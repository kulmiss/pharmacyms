"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import useSWR from "swr";
import { ChevronLeft } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useWorkBranch } from "@/components/branch-pick";
import { Alert, Empty, PageHeader, Skeleton } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { errorText, fetcher } from "@/lib/client";
import { roundTo } from "@/lib/money";
import { many } from "@/lib/plural";
import { readPicked } from "@/modules/buying/picked";
import { OrderForm, orderLine, type OrderLine } from "@/modules/buying/ui/order-form";
import type { GET as BuyGet } from "@/app/api/v1/stock/buy/route";

/** ?supplier= the supplier is picked already. ?buy=picked = the products that were picked in "What to buy". */
export default function NewOrderPage() {
  return (
    <Suspense>
      <NewOrder />
    </Suspense>
  );
}

function NewOrder() {
  const q = useSearchParams();
  const { can, money } = useApp();
  const router = useRouter();
  const { branchId, box } = useWorkBranch();
  const buy = !!q.get("buy");
  const { data, error } = useSWR<ApiData<typeof BuyGet>>(
    buy && branchId ? `/stock/buy?branchId=${branchId}` : null,
    fetcher,
    { revalidateOnFocus: false },
  );
  // The products come one time. Before, another branch in the box above threw away everything that was typed.
  const [lines, setLines] = useState<OrderLine[]>();
  const [gone, setGone] = useState(0); // picked, but in the meantime there is enough of it
  useEffect(() => {
    if (!data || lines) return;
    const ids = readPicked();
    const found = data.products.filter((p) => ids.has(p.id));
    setGone(ids.size - found.length);
    setLines(
      found.map((p) =>
        orderLine(p, {
          qty: String(Math.ceil(p.buy / p.units[0].size)),
          cost: p.lastCost === null ? "" : String(roundTo(p.lastCost * p.units[0].size, money.decimals)),
        }),
      ),
    );
  }, [data, lines, money.decimals]);
  if (!can("buying.manage"))
    return <Empty title="You are not allowed to open this page" text="Please ask your manager." />;
  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/buying/orders"
          className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:underline"
        >
          <ChevronLeft className="h-4 w-4" /> Orders
        </Link>
        <PageHeader title="New order" sub="Write down what you order. You can print it for the supplier." />
      </div>
      {gone > 0 && (
        <Alert kind="warn">
          {many(gone, "product")} that you picked {gone === 1 ? "is" : "are"} not here: there is enough now, or it is
          ordered already.
        </Alert>
      )}
      {error && !lines ? (
        <Empty title="The products did not load" text={errorText(error)} />
      ) : buy && !lines ? (
        <Skeleton rows={6} />
      ) : (
        <OrderForm
          branchId={branchId}
          branchBox={box}
          start={{ supplierId: q.get("supplier") ?? "", lines }}
          onSaved={(id) => router.push(`/buying/orders/${id}`)}
        />
      )}
    </div>
  );
}
