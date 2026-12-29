// A whole day without internet: close the browser, start again with a PIN, sell, and send everything later.
import { mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import type { Browser, BrowserContext, Page, Route } from "@playwright/test";
import { test, expect } from "./fixtures";
import { testDb } from "../api/db";
import { branch, call, login, loginWithCode } from "../api/helpers";
import { countPrints, expectPrinted, loginAs, noSideScroll, PASSWORD, PHONES, see } from "./helpers";

const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const PIN = "4826";
async function newProduct(qty = 100) {
  const name = `Offlinex ${unique()}`;
  const r = await call(await login(PHONES.owner), "POST", "/products", {
    name,
    units: [
      { name: "strip", size: 10, price: 11 },
      { name: "pill", size: 1, price: 1.2 },
    ],
  });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  const id = r.data.product.id as string;
  const d = await call(await login(PHONES.manager), "POST", "/deliveries", {
    kind: "START",
    lines: [{ productId: id, unitSize: 10, qty, cost: 6, batchNo: "O1", expiry: "2099-01-31" }],
  });
  expect(d.status, JSON.stringify(d.data)).toBe(200);
  return { id, name };
}
const stockOf = async (id: string) => {
  const main = (await branch("Main Street")).id;
  const r = await call(await login(PHONES.manager), "GET", `/stock/product/${id}?branchId=${main}`);
  return (r.data.batches as { qty: number }[]).reduce((n, b) => n + b.qty, 0);
};
const setPin = async (who: string) => {
  const r = await call(await login(who), "POST", "/auth/pin", { password: PASSWORD, pin: PIN });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
};
/** Waits until this computer has the page for "no internet". */
const pageKept = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration("/");
          return !!reg?.active && !!(await caches.match("/counter"));
        }),
      { timeout: 20_000 },
    )
    .toBe(true);
async function counter(page: Page, offlinePage = true) {
  await countPrints(page);
  await page.goto("/sell");
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByLabel(/Money in the cash box now/).fill("100");
  await page.getByRole("button", { name: "Open the shift" }).click();
  await expect(page.getByTestId("find")).toBeVisible();
  if (offlinePage) await pageKept(page);
}
async function sellOne(page: Page, name: string) {
  await page.getByTestId("find").fill(name);
  await expect(page.getByTestId("result").first()).toContainText(name);
  await page.getByTestId("find").press("Enter");
  await page.getByTestId("pay").click();
  await page.getByTestId("finish").click();
  await expect(page.getByText(/^Sale [A-Z]+-\d{6} is saved$/)).toBeVisible();
}
const start = async (page: Page, pin = PIN) => {
  await page.getByLabel("Your PIN").fill(pin);
  await page.getByRole("button", { name: "Start" }).click();
};
const newPage = async (ctx: BrowserContext, old?: Page) => {
  await old?.close();
  return ctx.newPage();
};

