"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronLeft, Download, FileSpreadsheet } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useCanOpen } from "@/components/can-open";
import { DataTable } from "@/components/data-table";
import { Alert, Button, Checkbox, Empty, LinkButton, PageHeader, Spinner, Stat, useToast } from "@/components/ui";
import type { checkImport, saveImport } from "@/modules/products/import";
import { errorText, readFile, sendFile } from "@/lib/client";
import { many } from "@/lib/plural";
import { unitCount } from "@/lib/units";

type Check = Awaited<ReturnType<typeof checkImport>>;
type Saved = Awaited<ReturnType<typeof saveImport>>;

export default function ImportPage() {
  const { can, cash } = useApp();
  const canOpen = useCanOpen();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [busy, setBusy] = useState<"check" | "save" | null>(null);
  const [change, setChange] = useState(true);
  const [skipBad, setSkipBad] = useState(false);
  if (!can("products.manage") || !canOpen("/products"))
    return <Empty title="You are not allowed to open this page" text="Please ask your manager." />;

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setCheck(null);
    setSaved(null);
    setSkipBad(false);
    setBusy("check");
    try {
      const read = await readFile(f);
      setFile(read);
      setCheck((await sendFile<{ check: Check }>("/products/import", read)).check);
    } catch (e) {
      toast.error(errorText(e));
      setFile(null);
    } finally {
      setBusy(null);
    }
  };
  const save = async () => {
    setBusy("save");
    try {
      const q = `?save=1${change ? "&change=1" : ""}${skipBad ? "&skipBad=1" : ""}`;
      setSaved((await sendFile<{ saved: Saved }>(`/products/import${q}`, file!)).saved);
      setCheck(null);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const willSave = check ? check.fresh + (change ? check.change : 0) : 0;
  return (
    <div className="space-y-4">
      <div>
        <Link href="/products" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:underline">
          <ChevronLeft className="h-4 w-4" /> Products
        </Link>
        <PageHeader title="Products with Excel" sub="Add many products at once, or change many prices at once." />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card space-y-3 p-4">
          <h2 className="font-semibold">1. Get the Excel file</h2>
          <p className="text-sm text-slate-500">
            New products: take the empty form. It has a page with help and a page with examples. Change prices: take the
            file with your products, change the prices and bring it back.
          </p>
          <div className="flex flex-wrap gap-2">
            <LinkButton
              file
              href="/api/v1/products/template"
              variant="secondary"
              icon={<Download className="h-4 w-4" />}
            >
              Empty form
            </LinkButton>
            <LinkButton file href="/api/v1/products/export" variant="secondary" icon={<Download className="h-4 w-4" />}>
              My products
            </LinkButton>
          </div>
        </section>
        <section className="card space-y-3 p-4">
          <h2 className="font-semibold">2. Bring the file back</h2>
          <p className="text-sm text-slate-500">
            First you see all mistakes. Nothing is saved before you press Save. One file can have 20,000 products.
          </p>
          <input
            ref={input}
            type="file"
            accept=".xlsx"
            className="hidden"
            aria-label="Excel file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              void pick(f);
            }}
          />
          <Button
            icon={<FileSpreadsheet className="h-4 w-4" />}
            disabled={!!busy}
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
      {saved && (
        <div className="card flex flex-wrap items-center gap-3 p-4">
          <CheckCircle2 className="h-6 w-6 text-green-600" />
          <span className="flex-1 font-medium">
            Saved: {many(saved.fresh, "new product")}, {saved.change} changed.
          </span>
          <LinkButton href="/products">See the products</LinkButton>
        </div>
      )}
      {check && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="New products" value={check.fresh} />
            <Stat label="Will change" value={check.change} />
            <Stat label="Stay the same" value={check.unchanged} />
            <Stat label="Lines with a mistake" value={check.badRows} tone={check.badRows ? "red" : undefined} />
          </div>
          {check.total === 0 && <Alert kind="warn">There are no products in this file.</Alert>}
          {check.unknown.length > 0 && (
            <Alert kind="warn">
              {check.unknown.length === 1 ? "This column is" : "These columns are"} not used, because the system does
              not know the name: {check.unknown.map((x) => `"${x}"`).join(", ")}. Please use the same names as in the
              empty form, like &quot;Price of unit 1&quot;.
            </Alert>
          )}
          {check.problems.length > 0 && (
            <section>
              <h2 className="mb-2 font-semibold">Mistakes in the file</h2>
              <p className="mb-2 text-sm text-slate-500">Change these in Excel, save the file and pick it again.</p>
              <DataTable
                id="import-mistakes"
                rows={check.problems.map((p, i) => ({ id: String(i), ...p }))}
                columns={[
                  { key: "row", label: "Line", mobile: "title", sort: (p) => p.row, render: (p) => `Line ${p.row}` },
                  { key: "column", label: "Column", sort: (p) => p.column, render: (p) => p.column || "–" },
                  { key: "text", label: "What is wrong", wide: true, render: (p) => p.text },
                ]}
              />
              {check.problems.length >= 500 && (
                <p className="mt-2 text-sm text-slate-500">Only the first 500 mistakes are shown.</p>
              )}
            </section>
          )}
          {check.sample.length > 0 && (
            <section className="card p-4">
              <h2 className="mb-2 font-semibold">The first new products</h2>
              <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {check.sample.map((p) => (
                  <li key={p.row} className="py-2">
                    <span className="font-medium">
                      {p.name} {p.strength}
                    </span>
                    <span className="block text-slate-500">
                      {p.units
                        .map((u, i) => {
                          const next = p.units[i + 1];
                          const inside = next ? ` = ${unitCount(u.size / next.size, next.name)}` : "";
                          return `1 ${u.name}${inside}: ${u.price ? cash(u.price) : "no price yet"}`;
                        })
                        .join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {(check.fresh > 0 || check.change > 0) && (
            <section className="card space-y-3 p-4">
              <h2 className="font-semibold">3. Save</h2>
              {check.change > 0 && (
                <Checkbox
                  checked={change}
                  onChange={setChange}
                  label={`Also change ${many(check.change, "product")} that ${check.change === 1 ? "is" : "are"} in the list already. Empty cells change nothing.`}
                />
              )}
              {check.badRows > 0 && (
                <Checkbox
                  checked={skipBad}
                  onChange={setSkipBad}
                  label={`Save the good lines now, without the ${many(check.badRows, "line")} with a mistake.`}
                />
              )}
              <Button loading={busy === "save"} disabled={!willSave || (check.badRows > 0 && !skipBad)} onClick={save}>
                Save {many(willSave, "product")}
              </Button>
            </section>
          )}
        </>
      )}
    </div>
  );
}
