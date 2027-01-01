"use client";
import { useState } from "react";
import useSWR from "swr";
import { Building2, Pencil, Plus, Power } from "lucide-react";
import { api, errorText, fetcher, onlyChanged } from "@/lib/client";
import { useFormKey } from "@/lib/use-form-key";
import { useApp } from "@/components/app-context";
import { DataTable } from "@/components/data-table";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Textarea, useToast } from "@/components/ui";
import { many } from "@/lib/plural";
import type { ApiData } from "@/lib/api-types";
import type { GET as BranchesGet } from "@/app/api/v1/branches/route";

type Branch = ApiData<typeof BranchesGet>["branches"][number];

export default function BranchesPage() {
  const { can } = useApp();
  const { data, mutate } = useSWR<ApiData<typeof BranchesGet>>("/branches", fetcher);
  const [edit, setEdit] = useState<Branch | "new" | null>(null);
  const [off, setOff] = useState<Branch | null>(null);
  const done = () => {
    setEdit(null);
    setOff(null);
    void mutate();
  };
  const manage = can("branches.manage");
  return (
    <div>
      <PageHeader
        title="Branches"
        sub="Each branch has its own stock, workers, sales and money."
        actions={
          manage && (
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit("new")}>
              Add branch
            </Button>
          )
        }
      />
      <DataTable
        id="branches"
        rows={data?.branches}
        search={{ placeholder: "Search by name, address or phone" }}
        empty={<Empty title="No branches yet" icon={<Building2 />} text="Add your first branch." />}
        onRowClick={manage ? (b) => setEdit(b) : undefined}
        columns={[
          {
            key: "name",
            label: "Name",
            mobile: "title",
            canHide: false,
            sort: (b) => b.name,
            render: (b) => <span className="font-medium">{b.name}</span>,
          },
          { key: "address", label: "Address", wide: true, sort: (b) => b.address, render: (b) => b.address || "–" },
          { key: "phone", label: "Phone", render: (b) => b.phone || "–" },
          {
            key: "hours",
            label: "Opening hours",
            wide: true,
            render: (b) => <span className="whitespace-pre-line">{b.hours || "–"}</span>,
          },
          {
            key: "workers",
            label: "Workers",
            sort: (b) => b._count.users,
            render: (b) => many(b._count.users, "worker"),
          },
          {
            key: "st",
            label: "Status",
            mobile: "sub",
            sort: (b) => (b.active ? 0 : 1),
            render: (b) =>
              b.active ? (
                <Badge color="green" dot>
                  Open
                </Badge>
              ) : (
                <span title={b.offReason ?? ""}>
                  <Badge dot>Turned off</Badge>
                </span>
              ),
          },
          {
            key: "act",
            label: "",
            mobile: true,
            hidden: false,
            render: (b) =>
              manage && (
                <span className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                  <Button size="sm" variant="ghost" aria-label={`Change ${b.name}`} onClick={() => setEdit(b)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={b.active ? `Turn off ${b.name}` : `Turn on ${b.name}`}
                    onClick={() => setOff(b)}
                  >
                    <Power className="h-4 w-4" />
                  </Button>
                </span>
              ),
          },
        ]}
      />
      {edit && <BranchForm branch={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={done} />}
      {off && <TurnOff branch={off} onClose={() => setOff(null)} onSaved={done} />}
    </div>
  );
}

type FormProps = { branch: Branch | null; onClose: () => void; onSaved: () => void };
function BranchForm({ branch, onClose, onSaved }: FormProps) {
  const toast = useToast();
  const once = useFormKey();
  const [f, setF] = useState({
    name: branch?.name ?? "",
    address: branch?.address ?? "",
    phone: branch?.phone ?? "",
    hours: branch?.hours ?? "",
    place: branch?.lat != null && branch.lng != null ? `${branch.lat}, ${branch.lng}` : "",
  });
  const [start] = useState(f);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const at = toPlace(f.place);
    if (at === "wrong") return toast.error("Map place: please paste 2 numbers, like 1.2921, 36.8219.");
    setBusy(true);
    try {
      const toBody = (x: typeof f) => {
        const { place, ...rest } = x;
        const p = toPlace(place);
        return { ...rest, ...(p === "wrong" ? {} : p) };
      };
      if (branch) await api(`/branches/${branch.id}`, { method: "PATCH", body: onlyChanged(toBody(f), toBody(start)) });
      else await api("/branches", { body: toBody(f), once });
      toast.ok("Branch saved.");
      onSaved();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      open
      onClose={onClose}
      title={branch ? "Change branch" : "Add branch"}
      cancel
      footer={
        <Button loading={busy} onClick={save}>
          Save
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label="Name">
          <Input data-field="name" value={f.name} onChange={set("name")} autoFocus placeholder="Main street" />
        </Field>
        <Field label="Address" hint="It is on the receipt and on the website.">
          <Input data-field="address" value={f.address} onChange={set("address")} />
        </Field>
        <Field label="Phone" hint="It is on the receipt and on the website.">
          <Input data-field="phone" type="tel" value={f.phone} onChange={set("phone")} />
        </Field>
        <Field label="Opening hours" hint="For the website. One line for each group of days.">
          <Textarea
            data-field="hours"
            rows={3}
            value={f.hours}
            onChange={set("hours")}
            placeholder={"Monday to Saturday: 8:00 - 21:00\nSunday: 9:00 - 13:00"}
          />
        </Field>
        <Field
          label="Map place (you can leave it empty)"
          hint="In Google Maps, press long on your shop. Copy the 2 numbers and paste them here."
        >
          <Input data-field="lat" value={f.place} onChange={set("place")} placeholder="1.2921, 36.8219" />
        </Field>
      </div>
    </Modal>
  );
}

/** "1.2921, 36.8219" -> the 2 numbers. Empty = no place. */
function toPlace(text: string): { lat: number | null; lng: number | null } | "wrong" {
  if (!text.trim()) return { lat: null, lng: null };
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  const [lat, lng] = [Number(m?.[1]), Number(m?.[2])];
  return m && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : "wrong";
}

function TurnOff({ branch, onClose, onSaved }: { branch: Branch; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await api(`/branches/${branch.id}`, {
        method: "PATCH",
        body: { active: !branch.active, offReason: why || null },
      });
      toast.ok(branch.active ? "Branch turned off." : "Branch turned on.");
      onSaved();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={branch.active ? `Turn off ${branch.name}?` : `Turn on ${branch.name}?`}
      cancel
      footer={
        <Button loading={busy} variant={branch.active ? "danger" : "primary"} onClick={go}>
          {branch.active ? "Yes, turn off" : "Yes, turn on"}
        </Button>
      }
    >
      {branch.active ? (
        <div className="space-y-3">
          <p className="text-sm">
            Nobody can sell in this branch, and it is not on the website. All its stock, sales and history stay saved.
          </p>
          <Field label="Why? (you can leave it empty)">
            <Textarea data-field="offReason" value={why} onChange={(e) => setWhy(e.target.value)} />
          </Field>
        </div>
      ) : (
        <p className="text-sm">Workers can sell in this branch again.</p>
      )}
    </Modal>
  );
}