test("no internet, the browser closes in the middle of a sale: PIN, sell, close the shift, send later", async ({
  browser,
  line,
}) => {
  test.slow();
  await setPin(PHONES.cashier);
  const p = await newProduct();
  let page = await loginAs(browser, PHONES.cashier, { baseURL: line.url });
  const ctx = page.context();
  await counter(page);
  const letter = /\(([A-Z]+)\)/.exec((await page.getByText(/^Main Street · /).textContent())!)![1];
  await sellOne(page, p.name);
  // A very slow disk: the browser closes before the open sale is in the database. That product was lost before.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
      return key === "cart" ? this.get("cart") : key === undefined ? put.call(this, value) : put.call(this, value, key);
    };
  });
  await page.getByTestId("find").fill(p.name);
  await page.getByTestId("find").press("Enter");
  await expect(page.getByTestId("cart-line")).toHaveCount(1);
  await line.cut(ctx);
  page = await newPage(ctx, page);
  await page.goto("/sell");
  await expect(page.getByRole("heading", { name: "Sell without internet" })).toBeVisible();
  await start(page, "1379");
  await expect(page.getByText("The PIN is wrong.")).toBeVisible();
  await start(page);
  // The open sale is still there.
  await expect(page.getByTestId("cart-line")).toHaveCount(1);
  await page.getByTestId("pay").click();
  await page.getByTestId("finish").click();
  await expect(page.getByText(/1 waits on this computer/)).toBeVisible();
  await sellOne(page, p.name);
  await expect(page.getByText(/2 wait on this computer/)).toBeVisible();
  // Printing works, and any other page of the system comes back here.
  await page.getByRole("button", { name: "Print the receipt" }).click();
  await expect(page.frameLocator("iframe[data-receipt]").locator("body")).toContainText("11 KES");
  await expectPrinted(page);
  await page.goto("/products");
  await start(page);
  await expect(page.getByText(/2 wait on this computer/)).toBeVisible();
  await page.getByRole("button", { name: "Close the shift" }).click();
  await page
    .getByRole("dialog")
    .getByLabel(/Count all the money/)
    .fill("133");
  await page.getByRole("dialog").getByRole("button", { name: "Close the shift" }).click();
  await page.getByRole("button", { name: "OK" }).click();
  expect(await stockOf(p.id)).toBe(990);

  await line.mend(ctx);
  await expect(page.getByText("The internet is back.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/on this computer/)).toHaveCount(0, { timeout: 20_000 });
  expect(await stockOf(p.id)).toBe(970);
  await page.getByRole("link", { name: "open the whole system" }).click();
  await expect(page.getByRole("heading", { name: "Open your shift" })).toBeVisible();
  await expect(page).toHaveURL(/\/sell$/);
  const { id: registerId } = await testDb.register.findUniqueOrThrow({ where: { letter } });
  const s = await testDb.shift.findFirstOrThrow({ where: { registerId } });
  expect([Number(s.expectedCash), Number(s.difference)]).toEqual([133, 0]);
});

test("a manager starts with a PIN that the computer cannot check: the server finds the wrong one", async ({
  browser,
  line,
}) => {
  test.slow();
  const p = await newProduct();
  let page = await loginAs(browser, PHONES.manager, { baseURL: line.url });
  const ctx = page.context();
  await counter(page);
  await line.cut(ctx);
  page = await newPage(ctx, page);
  await page.goto("/");
  await expect(page.getByText("The system checks your PIN when the internet is back.")).toBeVisible();
  await start(page, "7391");
  await sellOne(page, p.name);
  const number = /Sale (\S+)/.exec((await page.getByText(/^Sale .* is saved$/).textContent())!)![1];
  await line.mend(ctx);
  await expect(page.getByText(/on this computer/)).toHaveCount(0, { timeout: 30_000 });
  const list = await call(await login(PHONES.manager), "GET", `/sales?page=1&only=problem&q=${number}`);
  expect(list.data.total).toBe(1);
});

test("a big discount without internet: the PIN goes with the sale", async ({ browser, line }) => {
  const p = await newProduct();
  const page = await loginAs(browser, PHONES.cashier, { baseURL: line.url });
  await counter(page);
  await line.cut(page.context());
  await page.getByTestId("find").fill(p.name);
  await page.getByTestId("find").press("Enter");
  await page.keyboard.press("F8");
  const box = page.getByRole("dialog");
  await box.getByRole("textbox", { name: "Discount" }).fill("10");
  await box.getByRole("combobox", { name: "Manager" }).selectOption({ label: "Mark Manager" });
  await box.getByLabel("PIN of the manager").fill("2580");
  await box.getByRole("button", { name: "Manager says yes" }).click();
  await expect(page.getByText("Mark Manager said yes")).toBeVisible();
  await page.getByTestId("pay").click();
  await page.getByTestId("finish").click();
  const number = /Sale (\S+)/.exec((await page.getByText(/^Sale .* is saved$/).textContent())!)![1];
  await line.mend(page.context());
  await expect(page.getByText(/on this computer/)).toHaveCount(0, { timeout: 20_000 });
  const list = await call(await login(PHONES.manager), "GET", `/sales?page=1&q=${number}`);
  expect(list.data.sales[0]).toMatchObject({ discount: 1.1, problem: false });
});

