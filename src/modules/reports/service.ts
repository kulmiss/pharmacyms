// The numbers of all reports. The page, the PDF, the Excel file, Home and the emails read them from here.
// Two rules: a cancelled sale does not count. A return counts on the day it came back, not on the day of the sale.
import { Prisma } from "@prisma/client";
import { fail } from "@/lib/api";
import { can, type CurrentUser } from "@/lib/auth";
import { dayKey, localDayStart, monthOf, moveDay } from "@/lib/dates";
import { db } from "@/lib/db";
import { isOn } from "@/lib/features";
import { roundTo } from "@/lib/money";
import { getSettings, type Settings } from "@/lib/settings";
import { formatStock, type Unit } from "@/lib/units";
import { debtsOf } from "@/modules/buying/debts";
import { fullName } from "@/modules/products/rules";
import { listBranch } from "@/modules/stock/branch";
import { reportKind, type ReportType } from "./kinds";
import type { Report, ReportColumn, ReportRow } from "./types";

const { sql, empty } = Prisma;
const num = (v: unknown) => Number(v ?? 0);
/**
 * Buying prices have parts of a cent. They are rounded only when they are shown: when each line is rounded first, two
 * reports of the same days have a different profit at the end. This only takes away errors like 0.30000000000000004.
 */
const exact = (n: number) => roundTo(n, 6);

/** What to count. userId = only the sales of this worker. */
export type Scope = { from: string; to: string; branchId: string | null; userId?: string; timeZone: string };

/** From the first moment of the first day to the last moment of the last day, at the pharmacy. */
function during(column: Prisma.Sql, s: Scope) {
  const utc = (day: string) => localDayStart(day, s.timeZone).toISOString().replace("Z", "");
  return sql`${column} >= ${utc(s.from)}::timestamp AND ${column} < ${utc(moveDay(s.to, 1))}::timestamp`;
}
const localDay = (column: Prisma.Sql, timeZone: string) =>
  sql`to_char(${column} AT TIME ZONE 'UTC' AT TIME ZONE ${timeZone}, 'YYYY-MM-DD')`;
const inBranch = (column: Prisma.Sql, s: Pick<Scope, "branchId">) =>
  s.branchId ? sql`AND ${column} = ${s.branchId}` : empty;

/** Sales and returns as one list. A return is a minus. */
const facts = (s: Scope) => sql`
  SELECT s.at, s."branchId", s."userId", s."userName", 1 AS n, s.total AS sold, s.discount, 0::numeric AS returned, s.tax, s.cost
  FROM "Sale" s WHERE s.status = 'DONE' AND ${during(sql`s.at`, s)} ${inBranch(sql`s."branchId"`, s)}
    ${s.userId ? sql`AND s."userId" = ${s.userId}` : empty}
  UNION ALL
  SELECT r.at, r."branchId", s."userId", s."userName", 0, 0, 0, r.total, -r.tax,
    -coalesce((SELECT sum(l.cost) FROM "SaleReturnLine" l WHERE l."returnId" = r.id AND l.state = 'BACK'), 0)
  FROM "SaleReturn" r JOIN "Sale" s ON s.id = r."saleId"
  WHERE ${during(sql`r.at`, s)} ${inBranch(sql`r."branchId"`, s)} ${s.userId ? sql`AND s."userId" = ${s.userId}` : empty}`;

/** The same for each line of a sale, so for each product. */
const lineFacts = (s: Scope) => sql`
  SELECT l."productId", l.name, s.id AS sale, l."baseQty" AS qty, 0 AS back, l.total AS sold, 0::numeric AS returned, l.tax, l.cost,
    l."taxPercent", s."taxName", s.at
  FROM "SaleLine" l JOIN "Sale" s ON s.id = l."saleId"
  WHERE s.status = 'DONE' AND ${during(sql`s.at`, s)} ${inBranch(sql`s."branchId"`, s)}
  UNION ALL
  SELECT b."productId", l.name, NULL, 0, b."baseQty", 0, b.amount, -b.tax, CASE b.state WHEN 'BACK' THEN -b.cost ELSE 0 END,
    l."taxPercent", s."taxName", r.at
  FROM "SaleReturnLine" b JOIN "SaleReturn" r ON r.id = b."returnId" JOIN "SaleLine" l ON l.id = b."lineId"
    JOIN "Sale" s ON s.id = r."saleId"
  WHERE ${during(sql`r.at`, s)} ${inBranch(sql`r."branchId"`, s)}`;

