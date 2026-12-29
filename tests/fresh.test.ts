// An answer that was asked for before a save must not be shown after it (askFresh in lib/client.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, fetcher } from "../src/lib/client";

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
afterEach(() => vi.unstubAllGlobals());

describe("answers from before a save", () => {
  it("a list that was asked for before the save is asked for again", async () => {
    let stock = 5;
    const slow: (() => void)[] = [];
    let asked = 0;
    vi.stubGlobal("fetch", async (_: string, o: RequestInit) => {
      if (o.method === "POST") {
        stock = 3;
        return json({});
      }
      const old = stock;
      if (!asked++) await new Promise<void>((ok) => slow.push(ok));
      return json({ stock: old });
    });
    const list = fetcher("/stock");
    await api("/sales", { body: {} });
    slow[0]();
    expect(await list).toEqual({ stock: 3 });
    expect(asked).toBe(2);
  });

  it("no save: asked only one time. A save with no clear answer also counts", async () => {
    let asked = 0;
    let during = async () => {};
    vi.stubGlobal("fetch", async (_: string, o: RequestInit) => {
      if (o.method === "PATCH") return json({ error: "Try again" }, 500);
      asked++;
      await during();
      return json({});
    });
    await fetcher("/stock");
    expect(asked).toBe(1);
    during = async () => void (await api("/x", { method: "PATCH", body: {} }).catch(() => {}));
    await fetcher("/stock");
    expect(asked).toBe(4); // three times, then it stops: it never asks for ever
  });
});
