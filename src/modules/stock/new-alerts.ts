// Alerts for the stock and the bills: low products, products that expire soon, and bills that are too late.
// Each product, batch and bill is told one time. The list of what was told is kept in the table Setting.
import { addAlert } from "@/lib/alerts";
import { dayKey, moveDay } from "@/lib/dates";
import { db } from "@/lib/db";
import { isOn } from "@/lib/features";
import { formatMoney } from "@/lib/money";
import { many } from "@/lib/plural";
import { getSettings, moneyOf } from "@/lib/settings";
import { fullName } from "@/modules/products/rules";
import { lowStock } from "@/modules/reports/service";

const TOLD = "_stockTold";
/** One thing to tell. key = never tell the same two times. When it is good again (new stock) and bad again, it is told again. */
type Thing = { key: string; name: string; branchId: string };

export function whatIsNew(things: Thing[], told: string[]) {
  const before = new Set(told);
  const news = new Map<string, Thing[]>();
  for (const t of things) if (!before.has(t.key)) news.set(t.branchId, [...(news.get(t.branchId) ?? []), t]);
  return news;
}
/** "Amoxicillin 500 mg, Zinc 20 mg and 3 more" */
export const someNames = (names: string[], max = 5) =>
  names.length <= max ? names.join(", ") : `${names.slice(0, max).join(", ")} and ${names.length - max} more`;

export async function stockAlerts(now = new Date()) {
  const s = await getSettings();
  const today = dayKey(now, s.pharmacy.timeZone);
  const date = (day: string) => new Date(`${day}T00:00:00Z`);
  const steps = [...s.expiryDays].sort((a, b) => a - b);
  const [low, batches, bills] = await Promise.all([
    lowStock(null),
    db.batch.findMany({
      where: { qty: { gt: 0 }, expiry: { lte: date(moveDay(today, steps.at(-1) ?? 0)) } },
      select: { id: true, branchId: true, expiry: true, product: { select: { name: true, strength: true } } },
      orderBy: { expiry: "asc" },
    }),
    (await isOn("buying"))
      ? db.delivery.findMany({
          where: {
            kind: { in: ["BUY", "OLD"] },
            supplierId: { not: null },
            dueDate: { lt: date(today) },
            total: { gt: db.delivery.fields.paid },
          },
          include: { supplier: { select: { name: true } } },
          orderBy: { dueDate: "asc" },
        })
      : [],
  ]);
  /** 0 = expired, else the smallest step (30, 60, 90 days) that it is in. */
  const step = (expiry: Date) => {
    const left = Math.round((expiry.getTime() - date(today).getTime()) / 864e5);
    return left < 0 ? 0 : steps.find((d) => left <= d)!;
  };
  const kinds: {
    kind: string;
    things: Thing[];
    tell: (branchId: string, t: Thing[]) => Parameters<typeof addAlert>[0];
  }[] = [
    {
      kind: "low",
      things: low.map((r) => ({
        key: `${r.branchId}|${r.id}|${r.qty <= 0 ? "gone" : "low"}`,
        name: r.qty <= 0 ? `${r.name} (gone)` : r.name,
        branchId: r.branchId,
      })),
      tell: (branchId, t) => ({
        type: "low_stock",
        level: "warn",
        title: `Low stock: ${many(t.length, "product")}`,
        body: `${someNames(t.map((x) => x.name))}.`,
        link: "/stock?show=low",
        permission: "stock.receive",
        branchId,
      }),
    },
    ...[0, ...steps].map((days) => ({
      kind: `expiry${days}`,
      things: batches
        .filter((b) => step(b.expiry!) === days)
        .map((b) => ({ key: b.id, name: fullName(b.product), branchId: b.branchId })),
      tell: (branchId: string, t: Thing[]) => ({
        type: days ? "expires_soon" : "expired",
        level: days ? ("warn" as const) : ("danger" as const),
        title: days
          ? `Expires in ${days} days or less: ${many(t.length, "batch", "batches")}`
          : `Expired: ${many(t.length, "batch", "batches")} in stock`,
        body: `${someNames([...new Set(t.map((x) => x.name))])}.${days ? "" : " Please take them out of the stock."}`,
        link: `/stock/expiry?show=${days || "expired"}`,
        permission: "stock.remove",
        branchId,
      }),
    })),
    {
      kind: "bills",
      things: bills.map((b) => ({
        key: b.id,
        name: `${b.supplier!.name} (${formatMoney(Number(b.total) - Number(b.paid), moneyOf(s))})`,
        branchId: b.branchId,
      })),
      tell: (branchId, t) => ({
        type: "bill_late",
        level: "danger",
        title: `Too late to pay: ${many(t.length, "bill")}`,
        body: `${someNames(t.map((x) => x.name))}.`,
        link: "/buying/bills?bills=late",
        permission: "buying.pay",
        branchId,
      }),
    },
  ];
  const row = await db.setting.findUnique({ where: { key: TOLD } });
  const told = (row?.value ?? {}) as Record<string, string[]>;
  let n = 0;
  for (const k of kinds)
    for (const [branchId, things] of whatIsNew(k.things, told[k.kind] ?? []))
      if (await addAlert(k.tell(branchId, things))) n++;
  const value = Object.fromEntries(kinds.map((k) => [k.kind, k.things.map((t) => t.key)]));
  if (JSON.stringify(value) !== JSON.stringify(told))
    await db.setting.upsert({ where: { key: TOLD }, create: { key: TOLD, value }, update: { value } });
  return n ? many(n, "new alert") : "nothing new";
}