export type Sums = {
  sales: number;
  sold: number;
  discount: number;
  returned: number;
  /** sold - returned */
  net: number;
  tax: number;
  /** net without tax, minus the buying price */
  profit: number;
};
type SumRow = {
  key: string | null;
  n: bigint;
  sold: unknown;
  discount: unknown;
  returned: unknown;
  tax: unknown;
  cost: unknown;
};
const SUMS = sql`sum(n) AS n, sum(sold) AS sold, sum(discount) AS discount, sum(returned) AS returned, sum(tax) AS tax, sum(cost) AS cost`;
export const NOTHING: Sums = { sales: 0, sold: 0, discount: 0, returned: 0, net: 0, tax: 0, profit: 0 };

function toSums(r: SumRow): Sums {
  const [sold, returned, tax] = [num(r.sold), num(r.returned), num(r.tax)];
  const net = exact(sold - returned);
  return {
    sales: num(r.n),
    sold,
    discount: num(r.discount),
    returned,
    net,
    tax,
    profit: exact(sold - returned - tax - num(r.cost)),
  };
}
export function addSums(a: Sums, b: Sums): Sums {
  const out = { ...a };
  for (const k of Object.keys(out) as (keyof Sums)[]) out[k] = exact(a[k] + b[k]);
  return out;
}

/** Everything together. */
export async function salesTotal(s: Scope): Promise<Sums> {
  const [r] = await db.$queryRaw<SumRow[]>`SELECT '' AS key, ${SUMS} FROM (${facts(s)}) f`;
  return toSums(r);
}
/** One for each day, also for days without sales. */
export async function salesByDay(s: Scope): Promise<({ day: string } & Sums)[]> {
  const rows = await db.$queryRaw<SumRow[]>`
    SELECT ${localDay(sql`at`, s.timeZone)} AS key, ${SUMS} FROM (${facts(s)}) f GROUP BY 1`;
  const byDay = new Map(rows.map((r) => [r.key!, toSums(r)]));
  const out: ({ day: string } & Sums)[] = [];
  for (let d = s.from; d <= s.to; d = moveDay(d, 1)) out.push({ day: d, ...(byDay.get(d) ?? NOTHING) });
  return out;
}
export async function salesBy(s: Scope, by: "branch" | "worker"): Promise<({ id: string; name: string } & Sums)[]> {
  const column = by === "branch" ? sql`"branchId"` : sql`"userId"`;
  const [rows, branches] = await Promise.all([
    db.$queryRaw<(SumRow & { name: string })[]>`
      SELECT ${column} AS key, max("userName") AS name, ${SUMS} FROM (${facts(s)}) f GROUP BY 1`,
    db.branch.findMany({ select: { id: true, name: true } }),
  ]);
  const names = new Map(branches.map((b) => [b.id, b.name]));
  return rows
    .map((r) => ({
      id: r.key!,
      name: by === "branch" ? (names.get(r.key!) ?? "") : r.name,
      ...toSums(r),
    }))
    .sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));
}

export async function salesByProduct(s: Scope) {
  const rows = await db.$queryRaw<
    {
      id: string;
      name: string;
      sales: bigint;
      qty: bigint;
      back: bigint;
      sold: unknown;
      returned: unknown;
      tax: unknown;
      cost: unknown;
      units: Unit[] | null;
    }[]
  >`
    SELECT f.*, (SELECT json_agg(json_build_object('name', u.name, 'size', u.size)) FROM "ProductUnit" u WHERE u."productId" = f.id) AS units
    FROM (SELECT "productId" AS id, max(name) AS name, count(DISTINCT sale) AS sales, sum(qty) AS qty, sum(back) AS back,
            sum(sold) AS sold, sum(returned) AS returned, sum(tax) AS tax, sum(cost) AS cost
          FROM (${lineFacts(s)}) x GROUP BY 1) f`;
  return rows
    .map((r) => {
      const noTax = num(r.sold) - num(r.returned) - num(r.tax);
      const units = r.units ?? [];
      return {
        id: r.id,
        name: r.name,
        sales: num(r.sales),
        baseQty: num(r.qty),
        qty: formatStock(num(r.qty), units),
        back: num(r.back) ? formatStock(num(r.back), units) : "",
        sold: num(r.sold),
        returned: num(r.returned),
        net: exact(num(r.sold) - num(r.returned)),
        noTax: exact(noTax),
        cost: exact(num(r.cost)),
        profit: exact(noTax - num(r.cost)),
      };
    })
    .sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));
}

