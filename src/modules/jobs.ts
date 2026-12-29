// Background jobs. They run inside the app every minute (no extra service needed).
// If you host on a service without long-running servers, call /api/v1/cron instead.

import { isClosed } from "@/lib/updating";

type Job = { name: string; everyMin: number; run: () => Promise<unknown> };

const g = globalThis as unknown as {
  __pmsJobs?: boolean;
  __pmsRunning?: boolean;
  __pmsLast?: Record<string, number>;
  __pmsResult?: Record<string, { at: number; out: string }>;
};

/** Last result of each job (for the Watchdog page). */
export function jobResults() {
  return g.__pmsResult ?? {};
}

export async function jobList(): Promise<Job[]> {
  const { extraJobs } = await import("./jobs-extra");
  return extraJobs();
}

export async function runDue(force = false) {
  // During an update nothing is sent: if the old database comes back, the same message would go out a second time.
  if (await isClosed()) return { skipped: "the system is being updated" };
  // One run at a time. A slow run (for example many messages to send) must not overlap the next minute's run,
  // or the same job runs twice at once.
  if (force) return runJobs(true); // tests and the cron address: run now
  if (g.__pmsRunning) return { skipped: "the last run is still busy" };
  g.__pmsRunning = true;
  try {
    return await runJobs(force);
  } finally {
    g.__pmsRunning = false;
  }
}

async function runJobs(force: boolean) {
  const last = (g.__pmsLast ??= {});
  const out: Record<string, string> = {};
  for (const j of await jobList()) {
    if (!force && Date.now() - (last[j.name] ?? 0) < j.everyMin * 60_000 - 5000) continue;
    last[j.name] = Date.now();
    try {
      const r = await j.run();
      out[j.name] = `ok ${r ?? ""}`.trim();
    } catch (e) {
      console.error(`Job ${j.name} failed`, e);
      out[j.name] = "error";
    }
    (g.__pmsResult ??= {})[j.name] = { at: Date.now(), out: out[j.name] };
  }
  return out;
}

export function startJobs() {
  if (g.__pmsJobs) return;
  g.__pmsJobs = true;
  setTimeout(() => void runDue(), 20_000);
  setInterval(() => void runDue(), 60_000);
  console.log("Background jobs started.");
}
