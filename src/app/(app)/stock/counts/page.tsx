"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { ClipboardList, Plus } from "lucide-react";
import { useApp } from "@/components/app-context";
import { BranchFilter, useBranches, useWorkBranch } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, useToast, type Column } from "@/components/ui";
import { useAddress } from "@/lib/address";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, fetcher } from "@/lib/client";
import { useFormKey } from "@/lib/use-form-key";
import { useServerTable } from "@/lib/use-server-table";
import { COUNT_STATUS } from "@/modules/stock/rules";
import type { GET as CountsGet, POST as CountsPost } from "@/app/api/v1/stock/counts/route";
import type { GET as GroupsGet } from "@/app/api/v1/products/groups/route";

type Row = ApiData<typeof CountsGet>["counts"][number];
export default function CountsPage() {
  const { when, user } = useApp();
  const { nameOf } = useBranches();
  const router = useRouter();
  const [branchId, setBranch] = useAddress("branch", "");
  const t = useServerTable<ApiData<typeof CountsGet>>("counts", "/stock/counts", { branchId });
  const [adding, setAdding] = useState(false);
  const columns: Column<Row>[] = [
    {
      key: "title",
      label: "Count",
      mobile: "title",
      canHide: false,
      render: (c) => (
        <span className="font-medium">
          {c.number}. {c.title}
        </span>
      ),
    },
    {
      key: "status",
      label: "Status",
      mobile: "sub",
      render: (c) => <Badge color={COUNT_STATUS[c.status]?.color}>{COUNT_STATUS[c.status]?.label ?? c.status}</Badge>,
    },
    { key: "n", label: "Counted", render: (c) => `${c.counted} of ${c.lines}` },
    { key: "at", label: "Started", render: (c) => when(c.createdAt) },
    { key: "who", label: "Who", render: (c) => c.userName },
    { key: "by", label: "Decided by", render: (c) => c.decidedName ?? "–" },
    ...(user.allBranches ? [{ key: "branch", label: "Branch", render: (c: Row) => nameOf(c.branchId) }] : []),
  ];
  return (
    <div className="space-y-3">
      <PageHeader
        title="Stock count"
        sub="Count the products on the shelf. A manager looks at the differences and says yes."
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
            Start a count
          </Button>
        }
      />
      <div className="max-w-xs">
        <BranchFilter value={branchId} onChange={setBranch} />
      </div>
      <DataTable
        id="counts"
        rows={t.data?.counts}
        state={t.state}
        server={{ ...t.server, onSort: undefined }}
        onRowClick={(c) => router.push(`/stock/counts/${c.id}`)}
        empty={
          <Empty
            icon={<ClipboardList />}
            title="No counts yet"
            text="Start with one shelf or one group. It is faster."
          />
        }
        columns={columns}
      />
      {adding && <StartCount onClose={() => setAdding(false)} />}
    </div>
  );
}

function StartCount({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const once = useFormKey();
  const router = useRouter();
  const { branchId, box } = useWorkBranch();
  const { data: ideas } = useSWR<ApiData<typeof GroupsGet>>("/products/groups", fetcher);
  const [f, setF] = useState({ title: "", group: "", shelf: "" });
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api<ApiData<typeof CountsPost>>("/stock/counts", { body: { ...f, branchId }, once });
      router.push(`/stock/counts/${r.count.id}`);
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Start a count"
      cancel
      footer={
        <Button loading={busy} onClick={go}>
          Start
        </Button>
      }
    >
      <div className="space-y-3">
        {box}
        <Field label="Group">
          <Select value={f.group} onChange={(e) => setF({ ...f, group: e.target.value })}>
            <option value="">All groups</option>
            {ideas?.groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </Select>
        </Field>
        <Field label="Shelf place" hint="Like A3. Empty = all shelves.">
          <Input data-field="shelf" value={f.shelf} onChange={(e) => setF({ ...f, shelf: e.target.value })} />
        </Field>
        <Field label="Name of this count (you can leave it empty)">
          <Input data-field="title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