export async function salesByPayment(s: Scope) {
  const rows = await db.$queryRaw<{ kind: string; name: string; n: bigint; taken: unknown; back: unknown }[]>`
    SELECT kind, name, sum(n) AS n, sum(taken) AS taken, sum(back) AS back FROM (
      SELECT p.kind, p.name, 1 AS n, p.amount AS taken, 0::numeric AS back
      FROM "SalePayment" p JOIN "Sale" s ON s.id = p."saleId"
      WHERE s.status = 'DONE' AND ${during(sql`s.at`, s)} ${inBranch(sql`s."branchId"`, s)}
        ${s.userId ? sql`AND s."userId" = ${s.userId}` : empty}
      UNION ALL
      SELECT p->>'kind', p->>'name', 0, 0, (p->>'amount')::numeric
      FROM "SaleReturn" r JOIN "Sale" s ON s.id = r."saleId", jsonb_array_elements(r.payments) p
      WHERE ${during(sql`r.at`, s)} ${inBranch(sql`r."branchId"`, s)} ${s.userId ? sql`AND s."userId" = ${s.userId}` : empty}
    ) x GROUP BY 1, 2`;
  return rows
    .map((r) => ({ kind: r.kind, name: r.name, n: num(r.n), taken: num(r.taken), back: num(r.back) }))
    .map((r) => ({ ...r, net: exact(r.taken - r.back) }))
    .sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));
}

// ---------- The reports ----------

type Ask = { type: ReportType; from: string; to: string; branchId?: string | null; limit?: number };
type Made = Pick<Report, "columns" | "rows"> & { totals?: string[]; warning?: string };

/** The screen stays fast. The files have more, and Excel has everything. */
export const LIMITS = { screen: 500, pdf: 3000 };
const MAX_DAYS = 366 * 5;

const money = (key: string, label: string): ReportColumn => ({ key, label, type: "money" });
const count = (key: string, label: string): ReportColumn => ({ key, label, type: "number" });
const text = (key: string, label: string): ReportColumn => ({ key, label });
const day = (key: string, label: string): ReportColumn => ({ key, label, day: true });

const SUM_COLUMNS = (cost: boolean): ReportColumn[] => [
  count("sales", "Sales"),
  money("sold", "Sold"),
  money("discount", "Discounts"),
  money("returned", "Returned"),
  money("net", "Net sales"),
  money("tax", "Tax"),
  ...(cost ? [money("profit", "Profit")] : []),
];
const SUM_KEYS = ["sales", "sold", "discount", "returned", "net", "tax", "profit"];
/** The profit goes only to people who may see it, not only out of the columns. */
const hide = <T extends { profit: number }>(r: T, cost: boolean) => ({ ...r, profit: cost ? r.profit : null });

/** Is this person allowed to open this report now? The text says why not. */
export async function reportStop(user: CurrentUser, type: string) {
  const kind = reportKind(type);
  if (!kind) return "This report does not exist.";
  if (kind.perm && !can(user, kind.perm)) return "Your role cannot open this report.";
  if (kind.feature && !(await isOn(kind.feature))) return "This part of the system is turned off.";
  return null;
}

export async function buildReport(user: CurrentUser, ask: Ask): Promise<Report> {
  const stop = await reportStop(user, ask.type);
  if (stop) fail(403, stop);
  const kind = reportKind(ask.type)!;
  const settings = await getSettings();
  if (ask.from > ask.to) fail(400, "The From date is after the To date. Please change one of them.", "from");
  if (ask.to > moveDay(ask.from, MAX_DAYS)) fail(400, "Please pick 5 years at most.", "from");
  const branchId = listBranch(user, ask.branchId ?? null);
  const branch = branchId ? await db.branch.findUnique({ where: { id: branchId }, select: { name: true } }) : null;
  if (branchId && !branch) fail(400, "This branch does not exist.", "branchId");
  const scope: Scope = { from: ask.from, to: ask.to, branchId, timeZone: user.timeZone };
  const today = dayKey(new Date(), user.timeZone);
  const cost = can(user, "costs.view");
  const made = await MAKE[ask.type]({ scope, settings, cost, today, everywhere: !branchId });
  const total: ReportRow | null =
    made.totals && made.rows.length > 1
      ? {
          _total: true,
          ...Object.fromEntries(
            made.totals
              .filter((k) => made.columns.some((c) => c.key === k))
              .map((k) => [
                k,
                roundTo(
                  made.rows.reduce((n, r) => n + num(r[k]), 0),
                  3,
                ),
              ]),
          ),
        }
      : null;
  const report: Report = {
    type: ask.type,
    title: kind.label,
    note: kind.note,
    warning: made.warning,
    from: ask.from,
    to: ask.to,
    today,
    timeZone: user.timeZone,
    noDates: kind.noDates,
    branchName: branch?.name ?? "All branches",
    decimals: settings.pharmacy.decimals,
    currency: settings.pharmacy.currency,
    columns: made.columns,
    rows: total ? [...made.rows, total] : made.rows,
  };
  return ask.limit ? cutReport(report, ask.limit) : report;
}