test("waiting sales in a file: a manager adds it on another computer", async ({ browser, line }) => {
  test.slow();
  const p = await newProduct();
  const page = await loginAs(browser, PHONES.cashier, { baseURL: line.url });
  await counter(page);
  await line.cut(page.context());
  await sellOne(page, p.name);
  const [down] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save them in a file" }).click(),
  ]);
  const path = await down.path();
  expect(readFileSync(path, "utf8")).not.toContain("Offlinex");
  const boss = await loginAs(browser, PHONES.manager);
  await boss.goto("/sales");
  await boss.getByTestId("sales-file").setInputFiles(path);
  await expect(boss.getByRole("dialog")).toContainText("1 sale is added.");
  expect(await stockOf(p.id)).toBe(990);
  // The old computer comes back: nothing is saved two times.
  await line.mend(page.context());
  await expect(page.getByText(/on this computer/)).toHaveCount(0, { timeout: 20_000 });
  expect(await stockOf(p.id)).toBe(990);
});

test("two windows: only one sells, and the other one can take over", async ({ browser }) => {
  const p = await newProduct();
  const a = await loginAs(browser, PHONES.cashier);
  await counter(a);
  await a.getByTestId("find").fill(p.name);
  await a.getByTestId("find").press("Enter");
  await expect(a.getByTestId("cart-line")).toHaveCount(1);
  const b = await a.context().newPage();
  await b.goto("/sell");
  await expect(b.getByText("Sell is open in another window")).toBeVisible();
  await b.getByRole("button", { name: "Sell in this window" }).click();
  await expect(b.getByTestId("cart-line")).toHaveCount(1);
  await expect(a.getByText("Sell is open in another window")).toBeVisible();
  await b.getByTestId("pay").click();
  await b.getByTestId("finish").click();
  await expect(b.getByText(/is saved$/)).toBeVisible();
  await a.getByRole("button", { name: "Sell in this window" }).click();
  await expect(a.getByTestId("find")).toBeVisible();
  await expect(a.getByTestId("cart-line")).toHaveCount(0);
  await a.reload(); // a reload is not "another window"
  await expect(a.getByTestId("find")).toBeVisible();
});

test("two windows with the same open sale: it is sold one time, and nothing gets stuck", async ({ browser }) => {
  const p = await newProduct();
  const a = await loginAs(browser, PHONES.cashier);
  await counter(a);
  const add = async (w: Page) => {
    await w.getByTestId("find").fill(p.name);
    await w.getByTestId("find").press("Enter");
  };
  await add(a);
  await expect(a.getByTestId("cart-line")).toHaveCount(1);
  // The second window never shows the open sale, also not for a moment.
  const b = await a.context().newPage();
  await b.addInitScript(() => {
    const w = window as unknown as { shown: boolean };
    new MutationObserver(() => {
      if (document.querySelector('[data-testid="find"]')) w.shown = true;
    }).observe(document, { subtree: true, childList: true });
  });
  await b.goto("/sell");
  await expect(b.getByText("Sell is open in another window")).toBeVisible();
  expect(await b.evaluate(() => (window as unknown as { shown?: boolean }).shown)).toBeUndefined();
  // A browser that cannot know about other windows (no https): both show the same open sale.
  const c = await a.context().newPage();
  await c.addInitScript(() => Object.defineProperty(navigator, "locks", { value: undefined }));
  await c.goto("/sell");
  await expect(c.getByTestId("cart-line")).toHaveCount(1);
  await a.getByTestId("pay").click();
  await a.getByTestId("finish").click();
  await expect(a.getByText(/is saved$/)).toBeVisible();
  await add(c);
  await expect(c.getByTestId("cart-line").getByLabel(/how many$/)).toHaveValue("2");
  await c.getByTestId("pay").click();
  await c.getByTestId("finish").click();
  await expect(see(c, "finished in another window already")).toBeVisible();
  await c.keyboard.press("Escape");
  await expect(c.getByTestId("cart-line")).toHaveCount(0);
  await sellOne(c, p.name);
  await expect(c.getByText(/on this computer/)).toHaveCount(0);
  expect(await stockOf(p.id)).toBe(980);
});

