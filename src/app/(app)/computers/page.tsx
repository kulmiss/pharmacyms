"use client";
import { useState } from "react";
import useSWR from "swr";
import { Monitor } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useBranches } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import {
  Alert,
  Badge,
  Button,
  Empty,
  Field,
  Input,
  Modal,
  PageHeader,
  Toggle,
  useToast,
  type Column,
} from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText, fetcher, onlyChanged } from "@/lib/client";
import type { GET as RegistersGet } from "@/app/api/v1/registers/route";

type Row = ApiData<typeof RegistersGet>["computers"][number];

export default function ComputersPage() {
  const { when } = useApp();
  const { nameOf } = useBranches();
  const { data, error, mutate } = useSWR<ApiData<typeof RegistersGet>>("/registers", fetcher);
  const [edit, setEdit] = useState<Row | null>(null);
  if (error && !data) return <Empty title="The computers did not load" text={errorText(error)} />;
  const columns: Column<Row>[] = [
    {
      key: "letter",
      label: "Computer",
      mobile: "title",
      canHide: false,
      text: (r) => `${r.letter} ${r.name}`,
      render: (r) => (
        <span className="font-medium">
          {r.letter}
          {r.name && ` · ${r.name}`} {!r.active && <Badge color="red">Turned off</Badge>}
        </span>
      ),
    },
    { key: "branch", label: "Branch", mobile: "sub", render: (r) => nameOf(r.branchId) },
    { key: "shift", label: "Open shift", render: (r) => r.shift?.userName ?? "–" },
    {
      key: "last",
      label: "Last receipt",
      render: (r) => (r.lastNumber ? `${r.letter}-${String(r.lastNumber).padStart(6, "0")}` : "–"),
    },
    { key: "seen", label: "Last sale sent", render: (r) => (r.lastNumber ? when(r.lastSeenAt) : "–") },
    { key: "by", label: "Added", render: (r) => `${when(r.createdAt, false)}, ${r.createdBy}` },
  ];
  return (
    <div className="space-y-3">
      <PageHeader
        title="Computers"
        sub="Each computer that sells has a letter. The receipt numbers start with it: A-000001."
      />
      <DataTable
        id="computers"
        rows={data?.computers}
        columns={columns}
        search={{ placeholder: "Search by name or letter" }}
        onRowClick={setEdit}
        empty={
          <Empty
            icon={<Monitor />}
            title="No computers yet"
            text="Open the page Sell on a computer. It comes here by itself."
          />
        }
      />
      {edit && (
        <EditWindow
          r={edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            void mutate();
          }}
        />
      )}
    </div>
  );
}

function EditWindow({ r, onClose, onSaved }: { r: Row; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(r.name);
  const [active, setActive] = useState(r.active);
  const [start] = useState({ name, active });
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await api(`/registers/${r.id}`, { method: "PATCH", body: onlyChanged({ name, active }, start) });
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
      title={`Computer ${r.letter}`}
      cancel
      footer={
        <Button loading={busy} onClick={go}>
          Save
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Name">
          <Input data-field="name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Toggle checked={active} onChange={setActive} label="This computer can sell" />
        {!active && r.active && (
          <Alert kind="warn">Turn it off when a computer is lost or sold. Sales that wait on it still arrive.</Alert>
        )}
      </div>
    </Modal>
  );
}