/** Only the first lines and the total, with a warning that says so. */
export function cutReport(r: Report, limit: number): Report {
  const lines = r.rows.filter((x) => !x._total);
  if (lines.length <= limit) return r;
  const n = (x: number) => x.toLocaleString("en-US");
  const cut = `This is too long: only the first ${n(limit)} of ${n(lines.length)} lines are here. The Excel file has all lines. The total is the total of all lines.`;
  return {
    ...r,
    warning: [r.warning, cut].filter(Boolean).join(" "),
    rows: [...lines.slice(0, limit), ...r.rows.filter((x) => x._total)],
  };
}

type Ctx = { scope: Scope; settings: Settings; cost: boolean; today: string; everywhere: boolean };
/** Days, weeks or months. Weeks and months are made from days, so they also work with the Ethiopian calendar. */
async function overTime(c: Ctx, groupOf: (day: string) => string, when: ReportColumn): Promise<Made> {
  const groups = new Map<string, Sums>();
  for (const { day, ...sums } of await salesByDay(c.scope)) {
    const key = groupOf(day);
    groups.set(key, addSums(groups.get(key) ?? NOTHING, sums));
  }
  return {
    columns: [when, ...SUM_COLUMNS(c.cost)],
    rows: [...groups].map(([when, s]) => ({ when, ...hide(s, c.cost) })),
    totals: SUM_KEYS,
  };
}
const mondayOf = (day: string) => moveDay(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);
const branchColumn = (c: Ctx) => (c.everywhere ? [text("branch", "Branch")] : []);
const branchNames = async () =>
  new Map((await db.branch.findMany({ select: { id: true, name: true } })).map((b) => [b.id, b.name]));