test("log out without internet: the login really ends when the internet is back; other pages show what waits", async ({
  browser,
  line,
}) => {
  test.slow();
  const p = await newProduct();
  let page = await loginAs(browser, PHONES.cashier, { baseURL: line.url });
  const ctx = page.context();
  // An own login: this test really ends it, and the other tests share theirs.
  const own = (await loginWithCode(PHONES.cashier)).data.token as string;
  await ctx.addCookies([{ name: "pms_session", value: own, url: test.info().project.use.baseURL!, httpOnly: true }]);
  await counter(page);
  await line.cut(ctx);
  await sellOne(page, p.name);
  await page.getByRole("button", { name: /My account/ }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("heading", { name: "Sell without internet" })).toBeVisible();
  await expect(page.getByText(/1 sale waits here/)).toBeVisible();
  await line.mend(ctx);
  page = await newPage(ctx, page);
  await page.goto("/sell");
  await expect(page).toHaveURL(/\/login/);
  expect(await stockOf(p.id)).toBe(1000);
});

test("another worker starts with a PIN: later this person logs in with the own name", async ({ browser, line }) => {
  test.slow();
  await setPin(PHONES.cashier);
  await setPin(PHONES.pharmacist);
  const p = await newProduct();
  let page = await loginAs(browser, PHONES.pharmacist, { baseURL: line.url });
  const ctx = page.context();
  await counter(page);
  // The cashier uses the same computer, and is logged in when the internet stops.
  const own = (await loginWithCode(PHONES.cashier)).data.token as string;
  await ctx.addCookies([{ name: "pms_session", value: own, url: test.info().project.use.baseURL!, httpOnly: true }]);
  await page.reload();
  await expect(page.getByText(/This shift belongs to/)).toBeVisible();
  await line.cut(ctx);
  page = await newPage(ctx, page);
  await page.goto("/sell");
  await page.getByLabel("Your name").selectOption({ index: 1 });
  const name = await page.getByLabel("Your name").locator("option").nth(1).textContent();
  expect(name).not.toContain("Cashier");
  await start(page);
  await sellOne(page, p.name);
  const number = /Sale (\S+)/.exec((await page.getByText(/^Sale .* is saved$/).textContent())!)![1];
  // The news about who is logged in comes late. Before, the link then opened the account of the cashier.
  let letIn = () => {};
  const wait = new Promise<void>((ok) => (letIn = ok));
  await page.route("**/api/v1/sell/start", async (r) => {
    await wait;
    await r.continue();
  });
  await line.mend(ctx);
  await expect(page.getByText(/on this computer/)).toHaveCount(0, { timeout: 30_000 });
  const list = await call(await login(PHONES.manager), "GET", `/sales?page=1&q=${number}`);
  expect(list.data.sales[0]).toMatchObject({ userName: name, problem: false });
  await page.getByRole("link", { name: "open the whole system" }).click();
  await page.waitForTimeout(500);
  letIn();
  await expect(page).toHaveURL(/\/login/);
});

test("no internet, on a phone @phone", async ({ browser, line, contextOptions }) => {
  await setPin(PHONES.cashier);
  let page = await loginAs(browser, PHONES.cashier, { ...contextOptions, baseURL: line.url });
  const ctx = page.context();
  await counter(page);
  await line.cut(ctx);
  page = await newPage(ctx, page);
  await page.goto("/sell");
  await noSideScroll(page);
  await start(page);
  await expect(page.getByTestId("find")).toBeVisible();
  await noSideScroll(page);
});

