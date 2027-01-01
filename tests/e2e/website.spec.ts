import { test, expect } from "./fixtures";
import { call, login } from "../api/helpers";
import { DEFAULT_WEBSITE } from "../../src/lib/website";
import { loginAs, noSideScroll, PHONES } from "./helpers";

// The website of the pharmacy: nobody is logged in here.
test("every page opens from the menu, and nothing is wider than the screen @phone", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  for (const path of ["/our-branches", "/about", "/"]) {
    const menu = page.getByRole("button", { name: "Menu", exact: true });
    if (await menu.isVisible()) await menu.click();
    await page.getByRole("navigation", { name: "Main menu" }).locator(`a[href="${path}"]`).click();
    await expect(page.locator('#site-nav a[aria-current="page"]')).toHaveAttribute("href", path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await noSideScroll(page);
  }
  expect(errors).toEqual([]);
});

test("the branches show address, opening hours and a phone link @phone", async ({ page }) => {
  await page.goto("/our-branches");
  await expect(page.getByRole("heading", { name: "Main Street" })).toBeVisible();
  await expect(page.getByText("12 Main Street, Nairobi")).toBeVisible();
  await expect(page.getByText(/Every day 8:00/)).toBeVisible();
  await expect(page.locator('a[href="tel:+254700100100"]').first()).toBeVisible();
});

test("the super admin changes About us: customers see it only after Publish", async ({
  browser,
  contextOptions,
}, info) => {
  // There is one website, so two windows of this test would change each other's words. One browser is enough.
  test.skip(info.project.name !== "desktop");
  const words = `We are here since 1998, ${Date.now()}.`;
  // Bug: customers saw "{company}", and the two lines as one.
  const review = { name: "Amina", city: "", text: "I like {company}.\nThey are kind." };
  await call(await login(PHONES.superAdmin), "PUT", "/website", { ...DEFAULT_WEBSITE, reviews: [review] });
  const page = await loginAs(browser, PHONES.superAdmin, contextOptions);
  await page.goto("/website");
  await page.getByRole("button", { name: "About us (its own page)" }).click();
  const part = page.locator("#part-about");
  await part.getByRole("textbox", { name: /^Text/ }).fill(`${words} {compani}`);
  await expect(part.getByText("The system does not know {compani}.")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Not saved" })).toBeVisible();
  await part.getByRole("textbox", { name: /^Text/ }).fill(words);
  await expect(page.getByText("Saved. Customers do not see it yet.")).toBeVisible();
  await noSideScroll(page);

  const look = page.getByRole("button", { name: "Preview", exact: true });
  if (await look.isVisible()) await look.click();
  await expect(page.frameLocator('iframe[title="Preview of the website"]').getByText(words)).toBeVisible();

  const customer = await (await browser.newContext(contextOptions)).newPage();
  await customer.goto("/about");
  await expect(customer.getByRole("heading", { name: "About us", level: 1 })).toBeVisible();
  await expect(customer.getByText(words)).toHaveCount(0);
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Published. Customers see the new page now.")).toBeVisible();
  await customer.reload();
  await expect(customer.getByText(words)).toBeVisible();
  await noSideScroll(customer);
  await customer.goto("/");
  const pharmacy = await customer.locator("footer .logo").innerText();
  expect(await customer.locator("blockquote").innerText()).toBe(`I like ${pharmacy}.\nThey are kind.`);
});

test.afterAll(async () => {
  const sa = await login(PHONES.superAdmin);
  await call(sa, "PUT", "/website", DEFAULT_WEBSITE);
  await call(sa, "POST", "/website/publish");
});
