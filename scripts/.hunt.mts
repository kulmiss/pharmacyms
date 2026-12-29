import { chromium } from "playwright";
import sharp from "sharp";
import { call, login, PHONES } from "../tests/api/helpers";
import { DEFAULT_WEBSITE, TEXTS, WEBSITE_LIMITS as L } from "../src/lib/website";
const sa = await login(PHONES.superAdmin);
const W = "Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch ";
const fit = (n: number) => W.repeat(30).slice(0, n).trim();
const img = await sharp({ create: { width: 900, height: 1600, channels: 3, background: "#88aacc" } }).jpeg().toBuffer();
const f = new FormData(); f.set("file", new Blob([img], { type: "image/jpeg" }), "a.jpg"); f.set("folder", "branding");
const up = await fetch("http://localhost:3100/api/v1/uploads?folder=branding", { method: "POST", body: f, headers: { cookie: `pms_session=${sa}`, origin: "http://localhost:3100" } });
const upj = await up.json(); console.log(up.status, JSON.stringify(upj).slice(0, 200));
const url = upj.data?.url ?? upj.url ?? upj.data?.urls?.[0] ?? "";
const site = { ...DEFAULT_WEBSITE, topImage: url, aboutImage: url, texts: Object.fromEntries(Object.entries(TEXTS).map(([k, x]) => [k, fit(x.max)])),
  questions: Array.from({ length: L.questions }, () => ({ q: fit(L.question), a: fit(L.answer) })), reviews: Array.from({ length: 6 }, () => ({ name: fit(40), city: fit(40), text: fit(L.review) })),
  own: Array.from({ length: 6 }, (_, i) => ({ id: `own-${i}`, title: fit(80), text: fit(800), image: i % 2 ? url : "" })) };
const r = await call(sa, "PUT", "/website", site); console.log(r.status, r.data.error ?? "");
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
for (const w of [240, 320, 390, 768, 1024, 1280]) {
  const c = await b.newContext({ viewport: { width: w, height: 800 } }); await c.addCookies([{ name: "pms_session", value: sa, url: "http://localhost:3100" }]);
  const p = await c.newPage();
  for (const u of ["/website-preview", "/website-preview?page=about", "/our-branches"]) { await p.goto("http://localhost:3100" + u); await p.waitForTimeout(300);
    const out = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (out > 0) console.log("WIDE", w, u, out);
    if (w === 390 || w === 1280) await p.screenshot({ path: `/tmp/run/w/h${u.includes("about") ? "a" : u.includes("br") ? "b" : "h"}-${w}.png`, fullPage: true }); }
  await c.close();
}
await b.close(); await call(sa, "PUT", "/website", DEFAULT_WEBSITE);
