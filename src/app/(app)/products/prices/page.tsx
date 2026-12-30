"use client";
import { DateBox } from "@/components/date-box";
import { Field, PageHeader } from "@/components/ui";
import { useAddress } from "@/lib/address";
import { datesProblem } from "@/lib/dates";
import { PriceHistory } from "@/modules/products/ui/price-history";

export default function PricesPage() {
  const [from, setFrom] = useAddress("from", "");
  const [to, setTo] = useAddress("to", "");
  return (
    <div className="space-y-4">
      <PageHeader title="Price changes" sub="Who changed a price, when, the old price and the new price." />
      <div className="flex flex-wrap gap-3">
        <Field label="From">
          <DateBox value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To" error={datesProblem(from, to)}>
          <DateBox value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      <PriceHistory filters={{ from, to }} />
    </div>
  );
}
