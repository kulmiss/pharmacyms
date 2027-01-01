import { writeFileSync } from "fs";
import ExcelJS from "exceljs";
import { call, login } from "../api/helpers";
import { test, expect } from "./fixtures";
import { loginAs, noSideScroll, PHONES, see, slowCode } from "./helpers";

const name = () => `Browser ${Date.now()}`;

test("the owner adds a product with box, strip, pill and changes a price @phone", async ({
  browser,
  contextOptions,
}) => {
  const page = await loginAs(browser, PHONES.owner, contextOptions);
  const product = name();
  await page.goto("/products");
  await page.getByRole("button", { name: "Add product" }).click();
  const form = page.getByRole("dialog");
  // Empty name: a clear message, and the window stays.
  await form.getByRole("button", { name: "Save" }).click();
  await expect(see(page, "Please type the name of the product.")).toBeVisible();
  await form.getByLabel("Name", { exact: true }).fill(product);
  await form.getByLabel(/General medicine name/).fill("Paracetamol");
  await form.getByLabel("Strength").fill("500 mg");
  const price = form.getByLabel("Price (KES)");
  await price.nth(0).fill("100");
  await price.nth(1).fill("11");
  await price.nth(2).fill("1.20");
  await expect(form.getByText("1 box = 10 strips = 100 pills.")).toBeVisible();
  // A scanner types the code and presses Enter: the form must not be saved by that.
  await form
    .getByLabel(/Barcode/)
    .first()
    .fill(`77${Date.now()}`);
  await form
    .getByLabel(/Barcode/)
    .first()
    .press("Enter");
  await expect(form).toBeVisible();
  await noSideScroll(page);
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: `${product} 500 mg` })).toBeVisible();
  await expect(see(page, "1 box = 10 strips")).toBeVisible();

  await page.getByRole("button", { name: "Change", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Price (KES)").nth(1).fill("12.50");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(see(page, "12.50 KES")).toBeVisible();
  await expect(see(page, "11 KES")).toBeVisible(); // the old price, in the history
});

test("two people change the same product: the second one is asked to look again", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.owner);
  const product = name();
  const owner = await login(PHONES.owner);
  const made = await call(owner, "POST", "/products", {
    kind: "OTHER",
    name: product,
    units: [{ name: "piece", size: 1, price: 5, sell: true }],
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  const p = made.data.product;
  await page.goto(`/products/${p.id}`);
  await page.getByRole("button", { name: "Change", exact: true }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Maker").fill("Maker two");
  // A coworker gives it a shelf. Then this person looks at another window and comes back: the page loads by itself.
  const other = await call(owner, "PUT", `/products/${p.id}`, {
    product: {
      kind: "OTHER",
      name: product,
      shelf: "Shelf of the coworker",
      units: p.units.map((u: Record<string, unknown>) => ({ id: u.id, name: u.name, size: 1, price: 5, sell: true })),
    },
    seen: p.updatedAt,
  });
  expect(other.status, JSON.stringify(other.data)).toBe(200);
  const fresh = page.waitForResponse((r) => r.url().endsWith(`/api/v1/products/${p.id}`) && r.ok());
  await page.waitForTimeout(5100); // the page asks again at most every 5 seconds
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await fresh;
  await expect(see(page, "Shelf of the coworker")).toBeVisible();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(see(page, "Someone else changed this product a moment ago.")).toBeVisible();
});

test("a big unit that costs more than its parts gives a warning", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.owner);
  await page.goto("/products");
  await page.getByRole("button", { name: "Add product" }).click();
  const price = page.getByRole("dialog").getByLabel("Price (KES)");
  await price.nth(0).fill("1000");
  await price.nth(1).fill("11");
  await expect(see(page, "Please check: 1 box costs 1,000 KES, but 10 strips cost 110 KES.")).toBeVisible();
});

test("a stock worker adds a product but cannot type a price; a cashier only looks", async ({ browser }) => {
  const stock = await loginAs(browser, PHONES.stock);
  await stock.goto("/products");
  await stock.getByRole("button", { name: "Add product" }).click();
  await expect(stock.getByRole("dialog").getByLabel("Price (KES)").first()).toBeDisabled();
  const cashier = await loginAs(browser, PHONES.cashier);
  await cashier.goto("/products");
  await expect(see(cashier, "Amlodem 5 mg")).toBeVisible();
  await expect(cashier.getByRole("button", { name: "Add product" })).toHaveCount(0);
  await cashier.goto("/products/import");
  await expect(see(cashier, "You are not allowed to open this page")).toBeVisible();
});

test("search with a typing mistake, and the filters @phone", async ({ browser, contextOptions }) => {
  const page = await loginAs(browser, PHONES.cashier, contextOptions);
  await page.goto("/products");
  await page.getByPlaceholder("Search by name, medicine or barcode").fill("paracetmol");
  await expect(see(page, "Painex 500 mg")).toBeVisible();
  await expect(page.getByText("Amlodem 5 mg").filter({ visible: true })).toHaveCount(0);
  await page.getByPlaceholder("Search by name, medicine or barcode").fill("");
  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByLabel("Type").selectOption("BABY");
  await expect(see(page, "Baby Wipes")).toBeVisible();
  await expect(page.getByText("Amlodem 5 mg").filter({ visible: true })).toHaveCount(0);
});

