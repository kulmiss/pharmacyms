import { type Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { call, login } from "../api/helpers";
import { loginAs, noSideScroll, PHONES, see } from "./helpers";

/** A new product, made through the API. */
async function newProduct(more: object = {}) {
  const name = `Stocky ${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const r = await call(await login(PHONES.owner), "POST", "/products", {
    name,
    units: [
      { name: "box", size: 100, price: 100 },
      { name: "strip", size: 10, price: 11 },
      { name: "pill", size: 1, price: 1.2 },
    ],
    ...more,
  });
  return { id: r.data.product.id as string, name };
}
const receive = async (id: string, qty = 3) =>
  call(await login(PHONES.manager), "POST", "/deliveries", {
    lines: [{ productId: id, unitSize: 100, qty, cost: 60, batchNo: "B1", expiry: "2099-01-31" }],
  });
async function scan(page: Page, text: string) {
  await page.getByRole("combobox", { name: "Find a product" }).fill(text);
  await page.getByRole("combobox", { name: "Find a product" }).press("Enter");
}

test("receive a delivery, see it on the product, take some out @phone", async ({ browser, contextOptions }) => {
  const p = await newProduct();
  const page = await loginAs(browser, PHONES.manager, contextOptions);
  await page.goto("/stock/receive");
  await scan(page, p.name);
  const save = page.getByRole("button", { name: "Put in stock" });
  await save.click();
  await expect(see(page, /please type how many came/)).toBeVisible();
  await page.getByLabel("How many").fill("3");
  await page.getByLabel("Buying price for 1 box").fill("60");
  await page.getByLabel("Batch number").fill("AB12");
  await save.click();
  await expect(see(page, /Please type the expiry date of/)).toBeVisible();
  await page.getByRole("textbox", { name: "Expiry date" }).fill("03/2099");
  await noSideScroll(page);
  await save.click();
  await expect(page.getByRole("heading", { name: /^Delivery \d+/ })).toBeVisible();
  await expect(see(page, "180 KES")).toBeVisible();

  await page.goto(`/products/${p.id}`);
  await expect(see(page, /Batch AB12/)).toBeVisible();
  await page.getByRole("button", { name: "Take out" }).click();
  const w = page.getByRole("dialog");
  await w.getByLabel("Why?").selectOption("Broken");
  await w.getByLabel(/strips$/).fill("2");
  await w.getByRole("button", { name: "Take out" }).click();
  await expect(see(page, "2 boxes, 8 strips")).toBeVisible();
  await page.getByRole("tab", { name: "History" }).click();
  await expect(see(page, "Broken")).toBeVisible();
  await expect(
    see(page, "31 Mar 2099")
      .or(see(page, /2 boxes, 8 strips/))
      .first(),
  ).toBeVisible();
  await noSideScroll(page);
});

test("count a shelf with Enter, then the manager says yes @phone", async ({ browser, contextOptions }) => {
  const shelf = `Q${Date.now()}`;
  const [a, b] = [await newProduct({ shelf }), await newProduct({ shelf })];
  await receive(a.id);
  await receive(b.id);
  const worker = await loginAs(browser, PHONES.stock, contextOptions);
  await worker.goto("/stock/counts");
  await worker.getByRole("button", { name: "Start a count" }).click();
  await worker.getByLabel("Shelf place").fill(shelf);
  await worker.getByRole("dialog").getByRole("button", { name: "Start" }).click();
  await expect(worker.getByRole("heading", { name: new RegExp(shelf) })).toBeVisible();
  const box = (name: string) => worker.getByLabel(`${name}: boxes`).filter({ visible: true });
  await box(a.name).fill("3");
  await box(a.name).press("Enter");
  await expect(box(b.name)).toBeFocused(); // the next product
  await box(b.name).fill("2");
  await box(b.name).press("Enter");
  await expect(see(worker, "2 of 2")).toBeVisible();
  await expect(see(worker, "– 1 box")).toBeVisible();
  await noSideScroll(worker);
  await worker.getByRole("button", { name: "Send to the manager" }).click();
  await worker.getByRole("button", { name: "Yes, send" }).click();
  await expect(see(worker, "Waits for a manager")).toBeVisible();
  await expect(worker.getByRole("button", { name: "Yes, change the stock" })).toHaveCount(0);

  const boss = await loginAs(browser, PHONES.manager, contextOptions);
  await boss.goto(new URL(worker.url()).pathname);
  await boss.getByRole("button", { name: "Yes, change the stock" }).click();
  await boss.getByRole("dialog").getByRole("button", { name: "Yes, change the stock" }).click();
  await expect(see(boss, "Done")).toBeVisible();
  await boss.goto(`/products/${b.id}`);
  await expect(see(boss, "2 boxes")).toBeVisible();
});

test("send to another branch, less comes @phone", async ({ browser, contextOptions }) => {
  const p = await newProduct();
  await receive(p.id);
  const from = await loginAs(browser, PHONES.stock, contextOptions);
  await from.goto("/stock/transfers/new");
  await from.getByLabel("To branch").selectOption({ label: "Garden Road" });
  await scan(from, p.name);
  await from.getByLabel(/boxes$/).fill("4");
  await from.getByRole("button", { name: "Send", exact: true }).click();
  await expect(see(from, /there are only 3 boxes/)).toBeVisible();
  await from.getByLabel(/boxes$/).fill("2");
  await noSideScroll(from);
  await from.getByRole("button", { name: "Send", exact: true }).click();
  await expect(see(from, "On the way")).toBeVisible();
  await expect(from.getByRole("button", { name: "Receive", exact: true })).toHaveCount(0);

  const to = await loginAs(browser, PHONES.otherManager, contextOptions);
  await to.goto(new URL(from.url()).pathname);
  await to.getByRole("button", { name: "Other number" }).click();
  await to.getByLabel(/^Came: .*boxes$/).fill("1");
  await to.getByLabel("What happened?").fill("One box is missing");
  await noSideScroll(to);
  await to.getByRole("button", { name: "Receive", exact: true }).click();
  await expect(see(to, "Came: 1 box")).toBeVisible();
  await expect(see(to, "Received")).toBeVisible();
});

test("leaving a delivery that is not saved gives a warning", async ({ browser }) => {
  const p = await newProduct();
  const page = await loginAs(browser, PHONES.manager);
  await page.goto("/stock/receive");
  await scan(page, p.name);
  await expect(page.getByLabel("How many")).toBeFocused();
  await page.getByRole("link", { name: "Stock history" }).click();
  await expect(page.getByRole("dialog")).toContainText("The delivery is not saved yet.");
});