test("the computer is switched off and on", async ({ browser, line }) => {
  test.slow();
  await setPin(PHONES.cashier);
  const p = await newProduct();
  const dir = mkdtempSync(join(tmpdir(), "counter-"));
  const open = async () => {
    const type = (browser as Browser).browserType();
    const ctx = await type.launchPersistentContext(dir, {
      baseURL: line.url,
      executablePath: type.name() === "chromium" ? process.env.PW_CHROMIUM_PATH : undefined,
    });
    return { ctx, page: ctx.pages()[0] ?? (await ctx.newPage()) };
  };
  try {
    let { ctx, page } = await open();
    await page.goto("/login");
    await page.getByLabel(/Phone/).fill(PHONES.cashier);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
    await counter(page);
    await line.cut(ctx);
    await sellOne(page, p.name);
    await ctx.close();
    ({ ctx, page } = await open());
    await page.goto("/sell");
    await start(page);
    await expect(page.getByText(/1 waits on this computer/)).toBeVisible();
    await sellOne(page, p.name);
    await ctx.close();
    await line.mend();
    ({ ctx, page } = await open());
    await page.goto("/sell"); // online again: the normal page
    await expect.poll(() => stockOf(p.id), { timeout: 30_000 }).toBe(980);
    await ctx.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("half an answer, or the login page of a Wi-Fi: the computer keeps selling, and nothing is lost", async ({
  browser,
}) => {
  test.slow();
  const p = await newProduct();
  // Safari lets a test change an answer only when the page has no service worker.
  const page = await loginAs(browser, PHONES.cashier, { serviceWorkers: "block" });
  await counter(page, false);
  for (const [text, type] of [
    ['{"start":{"now":"2026-12', "application/json"],
    ["<html>Welcome! Please accept our rules.</html>", "text/html"],
  ]) {
    const bad = (r: Route) => r.fulfill({ status: 200, contentType: type, body: text });
    await page.route("**/api/v1/sell/**", bad);
    await page.evaluate(() => window.dispatchEvent(new Event("online"))); // it asks for news now
    await page.waitForTimeout(500);
    await sellOne(page, p.name);
    await expect(page.getByText(/1 waits on this computer/)).toBeVisible();
    await page.unroute("**/api/v1/sell/**", bad);
    await page.reload();
    await expect(page.getByTestId("find")).toBeVisible();
    await expect(page.getByText(/waits on this computer/)).toHaveCount(0, { timeout: 30_000 });
  }
  expect(await stockOf(p.id)).toBe(980);
});

test("the disk of the computer is full: a sale is never sold two times, and never lost without a word", async ({
  browser,
}) => {
  test.slow();
  const p = await newProduct();
  const page = await loginAs(browser, PHONES.cashier, { serviceWorkers: "block" });
  await counter(page, false);
  /** From now on these parts of the memory of this computer say "full". */
  const full = (names: string[], how: ("put" | "add")[] = ["put"]) =>
    page.evaluate(
      ([names, how]) => {
        for (const k of how as ("put" | "add")[]) {
          const old = IDBObjectStore.prototype[k];
          IDBObjectStore.prototype[k] = function (value: unknown, key?: IDBValidKey) {
            if (names.includes(this.name)) throw new DOMException("Full.", "QuotaExceededError");
            return key === undefined ? old.call(this, value) : old.call(this, value, key);
          };
        }
      },
      [names, how] as [string[], string[]],
    );
  const again = async () => {
    await page.reload();
    await expect(page.getByTestId("find")).toBeVisible();
    await expect(page.getByText(/on this computer/)).toHaveCount(0, { timeout: 30_000 });
  };

  // 1. The server saved the sale, and then this computer cannot write the new stock.
  await full(["products"]);
  await sellOne(page, p.name);
  expect(await stockOf(p.id)).toBe(990);
  await again();
  expect(await stockOf(p.id)).toBe(990);

  // 2. No answer, and this computer cannot write "later".
  await page.route("**/api/v1/sell/**", (r) => r.abort());
  await full(["queue"]);
  await sellOne(page, p.name);
  await expect(page.getByText(/1 waits on this computer/)).toBeVisible();
  await page.unrouteAll();
  await again();
  expect(await stockOf(p.id)).toBe(980);

  // 3. Nothing can be written: it says so, and the sale stays open.
  await full(["kv", "queue", "receipts"], ["put", "add"]);
  await page.getByTestId("find").fill(p.name);
  await page.getByTestId("find").press("Enter");
  await page.getByTestId("pay").click();
  await page.getByTestId("finish").click();
  await expect(page.getByText(/This computer is full/)).toBeVisible();
  expect(await stockOf(p.id)).toBe(980);
  await again();
  await expect(page.getByTestId("cart-line")).toHaveCount(1);
});
