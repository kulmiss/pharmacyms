import { db } from "./db";
import { many } from "./plural";
import { FEATURES, FEATURE_MAP, dependentsOf, neededBy } from "@/modules/registry";

// Feature switches are read often, so we keep a copy for a very short time.
// Changes show at once on this server (we clear the copy on change).
// One copy for the whole app (pages and API load their own copy of this file).
const store = globalThis as unknown as { __pharmacymsFeatures?: { at: number; map: Record<string, boolean> } | null };
const TTL = 3000;

export async function getFeatures(): Promise<Record<string, boolean>> {
  const cache = store.__pharmacymsFeatures;
  if (cache && Date.now() - cache.at < TTL) return cache.map;
  const rows = await db.featureSwitch.findMany();
  const saved = Object.fromEntries(rows.map((r) => [r.key, r.enabled]));
  const map: Record<string, boolean> = {};
  for (const f of FEATURES) {
    map[f.key] = f.core ? true : (saved[f.key] ?? f.defaultOn ?? true);
  }
  // A feature is off if something it needs is off.
  for (const f of FEATURES) if (map[f.key] && neededBy(f.key).some((n) => !map[n])) map[f.key] = false;
  store.__pharmacymsFeatures = { at: Date.now(), map };
  return map;
}

export async function isOn(key: string) {
  return (await getFeatures())[key] ?? false;
}

export function clearFeatureCache() {
  store.__pharmacymsFeatures = null;
}

/** What else changes if we switch `key` to `enabled`. */
export async function planSwitch(key: string, enabled: boolean) {
  const f = FEATURE_MAP[key];
  if (!f) throw new Error("Unknown feature");
  if (f.core) return { blocked: true, also: [] as string[] };
  const now = await getFeatures();
  const also = enabled ? neededBy(key).filter((k) => !now[k]) : dependentsOf(key).filter((k) => now[k]);
  return { blocked: false, also };
}

/** What is not finished in the parts that will be turned off. Nobody can finish it then: the pages are gone. */
export async function openWork(keys: string[]): Promise<string[]> {
  const [sent, back] = await Promise.all([
    keys.includes("transfers") ? db.transfer.count({ where: { status: "SENT" } }) : 0,
    keys.includes("returns") ? db.saleReturnLine.count({ where: { state: "WAITING" } }) : 0,
  ]);
  return [
    ...(sent
      ? [
          `${many(sent, "transfer is", "transfers are")} on the way to a branch. Nobody can receive ${sent === 1 ? "it" : "them"} then.`,
        ]
      : []),
    ...(back
      ? [
          `${many(back, "returned product waits", "returned products wait")}. Nobody can put ${back === 1 ? "it" : "them"} on sale again then.`,
        ]
      : []),
  ];
}

export async function applySwitch(key: string, enabled: boolean, user: { id: string; name: string }, note = "") {
  const plan = await planSwitch(key, enabled);
  if (plan.blocked) throw new Error("This is a main feature. It is always ON.");
  const keys = [key, ...plan.also];
  await db.$transaction([
    ...keys.map((k) =>
      db.featureSwitch.upsert({
        where: { key: k },
        create: { key: k, enabled, updatedBy: user.name },
        update: { enabled, updatedBy: user.name },
      }),
    ),
    ...keys.map((k) =>
      db.featureSwitchChange.create({
        data: {
          key: k,
          enabled,
          userId: user.id,
          userName: user.name,
          note: k === key ? note : `Changed together with ${FEATURE_MAP[key].name}`,
        },
      }),
    ),
  ]);
  clearFeatureCache();
  return keys;
}