const MAKE: Record<ReportType, (c: Ctx) => Promise<Made>> = {
  sales_day: (c) => overTime(c, (d) => d, day("when", "Day")),
  sales_week: (c) => overTime(c, mondayOf, day("when", "Week from")),
  sales_month: (c) => overTime(c, (d) => monthOf(d, c.settings.calendar).name, text("when", "Month")),
  async sales_branch(c) {
    const rows = await salesBy(c.scope, "branch");
    return {
      columns: [text("name", "Branch"), ...SUM_COLUMNS(c.cost)],
      rows: rows.map(({ id: _, ...r }) => hide(r, c.cost)),
      totals: SUM_KEYS,
    };
  },
  async sales_worker(c) {
    const rows = await salesBy(c.scope, "worker");
    return {
      columns: [text("name", "Worker"), ...SUM_COLUMNS(c.cost)],
      rows: rows.map(({ id: _, ...r }) => hide(r, c.cost)),
      totals: SUM_KEYS,
    };
  },
  async sales_product(c) {
    const rows = await salesByProduct(c.scope);
    return {
      columns: [
        text("name", "Product"),
        count("sales", "Sales"),
        text("qty", "Sold"),
        text("back", "Came back"),
        money("sold", "Sold for"),
        money("returned", "Returned"),
        money("net", "Net sales"),
        ...(c.cost ? [money("profit", "Profit")] : []),
      ],
      rows: rows.map(({ id: _, cost: __, noTax: ___, baseQty: ____, ...r }) => hide(r, c.cost)),
      totals: ["sold", "returned", "net", "profit"],
    };
  },
  async best(c) {
    const rows = (await salesByProduct(c.scope))
      .filter((r) => r.sales)
      .sort((a, b) => b.sales - a.sales || b.net - a.net || a.name.localeCompare(b.name));
    return {
      columns: [
        text("name", "Product"),
        count("place", "Place"),
        count("sales", "Sales"),
        text("qty", "Sold"),
        money("net", "Net sales"),
        ...(c.cost ? [money("profit", "Profit")] : []),
      ],
      rows: rows.slice(0, 50).map((r, i) => ({
        name: r.name,
        place: i + 1,
        sales: r.sales,
        qty: r.qty,
        net: r.net,
        profit: c.cost ? r.profit : null,
      })),
    };
  },
  async payments(c) {
    return {
      columns: [
        text("name", "Payment"),
        count("n", "Payments"),
        money("taken", "Taken"),
        money("back", "Given back"),
        money("net", "Left"),
      ],
      rows: (await salesByPayment(c.scope)).map(({ kind: _, ...r }) => r),
      totals: ["n", "taken", "back", "net"],
    };
  },
  async profit(c) {
    const rows = await salesByProduct(c.scope);
    const noCost = rows.filter((r) => r.baseQty > 0 && !r.cost && r.net > 0).length;
    return {
      columns: [
        text("name", "Product"),
        text("qty", "Sold"),
        money("noTax", "Net sales without tax"),
        money("cost", "Buying price"),
        money("profit", "Profit"),
        { key: "percent", label: "Profit %", type: "percent" },
      ],
      rows: rows
        .sort((a, b) => b.profit - a.profit || a.name.localeCompare(b.name))
        .map((r) => ({
          name: r.name,
          qty: r.qty,
          noTax: r.noTax,
          cost: r.cost,
          profit: r.profit,
          percent: r.noTax > 0 ? Math.round((r.profit / r.noTax) * 100) : null,
        })),
      totals: ["noTax", "cost", "profit"],
      warning: noCost
        ? `${noCost} ${noCost === 1 ? "product has" : "products have"} no buying price, so the profit looks too big.`
        : undefined,
    };
  },
  async tax(c) {
    const rows = await db.$queryRaw<{ day: string; name: string; percent: unknown; total: unknown; tax: unknown }[]>`
      SELECT ${localDay(sql`at`, c.scope.timeZone)} AS day, "taxName" AS name, "taxPercent" AS percent,
        sum(sold - returned) AS total, sum(tax) AS tax
      FROM (${lineFacts(c.scope)}) x GROUP BY 1, 2, 3 ORDER BY 1, 3 DESC, 2`;
    const groups = new Map<string, { month: string; name: string; noTax: number; tax: number; total: number }>();
    for (const r of rows) {
      const month = monthOf(r.day, c.settings.calendar).name;
      const percent = num(r.percent);
      const name = percent ? `${r.name || "Tax"} ${percent}%` : "No tax";
      const g = groups.get(`${month}|${name}`) ?? { month, name, noTax: 0, tax: 0, total: 0 };
      g.total = roundTo(g.total + num(r.total), 3);
      g.tax = roundTo(g.tax + num(r.tax), 3);
      g.noTax = roundTo(g.total - g.tax, 3);
      groups.set(`${month}|${name}`, g);
    }
    return {
      columns: [
        text("month", "Month"),
        text("name", "Tax"),
        money("noTax", "Net sales without tax"),
        money("tax", "Tax money"),
        money("total", "Net sales with tax"),
      ],
      rows: [...groups.values()],
      totals: ["noTax", "tax", "total"],
    };
  },
  async debts(c) {
    const [debts, suppliers, first] = await Promise.all([
      debtsOf(db, c.today, { branchId: c.scope.branchId }),
      db.supplier.findMany({ select: { id: true, name: true, phone: true } }),
      db.$queryRaw<{ id: string; day: Date }[]>`
        SELECT "supplierId" AS id, min("dueDate") AS day FROM "Delivery"
        WHERE kind IN ('BUY', 'OLD') AND total > paid AND "supplierId" IS NOT NULL ${inBranch(sql`"branchId"`, c.scope)} GROUP BY 1`,
    ]);
    const due = new Map(first.map((f) => [f.id, f.day?.toISOString().slice(0, 10) ?? ""]));
    return {
      columns: [
        text("name", "Supplier"),
        text("phone", "Phone"),
        count("bills", "Open bills"),
        day("due", "First to pay on"),
        money("overdue", "Too late"),
        money("debt", "We owe"),
      ],
      rows: suppliers
        .flatMap((s) => {
          const d = debts.get(s.id);
          return d && (d.debt || d.bills)
            ? [
                {
                  name: s.name,
                  phone: s.phone,
                  bills: d.bills,
                  due: due.get(s.id) ?? "",
                  overdue: d.overdue,
                  debt: d.debt,
                },
              ]
            : [];
        })
        .sort((a, b) => b.overdue - a.overdue || b.debt - a.debt || a.name.localeCompare(b.name)),
      totals: ["bills", "overdue", "debt"],
      warning: c.scope.branchId ? "Money paid without a bill is only in the report of all branches." : undefined,
    };
  },
  async money_out(c) {
    const [rows, names] = await Promise.all([
      db.$queryRaw<
        { day: string; branchId: string; kind: string; reason: string; userName: string; amount: unknown }[]
      >`
        SELECT ${localDay(sql`m.at`, c.scope.timeZone)} AS day, "branchId", kind, reason, "userName", amount
        FROM "MoneyOut" m WHERE "removedAt" IS NULL AND ${during(sql`m.at`, c.scope)} ${inBranch(sql`"branchId"`, c.scope)}
        ORDER BY m.at DESC`,
      branchNames(),
    ]);
    return {
      columns: [
        day("day", "Day"),
        text("reason", "What for"),
        text("who", "Who"),
        ...branchColumn(c),
        money("cost", "Small costs"),
        money("bank", "To the bank"),
      ],
      rows: rows.map((r) => ({
        day: r.day,
        reason: r.reason,
        who: r.userName,
        branch: names.get(r.branchId),
        cost: r.kind === "BANK" ? null : num(r.amount),
        bank: r.kind === "BANK" ? num(r.amount) : null,
      })),
      totals: ["cost", "bank"],
    };
  },
  async cash(c) {
    const [rows, names] = await Promise.all([
      db.$queryRaw<
        {
          day: string;
          branchId: string;
          userName: string;
          expected: unknown;
          counted: unknown;
          diff: unknown;
          note: string;
        }[]
      >`
        SELECT ${localDay(sql`s."closedAt"`, c.scope.timeZone)} AS day, "branchId", "userName", "expectedCash" AS expected,
          "countedCash" AS counted, difference AS diff, note
        FROM "Shift" s WHERE s."closedAt" IS NOT NULL AND ${during(sql`s."closedAt"`, c.scope)} ${inBranch(sql`"branchId"`, c.scope)}
        ORDER BY s."closedAt" DESC`,
      branchNames(),
    ]);
    return {
      columns: [
        day("day", "Closed on"),
        text("who", "Cashier"),
        ...branchColumn(c),
        money("expected", "Must be there"),
        money("counted", "Counted"),
        money("diff", "Difference"),
        text("note", "Note"),
      ],
      rows: rows.map((r) => ({
        day: r.day,
        who: r.userName,
        branch: names.get(r.branchId),
        expected: num(r.expected),
        counted: num(r.counted),
        diff: num(r.diff),
        note: r.note,
      })),
      totals: ["diff"],
    };
  },
  async stock_value(c) {
    const rows = await db.$queryRaw<
      { name: string; strength: string; groupName: string; qty: bigint; cost: unknown; price: unknown; units: Unit[] }[]
    >`
      SELECT p.name, p.strength, p."groupName", b.qty, b.cost,
        b.qty * (SELECT u.price / u.size FROM "ProductUnit" u WHERE u."productId" = p.id AND u.sell AND u.price > 0 ORDER BY u.size LIMIT 1) AS price,
        (SELECT json_agg(json_build_object('name', u.name, 'size', u.size)) FROM "ProductUnit" u WHERE u."productId" = p.id) AS units
      FROM (SELECT "productId", sum(qty) AS qty, sum(qty * cost) AS cost FROM "Batch"
            WHERE qty > 0 ${inBranch(sql`"branchId"`, c.scope)} GROUP BY 1) b
      JOIN "Product" p ON p.id = b."productId" ORDER BY b.cost DESC, p.name`;
    return {
      columns: [
        text("name", "Product"),
        text("group", "Group"),
        text("qty", "In stock"),
        money("cost", "Buying price"),
        money("price", "Selling price"),
      ],
      rows: rows.map((r) => ({
        name: fullName(r),
        group: r.groupName,
        qty: formatStock(num(r.qty), r.units),
        cost: exact(num(r.cost)),
        price: r.price === null ? null : exact(num(r.price)),
      })),
      totals: ["cost", "price"],
    };
  },
  async expiry(c) {
    const days = Math.max(...c.settings.expiryDays, 0);
    const [rows, names] = await Promise.all([
      db.batch.findMany({
        where: {
          qty: { gt: 0 },
          expiry: { lte: dateOf(moveDay(c.today, days)) },
          ...(c.scope.branchId ? { branchId: c.scope.branchId } : {}),
        },
        include: { product: { select: { name: true, strength: true, units: { select: { name: true, size: true } } } } },
        orderBy: [{ expiry: "asc" }, { id: "asc" }],
      }),
      branchNames(),
    ]);
    return {
      columns: [
        text("name", "Product"),
        text("batch", "Batch"),
        ...branchColumn(c),
        day("expiry", "Expiry date"),
        count("left", "Days left"),
        text("qty", "In stock"),
        ...(c.cost ? [money("cost", "Buying price")] : []),
      ],
      rows: rows.map((b) => {
        const expiry = b.expiry!.toISOString().slice(0, 10);
        return {
          name: fullName(b.product),
          batch: b.batchNo,
          branch: names.get(b.branchId),
          expiry,
          left: Math.round((b.expiry!.getTime() - dateOf(c.today).getTime()) / 864e5),
          qty: formatStock(b.qty, b.product.units),
          cost: c.cost ? exact(b.qty * num(b.cost)) : null,
        };
      }),
      totals: ["cost"],
    };
  },
  async low_stock(c) {
    const rows = await lowStock(c.scope.branchId);
    return {
      columns: [text("name", "Product"), ...branchColumn(c), text("qty", "In stock"), text("low", "Lowest number")],
      rows: rows.map((r) => ({
        name: r.name,
        branch: r.branch,
        qty: r.qty <= 0 ? "Nothing" : formatStock(r.qty, r.units),
        low: formatStock(r.low, r.units),
      })),
    };
  },
  async slow(c) {
    // Days that are still to come have no sales. Before, a To date in the future made every product "slow".
    const end = c.scope.to > c.today ? c.today : c.scope.to;
    const days = Math.max(1, Math.round((dateOf(end).getTime() - dateOf(c.scope.from).getTime()) / 864e5) + 1);
    const rows = await db.$queryRaw<
      {
        name: string;
        strength: string;
        qty: bigint;
        cost: unknown;
        since: Date;
        sold: bigint;
        last: Date | null;
        units: Unit[];
      }[]
    >`
      WITH st AS (
        SELECT "productId", sum(qty) AS qty, sum(qty * cost) AS cost, min("createdAt") AS since FROM "Batch"
        WHERE qty > 0 ${inBranch(sql`"branchId"`, c.scope)} GROUP BY 1
      ), so AS (
        SELECT "productId", sum(qty - back) AS n FROM (${lineFacts(c.scope)}) x GROUP BY 1
      ), la AS (
        SELECT l."productId", max(s.at) AS at FROM "SaleLine" l JOIN "Sale" s ON s.id = l."saleId"
        WHERE s.status = 'DONE' ${inBranch(sql`s."branchId"`, c.scope)} GROUP BY 1
      )
      SELECT p.name, p.strength, st.qty, st.cost, st.since, coalesce(so.n, 0) AS sold, la.at AS last,
        (SELECT json_agg(json_build_object('name', u.name, 'size', u.size)) FROM "ProductUnit" u WHERE u."productId" = p.id) AS units
      FROM st JOIN "Product" p ON p.id = st."productId" LEFT JOIN so ON so."productId" = p.id LEFT JOIN la ON la."productId" = p.id
      WHERE coalesce(so.n, 0) <= 0 OR st.qty * ${days}::int > so.n * 180
      ORDER BY st.cost DESC, p.name`;
    return {
      columns: [
        text("name", "Product"),
        text("qty", "In stock"),
        day("since", "In stock since"),
        text("sold", "Sold in these dates"),
        count("enough", "Enough for (days)"),
        day("last", "Last sold"),
        ...(c.cost ? [money("cost", "Buying price")] : []),
      ],
      rows: rows.map((r) => ({
        name: fullName(r),
        qty: formatStock(num(r.qty), r.units),
        since: dayKey(r.since, c.scope.timeZone),
        sold: num(r.sold) > 0 ? formatStock(num(r.sold), r.units) : "Nothing",
        enough: num(r.sold) > 0 ? Math.round((num(r.qty) * days) / num(r.sold)) : null,
        last: r.last ? dayKey(r.last, c.scope.timeZone) : "Never",
        cost: c.cost ? exact(num(r.cost)) : null,
      })),
      totals: ["cost"],
    };
  },
  async returns(c) {
    const [rows, names] = await Promise.all([
      db.$queryRaw<
        {
          day: string;
          number: string;
          name: string;
          qty: number;
          units: Unit[];
          reason: string;
          who: string;
          yes: string | null;
          branchId: string;
          state: string;
          amount: unknown;
        }[]
      >`
        SELECT ${localDay(sql`r.at`, c.scope.timeZone)} AS day, s.number, l.name, b."baseQty" AS qty, r.reason, r."userName" AS who,
          r."approvedName" AS yes, r."branchId", b.state, b.amount,
          (SELECT json_agg(json_build_object('name', u.name, 'size', u.size)) FROM "ProductUnit" u WHERE u."productId" = b."productId") AS units
        FROM "SaleReturnLine" b JOIN "SaleReturn" r ON r.id = b."returnId" JOIN "SaleLine" l ON l.id = b."lineId" JOIN "Sale" s ON s.id = r."saleId"
        WHERE ${during(sql`r.at`, c.scope)} ${inBranch(sql`r."branchId"`, c.scope)} ORDER BY r.at DESC, b.id`,
      branchNames(),
    ]);
    const states: Record<string, string> = { WAITING: "Waits", BACK: "On sale again", GONE: "Thrown away" };
    return {
      columns: [
        day("day", "Day"),
        text("number", "Sale"),
        text("name", "Product"),
        text("qty", "How many"),
        text("reason", "Why"),
        text("who", "Who"),
        text("yes", "Said yes"),
        ...branchColumn(c),
        text("state", "The product"),
        money("amount", "Given back"),
      ],
      rows: rows.map(({ branchId, units, ...r }) => ({
        ...r,
        qty: formatStock(r.qty, units ?? []),
        branch: names.get(branchId),
        state: states[r.state] ?? r.state,
        amount: num(r.amount),
      })),
      totals: ["amount"],
    };
  },
  async discounts(c) {
    const [rows, names] = await Promise.all([
      db.sale.findMany({
        where: { status: "DONE", discount: { gt: 0 }, ...saleDays(c.scope) },
        select: {
          at: true,
          number: true,
          userName: true,
          approvedName: true,
          discountWhy: true,
          subtotal: true,
          discount: true,
          branchId: true,
        },
        orderBy: [{ discount: "desc" }, { at: "desc" }],
      }),
      branchNames(),
    ]);
    return {
      columns: [
        day("day", "Day"),
        text("number", "Sale"),
        text("who", "Who"),
        text("yes", "Said yes"),
        text("why", "Why"),
        ...branchColumn(c),
        money("subtotal", "Before"),
        { key: "percent", label: "%", type: "percent" },
        money("discount", "Discount"),
      ],
      rows: rows.map((s) => ({
        day: dayKey(s.at, c.scope.timeZone),
        number: s.number,
        who: s.userName,
        yes: s.approvedName,
        why: s.discountWhy,
        branch: names.get(s.branchId),
        subtotal: num(s.subtotal),
        percent: num(s.subtotal) ? roundTo((num(s.discount) / num(s.subtotal)) * 100, 1) : null,
        discount: num(s.discount),
      })),
      totals: ["subtotal", "discount"],
    };
  },
  async cancelled(c) {
    const [rows, names] = await Promise.all([
      db.sale.findMany({
        where: { status: "CANCELLED", ...saleDays(c.scope) },
        select: {
          at: true,
          number: true,
          userName: true,
          cancelledBy: true,
          cancelReason: true,
          total: true,
          branchId: true,
        },
        orderBy: { at: "desc" },
      }),
      branchNames(),
    ]);
    return {
      columns: [
        day("day", "Day"),
        text("number", "Sale"),
        text("who", "Who sold"),
        text("by", "Who cancelled"),
        text("why", "Why"),
        ...branchColumn(c),
        money("total", "Total"),
      ],
      rows: rows.map((s) => ({
        day: dayKey(s.at, c.scope.timeZone),
        number: s.number,
        who: s.userName,
        by: s.cancelledBy,
        why: s.cancelReason,
        branch: names.get(s.branchId),
        total: num(s.total),
      })),
      totals: ["total"],
    };
  },
};

