import { route, body } from "@/lib/api";
import { addFound, CountLine, FoundBatch, saveCounted } from "@/modules/stock/counts";

/** Type one counted number. */
export const PUT = route({ perm: "stock.count" }, async ({ req, user, params }) => ({
  line: await saveCounted(user, params.id, await body(req, CountLine)),
}));

/** A batch that is on the shelf, but not in the system. */
export const POST = route({ perm: "stock.count" }, async ({ req, user, params }) => ({
  line: await addFound(user, params.id, await body(req, FoundBatch)),
}));
