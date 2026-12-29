// The internet cable between the browser and the system, so a test can cut it.
// Playwright's own setOffline() works only in Chrome when a page comes from a service worker: Firefox and Safari then
// do not even ask the service worker. With a cut cable the browser really gets no answer, like in a pharmacy.
import { connect, createServer, type Server, type Socket } from "net";
import type { BrowserContext } from "@playwright/test";

const system = new URL(process.env.TEST_BASE_URL ?? "http://localhost:3100");
const systemPort = Number(system.port) || (system.protocol === "https:" ? 443 : 80);

export class Line {
  url = "";
  private server?: Server;
  private sockets = new Set<Socket>();
  private port = 0;

  async open() {
    this.server = createServer((from) => {
      const to = connect(systemPort, system.hostname);
      for (const s of [from, to]) {
        this.sockets.add(s);
        s.on("error", () => {});
        s.on("close", () => {
          this.sockets.delete(s);
          from.destroy();
          to.destroy();
        });
      }
      from.pipe(to).pipe(from);
    });
    await new Promise<void>((ok, bad) => this.server!.once("error", bad).listen(this.port, "localhost", ok));
    this.port = (this.server.address() as { port: number }).port;
    // The same name as the system: its certificate and Caddy (staging copy) know only that name.
    this.url = `${system.protocol}//${system.hostname}:${this.port}`;
    return this;
  }

  /** No internet. */
  async cut(ctx?: BrowserContext) {
    const server = this.server;
    this.server = undefined;
    if (server) {
      const closed = new Promise((ok) => server.close(ok));
      for (const s of this.sockets) s.destroy();
      await closed;
    }
    // Chrome also hears "you are offline" from the computer. LINE_ONLY=1 tries it without that, like the other browsers.
    if (ctx && chrome(ctx)) await ctx.setOffline(true);
  }

  /** The internet is back. */
  async mend(ctx?: BrowserContext) {
    if (!this.server) await this.open();
    if (ctx && chrome(ctx)) await ctx.setOffline(false);
  }
}
function chrome(ctx: BrowserContext) {
  return !process.env.LINE_ONLY && ctx.browser()?.browserType().name() === "chromium";
}
