import { body, route } from "@/lib/api";
import { sellEvent } from "@/modules/sales/events";
import { needRegister } from "@/modules/sales/registers";
import { EventInput } from "@/modules/sales/rules";

/** One thing that happened at the counter: a shift opened, a sale, a shift closed. The computer sends them in order. */
export const POST = route({ perm: ["sales.sell", "shifts.do"] }, async ({ req, user }) =>
  sellEvent(await needRegister(req), user, await body(req, EventInput)),
);
