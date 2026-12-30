import type { Page } from "@playwright/test";
import { NAV } from "../../src/components/nav";
import { call, login, newWorker } from "../api/helpers";
import { testDb } from "../api/db";
import { test, expect } from "./fixtures";
import { loginAs, noSideScroll, PHONES } from "./helpers";

const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

/** Boxes and buttons that a screen reader cannot say, because they have no name. */
const noName = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLInputElement>("button, a[href], input, select, textarea")]
      .filter((e) => e.offsetParent && !e.closest("[aria-hidden=true]"))
      .filter((e) => !["aria-label", "aria-labelledby", "title", "placeholder"].some((a) => e.getAttribute(a)))
      .filter((e) => !e.textContent?.trim() && !e.labels?.length && !e.querySelector("img[alt]:not([alt=''])"))
      .map((e) => e.outerHTML.slice(0, 150)),
  );

// Every page of the menu opens for every kind of worker: no error, and nothing is wider than the screen.
for (const who of ["superAdmin", "owner", "manager", "pharmacist", "cashier", "stock", "accountant"] as const)
  test(`${who}: every page of the menu opens @phone`, async ({ browser, contextOptions }) => {
    test.setTimeout(180_000);
    const page = await loginAs(browser, PHONES[who], contextOptions);
    const errors: string[] = [];
    // Safari says this when the test goes to the next page while this one still asks for something in the background.
    // It is no error: all these addresses are our own, and the next page asks again.
    const stopped = /localhost:\d+\/\S+ due to access control checks/;
    page.on("pageerror", (e) => !stopped.test(e.message) && errors.push(`${page.url()}: ${e.message}`));
    page.on("response", (r) => r.status() >= 500 && errors.push(`${r.url()}: ${r.status()}`));
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /^Hello/ })).toBeVisible();
    const all = NAV.flatMap((g) => g.items.map((i) => i.href));
    // The links that this worker has on the page (side menu, or the buttons on Home on a phone).
    const mine = await page.evaluate(() =>
      [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")!),
    );
    const open = all.filter((h) => mine.includes(h));
    expect(open.length).toBeGreaterThan(0);
    for (const href of open) {
      await page.goto(href);
      await expect(page.getByRole("heading").first()).toBeVisible();
      await expect(page.locator(".animate-pulse")).toHaveCount(0);
      await noSideScroll(page);
      errors.push(...(await noName(page)).map((x) => `${href}: no name: ${x}`));
    }
    expect(errors).toEqual([]);
  });

test("a cashier who types the address of a page of the owner sees no settings", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.cashier);
  for (const path of ["/settings", "/roles", "/workers", "/system"]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: /^(Save|Add worker|Make a role|Update now)$/ })).toHaveCount(0);
    await expect(
      page.getByText(/not allowed|no permission|may not|cannot open|can not open|not for you/i).first(),
    ).toBeVisible();
  }
});

test("the ? at the top opens the help of this page first @phone", async ({ browser, contextOptions }) => {
  const page = await loginAs(browser, PHONES.manager, contextOptions);
  await page.goto("/stock/expiry");
  await page.getByRole("link", { name: "Help for this page" }).click();
  const here = page.getByRole("region", { name: "For the page you were on" });
  await expect(here.getByText("Expiry dates", { exact: true })).toBeVisible();
  await expect(here.getByRole("link", { name: /Open Expiry/ }).first()).toBeVisible(); // it is open, no press needed
  await noSideScroll(page);
});

test("a very long name without a space does not make a page wider than the screen @phone", async ({
  browser,
  contextOptions,
}) => {
  const owner = await login(PHONES.owner);
  const long = (what: string, n: number) => (what + unique() + "abcdefghijklmnop".repeat(10)).slice(0, n);
  const supplier = await call(owner, "POST", "/suppliers", { name: long("Supplier", 80) });
  const product = await call(owner, "POST", "/products", {
    name: long("Product", 80),
    units: [{ name: "bottle", size: 1, price: 9_999_999 }],
  });
  const delivery = await call(await login(PHONES.manager), "POST", "/deliveries", {
    supplierId: supplier.data.supplier.id,
    billNo: long("B", 40),
    lines: [
      {
        productId: product.data.product.id,
        unitSize: 1,
        qty: 1,
        cost: 5,
        batchNo: long("B", 40),
        expiry: "2099-01-31",
      },
    ],
  });
  expect(delivery.status, JSON.stringify(delivery.data)).toBeLessThan(300);
  const worker = await newWorker(["cashier"]);
  const named = await call(owner, "PATCH", `/users/${worker.id}`, { name: long("Worker", 60) });
  expect(named.status, JSON.stringify(named.data)).toBe(200);
  const page = await loginAs(browser, PHONES.owner, contextOptions);
  for (const path of [
    `/buying/suppliers/${supplier.data.supplier.id}`,
    `/products/${product.data.product.id}`,
    `/stock/deliveries/${delivery.data.delivery.id}`,
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading").filter({ visible: true }).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await noSideScroll(page);
  }
  const his = await loginAs(browser, worker.phone, contextOptions, worker.password);
  await his.goto("/");
  await expect(his.getByRole("heading", { name: /^Hello, Worker/ })).toBeVisible();
  await noSideScroll(his);
});

// Bug: when a picture arrived, the form went back to how it was when the picture was picked. What was typed in between
// was lost, and of two pictures only the last one stayed.
test("slow internet: what is typed while a picture is on its way stays", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.superAdmin);
  await page.goto("/settings");
  const slogan = page.getByLabel("Slogan");
  await expect(slogan).toBeVisible();
  let n = 0;
  await page.route("**/api/v1/uploads*", async (r) => {
    await new Promise((ok) => setTimeout(ok, 1000 * ++n));
    await r.continue();
  });
  const picture = {
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  };
  const files = page.locator("input[type=file]");
  await files.nth(0).setInputFiles(picture);
  await files.nth(1).setInputFiles(picture);
  await slogan.fill("Typed while it uploads");
  await expect(page.getByText("Uploading...")).toHaveCount(2);
  await expect(page.getByText("Uploading...")).toHaveCount(0);
  await expect(slogan).toHaveValue("Typed while it uploads");
  await expect(page.locator("main").getByRole("button", { name: "Remove", exact: true })).toHaveCount(2);
});

// Bug: a role with only a part of the rights saw "You are not allowed" in the middle of a page that it may open.
test("a worker who sees shifts but no sales; and one who has shifts but does not sell", async ({ browser }) => {
  const w = await newWorker(["cashier"]);
  const mine = await testDb.role.create({
    data: { name: `Part ${w.phone}`, permissions: ["shifts.view", "shifts.do", "products.view"] },
  });
  await testDb.user.update({ where: { id: w.id }, data: { roles: { set: [{ id: mine.id }] } } });
  const page = await loginAs(browser, w.phone, undefined, w.password);
  const refused: string[] = [];
  page.on("response", (r) => void (r.status() === 403 && refused.push(r.url())));
  await page.goto("/shifts");
  await page.locator("tbody tr").first().click();
  await expect(page.getByText("Cash box", { exact: true })).toBeVisible();
  await page.goto("/sell");
  await expect(page.getByText("Nobody sells on this computer yet")).toBeVisible();
  expect(refused).toEqual([]);
});