const saleDays = (s: Scope): Prisma.SaleWhereInput => ({
  at: { gte: localDayStart(s.from, s.timeZone), lt: localDayStart(moveDay(s.to, 1), s.timeZone) },
  ...(s.branchId ? { branchId: s.branchId } : {}),
});

/** Products at their lowest number or below it, in each branch that has (or had) them. */
export async function lowStock(branchId: string | null) {
  const rows = await db.$queryRaw<
    {
      id: string;
      name: string;
      strength: string;
      branchId: string;
      branch: string;
      qty: bigint;
      low: number;
      units: Unit[];
    }[]
  >`
    SELECT p.id, p.name, p.strength, b."branchId", br.name AS branch, b.qty, coalesce(pl."lowStock", p."lowStock") AS low,
      (SELECT json_agg(json_build_object('name', u.name, 'size', u.size)) FROM "ProductUnit" u WHERE u."productId" = p.id) AS units
    FROM (SELECT "productId", "branchId", sum(qty) AS qty FROM "Batch" GROUP BY 1, 2) b
    JOIN "Product" p ON p.id = b."productId" AND p.active
    JOIN "Branch" br ON br.id = b."branchId" AND br.active
    LEFT JOIN "ProductPlace" pl ON pl."productId" = p.id AND pl."branchId" = b."branchId"
    WHERE coalesce(pl."lowStock", p."lowStock") > 0 AND b.qty <= coalesce(pl."lowStock", p."lowStock") ${inBranch(sql`b."branchId"`, { branchId })}
    ORDER BY (b.qty <= 0) DESC, p.name, br.name`;
  return rows.map((r) => ({ ...r, name: fullName(r), qty: num(r.qty) }));
}
