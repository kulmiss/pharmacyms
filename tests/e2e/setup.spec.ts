import { testDb } from "../api/db";
import { test, expect } from "./fixtures";
import { loginAs, noSideScroll, PHONES } from "./helpers";

const KEYS = ["branding", "pharmacy", "tax", "calendar"];
const BRANCH = "Test first branch";
const CACHE = 5200; // the app keeps the settings for 5 seconds
let before: { key: string; value: unknown }[] = [];

test.beforeEach(async () => {
  before = await testDb.setting.findMany({ where: { key: { in: KEYS } } });
  await testDb.setting.deleteMany({ where: { key: "pharmacy" } });
  await new Promise((r) => setTimeout(r, CACHE));
});
test.afterEach(async () => {
  await testDb.setting.deleteMany({ where: { key: { in: KEYS } } });
  await testDb.setting.createMany({ data: before as never });
  await testDb.branch.deleteMany({ where: { name: BRANCH } });
  await new Promise((r) => setTimeout(r, CACHE));
});

test("a new pharmacy: the owner fills in one page and can start @phone", async ({ browser, contextOptions }) => {
  const page = await loginAs(browser, PHONES.owner, contextOptions);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Set up your pharmacy" })).toBeVisible();
  await noSideScroll(page);
  const save = page.getByRole("button", { name: "Save and start" });
  // Empty boxes: a clear message, and the page stays.
  await save.click();
  await expect(page.getByText(/name/i).first()).toBeVisible();
  await expect(page).toHaveURL(/\/setup/);
  await page.getByLabel("Name of the pharmacy").fill("Hill Pharmacy");
  await page.getByLabel("Country").selectOption({ label: "Uganda" });
  await expect(page.getByLabel("Kind of money")).toHaveValue("UGX");
  await expect(page.locator("[data-field=phoneCode]")).toHaveValue("+256");
  await page.getByLabel("Name of the branch").fill(BRANCH);
  await page.getByLabel("Address").fill("Hill Road 1");
  await page.getByLabel("Phone", { exact: true }).fill("0700 000 001");
  await save.click();
  await expect(page.getByRole("heading", { name: /^Hello/ })).toBeVisible({ timeout: 15_000 });
  expect(await testDb.branch.count({ where: { name: BRANCH } })).toBe(1);
});
