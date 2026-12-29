// A locked file with sales that wait on a computer without internet. A manager adds it on another computer.
import { hashToken, type CurrentUser } from "@/lib/auth";
import { ApiError, fail } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { openBox } from "./box";
import { sellEvent } from "./events";
import { EventInput } from "./rules";

export const MAX_FILE = 30 * 1024 * 1024;
/** One request does not take longer than this. Then the page asks for the next part. */
const PART_MS = 15_000;
type File = { register: { id: string; secret: string }; events: unknown[] };

/** Saves the things in the file from number "from" on. The same file two times is no problem: nothing is doubled. */
export async function addFile(user: CurrentUser, text: string, from: number) {
  const f = openBox<File>(text.trim());
  if (!f || !Array.isArray(f.events)) return fail(400, "This is not a sales file of this pharmacy, or it is damaged.");
  const reg = await db.register.findUnique({ where: { id: String(f.register?.id) } });
  if (!reg || reg.secretHash !== hashToken(String(f.register.secret)))
    return fail(400, "The system does not know the computer of this file.");
  if (!user.allBranches && user.branchId !== reg.branchId) fail(403, "This file is from another branch.");
  const errors: string[] = [];
  let added = 0;
  let known = 0;
  const end = Date.now() + PART_MS;
  let i = from;
  for (; i < f.events.length && (i === from || Date.now() < end); i++) {
    const parsed = EventInput.safeParse(f.events[i]);
    if (!parsed.success) {
      errors.push(`Number ${i + 1} in the file is damaged.`);
      continue;
    }
    const e = parsed.data;
    if (e.type === "sale") e.data.offline = true;
    if (e.type === "sale" && (await db.sale.findUnique({ where: { id: e.data.id }, select: { id: true } }))) {
      known++;
      continue;
    }
    try {
      await sellEvent(reg, user, e);
      if (e.type === "sale") added++;
    } catch (x) {
      if (!(x instanceof ApiError)) throw x;
      errors.push(`${e.type === "sale" ? e.data.number : "A shift"}: ${x.message}`);
    }
  }
  if (added)
    await logActivity({
      user,
      action: "sales.file",
      entity: "register",
      entityId: reg.id,
      branchId: reg.branchId,
      summary: `Added ${added} ${added === 1 ? "sale" : "sales"} from a file of computer ${reg.letter}`,
    });
  return { letter: reg.letter, added, known, errors, next: i < f.events.length ? i : null, count: f.events.length };
}
