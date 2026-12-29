import { test, expect } from "./fixtures";
import { noSideScroll } from "./helpers";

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
