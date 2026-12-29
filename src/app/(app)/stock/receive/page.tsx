"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { useApp } from "@/components/app-context";
import { useWorkBranch } from "@/components/branch-pick";
import { Checkbox, LinkButton, PageHeader } from "@/components/ui";
import { ReceiveForm } from "@/modules/stock/ui/receive-form";

export default function ReceivePage() {
  const { branchId, box } = useWorkBranch();
  const { can } = useApp();
  const router = useRouter();
  const [first, setFirst] = useState(false);
  return (
    <div className="space-y-4">
      <PageHeader
        title="Receive products"
        sub="New products go in the stock with batch number and expiry date."
        actions={
          <>
            {can("costs.view") && (
              <LinkButton href="/stock/first" variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />}>
                First stock with Excel
              </LinkButton>
            )}
            <LinkButton href="/stock/deliveries" variant="secondary">
              All deliveries
            </LinkButton>
          </>
        }
      />
      <ReceiveForm
        branchId={branchId}
        extra={{ kind: first ? "START" : "BUY" }}
        onSaved={(d) => router.push(`/stock/deliveries/${d.id}`)}
        head={
          <div className="grid items-end gap-3 sm:grid-cols-2">
            {box}
            <Checkbox
              checked={first}
              onChange={setFirst}
              label="This is our first stock (it was in the shop already)"
            />
          </div>
        }
      />
    </div>
  );
}
