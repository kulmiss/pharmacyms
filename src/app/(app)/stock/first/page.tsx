"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, Download, FileSpreadsheet } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useWorkBranch } from "@/components/branch-pick";
import { DataTable } from "@/components/data-table";
import { Button, Empty, LinkButton, PageHeader, Spinner, Stat, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { errorText, readFile, sendFile } from "@/lib/client";
import type { POST as FirstPost } from "@/app/api/v1/stock/first/route";

type Answer = ApiData<typeof FirstPost>;

export default function FirstStockPage() {
  const { can, cash } = useApp();
  const { branchId, box } = useWorkBranch();
  const toast = useToast();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<Answer["check"]>(null);
  const [busy, setBusy] = useState<"check" | "save" | null>(null);
  if (!can("costs.view") || !can("stock.receive"))
    return <Empty title="You are not allowed to open this page" text="Please ask your manager." />;
  const send = async (picked: File, save: boolean) => {
    setBusy(save ? "save" : "check");
    try {
      const f = save ? picked : await readFile(picked);
      setFile(f);
      const r = await sendFile<Answer>(`/stock/first?branchId=${branchId}${save ? "&save=1" : ""}`, f);
      setCheck(r.check);
      if (!r.saved) return;
      toast.ok("Saved. The products are in stock.");
      router.push(`/stock/deliveries/${r.saved.id}`);
    } catch (e) {
      toast.error(errorText(e));
      if (!save) setFile(null);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-4">
      <div>
        <Link
          href="/stock/receive"
          className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:underline"
        >
          <ChevronLeft className="h-4 w-4" /> Receive products
        </Link>
        <PageHeader
          title="First stock with Excel"
          sub="For a new pharmacy: put everything that is in the shop in the system."
        />
      </div>
      {box && <div className="max-w-xs">{box}</div>}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card space-y-3 p-4">
          <h2 className="font-semibold">1. Get the file</h2>
          <p className="text-sm text-slate-500">
            All your products are in the file. Count the shop and type the numbers, the batch number, the expiry date
            and the buying price.
          </p>
          <LinkButton file href="/api/v1/stock/first" variant="secondary" icon={<Download className="h-4 w-4" />}>
            Get the Excel file
          </LinkButton>
        </section>
        <section className="card space-y-3 p-4">
          <h2 className="font-semibold">2. Bring the file back</h2>
          <p className="text-sm text-slate-500">First you see all mistakes. Nothing is saved before you press Save.</p>
          <input
            ref={input}
            type="file"
            accept=".xlsx"
            className="hidden"
            aria-label="Excel file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setFile(f);
              setCheck(null);
              void send(f, false);
            }}
          />
          <Button
            icon={<FileSpreadsheet className="h-4 w-4" />}
            disabled={!!busy || !branchId}
            onClick={() => input.current?.click()}
          >
            {file ? "Pick another file" : "Pick the Excel file"}
          </Button>
          {file && <p className="break-all text-sm text-slate-500">{file.name}</p>}
        </section>
      </div>
      {busy === "check" && (
        <div className="card flex items-center gap-3 p-4 text-sm">
          <Spinner /> Reading the file. A big file takes some seconds.
        </div>
      )}
      {check && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Products" value={check.products} />
            <Stat label="Lines" value={check.lines} />
            <Stat label="Buying value" value={cash(check.value)} />
            <Stat label="Mistakes" value={check.problems.length} tone={check.problems.length ? "red" : undefined} />
          </div>
          {check.problems.length > 0 ? (
            <DataTable
              id="first-mistakes"
              rows={check.problems.map((p, i) => ({ id: String(i), ...p }))}
              columns={[
                { key: "row", label: "Line", mobile: "title", sort: (p) => p.row, render: (p) => `Line ${p.row}` },
                { key: "column", label: "Column", render: (p) => p.column },
                { key: "text", label: "What is wrong", wide: true, render: (p) => p.text },
              ]}
            />
          ) : (
            <Button size="lg" loading={busy === "save"} disabled={!check.lines} onClick={() => send(file!, true)}>
              Save this stock
            </Button>
          )}
        </>
      )}
    </div>
  );
}
