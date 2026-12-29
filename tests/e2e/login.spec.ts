import { test, expect } from "./fixtures";
import { PASSWORD, PHONES, slowCode } from "./helpers";

test("log in on slow internet: typed before the page is ready stays @phone", async ({ page }) => {
  const letCodeIn = await slowCode(page);
  await page.goto("/login", { waitUntil: "commit" });
  const phone = page.getByLabel("Phone number");
  await phone.fill(PHONES.cashier);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  const button = page.getByRole("button", { name: "Log in" });
  await expect(button).toBeDisabled();
  letCodeIn();
  await expect(button).toBeEnabled();
  await expect(phone).toHaveValue(PHONES.cashier);
  await button.click();
  await expect(page.getByRole("heading", { name: /^Hello/ })).toBeVisible();
});

test("empty boxes and a wrong password get a clear message", async ({ page }) => {
  await page.goto("/login");
  const button = page.getByRole("button", { name: "Log in" });
  await button.click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Phone number").fill("+254799999999");
  await page.getByLabel("Password", { exact: true }).fill("not-right-1");
  await button.click();
  await expect(page.getByText(/wrong/i)).toBeVisible();
});

test("a page address without login goes to the login page", async ({ page }) => {
  await page.goto("/workers");
  await expect(page).toHaveURL(/\/login/);
});
