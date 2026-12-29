import { z } from "zod";
import { route, body } from "@/lib/api";
import { canSeeBranch } from "@/lib/auth";
import { db } from "@/lib/db";
import { fullName } from "@/modules/products/rules";
import { dayOf } from "@/modules/stock/rules";
import { cancelTransfer, readTransfer, receiveTransfer, ReceiveInput } from "@/modules/stock/transfers";

export const GET = route({ perm: "stock.transfer", feature: "transfers" }, async ({ user, params }) => {
  const { lines, ...t } = await readTransfer(user, params.id);
  const products = new Map(
    (
      await db.product.findMany({
        where: { id: { in: lines.map((l) => l.productId) } },
        include: { units: { orderBy: { size: "desc" } } },
      })
    ).map((p) => [p.id, p]),
  );
  return {
    transfer: t,
    mayReceive: t.status === "SENT" && canSeeBranch(user, t.toBranchId),
    mayCancel: t.status === "SENT" && canSeeBranch(user, t.fromBranchId),
    lines: lines.map((l) => {
      const p = products.get(l.productId)!;
      return {
        id: l.id,
        productId: l.productId,
        name: fullName(p),
        units: p.units.map((u) => ({ name: u.name, size: u.size })),
        batchNo: l.batchNo,
        expiry: dayOf(l.expiry),
        qty: l.qty,
        receivedQty: l.receivedQty,
      };
    }),
  };
});

const Act = z.discriminatedUnion("do", [
  ReceiveInput.extend({ do: z.literal("receive") }),
  z.object({ do: z.literal("cancel"), note: z.string().trim().max(300).default("") }),
]);

export const POST = route({ perm: "stock.transfer", feature: "transfers" }, async ({ req, user, params }) => {
  const data = await body(req, Act);
  if (data.do === "receive") await receiveTransfer(user, params.id, data);
  else await cancelTransfer(user, params.id, data.note);
});
