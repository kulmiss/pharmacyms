import { z } from "zod";
import { body, route } from "@/lib/api";
import { addRegister } from "@/modules/sales/registers";

const Schema = z.object({
  branchId: z.string().max(60).nullish(),
  name: z.string().trim().max(60, "The name is too long (60 letters max).").default(""),
});

/** This computer sells for the first time: it gets a letter for its receipts, and a secret. */
export const POST = route({ perm: "sales.sell", feature: "sales", once: true }, async ({ req, user }) => {
  const d = await body(req, Schema);
  const { register, secret } = await addRegister(user, d.branchId ?? null, d.name);
  return { register: { id: register.id, letter: register.letter }, secret };
});
