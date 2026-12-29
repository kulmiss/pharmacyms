"use client";
import { Plus } from "lucide-react";
import { useApp } from "@/components/app-context";
import { LinkButton, PageHeader } from "@/components/ui";
import { OrdersTable } from "@/modules/buying/ui/orders-table";

export default function OrdersPage() {
  const { can } = useApp();
  return (
    <div className="space-y-3">
      <PageHeader
        title="Orders"
        sub="What you ordered from suppliers, and what is here already."
        actions={
          can("buying.manage") && (
            <LinkButton href="/buying/orders/new" icon={<Plus className="h-4 w-4" />}>
              New order
            </LinkButton>
          )
        }
      />
      <OrdersTable />
    </div>
  );
}
