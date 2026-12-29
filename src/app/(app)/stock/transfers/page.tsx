"use client";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Plus } from "lucide-react";
import { useApp } from "@/components/app-context";
import { BranchFilter, useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Badge, Empty, LinkButton, PageHeader, Tabs } from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { many } from "@/lib/plural";
import { useServerTable } from "@/lib/use-server-table";
import { TRANSFER_STATUS } from "@/modules/stock/rules";
import type { GET as TransfersGet } from "@/app/api/v1/transfers/route";

export default function TransfersPage() {
  const { when } = useApp();
  const { nameOf } = useBranches();
  const router = useRouter();
  const [branchId, setBranch] = useAddress("branch", "");
  const [status, setStatus] = useAddress("status", "", ["", "SENT", "RECEIVED", "CANCELLED"]);
  const t = useServerTable<ApiData<typeof TransfersGet>>("transfers", "/transfers", { branchId, status });
  return (
    <div className="space-y-3">
      <PageHeader
        title="Between branches"
        sub="Products that go from one branch to another."
        actions={
          <LinkButton href="/stock/transfers/new" icon={<Plus className="h-4 w-4" />}>
            Send products
          </LinkButton>
        }
      />
      <div className="max-w-xs">
        <BranchFilter value={branchId} onChange={setBranch} />
      </div>
      <DataTable
        id="transfers"
        rows={t.data?.transfers}
        state={t.state}
        server={{ ...t.server, onSort: undefined }}
        onRowClick={(x) => router.push(`/stock/transfers/${x.id}`)}
        top={
          <Tabs
            value={status}
            onChange={setStatus}
            tabs={[
              { key: "", label: "All" },
              { key: "SENT", label: "On the way" },
              { key: "RECEIVED", label: "Received" },
              { key: "CANCELLED", label: "Stopped" },
            ]}
          />
        }
        empty={
          <Empty
            icon={<ArrowLeftRight />}
            title="Nothing here"
            text="Send products to another branch with the button above."
          />
        }
        columns={[
          {
            key: "n",
            label: "Number",
            mobile: "title",
            canHide: false,
            render: (x) => <b className="font-medium">Transfer {x.number}</b>,
          },
          {
            key: "status",
            label: "Status",
            mobile: "sub",
            render: (x) => <Badge color={TRANSFER_STATUS[x.status]?.color}>{TRANSFER_STATUS[x.status]?.label}</Badge>,
          },
          { key: "from", label: "From", render: (x) => nameOf(x.fromBranchId) },
          { key: "to", label: "To", render: (x) => nameOf(x.toBranchId) },
          { key: "lines", label: "Products", render: (x) => many(x.lines, "line") },
          { key: "at", label: "Sent", render: (x) => when(x.createdAt) },
          { key: "who", label: "Who", render: (x) => x.userName },
        ]}
      />
    </div>
  );
}
