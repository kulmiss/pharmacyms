"use client";
import { useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { FileUp } from "lucide-react";
import { Alert, Button, Modal, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { errorText, readFile, sendFile } from "@/lib/client";
import { MAX_SALES_FILE } from "@/lib/file-limits";
import type { POST as ImportPost } from "@/app/api/v1/sell/import/route";

type Part = ApiData<typeof ImportPost>;

/** Sales from a computer that has no internet, or that broke: the cashier saved them in a file. */
export function AddSalesFile() {
  const box = useRef<HTMLInputElement>(null);
  const { mutate } = useSWRConfig();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Part | null>(null);
  const go = async (picked: File | undefined) => {
    if (!picked) return;
    setBusy(true);
    try {
      const file = await readFile(picked, MAX_SALES_FILE);
      let all = null as Part | null;
      // A big file goes in parts. Each part starts where the last one stopped.
      for (let from: number | null = 0; from !== null;) {
        const p: Part = await sendFile<Part>(`/sell/import?from=${from}`, file, MAX_SALES_FILE);
        all = {
          ...p,
          added: p.added + (all?.added ?? 0),
          known: p.known + (all?.known ?? 0),
          errors: [...(all?.errors ?? []), ...p.errors],
        };
        from = p.next;
      }
      setDone(all);
    } catch (e) {
      toast.error(`${errorText(e)} You can add the same file again: nothing is saved two times.`);
    } finally {
      setBusy(false);
      if (box.current) box.current.value = "";
      void mutate(() => true);
    }
  };
  return (
    <>
      <input
        ref={box}
        type="file"
        accept=".pharmacyms"
        className="hidden"
        data-testid="sales-file"
        onChange={(e) => void go(e.target.files?.[0])}
      />
      <Button
        variant="secondary"
        loading={busy}
        icon={<FileUp className="h-4 w-4" />}
        onClick={() => box.current?.click()}
      >
        Add a sales file
      </Button>
      {done && (
        <Modal open onClose={() => setDone(null)} title={`Sales of computer ${done.letter}`} cancel="Close">
          <div className="space-y-3 text-sm">
            <p>
              <b>
                {done.added} {done.added === 1 ? "sale is" : "sales are"} added.
              </b>{" "}
              {done.known > 0 && `${done.known} ${done.known === 1 ? "was" : "were"} here already.`}
            </p>
            {done.errors.length > 0 && (
              <Alert kind="danger">
                <b>These did not work:</b>
                <ul className="mt-1 list-disc pl-5">
                  {done.errors.slice(0, 20).map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </Alert>
            )}
            <p className="text-slate-500">
              The sales also stay on the old computer. When it has internet again, nothing is saved two times.
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}
