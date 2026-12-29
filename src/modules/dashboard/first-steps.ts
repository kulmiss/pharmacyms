// A new pharmacy starts empty. Until the first sale, Home shows the owner what to do first.
import { can, type CurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";

export type Step = { key: string; label: string; help: string; link: string; done: boolean };

export function stepsOf(done: { products: boolean; stock: boolean; workers: boolean }): Step[] {
  return [
    {
      key: "products",
      label: "Add your products",
      help: "One by one, or all together with an Excel file.",
      link: "/products",
      done: done.products,
    },
    {
      key: "stock",
      label: "Put in the first stock",
      help: "What is on the shelf now, with the expiry dates.",
      link: "/stock/receive?first=1",
      done: done.stock,
    },
    {
      key: "workers",
      label: "Add your workers",
      help: "Each person gets their own account and a role.",
      link: "/workers",
      done: done.workers,
    },
    {
      key: "settings",
      label: "Check the settings",
      help: "Tax, the receipt, mobile money and banks. Ask a local expert about the rules.",
      link: "/settings",
      done: false, // only a person can say that this is right
    },
    {
      key: "sale",
      label: "Make a test sale",
      help: "Then cancel it. After the first sale, this list goes away.",
      link: "/sell",
      done: false,
    },
  ];
}

/** The list for a person who may change the settings. null = the pharmacy sells already. */
export async function firstSteps(user: CurrentUser): Promise<Step[] | null> {
  if (!can(user, "settings.manage") || (await db.sale.findFirst({ select: { id: true } }))) return null;
  const [product, batch, workers] = await Promise.all([
    db.product.findFirst({ select: { id: true } }),
    db.batch.findFirst({ select: { id: true } }),
    db.user.count(),
  ]);
  return stepsOf({ products: !!product, stock: !!batch, workers: workers > 1 });
}
