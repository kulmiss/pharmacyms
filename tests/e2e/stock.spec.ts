import { test, expect } from "./fixtures";
import { testDb } from "../api/db";
import { call, login } from "../api/helpers";
import { loginAs, noSideScroll, PHONES, see, scan } from "./helpers";

/** Two tests can start in the same moment, so the time alone is not enough. */
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

/** A new product, made through the API. */
async function newProduct(more: object = {}) {
  const name = `Stocky ${unique()}`;
  const r = await call(await login(PHONES.owner), "POST", "/products", {
    name,
    units: [
      { name: "box", size: 100, price: 100 },
      { name: "strip", size: 10, price: 11 },
      { name: "pill", size: 1, price: 1.2 },
    ],
    ...more,
  });
  return { id: r.data.product.id as string, name };
}
const receive = async (id: string, qty = 3) =>
  call(await login(PHONES.manager), "POST", "/deliveries", {
    lines: [{ productId: id, unitSize: 100, qty, cost: 60, batchNo: "B1", expiry: "2099-01-31" }],
  });

test("receive a delivery, see it on the product, take some out @phone", async ({ browser, contextOptions }) => {
  const p = await newProduct();
  const page = await loginAs(browser, PHONES.manager, contextOptions);
  await page.goto("/stock/receive");
  await scan(page, p.name);
  const save = page.getByRole("button", { name: "Put in stock" });
  await save.click();
  await expect(see(page, /please type how many came/)).toBeVisible();
  await page.getByLabel("How many").fill("3");
  await page.getByLabel("Buying price for 1 box").fill("60");
  await page.getByLabel("Batch number").fill("AB12");
  await save.click();
  await expect(see(page, /Please type the expiry date of/)).toBeVisible();
  await page.getByRole("textbox", { name: "Expiry date" }).fill("03/2099");
  await noSideScroll(page);
  await save.click();
  await expect(page.getByRole("heading", { name: /^Delivery \d+/ })).toBeVisible();
  await expect(see(page, "180 KES")).toBeVisible();

  await page.goto(`/products/${p.id}`);
  await expect(see(page, /Batch AB12/)).toBeVisible();
  await page.getByRole("button", { name: "Take out" }).click();
  const w = page.getByRole("dialog");
  await w.getByLabel("Why?").selectOption("Broken");
  await w.getByLabel(/strips$/).fill("2");
  await w.getByRole("button", { name: "Take out" }).click();
  await expect(see(page, "2 boxes, 8 strips")).toBeVisible();
  await page.getByRole("tab", { name: "History" }).click();
  await expect(see(page, "Broken")).toBeVisible();
  await expect(
    see(page, "31 Mar 2099")
      .or(see(page, /2 boxes, 8 strips/))
      .first(),
  ).toBeVisible();
  await noSideScroll(page);
});

test("count a shelf with Enter, then the manager says yes @phone", async ({ browser, contextOptions }) => {
  const shelf = `Q${unique()}`;
  const [a, b] = [await newProduct({ shelf }), await newProduct({ shelf })];
  await receive(a.id);
  await receive(b.id);
  const worker = await loginAs(browser, PHONES.stock, contextOptions);
  await worker.goto("/stock/counts");
  await worker.getByRole("button", { name: "Start a count" }).click();
  await worker.getByLabel("Shelf place").fill(shelf);
  await worker.getByRole("dialog").getByRole("button", { name: "Start" }).click();
  await expect(worker.getByRole("heading", { name: new RegExp(shelf) })).toBeVisible();
  const box = (name: string) => worker.getByLabel(`${name}: boxes`).filter({ visible: true });
  await box(a.name).fill("3");
  await box(a.name).press("Enter");
  await expect(box(b.name)).toBeFocused(); // the next product
  await box(b.name).fill("2");
  await box(b.name).press("Enter");
  await expect(see(worker, "2 of 2")).toBeVisible();
  await expect(see(worker, "– 1 box")).toBeVisible();
  await noSideScroll(worker);
  await worker.getByRole("button", { name: "Send to the manager" }).click();
  await worker.getByRole("button", { name: "Yes, send" }).click();
  await expect(see(worker, "Waits for a manager")).toBeVisible();
  await expect(worker.getByRole("button", { name: "Yes, change the stock" })).toHaveCount(0);

  const boss = await loginAs(browser, PHONES.manager, contextOptions);
  await boss.goto(new URL(worker.url()).pathname);
  await boss.getByRole("button", { name: "Yes, change the stock" }).click();
  await boss.getByRole("dialog").getByRole("button", { name: "Yes, change the stock" }).click();
  await expect(see(boss, "Done")).toBeVisible();
  await boss.goto(`/products/${b.id}`);
  await expect(see(boss, "2 boxes")).toBeVisible();
});

