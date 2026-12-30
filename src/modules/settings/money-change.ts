// The numbers after the dot in money can change only before the first sale.
import type { PrismaClient } from "@prisma/client";
import { fullName } from "@/modules/products/rules";

/**
 * A price of 1.15 cannot stay when the money gets no numbers after the dot: the screen would show 1, and ten of them
 * would cost 12. Gives what to do first, or null when all selling prices fit.
 */
export async function priceTooFine(db: Pick<PrismaClient, "$queryRaw">, decimals: number) {
  const rows = await db.$queryRaw<{ name: string; strength: string; price: string; n: number }[]>`
    SELECT p.name, p.strength, trim_scale(u.price)::text AS price, (count(*) OVER ())::int AS n
    FROM "ProductUnit" u JOIN "Product" p ON p.id = u."productId"
    WHERE round(u.price, ${decimals}::int) <> u.price ORDER BY p.name LIMIT 1`;
  const [r] = rows;
  if (!r) return null;
  const how = decimals ? `more than ${decimals} numbers` : "numbers";
  return `${r.n === 1 ? "1 price has" : `${r.n} prices have`} ${how} after the dot, like ${r.price} for ${fullName(r)}. Please change the prices first.`;
}
