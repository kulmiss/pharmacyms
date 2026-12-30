"use client";
import { useApp } from "@/components/app-context";
import { BranchFilter } from "@/components/branch-pick";
import { useCanOpen } from "@/components/can-open";
import { DateBox } from "@/components/date-box";
import { Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { useAddress } from "@/lib/address";
import { datesProblem } from "@/lib/dates";
import { AddSalesFile } from "@/modules/sales/ui/add-file";
import { SalesTable } from "@/modules/sales/ui/sales-table";

const ONLY = {
  "": "All sales",
  problem: "Please check",
  discount: "With a discount",
  expired: "With an expired product",
  returned: "With a return",
  cancelled: "Cancelled",
  CASH: "Paid in cash",
  MOBILE: "Paid with mobile money",
  BANK: "Paid with a bank",
};

export default function SalesPage() {
  const { can } = useApp();
  const canOpen = useCanOpen();
  const [branchId, setBranch] = useAddress("branch", "");
  const [from, setFrom] = useAddress("from", "");
  const [to, setTo] = useAddress("to", "");
  const [only, setOnly] = useAddress("only", "", Object.keys(ONLY));
  return (
    <div className="space-y-3">
      <PageHeader
        title="Sales"
        sub={can("sales.view") ? "All sales of the pharmacy." : "Your own sales."}
        actions={
          <>
            {can("approvals.give") && <AddSalesFile />}
            {can("sales.sell") && canOpen("/sell") && <LinkButton href="/sell">Sell</LinkButton>}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:max-w-4xl">
        <Field label="From">
          <DateBox value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To" error={datesProblem(from, to)}>
          <DateBox value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label="Show">
          <Select value={only} onChange={(e) => setOnly(e.target.value)}>
            {Object.entries(ONLY).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <BranchFilter value={branchId} onChange={setBranch} />
      </div>
      <SalesTable id="sales" filters={{ branchId, from, to, only }} />
    </div>
  );
}
