import { type Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { call, login } from "../api/helpers";
import { loginAs, noSideScroll, PHONES, see } from "./helpers";

const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
async function newProduct() {
  const name = `Buyable ${unique()}`;
  const r = await call(await login(PHONES.owner), "POST", "/products", {
    name,
    units: [
      { name: "box", size: 100, price: 100 },
      { name: "strip", size: 10, price: 11 },
    ].concat({ name: "pill", size: 1, price: 1.2 }),
  });
  return { id: r.data.product.id as string, name };
}
async function scan(page: Page, text: string) {
  await page.getByRole("combobox", { name: "Find a product" }).fill(text);
  await page.getByRole("combobox", { name: "Find a product" }).press("Enter");
}

test("order, receive a part, check the bill, pay it, give some back @phone", async ({ browser, contextOptions }) => {
  test.slow();
  const p = await newProduct();
  const supplier = `Supplier ${unique()}`;
  const page = await loginAs(browser, PHONES.owner, contextOptions);

  // An order, with a new supplier made on the same page.
  await page.goto("/buying/orders/new");
  await page.getByLabel("Branch").selectOption({ label: "Main Street" });
  await page.getByRole("button", { name: "Add supplier" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(supplier);
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("combobox", { name: "Supplier", exact: true })).not.toHaveValue("");
  await scan(page, p.name);
  await page.getByLabel("How many").fill("5");
  await page.getByLabel("Buying price for 1 box").fill("60");
  await expect(see(page, "Together 300 KES")).toBeVisible();
  await noSideScroll(page);
  await page.getByRole("button", { name: "Save order" }).click();
  await expect(page.getByRole("heading", { name: /^Order \d+/ })).toBeVisible();
  await expect(see(page, "Ordered")).toBeVisible();

  // Two of the five boxes come.
  await page.getByRole("button", { name: "Receive" }).click();
  await expect(page.getByLabel("How many")).toHaveValue("5");
  await page.getByLabel("How many").fill("2");
  await page.getByLabel("Bill number").fill("X-1");
  await page.getByLabel("Batch number").fill("LOT1");
  await page.getByRole("textbox", { name: "Expiry date" }).fill("03/2099");
  await noSideScroll(page);
  await page.getByRole("button", { name: "Put in stock" }).click();
  await expect(see(page, "A part is here")).toBeVisible();
  await expect(see(page, "2 boxes")).toBeVisible();

  // The bill is on the page of the supplier: pay a part of it.
  await page.goto("/buying/suppliers");
  await see(page, supplier).click();
  await expect(see(page, "Bill X-1")).toBeVisible();
  await page.getByRole("button", { name: "Pay", exact: true }).filter({ visible: true }).nth(1).click();
  const w = page.getByRole("dialog");
  await expect(w.getByLabel("How much (KES)")).toHaveValue("120");
  await w.getByLabel("How much (KES)").fill("50");
  await w.getByRole("button", { name: "Save payment" }).click();
  await expect(see(page, "70 KES")).toBeVisible();
  await noSideScroll(page);

  // One box goes back: the bill is 60 less.
  await see(page, "Bill X-1").click();
  await page.getByRole("link", { name: "Give back" }).click();
  await page.getByLabel(/boxes$/).fill("1");
  await expect(page.getByLabel(/The supplier gives us back/)).toHaveValue("60");
  await page.getByLabel("Why?").selectOption("Broken");
  await noSideScroll(page);
  await page.getByRole("button", { name: "Give back" }).click();
  await expect(see(page, "Broken")).toBeVisible();
  await expect(see(page, "10 KES")).toBeVisible(); // 120 - 50 - 60
});

test("the manager corrects the prices of a delivery of a stock worker", async ({ browser }) => {
  const p = await newProduct();
  const r = await call(await login(PHONES.stock), "POST", "/deliveries", {
    lines: [{ productId: p.id, unitSize: 100, qty: 2, cost: null, batchNo: "S1", expiry: "2099-01-31" }],
  });
  const worker = await loginAs(browser, PHONES.stock);
  await worker.goto(`/stock/deliveries/${r.data.delivery.id}`);
  await expect(see(worker, p.name)).toBeVisible();
  await expect(worker.getByText("Buying price")).toHaveCount(0);
  await expect(worker.getByRole("button", { name: "Correct" })).toHaveCount(0);

  const page = await loginAs(browser, PHONES.manager);
  await page.goto(`/stock/deliveries/${r.data.delivery.id}`);
  await expect(see(page, /Please check the prices/)).toBeVisible();
  await page.getByRole("button", { name: "Correct" }).click();
  await page.getByLabel(`${p.name}: buying price for 1 box`).fill("65.50");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(see(page, "131 KES")).toBeVisible();
  await expect(page.getByText(/Please check the prices/)).toHaveCount(0);
  await page.goto(`/products/${p.id}`);
  await page.getByRole("tab", { name: "Buying prices" }).click();
  await expect(see(page, "65.50 KES for 1 box")).toBeVisible();
});

test("pick products in What to buy and make an order", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.manager);
  await page.goto("/stock/buy");
  const row = page.getByRole("row").nth(1);
  const name = (await row.getByRole("link").innerText()).trim();
  await row.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Make an order" }).click();
  await expect(see(page, `1. ${name}`)).toBeVisible();
  await expect(page.getByLabel("How many")).not.toHaveValue("");
});