test("Excel: mistakes first, then only the good lines are saved @phone", async ({ browser, contextOptions }) => {
  const page = await loginAs(browser, PHONES.owner, contextOptions);
  const good = name();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Products");
  ws.addRow(["Name", "Unit 1", "Price of unit 1"]);
  ws.addRow([good, "bottle", 80]);
  ws.addRow([`${good} bad`, "bottle", "cheap"]);
  await page.goto("/products/import");
  await page.getByLabel("Excel file").setInputFiles({
    name: "products.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(await wb.xlsx.writeBuffer()),
  });
  await expect(see(page, "The price must be a number.")).toBeVisible();
  const save = page.getByRole("button", { name: "Save 1 product" });
  await expect(save).toBeDisabled();
  await page.getByLabel(/Save the good lines now/).check();
  await save.click();
  await expect(see(page, "Saved: 1 new product, 0 changed.")).toBeVisible();
  await noSideScroll(page);
});

test("Excel: a too big file gets a clear answer, and the file that was checked is the one that is saved", async ({
  browser,
}, info) => {
  const page = await loginAs(browser, PHONES.owner);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Products");
  ws.addRow(["Name", "Unit 1", "Price of unit 1"]);
  ws.addRow([name(), "bottle", 80]);
  const good = Buffer.from(await wb.xlsx.writeBuffer());
  const path = info.outputPath("my products.xlsx");
  await page.goto("/products/import");
  // Before: "Is the internet working?" or "Something went wrong".
  writeFileSync(path, Buffer.concat([good, Buffer.alloc(9_000_000)]));
  await page.getByLabel("Excel file").setInputFiles(path);
  await expect(page.getByText("The file is too big (6 MB max).")).toBeVisible();
  writeFileSync(path, good);
  await page.getByLabel("Excel file").setInputFiles(path);
  const save = page.getByRole("button", { name: "Save 1 product" });
  await expect(save).toBeEnabled();
  await page.waitForTimeout(1100); // the time of the file counts whole seconds
  ws.addRow([name(), "bottle", 90]);
  writeFileSync(path, Buffer.from(await wb.xlsx.writeBuffer()));
  await save.click();
  // The file that was checked is saved. Before, Firefox waited for ever and Safari said "No connection".
  await expect(see(page, "Saved: 1 new product, 0 changed.")).toBeVisible();
});

// Bug: React empties such a box only when the page changes. The list came after 2 seconds, and then the search vanished.
test("a search typed before the page works stays, also when the list comes late", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.manager);
  const letCodeIn = await slowCode(page);
  await page.route("**/api/v1/products?*", async (r) => {
    await new Promise((ok) => setTimeout(ok, 2000));
    await r.continue().catch(() => {});
  });
  await page.goto("/products", { waitUntil: "commit" });
  const box = page.getByPlaceholder("Search by name, medicine or barcode");
  await box.fill("paracetmol");
  letCodeIn();
  await expect(page).toHaveURL(/q=paracetmol/);
  await expect(see(page, "Painex 500 mg")).toBeVisible({ timeout: 10_000 });
  await expect(box).toHaveValue("paracetmol");
});

// Bug: only text boxes were typed again. A list went back to "All", a note was empty, and of 2 dates only one stayed.
test("dates, a list and a note filled in before the page works stay", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.owner);
  const letCodeIn = await slowCode(page);
  await page.goto("/reports", { waitUntil: "commit" });
  await page.getByLabel("From").fill("2026-12-05");
  await page.getByLabel("To", { exact: true }).fill("2026-12-06");
  letCodeIn();
  await expect(page).toHaveURL(/from=2026-12-05&to=2026-12-06/);

  const second = await loginAs(browser, PHONES.owner);
  const letItIn = await slowCode(second);
  await second.goto("/sales", { waitUntil: "commit" });
  const how = second.locator("main select").first();
  const value = await how.locator("option").last().getAttribute("value");
  await how.selectOption(value);
  letItIn();
  await expect(second).toHaveURL(new RegExp(`=${value}`));
  await expect(how).toHaveValue(value!);

  const third = await loginAs(browser, PHONES.manager);
  const letAllIn = await slowCode(third);
  await third.goto("/stock/receive", { waitUntil: "commit" });
  await third.locator("main textarea").fill("Two boxes were open.");
  letAllIn();
  await third.waitForFunction(() => {
    const box = document.querySelector("main textarea")!;
    const key = Object.keys(box).find((k) => k.startsWith("__reactProps"));
    return !!key && (box as unknown as Record<string, { value: string }>)[key].value === "Two boxes were open.";
  });
});

// The same at many moments of the start.
test("a search typed while the page starts stays, and it searches", async ({ browser }) => {
  test.setTimeout(120_000);
  const label = "Search by name, medicine or barcode";
  const lost: string[] = [];
  for (let i = 0; i < 16; i++) {
    const page = await loginAs(browser, PHONES.manager);
    // Even: some time after the box is on the screen. Odd: some time after React has put its mark on it.
    await page.addInitScript(`{
      const ports = new MessageChannel();
      let since = 0;
      ports.port1.onmessage = () => {
        const box = document.querySelector('[aria-label="${label}"]');
        const mark = box && Object.keys(box).some((k) => k.startsWith("__reactProps"));
        if (box && (mark || ${i % 2 === 0})) since ||= performance.now();
        if (!since || performance.now() - since < ${i % 2 ? i : i * 12}) return ports.port2.postMessage(0);
        window.typedAt = "mark " + mark + ", menu " + !window.typedEarly;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(box, "paracetmol");
        box.dispatchEvent(new Event("input", { bubbles: true }));
      };
      ports.port2.postMessage(0);
    }`);
    await page.goto("/products");
    const ok = await page.waitForURL(/q=paracetmol/, { timeout: 5000 }).then(
      () => true,
      () => false,
    );
    const text = await page.getByLabel(label).inputValue();
    if (!ok || text !== "paracetmol") lost.push(`${i}: ${await page.evaluate("window.typedAt")}, box "${text}"`);
    await page.context().close();
  }
  expect(lost).toEqual([]);
});