test("send to another branch, less comes @phone", async ({ browser, contextOptions }) => {
  const p = await newProduct();
  await receive(p.id);
  const from = await loginAs(browser, PHONES.stock, contextOptions);
  await from.goto("/stock/transfers/new");
  await from.getByLabel("To branch").selectOption({ label: "Garden Road" });
  await scan(from, p.name);
  await from.getByLabel(/boxes$/).fill("4");
  await from.getByRole("button", { name: "Send", exact: true }).click();
  await expect(see(from, /there are only 3 boxes/)).toBeVisible();
  await from.getByLabel(/boxes$/).fill("2");
  await noSideScroll(from);
  await from.getByRole("button", { name: "Send", exact: true }).click();
  await expect(see(from, "On the way")).toBeVisible();
  await expect(from.getByRole("button", { name: "Receive", exact: true })).toHaveCount(0);

  const to = await loginAs(browser, PHONES.otherManager, contextOptions);
  await to.goto(new URL(from.url()).pathname);
  await to.getByRole("button", { name: "Other number" }).click();
  // Bug: empty boxes were saved as "nothing came".
  await to.getByLabel(/^Came: .*boxes$/).fill("");
  await to.getByRole("button", { name: "Receive", exact: true }).click();
  await expect(see(to, /please type how much came\. Type 0 when nothing came\./)).toBeVisible();
  await to.getByLabel(/^Came: .*boxes$/).fill("1");
  await to.getByLabel("What happened?").fill("One box is missing");
  await noSideScroll(to);
  await to.getByRole("button", { name: "Receive", exact: true }).click();
  await expect(see(to, "Came: 1 box")).toBeVisible();
  await expect(see(to, "Received")).toBeVisible();
});

test("leaving a delivery that is not saved gives a warning", async ({ browser }) => {
  const p = await newProduct();
  const page = await loginAs(browser, PHONES.manager);
  await page.goto("/stock/receive");
  await scan(page, p.name);
  await expect(page.getByLabel("How many")).toBeFocused();
  await page.getByRole("link", { name: "Stock history" }).click();
  await expect(page.getByRole("dialog")).toContainText("The delivery is not saved yet.");
});

// Bug: on slow internet a worker typed a number, saw the mistake and typed another one at once. The second number was
// not saved, and the first one came back in the box.
test("slow internet: a counted number that is corrected at once is the one that stays", async ({ browser }) => {
  const shelf = `S${unique()}`;
  const [a, b] = [await newProduct({ shelf }), await newProduct({ shelf })];
  await receive(a.id);
  await receive(b.id);
  const page = await loginAs(browser, PHONES.stock);
  await page.goto("/stock/counts");
  await page.getByRole("button", { name: "Start a count" }).click();
  await page.getByLabel("Shelf place").fill(shelf);
  await page.getByRole("dialog").getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("heading", { name: new RegExp(shelf) })).toBeVisible();
  await page.route("**/api/v1/stock/counts/*/lines", async (r) => {
    await new Promise((ok) => setTimeout(ok, 1000));
    await r.continue();
  });
  const box = (name: string) => page.getByLabel(`${name}: boxes`).filter({ visible: true });
  await box(a.name).fill("5");
  await box(a.name).press("Enter");
  await box(a.name).fill("3");
  await box(a.name).press("Enter");
  await expect(box(b.name)).toBeFocused();
  await expect(see(page, "1 of 2")).toBeVisible();
  await page.waitForTimeout(1500); // the second number is on its way
  await expect(box(a.name)).toHaveValue("3");
  await page.reload();
  await expect(box(a.name)).toHaveValue("3");
});

