"use client";
import { useRouter } from "next/navigation";
import { Wallet } from "lucide-react";
import { useApp } from "@/components/app-context";
import { BranchFilter, useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Badge, Empty, Field, PageHeader, Select, type Column } from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { many } from "@/lib/plural";
import { useServerTable } from "@/lib/use-server-table";
import { Difference } from "@/modules/sales/ui/difference";
import type { GET as ShiftsGet } from "@/app/api/v1/shifts/route";

type Row = ApiData<typeof ShiftsGet>["shifts"][number];
const ONLY = { "": "All shifts", open: "Open now", difference: "With a difference" };

export default function ShiftsPage() {
  const { can, cash, when, user } = useApp();
  const { nameOf } = useBranches();
  const router = useRouter();
  const [branchId, setBranch] = useAddress("branch", "");
  const [only, setOnly] = useAddress("only", "", Object.keys(ONLY));
  const t = useServerTable<ApiData<typeof ShiftsGet>>("shifts", "/shifts", { branchId, only });
  const columns: Column<Row>[] = [
    {
      key: "who",
      label: "Cashier",
      mobile: "title",
      canHide: false,
      render: (s) => <span className="font-medium">{s.userName}</span>,
    },
    { key: "open", label: "Opened", mobile: "sub", render: (s) => when(s.openedAt) },
    {
      key: "closed",
      label: "Closed",
      render: (s) => (s.closedAt ? when(s.closedAt) : <Badge color="green">Open now</Badge>),
    },
    { key: "computer", label: "Computer", render: (s) => s.letter },
    { key: "sales", label: "Sales", render: (s) => many(s.sales, "sale") },
    { key: "total", label: "Sold", render: (s) => cash(s.total) },
    {
      key: "diff",
      label: "Cash difference",
      render: (s) => (s.closedAt ? <Difference n={s.difference} /> : "–"),
    },
    ...(user.allBranches ? [{ key: "branch", label: "Branch", render: (s: Row) => nameOf(s.branchId) }] : []),
  ];
  return (
    <div className="space-y-3">
      <PageHeader
        title="Shifts"
        sub={can("shifts.view") ? "Who had the cash box, and if the money was right." : "Your own shifts."}
      />
      <div className="grid grid-cols-2 gap-3 md:max-w-xl">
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
      <DataTable
        id="shifts"
        rows={t.data?.shifts}
        state={t.state}
        server={{ ...t.server, onSort: undefined }}
        search={{ ...t.search, placeholder: "Search by cashier" }}
        onRowClick={(s) => router.push(`/shifts/${s.id}`)}
        empty={<Empty icon={<Wallet />} title="No shifts here" text="A shift starts on the selling page." />}
        columns={columns}
      />
    </div>
  );
}
