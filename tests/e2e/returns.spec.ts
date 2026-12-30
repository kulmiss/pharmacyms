// Take back, cancel a sale and money out, used like a real worker.
import { test, expect } from "./fixtures";
import { call, login } from "../api/helpers";
import { countPrints, expectPrinted, loginAs, noSideScroll, PHONES, see } from "./helpers";
import type { Page } from "@playwright/test";

const PIN = "2580";
async function newProduct() {
  const name = `Backy ${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const r = await call(await login(PHONES.owner), "POST", "/products", {
    name,
    units: [
      { name: "strip", size: 10, price: 11 },
      { name: "pill", size: 1, price: 1.2 },
    ],
  });
  const d = await call(await login(PHONES.manager), "POST", "/deliveries", {
    kind: "START",
    lines: [{ productId: r.data.product.id, unitSize: 10, qty: 10, cost: 6, batchNo: "K1", expiry: "2099-01-31" }],
  });
  expect(d.status, JSON.stringify(d.data)).toBe(200);
  return name;
}
/** Sells 1 strip on a new computer. Gives the receipt number. */
async function sellOne(page: Page, name: string) {
  await page.goto("/sell");
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByLabel(/Money in the cash box now/).fill("100");
  await page.getByRole("button", { name: "Open the shift" }).click();
  await page.getByTestId("find").fill(name);
  await expect(page.getByTestId("result").first()).toContainText(name);
  await page.getByTestId("find").press("Enter");
  await page.getByTestId("pay").click();
  await page.getByTestId("finish").click();
  return /Sale (\S+)/.exec((await page.getByText(/^Sale .* is saved$/).textContent())!)![1];
}
async function openSale(page: Page, number: string) {
  await page.goto(`/sales?q=${number}`);
  await see(page, number).click();
  await expect(page.getByRole("heading", { name: `Sale ${number}` })).toBeVisible();
}

test("a pharmacist takes 4 pills back with the yes of a manager, and puts them on sale again @phone", async ({
  browser,
  contextOptions,
}) => {
  test.slow();
  const name = await newProduct();
  const page = await loginAs(browser, PHONES.pharmacist, contextOptions);
  await countPrints(page);
  const number = await sellOne(page, name);
  await openSale(page, number);
  await page.getByRole("button", { name: "Take back" }).click();
  const w = page.getByRole("dialog");
  await w.getByLabel(`${name}: pills`).fill("11");
  await w.getByLabel(/Why does it come back/).fill("Wrong medicine");
  await w.getByLabel(/^Manager/).selectOption({ label: "Mark Manager" });
  await w.getByLabel("PIN of the manager").fill(PIN);
  await w.getByRole("button", { name: "Take back" }).click({ force: true });
  await w.getByLabel(`${name}: pills`).fill("4");
  await expect(w.getByTestId("give-back")).toContainText("4.40 KES");
  await noSideScroll(page);
  await w.getByRole("button", { name: "Give 4.40 KES back" }).click();
  await expect(page.getByTestId("return")).toContainText("Mark Manager said yes");
  await expect(page.getByTestId("return")).toContainText("4 pills");
  await expect(page.getByTestId("return")).toContainText("Waits");
  await noSideScroll(page);
  await page.getByTestId("return").getByRole("button", { name: "Print" }).click();
  const paper = page.frameLocator("iframe[data-receipt]").locator("body");
  await expect(paper).toContainText("RETURN");
  await expect(paper).toContainText("Given back");
  await expectPrinted(page);

  await page.goto(`/returns?q=${encodeURIComponent(name)}`);
  await see(page, "Sell again").click();
  await expect(page.getByRole("dialog")).toContainText("Only do this when the pack is closed");
  await page.getByRole("dialog").getByRole("button", { name: "Sell again" }).click();
  await expect(see(page, "On sale again")).toBeVisible();
  await noSideScroll(page);
});

test("a cashier cancels a sale with the PIN of a manager; after that the cash box is right", async ({ browser }) => {
  test.slow();
  const name = await newProduct();
  const page = await loginAs(browser, PHONES.cashier);
  const number = await sellOne(page, name);
  await openSale(page, number);
  await expect(page.getByRole("button", { name: "Take back" })).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel the sale" }).click();
  const w = page.getByRole("dialog");
  await w.getByLabel("Why?").fill("Typed two times");
  await w.getByLabel(/^Manager/).selectOption({ label: "Mark Manager" });
  await w.getByLabel("PIN of the manager").fill("1379");
  await w.getByRole("button", { name: "Cancel the sale" }).click();
  await expect(page.getByText("The PIN is wrong.")).toBeVisible();
  await w.getByLabel("PIN of the manager").fill(PIN);
  await w.getByRole("button", { name: "Cancel the sale" }).click();
  await expect(page.getByText(/Mark Manager cancelled this sale/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel the sale" })).toHaveCount(0);
  await page.goto("/sell");
  await page.getByRole("button", { name: "Close the shift" }).click();
  await page.getByLabel(/Count all the money/).fill("100");
  await page.getByRole("dialog").getByRole("button", { name: "Close the shift" }).click();
  await expect(page.getByTestId("difference")).toHaveText("The cash is right");
});

test("slow internet: nobody can save before the list of cash boxes is here", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.manager);
  let letIn = () => {};
  const wait = new Promise<void>((ok) => (letIn = ok));
  await page.route("**/shifts/boxes*", async (r) => {
    await wait;
    await r.continue();
  });
  await page.goto("/money-out");
  await page.getByRole("button", { name: "Write down money out" }).click();
  const w = page.getByRole("dialog");
  await expect(w.getByRole("button", { name: "Save" })).toBeDisabled();
  letIn();
  await expect(w.getByRole("button", { name: "Save" })).toBeEnabled();
});

test("money out: write it down, and take a wrong line back @phone", async ({ browser, contextOptions }) => {
  const what = `Tea ${Date.now()}`;
  const page = await loginAs(browser, PHONES.manager, contextOptions);
  await page.goto("/money-out");
  await page.getByRole("button", { name: "Write down money out" }).click();
  const w = page.getByRole("dialog");
  await w.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Please type how much.")).toBeVisible();
  await w.getByLabel(/^How much/).fill("7.50");
  await w.getByLabel("What for?").fill(what);
  await w.getByLabel("From which cash box?").selectOption("");
  await noSideScroll(page);
  await w.getByRole("button", { name: "Save" }).click();
  const search = page.getByPlaceholder("Search by reason or worker");
  await search.fill(what);
  await expect(search).toHaveValue(what); // the window that closes at this moment does not take the text away
  await expect(page).toHaveURL(/q=Tea/);
  await expect(search).toHaveValue(what);
  await expect(see(page, what)).toBeVisible();
  await expect(see(page, "7.50 KES")).toBeVisible();
  await expect(see(page, /Showing 1 to 1 of 1/)).toBeVisible();
  await noSideScroll(page);
  await see(page, "Take back").click();
  await w.getByLabel("Why?").fill("Typed wrong");
  await w.getByRole("button", { name: "Yes, take back" }).click();
  await expect(see(page, /Typed wrong/)).toBeVisible();
});

test("a window that closes does not take the cursor away from the box where the person types", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.manager);
  await page.goto("/money-out");
  await page.getByRole("button", { name: "Write down money out" }).click();
  const w = page.getByRole("dialog");
  await w.getByLabel(/^How much/).fill("2");
  await w.getByLabel("What for?").fill("Soap");
  await w.getByLabel("From which cash box?").selectOption("");
  let letIn = () => {};
  const wait = new Promise<void>((ok) => (letIn = ok));
  await page.route("**/api/v1/money-out", async (r) => {
    await wait;
    await r.continue();
  });
  await w.getByRole("button", { name: "Save" }).click();
  const search = page.getByPlaceholder("Search by reason or worker");
  await search.focus(); // the window is still there for a moment
  letIn();
  await expect(w).toHaveCount(0);
  await page.waitForTimeout(200);
  await page.keyboard.type("Soap");
  await expect(search).toHaveValue("Soap");
});

test("after a window closes, the cursor is on the button again", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.manager);
  await page.goto("/money-out");
  const open = page.getByRole("button", { name: "Write down money out" });
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(open).toBeFocused();
});
