import { fail } from "./api";

const g = globalThis as unknown as { __pharmacymsAlone?: Set<string> };
const busy = (g.__pharmacymsAlone ??= new Set());

/** One big job at a time for the same key. A second click gets a message, and does not start it again. */
export async function alone<T>(key: string, run: () => Promise<T>) {
  if (busy.has(key)) fail(409, "Your last file is still being read. Please wait a moment.");
  busy.add(key);
  try {
    return await run();
  } finally {
    busy.delete(key);
  }
}
