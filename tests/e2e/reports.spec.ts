// Home and the reports, used like an owner on a computer and on a phone.
import { readFileSync } from "fs";
import { test, expect } from "./fixtures";
import { loginAs, noSideScroll, PHONES, see } from "./helpers";
import { REPORTS } from "../../src/modules/reports/kinds";

test("Home: what needs me now, and the numbers of today @phone", async ({ browser, contextOptions }) => {
  const page = await loginAs(browser, PHONES.owner, contextOptions);
  await page.goto("/");
  await expect(page.getByText("Sold today")).toBeVisible();
  await expect(page.getByText("Profit today")).toBeVisible();
  await noSideScroll(page);
  await page
    .getByTestId("waits")
    .getByText(/expired/)
    .click();
  await expect(page).toHaveURL(/\/stock\/expiry\?show=expired/);
  await page.goto("/");
  await page
    .getByTestId("waits")
    .getByText(/low or gone/)
    .click();
  await expect(page).toHaveURL(/\/stock\?show=low/);
});

test("Home of a cashier: only the own sales, no profit", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.cashier);
  await page.goto("/");
  await expect(page.getByText("You sold today")).toBeVisible();
  await expect(page.getByText("Profit today")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Reports" })).toHaveCount(0);
});

test("every report opens, and nothing is too wide @phone", async ({ browser, contextOptions }) => {
  test.slow();
  const page = await loginAs(browser, PHONES.owner, contextOptions);
  for (const r of REPORTS) {
    await page.goto(`/reports?report=${r.key}&days=30`);
    await expect(page.getByTestId("report").getByRole("heading", { name: r.label })).toBeVisible();
    await noSideScroll(page);
  }
});

test("pick dates, a branch, and save the files", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.owner);
  await page.goto("/reports");
  await page.getByRole("button", { name: "Sales by worker" }).click();
  await expect(see(page, "Carl Cashier")).toBeVisible();
  await expect(see(page, "Ben Cashier")).toBeVisible();
  await page.getByRole("combobox", { name: "Branch" }).selectOption({ label: "Garden Road" });
  await expect(page.getByTestId("report").getByText("Carl Cashier")).toHaveCount(0);
  await expect(see(page, "Ben Cashier")).toBeVisible();
  for (const [name, start] of [
    ["Excel", "PK"],
    ["PDF", "%P"],
  ]) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name }).click()]);
    expect(
      readFileSync(await file.path())
        .subarray(0, 2)
        .toString(),
    ).toBe(start);
  }
  // From after To: said at once, and nothing is asked from the server.
  await page.getByLabel("From", { exact: true }).fill("2026-12-20");
  await page.getByLabel(/^To/).fill("2026-12-10");
  await expect(page.getByText(/before the From date/)).toBeVisible();
  await page.getByLabel(/^Dates/).selectOption("yesterday");
  await expect(see(page, "Ben Cashier")).toBeVisible();
});

test("a long report can be moved with the keyboard", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.owner);
  await page.setViewportSize({ width: 1366, height: 600 });
  await page.goto("/reports?type=stock_value");
  const rows = page.locator("main .overflow-auto", { has: page.locator("table") }).first();
  await expect(rows).toHaveAttribute("tabindex", "0");
  await rows.focus();
  await page.keyboard.press("End");
  await expect.poll(() => rows.evaluate((e) => e.scrollTop)).toBeGreaterThan(20);
});
