import { chromium } from "playwright";
const { login, PHONES, call, branch } = await import("../tests/api/helpers.ts");
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }); const o = await login(PHONES.owner), m = await login(PHONES.manager);
const name = "Close" + Date.now(); const pr = await call(o, "POST", "/products", { name, units: [{ name: "box", size: 1, price: 5 }] });
await call(m, "POST", "/deliveries", { kind: "START", lines: [{ productId: pr.data.product.id, unitSize: 1, qty: 99, cost: 1, batchNo: "1", expiry: "2099-01-01" }] });
const c = await b.newContext({ baseURL: "http://localhost:3100" }); await c.addCookies([{ name: "pms_session", value: await login(PHONES.cashier), url: "http://localhost:3100" }]);
let p = await c.newPage(); await p.goto("/sell"); await p.getByRole("button", { name: "Start" }).click(); await p.getByLabel(/Money in the cash box now/).fill("1"); await p.getByRole("button", { name: "Open the shift" }).click();
let lost = 0;
for (let i = 0; i < 25; i++) { const f = p.getByTestId("find"); await f.fill(name); await p.getByTestId("result").first().waitFor(); const n = await p.getByTestId("cart-line").count(); await f.press("Enter");
  if (!n) await p.getByTestId("cart-line").waitFor(); const t = await p.getByTestId("total").innerText(); await p.close(); p = await c.newPage(); await p.goto("/sell"); await p.getByTestId("find").waitFor(); await p.waitForTimeout(150); const t2 = await p.getByTestId("total").innerText(); if (t !== t2) { lost++; console.log(i, t, t2); } }
console.log("lost", lost); await b.close();
