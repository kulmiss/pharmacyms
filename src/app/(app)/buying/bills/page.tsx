"use client";
import { PageHeader } from "@/components/ui";
import { BillsTable } from "@/modules/buying/ui/bills-table";

export default function BillsPage() {
  return (
    <div className="space-y-3">
      <PageHeader title="Bills to pay" sub="Bills of all suppliers. The one to pay first is on top." />
      <BillsTable />
    </div>
  );
}
