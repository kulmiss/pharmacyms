// The selling page, used like a real cashier: keyboard, payment, hold, manager, expired products, and no internet.
import type { Browser, BrowserContextOptions, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { testDb } from "../api/db";
import { branch, call, login } from "../api/helpers";
import { countPrints, expectPrinted, loginAs, noSideScroll, PASSWORD, PHONES, see } from "./helpers";

const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
/** A product in Main Street: box 100, strip 11, pill 1.20. */
async function newProduct(
  more: { name?: string; generic?: string; paper?: boolean; expiry?: string; qty?: number } = {},
) {
  const name = more.name ?? `Sellable ${unique()}`;
  const barcode = `9${Math.random().toString().slice(2, 14).padEnd(12, "0")}`;
  const r = await call(await login(PHONES.owner), "POST", "/products", {
    name,
    generic: more.generic ?? "",
    needsPaper: !!more.paper,
    units: [
      { name: "box", size: 100, price: 100, barcode },
      { name: "strip", size: 10, price: 11 },
      { name: "pill", size: 1, price: 1.2 },
    ],
  });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  const id = r.data.product.id as string;
  if (more.qty !== 0) {
    const d = await call(await login(PHONES.manager), "POST", "/deliveries", {
      kind: "START",
      lines: [
        {
          productId: id,
          unitSize: 1,
          qty: more.qty ?? 345,
          cost: 0.6,
          batchNo: "E1",
          expiry: more.expiry ?? "2099-01-31",
        },
      ],
    });
    expect(d.status, JSON.stringify(d.data)).toBe(200);
  }
  return { id, name, barcode };
}
const stockOf = async (id: string) => {
  const main = (await branch("Main Street")).id;
  const r = await call(await login(PHONES.manager), "GET", `/stock/product/${id}?branchId=${main}`);
  return (r.data.batches as { qty: number }[]).reduce((n, b) => n + b.qty, 0);
};
/** A new computer with an open shift. */
async function counter(browser: Browser, options?: BrowserContextOptions, who = PHONES.cashier): Promise<Page> {
  const page = await loginAs(browser, who, options);
  await countPrints(page);
  await page.goto("/sell");
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByLabel(/Money in the cash box now/).fill("100");
  await page.getByRole("button", { name: "Open the shift" }).click();
  await expect(page.getByTestId("find")).toBeVisible();
  return page;
}
const find = (page: Page) => page.getByTestId("find");
async function add(page: Page, name: string) {
  await find(page).fill(name);
  await expect(page.getByTestId("result").first()).toContainText(name);
  await find(page).press("Enter");
  await expect(page.getByTestId("cart-line").filter({ hasText: name })).toBeVisible();
}
/** The sale is saved. Gives its number. */
async function paid(page: Page) {
  const line = page.getByText(/^Sale [A-Z]+-\d{6} is saved$/);
  await expect(line).toBeVisible();
  return (await line.innerText()).split(" ")[1];
}

test("a whole sale with the keyboard, the receipt, and closing the shift", async ({ browser }) => {
  test.slow();
  const word = `qz${unique().slice(-8)}`;
  const p = await newProduct({ name: `Kwikmed ${word}` });
  const page = await counter(browser);
  // Typing works at once, without a click. One letter is wrong.
  await page.keyboard.type(`kwikmde ${word}`);
  await expect(page.getByTestId("result")).toHaveCount(1);
  await page.keyboard.press("Enter"); // a strip
  await page.keyboard.press("+"); // two strips
  await expect(page.getByTestId("total")).toHaveText("22 KES");
  await page.keyboard.type(p.name);
  await page.keyboard.press("ArrowRight"); // the next smaller unit: pill
  await page.keyboard.press("Enter");
  await page.keyboard.press("F2");
  await page.keyboard.type("4");
  await expect(page.getByTestId("total")).toHaveText("26.80 KES");
  await page.keyboard.press("F9");
  await page.keyboard.type("50");
  await expect(page.getByText("23.20 KES")).toBeVisible();
  await page.keyboard.press("Enter");
  await paid(page);
  await expect(page.getByTestId("change")).toHaveText("23.20 KES");
  expect(await stockOf(p.id)).toBe(321);

  await page.getByRole("button", { name: "Print the receipt" }).click();
  const receipt = page.frameLocator("iframe[data-receipt]").locator("body");
  await expect(receipt).toContainText("26.80 KES");
  await expect(receipt).toContainText("Demo Pharmacy");
  await expect(receipt).toContainText("DEMO-0001");
  await expectPrinted(page);
  // The paper is as long as the receipt, not a whole page.
  const size = await page.frameLocator("iframe[data-receipt]").locator("style").last().textContent();
  expect(size).toMatch(/size:80mm (8|9|1\d)\dmm/);

  // 100 at the start + 26.80 sold. The cashier does not see the right number before counting.
  await page.getByRole("button", { name: "Close the shift" }).click();
  const box = page.getByRole("dialog");
  await expect(box).not.toContainText("126.80");
  await box.getByLabel(/Count all the money/).fill("125");
  await box.getByRole("button", { name: "Close the shift" }).click();
  await expect(page.getByTestId("difference")).toHaveText("1.80 KES too little");
  await page.getByRole("button", { name: "OK" }).click();
  await expect(page.getByRole("heading", { name: "Open your shift" })).toBeVisible();
});

test("by touch: units, split payment, hold, and the open sale stays after a reload @phone", async ({
  browser,
  contextOptions,
}) => {
  test.slow();
  const p = await newProduct({ paper: true });
  const page = await counter(browser, contextOptions);
  await find(page).fill(p.name);
  await page.getByTestId("result").getByRole("button", { name: /^box/ }).click();
  await expect(page.getByTestId("total")).toHaveText("100 KES");
  await page.getByRole("button", { name: "One more" }).click();
  await expect(page.getByTestId("total")).toHaveText("200 KES");
  await noSideScroll(page);
  await page.reload();
  await expect(page.getByTestId("total")).toHaveText("200 KES");

  await page.getByRole("button", { name: "Hold", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Hold" }).click();
  await expect(page.getByTestId("cart-line")).toHaveCount(0);
  await page.getByRole("button", { name: "On hold (1)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByTestId("total")).toHaveText("200 KES");

  await page.getByTestId("pay").click();
  const box = page.getByRole("dialog");
  await expect(box).toContainText("Look at the doctor's paper");
  await box.getByRole("button", { name: "Demo Mobile Money" }).click();
  await box.getByLabel("How much").fill("150");
  await box.getByTestId("finish").click();
  await expect(box).toContainText("Please type the payment number");
  await box.getByLabel("Payment number").fill("QX1");
  await box.getByTestId("given").fill("60");
  await expect(box).toContainText("10 KES");
  await noSideScroll(page);
  await box.getByTestId("finish").click();
  const number = await paid(page);
  expect(await stockOf(p.id)).toBe(145);

  // The sale is in the list, with both payments.
  await page.goto("/sales");
  await see(page, number).click(); // other workers sell too, so the newest one can be theirs
  await expect(see(page, "Demo Mobile Money")).toBeVisible();
  await expect(see(page, /gave 60 KES and got 10 KES back/)).toBeVisible();
  await noSideScroll(page);
});

test("a big discount: the manager types the PIN, the cashier stays logged in", async ({ browser }) => {
  const p = await newProduct();
  const page = await counter(browser);
  await add(page, p.name);
  await page.keyboard.press("F8");
  const box = page.getByRole("dialog");
  await box.getByRole("textbox", { name: "Discount" }).fill("10");
  await box.getByRole("combobox", { name: "Manager" }).selectOption({ label: "Mark Manager" });
  await box.getByLabel("PIN of the manager").fill("1111");
  await box.getByRole("button", { name: "Manager says yes" }).click();
  await expect(box).toContainText("The PIN is wrong");
  await box.getByLabel("PIN of the manager").fill("2580");
  await box.getByRole("button", { name: "Manager says yes" }).click();
  await expect(box).toHaveCount(0);
  await expect(page.getByText("Mark Manager said yes")).toBeVisible();
  // One more product: the yes was for the old sum, so the manager is asked again.
  await page.getByRole("button", { name: "One more" }).click();
  await expect(page.getByText("Mark Manager said yes")).toHaveCount(0);
  await page.getByTestId("pay").click();
  await box.getByRole("combobox", { name: "Manager" }).selectOption({ label: "Mark Manager" });
  await box.getByLabel("PIN of the manager").fill("2580");
  await page.keyboard.press("Enter");
  // Pay was pressed before, so the payment opens by itself.
  await expect(page.getByTestId("to-pay")).toHaveText("19.80 KES");
  await page.keyboard.press("Enter");
  await paid(page);
});

test("a manager with a small limit is picked, then the discount grows: another manager must say yes", async ({
  browser,
}) => {
  const p = await newProduct();
  const page = await loginAs(browser, PHONES.cashier, { serviceWorkers: "block" });
  // One more manager on this computer, who may give 20% at most.
  await page.route("**/api/v1/sell/start", async (r) => {
    const res = await r.fetch();
    const data = await res.json();
    if (data.start)
      data.start.approvers.push({ ...data.start.approvers[0], id: "small", name: "Small Boss", maxDiscount: 20 });
    await r.fulfill({ response: res, json: data });
  });
  await page.goto("/sell");
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByLabel(/Money in the cash box now/).fill("100");
  await page.getByRole("button", { name: "Open the shift" }).click();
  await add(page, p.name);
  await page.keyboard.press("F8");
  const box = page.getByRole("dialog");
  await box.getByRole("textbox", { name: "Discount" }).fill("15");
  await box.getByRole("combobox", { name: "Manager" }).selectOption({ label: "Small Boss" });
  await box.getByRole("textbox", { name: "Discount" }).fill("25");
  // Only the owner may give so much, so the owner is picked now.
  await expect(box.getByRole("combobox", { name: "Manager" }).locator("option:checked")).toHaveText("Olivia Owner");
  await box.getByLabel("PIN of the manager").fill("1111");
  await box.getByRole("button", { name: "Manager says yes" }).click();
  await expect(box).toContainText("The PIN is wrong");
  await box.getByLabel("PIN of the manager").fill("2580");
  await box.getByRole("button", { name: "Manager says yes" }).click();
  await expect(page.getByText("Olivia Owner said yes")).toBeVisible();
});

test("expired and out of stock: a clear warning, and the same medicine from another maker", async ({ browser }) => {
  const generic = `Genericin ${unique()}`;
  const old = await newProduct({ expiry: "2020-01-31", qty: 50 });
  const none = await newProduct({ generic, qty: 0 });
  const same = await newProduct({ generic });
  const page = await counter(browser);
  await add(page, old.name);
  await expect(page.getByText(/Expired 31 Jan 2020!/)).toBeVisible();
  await page.keyboard.press("F9");
  await expect(page.getByText("Please look at the red warning first.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Sell it anyway" }).click();

  await find(page).fill(none.name);
  await expect(page.getByTestId("result")).toContainText("Out of stock");
  await page.getByTestId("result").getByRole("button", { name: same.name }).click();
  await expect(page.getByTestId("cart-line")).toHaveCount(2);
  await page.getByTestId("pay").click();
  await page.getByTestId("finish").click();
  await paid(page);
  expect(await stockOf(old.id)).toBe(40);
  expect(await stockOf(same.id)).toBe(344);
});

test("the internet stops: the sale is kept here and sent later, one time", async ({ browser, line }) => {
  test.slow();
  const p = await newProduct();
  const page = await counter(browser, { baseURL: line.url });
  await add(page, p.name);
  await line.cut(page.context());
  await page.getByTestId("pay").click();
  await page.getByTestId("finish").click();
  await paid(page);
  await expect(page.getByText("No internet. Sales are saved here.")).toBeVisible();
  await expect(page.getByText(/1 waits on this computer/)).toBeVisible();
  // One more sale without internet. The stock on the screen knows about the first one.
  await add(page, p.name);
  await page.getByTestId("pay").click();
  await page.getByTestId("finish").click();
  await expect(page.getByText(/2 wait on this computer/)).toBeVisible();
  await find(page).fill(p.name);
  await expect(page.getByTestId("result")).toContainText("3 boxes, 2 strips, 5 pills");
  expect(await stockOf(p.id)).toBe(345);
  await line.mend(page.context());
  await expect(page.getByText(/on this computer/)).toHaveCount(0, { timeout: 20_000 });
  expect(await stockOf(p.id)).toBe(325);
});

test("the answer of the server gets lost: still only one sale", async ({ browser }) => {
  const p = await newProduct();
  // Safari lets a test stop a request only when the page has no service worker.
  const page = await counter(browser, { serviceWorkers: "block" });
  await add(page, p.name);
  // The server saves the sale, but the computer never hears it.
  let lost = 0;
  await page.route("**/api/v1/sell/event", async (r) => {
    if (lost++) return r.continue();
    await r.fetch();
    await r.abort();
  });
  await page.getByTestId("pay").click();
  await page.getByTestId("finish").click();
  await paid(page);
  await expect(page.getByText(/on this computer/)).toHaveCount(0, { timeout: 20_000 });
  expect(lost).toBeGreaterThan(1);
  expect(await stockOf(p.id)).toBe(335);
});

test("the login ends in the middle of a sale: the sale stays, and goes on after the login", async ({ browser }) => {
  const p = await newProduct();
  const page = await counter(browser);
  await add(page, p.name);
  await page.context().clearCookies();
  await page.getByTestId("pay").click();
  await page.getByTestId("finish").click();
  await expect(page.getByRole("dialog")).toContainText("Please log in again");
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Log in again" }).click();
  await page.getByLabel(/^Password of/).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByText("Your login has ended.")).toHaveCount(0);
  await expect(page.getByTestId("cart-line")).toHaveCount(1);
  await page.getByTestId("pay").click();
  await page.getByTestId("finish").click();
  await paid(page);
  expect(await stockOf(p.id)).toBe(335);
});

test("sold out in the meantime: nothing is sold, and the sale is still open", async ({ browser }) => {
  const p = await newProduct({ qty: 10 });
  const [a, b] = await Promise.all([counter(browser), counter(browser)]);
  for (const page of [a, b]) {
    await page.reload(); // both know the product
    await add(page, p.name);
    await page.getByTestId("pay").click();
  }
  await a.getByTestId("finish").click();
  await paid(a);
  await b.getByTestId("finish").click();
  await expect(b.getByRole("dialog")).toContainText("There is not enough");
  await b.keyboard.press("Escape");
  await expect(b.getByTestId("cart-line")).toHaveCount(1);
  await expect(b.getByText("Nothing is left.")).toBeVisible();
  expect(await stockOf(p.id)).toBe(0);
});

test("a barcode scanner: it adds the right unit; an unknown code says so", async ({ browser }) => {
  const p = await newProduct();
  const owner = await login(PHONES.owner);
  await call(owner, "PATCH", "/settings", { scanner: true });
  try {
    const page = await counter(browser);
    await page.locator("body").click({ position: { x: 5, y: 400 } }); // the cursor is nowhere
    await page.keyboard.type(p.barcode);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("total")).toHaveText("100 KES");
    await page.keyboard.type("12345678");
    await page.keyboard.press("Enter");
    await expect(page.getByText("No product has the barcode 12345678.")).toBeVisible();
    await expect(page.getByTestId("cart-line")).toHaveCount(1);
  } finally {
    await call(owner, "PATCH", "/settings", { scanner: false });
  }
});

test("a manager closes a forgotten shift, and turns a computer off", async ({ browser }) => {
  const page = await counter(browser);
  const letter = /\(([A-Z]+)\)/.exec((await page.getByText(/^Main Street · /).textContent())!)![1];
  const boss = await loginAs(browser, PHONES.owner);
  await boss.goto("/shifts?only=open");
  // The other tests have open shifts too: close only the one of this computer.
  await boss
    .getByRole("row")
    .filter({ has: boss.getByRole("cell", { name: letter, exact: true }) })
    .click();
  await boss.getByRole("button", { name: "Close this shift" }).click();
  await boss.getByLabel(/Money in the cash box/).fill("6001234567890");
  await boss.getByRole("dialog").getByRole("button", { name: "Close the shift" }).click();
  await expect(boss.getByText("This is a barcode, not money.")).toBeVisible();
  await boss.getByLabel(/Money in the cash box/).fill("100");
  await boss.getByRole("dialog").getByRole("button", { name: "Close the shift" }).click();
  await expect(see(boss, "Right")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Open your shift" })).toBeVisible();
  await boss.goto("/computers");
  await boss.getByPlaceholder("Search by name or letter").fill(letter);
  await boss.getByRole("cell", { name: letter, exact: true }).click();
  await boss.getByRole("switch", { name: "This computer can sell" }).click();
  await boss.getByRole("button", { name: "Save" }).click();
  await expect(boss.getByText("Turned off").first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("This computer is turned off for selling")).toBeVisible();
});

test("the owner turns a product off while the customer pays", async ({ browser }) => {
  const p = await newProduct();
  const page = await counter(browser);
  await add(page, p.name);
  await page.keyboard.press("F9");
  const pay = page.getByRole("dialog", { name: "Payment" });
  await expect(pay).toBeVisible();
  expect((await call(await login(PHONES.owner), "PATCH", `/products/${p.id}`, { active: false })).status).toBe(200);
  // The page asks for news every 30 seconds. "online" asks now.
  const news = page.waitForResponse((r) => r.url().includes("/sell/catalog") && r.ok());
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await news;
  await expect(page.getByTestId("cart-line")).toContainText("This product cannot be sold any more");
  await pay.getByRole("button", { name: "Finish the sale" }).click();
  await expect(pay.getByText("Please take out the product that cannot be sold.")).toBeVisible();
  await pay.getByRole("button", { name: "Back" }).click();
  await page
    .getByTestId("cart-line")
    .getByRole("button", { name: /Take out|Remove/ })
    .click();
  await expect(page.getByTestId("cart-line")).toHaveCount(0);
});

test("hold is turned off while a sale is on hold: it can still be opened", async ({ browser }) => {
  const p = await newProduct();
  // Safari gives the test no requests of a page with a service worker.
  const page = await counter(browser, { serviceWorkers: "block" });
  await add(page, p.name);
  await page.keyboard.press("F4");
  await page.getByRole("dialog").getByRole("button", { name: "Hold", exact: true }).click();
  await expect(page.getByTestId("cart-line")).toHaveCount(0);
  await page.route("**/api/v1/sell/start", async (r) => {
    const res = await r.fetch();
    const data = await res.json();
    data.start.settings.hold = false;
    await r.fulfill({ response: res, json: data });
  });
  await page.reload();
  await page.getByRole("button", { name: "On hold (1)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Open/ }).first().click();
  await expect(page.getByTestId("cart-line").filter({ hasText: p.name })).toBeVisible();
  await expect(page.getByRole("button", { name: /On hold/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Hold", exact: true })).toHaveCount(0);
});

test("a branch that is turned off: the selling page says it", async ({ browser }) => {
  const page = await counter(browser, { serviceWorkers: "block" });
  // The answer of the server for a closed branch. The real branch stays open: the other tests sell in it.
  await page.route("**/api/v1/sell/start", async (r) => {
    const res = await r.fetch();
    const data = await res.json();
    await r.fulfill({ response: res, json: { ...data, start: { ...data.start, branchOpen: false } } });
  });
  await page.reload();
  await expect(page.getByText("The branch Main Street is turned off")).toBeVisible();
  await expect(page.getByPlaceholder(/scan/i)).toHaveCount(0);
});

test("slow internet: a new computer waits for the list of branches", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.owner);
  let letIn = () => {};
  const wait = new Promise<void>((ok) => (letIn = ok));
  await page.route("**/api/v1/branches", async (r) => {
    await wait;
    await r.continue();
  });
  await page.goto("/sell");
  await expect(page.getByRole("button", { name: "Start" })).toBeDisabled();
  letIn();
  await expect(page.getByRole("button", { name: "Start" })).toBeEnabled();
});

// Bug: "1,000" with mobile money was sent as 1. The window said that all was right, but the sale could not be saved.
test("1,000 with mobile money is a thousand, the rest is cash", async ({ browser }) => {
  const p = await newProduct({ qty: 5000 });
  const page = await counter(browser);
  await add(page, p.name);
  await page.getByLabel(`${p.name}: how many`).fill("150");
  await page.keyboard.press("F9");
  const box = page.getByRole("dialog");
  await expect(box.getByTestId("to-pay")).toHaveText("1,650 KES");
  await box.getByRole("button", { name: "Demo Mobile Money" }).click();
  await box.getByLabel(/^How much/).fill("1,000");
  await box.getByLabel("Payment number").fill("QX2");
  await expect(box.getByText("The rest in cash: 650 KES. The customer gives:")).toBeVisible();
  await box.getByTestId("finish").click();
  const number = await paid(page);
  const sale = await testDb.sale.findFirstOrThrow({ where: { number }, include: { payments: true } });
  expect(sale.payments.map((x) => [x.kind, Number(x.amount)]).sort()).toEqual([
    ["CASH", 650],
    ["MOBILE", 1000],
  ]);
});

// Bug: on a slow computer, a double click on Hold put the same sale on hold two times. The second one could never be sold.
test("a double click on Hold and on Open works one time", async ({ browser }) => {
  const p = await newProduct();
  const page = await counter(browser);
  await add(page, p.name);
  await page.getByRole("button", { name: "Hold", exact: true }).click();
  const twice = (b: HTMLElement) => {
    b.click();
    b.click();
  };
  await page.getByRole("dialog").getByRole("button", { name: "Hold" }).evaluate(twice);
  await expect(page.getByTestId("cart-line")).toHaveCount(0);
  await page.getByRole("button", { name: "On hold (1)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Open", exact: true }).evaluate(twice);
  await expect(page.getByTestId("cart-line")).toHaveCount(1);
  await expect(page.getByText("opened in another window")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "On hold", exact: true })).toBeVisible();
});

// Bug: somebody typed the number of boxes and then scanned the next product. The barcode went into the box for the
// number (12,345 boxes), and in the payment window it was the money of the customer.
test("a scan while the cursor is in a box for numbers", async ({ browser }) => {
  const [a, b] = [await newProduct(), await newProduct()];
  const page = await counter(browser);
  await add(page, a.name);
  await page.keyboard.press("F2");
  await page.keyboard.type("3");
  await page.keyboard.type(b.barcode);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("cart-line")).toHaveCount(2);
  await expect(page.getByLabel(`${a.name}: how many`)).toHaveValue("3");
  await expect(page.getByLabel(`${b.name}: how many`)).toHaveValue("1");
  // A code that nobody knows: the number stays.
  await page.getByLabel(`${a.name}: how many`).click();
  await page.keyboard.type("99999999999");
  await page.keyboard.press("Enter");
  await expect(page.getByText("No product has the barcode 99999999999.")).toBeVisible();
  await expect(page.getByLabel(`${a.name}: how many`)).toHaveValue("3");
  await expect(page.getByTestId("find")).toBeFocused();
  // In the payment window.
  await page.keyboard.press("F9");
  await page.getByTestId("given").fill(b.barcode);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("This is a barcode, not money.");
});

// Bug: a tablet in Arabic types ٣ for 3. No number, money or PIN could be typed.
test("numbers of an Arabic keyboard", async ({ browser }) => {
  const p = await newProduct();
  const page = await counter(browser);
  await add(page, p.name);
  await page.getByLabel(`${p.name}: how many`).fill("٣");
  await page.getByTestId("find").click();
  await expect(page.getByLabel(`${p.name}: how many`)).toHaveValue("3");
  await page.getByTestId("pay").click();
  await page.getByTestId("given").pressSequentially("٥٠٠");
  await expect(page.getByTestId("given")).toHaveValue("500");
  await page.getByTestId("finish").click();
  await paid(page);
  await page.goto("/");
});

// Bug: the cashier scanned the first product before the shift was open. The shift opened with 9,012,345,678,901 in the
// cash box, and nobody can change that later.
test("a scan is not the money in the cash box", async ({ browser }) => {
  const p = await newProduct();
  const page = await loginAs(browser, PHONES.cashier);
  await page.goto("/sell");
  await page.getByRole("button", { name: "Start" }).click();
  const box = page.getByLabel(/Money in the cash box now/);
  await expect(box).toBeFocused();
  await page.keyboard.type(p.barcode);
  await page.keyboard.press("Enter");
  await expect(page.getByText("This is a barcode, not money.")).toBeVisible();
  await expect(box).toHaveValue("");
  await box.fill("100");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("find")).toBeVisible();
  await page.getByRole("button", { name: "Close the shift" }).click();
  const all = page.getByRole("dialog").getByLabel(/Count all the money/);
  await all.fill(p.barcode);
  await page.getByRole("dialog").getByRole("button", { name: "Close the shift" }).click();
  await expect(page.getByRole("dialog")).toContainText("This is a barcode, not money.");
  await all.fill("100");
  await page.getByRole("dialog").getByRole("button", { name: "Close the shift" }).click();
  await expect(page.getByText("The cash is right")).toBeVisible();
});
