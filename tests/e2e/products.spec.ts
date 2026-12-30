import { writeFileSync } from "fs";
import ExcelJS from "exceljs";
import { test, expect } from "./fixtures";
import { loginAs, noSideScroll, PHONES, see } from "./helpers";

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

test("Excel: a too big file, and a file that was changed after it was picked, get a clear answer", async ({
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
  await page.waitForTimeout(1100); // the clock of the file counts whole seconds
  ws.addRow([name(), "bottle", 90]);
  writeFileSync(path, Buffer.from(await wb.xlsx.writeBuffer()));
  await save.click();
  // Chrome does not read a changed file. Other browsers may read the new one.
  await expect(
    page.getByText(/^(The file was changed after you picked it\. Please pick it again\.|Saved: \d new products?.*)$/),
  ).toBeVisible();
  await expect(page.getByText(/internet/i)).toHaveCount(0);
});
