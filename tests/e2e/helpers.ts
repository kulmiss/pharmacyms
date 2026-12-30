import { expect, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { login, PASSWORD } from "../api/helpers";

export { PASSWORD, PHONES } from "../api/helpers";

/**
 * Open a new browser window that is logged in. Each person gets an own window (own cookies).
 * The login page itself is tested in login.spec.ts. Here the login goes through the API, so each test starts fast.
 */
export async function loginAs(
  browser: Browser,
  phone: string,
  options?: BrowserContextOptions,
  password = PASSWORD,
): Promise<Page> {
  const ctx = await browser.newContext(options);
  const token = await login(phone, password);
  const url = process.env.TEST_BASE_URL ?? "http://localhost:3100";
  await ctx.addCookies([{ name: "pms_session", value: token, url, httpOnly: true, sameSite: "Lax" }]);
  return ctx.newPage();
}

/** Slow internet: the page shows, but its code waits until the returned function is called. */
export async function slowCode(page: Page) {
  let letCodeIn = () => {};
  const wait = new Promise<void>((done) => (letCodeIn = done));
  await page.route(/\/_next\/static\/.*\.js/, async (r) => {
    await wait;
    await r.continue();
  });
  return letCodeIn;
}

/** Nothing sticks out of the screen to the right. */
export async function noSideScroll(page: Page) {
  const out = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(out, `${page.url()} is too wide`).toBeLessThanOrEqual(0);
}

/** The text that a person can see. A list is in the page two times: as a table (computer) and as cards (phone). */
export const see = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true }).first();

/**
 * The print window of the browser covers the page until a person closes it. No person here: in Firefox the test waited
 * for ever. So we only count how often something was printed.
 */
export const countPrints = (page: Page) =>
  page.context().addInitScript(() => {
    window.print = () => {
      const top = window.top as unknown as { prints?: number };
      top.prints = (top.prints ?? 0) + 1;
    };
  });
export const expectPrinted = (page: Page, times = 1) =>
  expect.poll(() => page.evaluate(() => (window as unknown as { prints?: number }).prints ?? 0)).toBe(times);

/** Types into "Find a product" and presses Enter. First it waits until the code of the page runs: before that, the box is
 * only a picture of a box, and a test types faster than any person. */
export async function scan(page: Page, text: string) {
  const box = page.getByRole("combobox", { name: "Find a product" });
  await expect.poll(() => box.evaluate((e) => Object.keys(e).some((k) => k.startsWith("__reactProps")))).toBe(true);
  await box.fill(text);
  await box.press("Enter");
}
