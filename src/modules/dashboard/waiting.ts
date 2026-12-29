// What waits for this person now: on Home, and on top of the morning email. The most important is first.
import { can, type CurrentUser } from "@/lib/auth";
import { dayKey, moveDay } from "@/lib/dates";
import { db } from "@/lib/db";
import { getFeatures } from "@/lib/features";
import { getSettings } from "@/lib/settings";
import { listBranch } from "@/modules/stock/branch";
import { stockList } from "@/modules/stock/lists";

export type Waits = {
  key: string;
  count: number;
  /** "3 products are expired" without the number. */
  label: string;
  link: string;
  level: "danger" | "warn";
};

export async function waitingNow(user: CurrentUser, asked: string | null = null): Promise<Waits[]> {
  const [on, { expiryDays }] = await Promise.all([getFeatures(), getSettings()]);
  const id = listBranch(user, asked);
  const inBranch = id ? { branchId: id } : {};
  const today = new Date(`${dayKey(new Date(), user.timeZone)}T00:00:00Z`);
  const soon = Math.min(...expiryDays, 365);
  const soonDay = new Date(`${moveDay(today.toISOString().slice(0, 10), soon)}T00:00:00Z`);
  const batches = (expiry: { lt?: Date; gte?: Date; lte?: Date }) =>
    db.batch.count({ where: { ...inBranch, qty: { gt: 0 }, expiry } });
  // A cashier sees the stock, but cannot do anything about it.
  const keeper = ["stock.receive", "stock.remove", "buying.view", "reports.view"].some((p) => can(user, p));
  const word = (one: string, more: string) => (n: number) => (n === 1 ? one : more);
  const lowCount = async () => (await stockList({ branchId: id, show: "low", dir: "asc", skip: 0, take: 1 })).total;
  const list: (Omit<Waits, "count" | "label"> & {
    see: boolean;
    count: () => Promise<number> | number;
    label: (n: number) => string;
  })[] = [
    {
      key: "problem",
      see: can(user, "approvals.give"),
      count: () => db.sale.count({ where: { ...inBranch, problem: { not: "" }, problemSeen: null } }),
      label: word("sale has a problem", "sales have a problem"),
      link: "/sales?only=problem",
      level: "danger",
    },
    {
      key: "expired",
      see: can(user, "stock.view") && keeper,
      count: () => batches({ lt: today }),
      label: word("batch in stock is expired", "batches in stock are expired"),
      link: "/stock/expiry?show=expired",
      level: "danger",
    },
    {
      key: "bills",
      see: can(user, "buying.pay") && on.buying,
      count: () =>
        db.delivery.count({
          where: {
            ...inBranch,
            kind: { in: ["BUY", "OLD"] },
            supplierId: { not: null },
            dueDate: { lt: today },
            total: { gt: db.delivery.fields.paid },
          },
        }),
      label: word("bill of a supplier is too late", "bills of suppliers are too late"),
      link: "/buying/bills?bills=late",
      level: "danger",
    },
    {
      key: "low",
      see: can(user, "stock.view") && keeper,
      count: lowCount,
      label: word("product is low or gone", "products are low or gone"),
      link: "/stock?show=low",
      level: "warn",
    },
    {
      key: "soon",
      see: can(user, "stock.view") && keeper,
      count: () => batches({ gte: today, lte: soonDay }),
      label: word(`batch expires in ${soon} days or less`, `batches expire in ${soon} days or less`),
      link: `/stock/expiry?show=${soon}`,
      level: "warn",
    },
    {
      key: "returns",
      see: can(user, "returns.do") && on.returns,
      count: () => db.saleReturnLine.count({ where: { state: "WAITING", ret: { ...inBranch } } }),
      label: word(
        "returned product waits: sell again or throw away?",
        "returned products wait: sell again or throw away?",
      ),
      link: "/returns?state=WAITING",
      level: "warn",
    },
    {
      key: "counts",
      see: can(user, "stock.approve"),
      count: () => db.stockCount.count({ where: { ...inBranch, status: "WAITING" } }),
      label: word("stock count waits for your yes", "stock counts wait for your yes"),
      link: "/stock/counts",
      level: "warn",
    },
    {
      key: "transfers",
      see: can(user, "stock.transfer") && on.transfers,
      count: () => db.transfer.count({ where: { status: "SENT", ...(id ? { toBranchId: id } : {}) } }),
      label: word("package is on the way to a branch", "packages are on the way to a branch"),
      link: "/stock/transfers",
      level: "warn",
    },
    {
      key: "prices",
      see: can(user, "buying.manage") && on.buying,
      count: () => db.delivery.count({ where: { ...inBranch, kind: "BUY", priced: false } }),
      label: word("delivery has no checked buying prices", "deliveries have no checked buying prices"),
      link: "/stock/deliveries",
      level: "warn",
    },
  ];
  const all = await Promise.all(
    list
      .filter((x) => x.see)
      .map(async ({ key, link, level, count, label }) => {
        const n = await count();
        return { key, link, level, count: n, label: label(n) };
      }),
  );
  return all.filter((x) => x.count > 0);
}
