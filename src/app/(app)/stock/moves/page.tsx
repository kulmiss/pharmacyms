"use client";
import { BranchFilter } from "@/components/branch-pick";
import { DateBox } from "@/components/date-box";
import { Field, PageHeader, Select } from "@/components/ui";
import { useAddress } from "@/lib/address";
import { datesProblem } from "@/lib/dates";
import { MOVE_KINDS } from "@/modules/stock/rules";
import { MovesTable } from "@/modules/stock/ui/moves-table";

export default function MovesPage() {
  const [branchId, setBranch] = useAddress("branch", "");
  const [kind, setKind] = useAddress("kind", "");
  const [from, setFrom] = useAddress("from", "");
  const [to, setTo] = useAddress("to", "");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Stock history"
        sub="Every change of the stock: who, when, why and how much. Nobody can delete it."
      />
      <div className="grid max-w-4xl grid-cols-2 gap-3 md:grid-cols-4">
        <BranchFilter value={branchId} onChange={setBranch} />
        <Field label="What">
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">Everything</option>
            {Object.entries(MOVE_KINDS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="From">
          <DateBox value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To" error={datesProblem(from, to)}>
          <DateBox value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      <MovesTable filters={{ branchId, kind, from, to }} />
    </div>
  );
}