// Bug: "30 picked" on two pages, but only the products of the open page were taken out.
test("expired products that are picked on two pages are all taken out", async ({ browser }) => {
  const p = await newProduct();
  await receive(p.id);
  const { branchId } = await testDb.batch.findFirstOrThrow({ where: { productId: p.id } });
  await testDb.batch.createMany({
    data: Array.from({ length: 30 }, (_, i) => ({
      productId: p.id,
      branchId,
      batchNo: `OLD${i}`,
      expiry: new Date("2020-01-31"),
      qty: 10,
      cost: 1,
    })),
  });
  const page = await loginAs(browser, PHONES.manager);
  await page.goto("/stock/expiry");
  await page.getByPlaceholder("Search by name or medicine").filter({ visible: true }).first().fill(p.name);
  await expect(see(page, "Showing 1 to 25 of 30")).toBeVisible();
  const all = page.getByRole("checkbox").filter({ visible: true }).first();
  await all.check();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(see(page, "Showing 26 to 30 of 30")).toBeVisible();
  await all.check();
  await expect(page.getByText("30 picked")).toBeVisible();
  await page.getByRole("button", { name: "Take out of the stock" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Take out" }).click();
  await expect(page.getByText("Taken out of the stock.")).toBeVisible();
  expect(await testDb.batch.count({ where: { productId: p.id, batchNo: { startsWith: "OLD" }, qty: { gt: 0 } } })).toBe(
    0,
  );
});

// Bug: no answer for a search, and Enter again did nothing: "Searching" stayed for ever. And that old Enter then picked
// the first product of the next search by itself.
test("bad internet: Enter in the product box tries the search again", async ({ browser }) => {
  const [a, b] = [await newProduct(), await newProduct()];
  const page = await loginAs(browser, PHONES.manager);
  await page.goto("/stock/receive");
  const box = page.getByRole("combobox", { name: "Find a product" });
  await expect(box).toBeVisible();
  await page.route("**/api/v1/products?*", (r) => r.abort());
  await box.fill(a.name);
  await box.press("Enter");
  await expect(page.getByText("No answer. Press Enter to try again.")).toBeVisible();
  await page.unroute("**/api/v1/products?*");
  await box.fill(b.name);
  await expect(page.getByRole("option", { name: b.name })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByText(`1. ${b.name}`)).toHaveCount(0); // no Enter for this one
  await page.route("**/api/v1/products?*", (r) => r.abort());
  await box.fill(a.name);
  await expect(page.getByText("No answer. Press Enter to try again.")).toBeVisible();
  await page.unroute("**/api/v1/products?*");
  await box.press("Enter");
  await expect(see(page, `1. ${a.name}`)).toBeVisible();
});

// Bug: on this page the menu works first, and the box a moment later (2 seconds on a slow phone). A scan then was lost.
test("a scan after the menu works, but before the box works, is not lost", async ({ browser }) => {
  const p = await newProduct();
  const page = await loginAs(browser, PHONES.manager);
  await page.addInitScript(`{
    const text = ${JSON.stringify(p.name)};
    const box = () => document.querySelector('[aria-label="Find a product"]');
    const put = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    const press = (key) => box().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    // A fast scanner: one letter after the other, then Enter.
    const scan = (i) => {
      if (i === text.length) return press("Enter");
      press(text[i]);
      put.call(box(), box().value + text[i]);
      box().dispatchEvent(new Event("input", { bubbles: true }));
      setTimeout(scan, 3, i + 1);
    };
    const ports = new MessageChannel();
    let started = false;
    ports.port1.onmessage = () => {
      started ||= !!window.typedEarly;
      if (started && !window.typedEarly && box()) scan(0);
      else ports.port2.postMessage(0);
    };
    ports.port2.postMessage(0);
  }`);
  await page.goto("/stock/receive");
  await expect(see(page, `1. ${p.name}`)).toBeVisible();
});

// Bug: the list of the stock counted a branch that is turned off, but the page of the product did not show it.
test("the page of a product shows the stock of a branch that is turned off", async ({ browser }) => {
  const p = await newProduct();
  await receive(p.id);
  const old = await testDb.branch.create({ data: { name: `Old shop ${unique()}`, active: false } });
  await testDb.batch.create({ data: { productId: p.id, branchId: old.id, qty: 200, cost: 1 } });
  const page = await loginAs(browser, PHONES.manager);
  await page.goto(`/products/${p.id}`);
  await expect(see(page, "3 boxes")).toBeVisible();
  await expect(page.getByText(old.name)).toHaveCount(0); // a manager of one branch sees only the own branch
  const owner = await loginAs(browser, PHONES.owner);
  await owner.goto(`/products/${p.id}`);
  const box = owner.locator("div", { hasText: old.name }).filter({ hasText: "This branch is turned off" }).last();
  await expect(box).toContainText("2 boxes");
  await expect(box.getByRole("button", { name: "Take out" })).toHaveCount(0);
  await testDb.batch.updateMany({ where: { branchId: old.id }, data: { qty: 0 } });
});

// Bug: the two lists on this page had one page number together. Next in the price history also moved the other list,
// that one had no page 2, and both went back: nobody could see older prices.
test("the page of a product: each list has its own pages", async ({ browser }) => {
  const p = await newProduct();
  await receive(p.id);
  await testDb.priceChange.createMany({
    data: Array.from({ length: 30 }, (_, i) => ({
      productId: p.id,
      unitName: "box",
      oldPrice: 100 + i,
      newPrice: 101 + i,
      userId: "test",
      userName: "Test",
      at: new Date(Date.now() - (60 + i) * 60_000),
    })),
  });
  const page = await loginAs(browser, PHONES.manager);
  await page.goto(`/products/${p.id}`);
  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByText("Showing 1 to 1 of 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText(/^Showing 26 to 3\d of 3\d$/)).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByText(/^Showing 26 to 3\d of 3\d$/)).toBeVisible();
  await expect(page.getByText("Showing 1 to 1 of 1", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(/^Showing 26 to 3\d of 3\d$/)).toBeVisible();
});

// Bug: after the first product the cursor is in "How many". The next scan went into that box, as the number.
test("scanning one product after the other: each one is a new line", async ({ browser }) => {
  const code = () => `4${Math.random().toString().slice(2, 14).padEnd(12, "0")}`;
  const [one, two] = [code(), code()];
  const unit = (barcode: string) => ({ units: [{ name: "box", size: 1, price: 5, barcode }] });
  const [a, b] = [await newProduct(unit(one)), await newProduct(unit(two))];
  const page = await loginAs(browser, PHONES.owner);
  for (const url of ["/stock/receive", "/buying/orders/new"]) {
    await page.goto(url);
    await page.getByLabel("Find a product").click();
    await page.keyboard.type(one);
    await page.keyboard.press("Enter");
    const [first, second] = [page.locator("[data-line]").nth(0), page.locator("[data-line]").nth(1)];
    await expect(first).toContainText(a.name);
    await expect(first.getByLabel("How many")).toBeFocused();
    await page.keyboard.type("3");
    await page.keyboard.type(two);
    await page.keyboard.press("Enter");
    await expect(second).toContainText(b.name);
    await expect(first.getByLabel("How many")).toHaveValue("3");
    await expect(second.getByLabel("How many")).toBeFocused();
    await page.keyboard.type("88888888");
    await page.keyboard.press("Enter");
    await expect(see(page, "No product has the barcode 88888888.")).toBeVisible();
    await expect(second.getByLabel("How many")).toHaveValue("");
    await expect(page.locator("[data-line]")).toHaveCount(2);
  }
});

// Bug: a scan while the cursor is in a counted number was saved as the number, and in the search box a second scan came
// behind the first one, so nothing was found.
test("stock count with a scanner: scan, type, scan the next one", async ({ browser }) => {
  const code = () => `4${Math.random().toString().slice(2, 14).padEnd(12, "0")}`;
  const [one, two] = [code(), code()];
  const unit = (barcode: string) => ({ units: [{ name: "box", size: 1, price: 5, barcode }] });
  const shelf = `Z${unique()}`;
  const [a, b] = [await newProduct({ ...unit(one), shelf }), await newProduct({ ...unit(two), shelf })];
  for (const p of [a, b])
    await call(await login(PHONES.manager), "POST", "/deliveries", {
      lines: [{ productId: p.id, unitSize: 1, qty: 9, cost: 2, batchNo: "B1", expiry: "2099-01-31" }],
    });
  const boss = await login(PHONES.manager);
  const { count } = (await call(boss, "POST", "/stock/counts", { group: "", shelf })).data;
  const page = await loginAs(browser, PHONES.manager);
  await page.goto(`/stock/counts/${count.id}`);
  const box = (name: string) => page.getByLabel(new RegExp(name)).filter({ visible: true });
  await expect(box(a.name)).toBeVisible();
  await page.getByPlaceholder("Search or scan").click();
  await page.keyboard.type(one);
  await page.keyboard.press("Enter");
  await expect(box(b.name)).toHaveCount(0);
  await expect(box(a.name)).toBeFocused();
  await page.keyboard.type("7");
  await page.keyboard.type(two);
  await page.keyboard.press("Enter");
  await expect(box(b.name)).toBeFocused();
  await page.keyboard.type("8");
  await page.keyboard.press("Enter");
  const counted = async () =>
    (await testDb.stockCountLine.findMany({ where: { countId: count.id } })).map((l) => l.counted).sort();
  await expect.poll(counted).toEqual([7, 8]);
  // A code that nobody knows does not touch the number.
  await page.keyboard.type("88888888");
  await page.keyboard.press("Enter");
  await expect(see(page, "No product has the barcode 88888888.")).toBeVisible();
  await expect(box(b.name)).toHaveValue("8");
  expect(await counted()).toEqual([7, 8]);
});

// Bug in Safari (iPad): the mark of the old number went away when the finger went up. "1", a tap and "5" made 15.
test("a tap on a number and a new number: the old one goes away", async ({ browser }) => {
  const p = await newProduct();
  await receive(p.id, 5);
  const page = await loginAs(browser, PHONES.manager);
  await page.goto(`/products/${p.id}`);
  await page.getByRole("button", { name: "Take out" }).first().click();
  await page.getByRole("button", { name: "Take all" }).click();
  const boxes = page.getByLabel(new RegExp(`${p.name}.*boxes`));
  await expect(boxes).toHaveValue("5");
  await boxes.click();
  await page.keyboard.type("2");
  await expect(boxes).toHaveValue("2");
  // A scan here is no number.
  await page.keyboard.type("4006381333931");
  await page.keyboard.press("Enter");
  await expect(see(page, "This is a barcode, not a number.")).toBeVisible();
  await expect(boxes).toHaveValue("5");
});

// Bug: on slow internet the last counted number was still on its way (or did not save at all) when the person pressed
// "Yes". The count was closed without it, and the stock stayed wrong.
test("count: the last number is saved before the count is sent", async ({ browser }) => {
  const shelf = `W${unique()}`;
  const p = await newProduct({ shelf });
  await receive(p.id);
  const page = await loginAs(browser, PHONES.manager);
  await page.goto("/stock/counts");
  await page.getByRole("button", { name: "Start a count" }).click();
  await page.getByLabel("Shelf place").fill(shelf);
  await page.getByRole("dialog").getByRole("button", { name: "Start" }).click();
  const box = page.getByLabel(`${p.name}: boxes`).filter({ visible: true });
  let internet = false;
  await page.route("**/api/v1/stock/counts/*/lines", async (r) => {
    if (!internet) return r.abort();
    await new Promise((ok) => setTimeout(ok, 1500));
    await r.continue();
  });
  const yes = async () => {
    await page.getByRole("button", { name: "Yes, change the stock" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Yes, change the stock" }).click();
  };
  await box.fill("2");
  await yes();
  await expect(page.getByText("A number is not saved yet.")).toBeVisible();
  await expect(box).toHaveValue("2");
  internet = true;
  await box.fill("1");
  await yes();
  await expect(see(page, "Done")).toBeVisible();
  const batch = await testDb.batch.findFirstOrThrow({ where: { productId: p.id } });
  expect(batch.qty).toBe(100);
});

// Bug: on slow internet the second scan came behind the first one in the same box: "Nothing found", and both products
// were missing in the delivery.
test("slow internet: fast scans one after the other are all in the list", async ({ browser }) => {
  const code = () => `9${Math.random().toString().slice(2, 14).padEnd(12, "0")}`;
  const units = (barcode: string) => [{ name: "box", size: 1, price: 5, barcode }];
  const codes = [code(), code(), code()];
  const products = [];
  for (const c of codes) products.push(await newProduct({ units: units(c) }));
  const page = await loginAs(browser, PHONES.manager);
  await page.goto("/stock/receive");
  await expect(page.getByRole("combobox", { name: "Find a product" })).toBeFocused();
  await page.route("**/api/v1/products?*", async (r) => {
    await new Promise((ok) => setTimeout(ok, 700));
    await r.continue();
  });
  for (const c of codes) {
    await page.keyboard.type(c, { delay: 5 });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(250);
  }
  for (const [i, p] of products.entries()) await expect(see(page, `${i + 1}. ${p.name}`)).toBeVisible();
  await expect(page.getByLabel("How many")).toHaveCount(3);
  for (const i of [0, 1, 2]) await expect(page.getByLabel("How many").nth(i)).toHaveValue("");
});
