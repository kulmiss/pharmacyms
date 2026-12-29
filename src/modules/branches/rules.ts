import { z } from "zod";

/** The boxes of a branch. The website shows them, and the receipt shows the name, the address and the phone. */
export const BranchFields = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Please type the branch name.")
    .max(60, "The branch name is too long (60 letters max)."),
  address: z.string().trim().max(200, "The address is too long (200 letters max)."),
  phone: z.string().trim().max(30, "The phone is too long."),
  hours: z.string().trim().max(200, "The opening hours are too long (200 letters max)."),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
});
