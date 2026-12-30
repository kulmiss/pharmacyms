import { randomUUID } from "crypto";
import { test, expect } from "./fixtures";
import { testDb } from "../api/db";
import { call, login } from "../api/helpers";
import { loginAs, noSideScroll, PHONES, see, scan } from "./helpers";

const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
async function newProduct() {
  const name = `Buyable ${unique()}`;
  const r = await call(await login(PHONES.owner), "POST", "/products", {
    name,
    units: [
      { name: "box", size: 100, price: 100 },
      { name: "strip", size: 10, price: 11 },
    ].concat({ name: "pill", size: 1, price: 1.2 }),
  });
  return { id: r.data.product.id as string, name };
}

test("a fast person: the cursor does not jump back from the price to the number", async ({ browser }) => {
  const p = await newProduct();
  const page = await loginAs(browser, PHONES.owner);
  for (const url of ["/buying/orders/new", "/stock/receive"]) {
    await page.goto(url);
    await scan(page, p.name);
    // At the first moment that the price box is there, before the page moves the cursor.
    await page.evaluate(
      () =>
        new Promise<void>((done) => {
          const look = () => {
            const box = document.querySelector<HTMLInputElement>("[data-field=cost]");
            if (!box) return void requestAnimationFrame(look);
            box.focus();
            done();
          };
          look();
        }),
    );
    await page.waitForTimeout(200);
    await expect(page.locator("[data-field=cost]")).toBeFocused();
  }
});

test("order, receive a part, check the bill, pay it, give some back @phone", async ({ browser, contextOptions }) => {
  test.slow();
  const p = await newProduct();
  const supplier = `Supplier ${unique()}`;
  const page = await loginAs(browser, PHONES.owner, contextOptions);

  // An order, with a new supplier made on the same page.
  await page.goto("/buying/orders/new");
  await page.getByLabel("Branch").selectOption({ label: "Main Street" });
  await page.getByRole("button", { name: "Add supplier" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill(supplier);
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("combobox", { name: "Supplier", exact: true })).not.toHaveValue("");
  await scan(page, p.name);
  await page.getByLabel("How many").fill("5");
  await page.getByLabel("Buying price for 1 box").fill("60");
  await expect(see(page, "Together 300 KES")).toBeVisible();
  await noSideScroll(page);
  await page.getByRole("button", { name: "Save order" }).click();
  await expect(page.getByRole("heading", { name: /^Order \d+/ })).toBeVisible();
  await expect(see(page, "Ordered")).toBeVisible();

  // Two of the five boxes come.
  await page.getByRole("button", { name: "Receive" }).click();
  await expect(page.getByLabel("How many")).toHaveValue("5");
  await page.getByLabel("How many").fill("2");
  await page.getByLabel("Bill number").fill("X-1");
  await page.getByLabel("Batch number").fill("LOT1");
  await page.getByRole("textbox", { name: "Expiry date" }).fill("03/2099");
  await noSideScroll(page);
  await page.getByRole("button", { name: "Put in stock" }).click();
  await expect(see(page, "A part is here")).toBeVisible();
  await expect(see(page, "2 boxes")).toBeVisible();

  // The bill is on the page of the supplier: pay a part of it.
  await page.goto("/buying/suppliers");
  await page.getByPlaceholder("Search by name or phone").fill(supplier);
  await see(page, supplier).click();
  await expect(see(page, "Bill X-1")).toBeVisible();
  await page.getByRole("button", { name: "Pay", exact: true }).filter({ visible: true }).nth(1).click();
  const w = page.getByRole("dialog");
  await expect(w.getByLabel("How much (KES)")).toHaveValue("120");
  await w.getByLabel("How much (KES)").fill("50");
  await w.getByRole("button", { name: "Save payment" }).click();
  await expect(see(page, "70 KES")).toBeVisible();
  await noSideScroll(page);

  // One box goes back: the bill is 60 less.
  await see(page, "Bill X-1").click();
  await page.getByRole("link", { name: "Give back" }).click();
  await page.getByLabel(/boxes$/).fill("1");
  await expect(page.getByLabel(/The supplier gives us back/)).toHaveValue("60");
  // Bug: an emptied box was saved as the full 60.
  await page.getByLabel(/The supplier gives us back/).fill("");
  await page.getByRole("button", { name: "Give back" }).click();
  await expect(see(page, "Please type how much the supplier gives back.")).toBeVisible();
  await page.getByLabel(/The supplier gives us back/).fill("60");
  await page.getByLabel("Why?").selectOption("Broken");
  await noSideScroll(page);
  await page.getByRole("button", { name: "Give back" }).click();
  await expect(see(page, "Broken")).toBeVisible();
  await expect(see(page, "10 KES")).toBeVisible(); // 120 - 50 - 60
});

test("the manager corrects the prices of a delivery of a stock worker", async ({ browser }) => {
  const p = await newProduct();
  const r = await call(await login(PHONES.stock), "POST", "/deliveries", {
    lines: [{ productId: p.id, unitSize: 100, qty: 2, cost: null, batchNo: "S1", expiry: "2099-01-31" }],
  });
  const worker = await loginAs(browser, PHONES.stock);
  await worker.goto(`/stock/deliveries/${r.data.delivery.id}`);
  await expect(see(worker, p.name)).toBeVisible();
  await expect(worker.getByText("Buying price")).toHaveCount(0);
  await expect(worker.getByRole("button", { name: "Correct" })).toHaveCount(0);

  const page = await loginAs(browser, PHONES.manager);
  await page.goto(`/stock/deliveries/${r.data.delivery.id}`);
  await expect(see(page, /Please check the prices/)).toBeVisible();
  await page.getByRole("button", { name: "Correct" }).click();
  await page.getByLabel(`${p.name}: buying price for 1 box`).fill("65.50");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(see(page, "131 KES")).toBeVisible();
  await expect(page.getByText(/Please check the prices/)).toHaveCount(0);
  await page.goto(`/products/${p.id}`);
  await page.getByRole("tab", { name: "Buying prices" }).click();
  await expect(see(page, "65.50 KES for 1 box")).toBeVisible();
});

test("pick products in What to buy and make an order", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.manager);
  await page.goto("/stock/buy");
  const row = page.getByRole("row").nth(1);
  const name = (await row.getByRole("link").innerText()).trim();
  await row.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Make an order" }).click();
  await expect(see(page, `1. ${name}`)).toBeVisible();
  await expect(page.getByLabel("How many")).not.toHaveValue("");
});

test("the maker changes the box after the order: 100 pills on the order, 50 now", async ({ browser }) => {
  const p = await newProduct();
  const [manager, owner] = [await login(PHONES.manager), await login(PHONES.owner)];
  const supplier = await call(manager, "POST", "/suppliers", { name: `Small box ${unique()}` });
  const order = await call(manager, "POST", "/orders", {
    supplierId: supplier.data.supplier.id,
    lines: [{ productId: p.id, unitSize: 100, qty: 3, cost: 60 }],
  });
  const id = order.data.order.id as string;
  const got = (await call(owner, "GET", `/products/${p.id}`)).data.product;
  const units = got.units.map((u: { id: string; name: string; size: number; price: number }) => ({
    id: u.id,
    name: u.name,
    price: u.price,
    size: u.name === "box" ? 50 : u.size,
  }));
  const saved = await call(owner, "PUT", `/products/${p.id}`, {
    product: { name: p.name, units },
    seen: got.updatedAt,
  });
  expect(saved.status, JSON.stringify(saved.data)).toBe(200);

  // The same 300 pills for the same money: 6 boxes of 50, and 30 for a box.
  const page = await loginAs(browser, PHONES.manager);
  await page.goto(`/buying/orders/${id}`);
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await expect(page.getByLabel("How many")).toHaveValue("6");
  await expect(page.getByLabel("Buying price for 1 box")).toHaveValue("30");
  await page.goto(`/stock/receive?order=${id}`);
  await expect(page.getByLabel("How many")).toHaveValue("6");
  await expect(page.getByLabel("Buying price for 1 box")).toHaveValue("30");
});

test("slow internet: the order shows what is true now, not an old answer from before the save", async ({
  browser,
  contextOptions,
}) => {
  const p = await newProduct();
  const manager = await login(PHONES.manager);
  const supplier = await call(manager, "POST", "/suppliers", { name: `Slow ${unique()}` });
  const order = await call(manager, "POST", "/orders", {
    supplierId: supplier.data.supplier.id,
    lines: [{ productId: p.id, unitSize: 100, qty: 5, cost: 60 }],
  });
  const id = order.data.order.id as string;
  const page = await loginAs(browser, PHONES.manager, contextOptions);
  await page.goto(`/buying/orders/${id}`);
  await expect(see(page, "Ordered")).toBeVisible();
  await page.waitForTimeout(500); // like a person: this answer is done

  // The person comes back to this window, so the page asks for the order again. This answer stays on the way until the
  // order is stopped.
  let arrive = () => {};
  const saved = new Promise<void>((ok) => (arrive = ok));
  let late = 0;
  await page.route(`**/api/v1/orders/${id}`, async (route) => {
    if (late++) return route.continue();
    const old = await route.fetch();
    await saved;
    await route.fulfill({ response: old });
  });
  await page.waitForTimeout(5000); // SWR asks at most one time in 5 seconds
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => late).toBe(1);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await page.getByLabel("Why?").fill("Too late");
  await page.getByRole("button", { name: "Yes, stop the order" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  arrive();
  await expect(see(page, "Stopped")).toBeVisible();
  expect(late).toBeGreaterThan(1);
});

test("type a search and click the row at once: the page opens, and Back shows the search again @phone", async ({
  browser,
  contextOptions,
}) => {
  const p = await newProduct();
  const owner = await login(PHONES.owner);
  const name = `Fast ${unique()}`;
  await call(owner, "POST", "/suppliers", { name });
  const page = await loginAs(browser, PHONES.owner, contextOptions);
  // Slow internet: the next page needs a moment.
  await page.route(/_rsc=/, async (route) => {
    await new Promise((ok) => setTimeout(ok, 800));
    await route.continue().catch(() => {});
  });
  // One list searches on the screen, the other one asks the server. A part is typed already, so the row is on page 1.
  for (const [path, box, text, part] of [
    [`/buying/suppliers?q-suppliers=${encodeURIComponent(name.slice(0, -1))}`, "Search by name or phone", name, "q-"],
    [`/products?q=${encodeURIComponent(p.name.slice(0, -1))}`, "Search by name, medicine or barcode", p.name, "q="],
  ] as const) {
    await page.goto(path);
    const row = page.getByText(text).filter({ visible: true }).first();
    await expect(row).toBeVisible();
    await page.getByPlaceholder(box).filter({ visible: true }).first().fill(text);
    await row.click();
    await expect(page.getByRole("heading", { name: text })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(part));
    await expect(page.getByPlaceholder(box).filter({ visible: true }).first()).toHaveValue(text);
  }
});

test("the prices of a delivery with very many lines: search one, correct it, the others stay", async ({ browser }) => {
  const p = await newProduct();
  const manager = await login(PHONES.manager);
  const r = await call(manager, "POST", "/deliveries", {
    kind: "START",
    lines: Array.from({ length: 1200 }, (_, i) => ({
      productId: p.id,
      unitSize: 100,
      qty: 1,
      cost: 5,
      batchNo: `M${String(i).padStart(4, "0")}`,
      expiry: "2099-01-31",
    })),
  });
  expect(r.status, JSON.stringify(r.data).slice(0, 300)).toBe(200);
  const page = await loginAs(browser, PHONES.manager);
  await page.goto(`/stock/deliveries/${r.data.delivery.id}`);
  await page.getByRole("button", { name: "Correct" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByText("You see 50 of 1200 lines. Search to find the others.")).toBeVisible();
  await expect(form.getByLabel(/buying price for 1/)).toHaveCount(50);
  await form.getByLabel("Search a product or batch").fill("m1077");
  await expect(form.getByLabel(/buying price for 1/)).toHaveCount(1);
  await form.getByLabel(/buying price for 1/).fill("7.5");
  await expect(form.getByText("Total 6,002.50 KES")).toBeVisible();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  const d = (await call(manager, "GET", `/deliveries/${r.data.delivery.id}`)).data.delivery;
  expect(d.total).toBe(6002.5);
  expect(d.lines.filter((l: { cost: number }) => l.cost !== 5)).toMatchObject([{ batchNo: "M1077", cost: 7.5 }]);
});

// Bug: a worker typed the new price of the supplier for a box, then picked "strip". The old price came back.
test("another unit in a delivery keeps the price that was typed", async ({ browser }) => {
  const p = await newProduct();
  const first = await call(await login(PHONES.manager), "POST", "/deliveries", {
    kind: "START",
    lines: [{ productId: p.id, unitSize: 100, qty: 1, cost: 40, expiry: "2099-01-31" }],
  });
  expect(first.status).toBe(200);
  const page = await loginAs(browser, PHONES.manager);
  await page.goto("/stock/receive");
  await scan(page, p.name);
  const [unit, cost] = [page.getByLabel("Unit"), page.getByLabel(/^Buying price for 1/)];
  await expect(cost).toHaveValue("40");
  await unit.selectOption("strip");
  await expect(cost).toHaveValue("4");
  await unit.selectOption("box");
  await expect(cost).toHaveValue("40");
  await cost.fill("60");
  await unit.selectOption("strip");
  await expect(cost).toHaveValue("6");
});

// Bug: the picked products were in the address of the page. With more than 600 the address was too long: an empty page.
test("an order with 700 products from What to buy", async ({ browser }) => {
  const tag = `Many ${unique()}`;
  const rows = Array.from({ length: 700 }, (_, i) => ({
    id: randomUUID(),
    name: `${tag} no ${i}`,
    searchText: `${tag} no ${i}`.toLowerCase(),
    lowStock: 10,
  }));
  const branches = await testDb.branch.findMany({ select: { id: true } });
  await testDb.product.createMany({ data: rows });
  await testDb.productUnit.createMany({
    data: rows.map((r) => ({ productId: r.id, name: "box", size: 1, price: 5 })),
  });
  await testDb.batch.createMany({
    data: rows.flatMap((r) => branches.map((b) => ({ productId: r.id, branchId: b.id, qty: 0, cost: 2 }))),
  });
  try {
    const page = await loginAs(browser, PHONES.manager);
    await page.goto("/stock/buy");
    await page.getByPlaceholder("Search by name").filter({ visible: true }).first().fill(tag);
    await page.getByLabel("Rows per page").selectOption("100");
    for (let i = 1; i <= 7; i++) {
      await page.getByRole("checkbox").filter({ visible: true }).first().check();
      await expect(page.getByText(`${i * 100} picked`)).toBeVisible();
      if (i < 7) await page.getByRole("button", { name: "Next" }).click();
    }
    await page.getByRole("button", { name: "Make an order" }).click();
    await expect(see(page, new RegExp(`^700\\. ${tag}`))).toBeVisible();
    await expect(page.getByLabel("How many")).toHaveCount(700);
    await page.reload(); // the list stays
    await expect(page.getByLabel("How many")).toHaveCount(700);
  } finally {
    await testDb.product.updateMany({ where: { name: { startsWith: tag } }, data: { active: false } });
  }
});

// Bug: page 2 and the search words of the bills were still on when somebody opened the payments of the supplier.
test("the lists of a supplier start fresh in each tab", async ({ browser }) => {
  const s = await testDb.supplier.create({ data: { name: `Tabs ${Date.now()}` } });
  const page = await loginAs(browser, PHONES.owner);
  await page.goto(`/buying/suppliers/${s.id}`);
  await page.getByPlaceholder("Search by bill number").fill("nothing-like-this");
  await expect(page).toHaveURL(/q=nothing/);
  await page.getByRole("tab", { name: "Payments" }).click();
  await expect(page).toHaveURL(/tab=payments/);
  await expect(page).not.toHaveURL(/q=nothing/);
  await page.waitForTimeout(500);
  await page.getByRole("tab", { name: "Bills" }).click();
  await expect(page.getByPlaceholder("Search by bill number")).toHaveValue("");
});

// Bugs: another branch threw away everything that was typed in the new order; and the products that were picked for
// the first branch still counted.
test("What to buy with two branches: the picks belong to one branch, the new order keeps what is typed", async ({
  browser,
}) => {
  const name = `Pickme ${unique()}`;
  const p = await testDb.product.create({
    data: {
      name,
      searchText: name.toLowerCase(),
      lowStock: 10,
      units: { create: { name: "box", size: 1, price: 5 } },
    },
  });
  for (const label of ["Main Street", "Garden Road"]) {
    const at = await testDb.branch.findFirstOrThrow({ where: { name: label } });
    await testDb.batch.create({ data: { productId: p.id, branchId: at.id, qty: 0, cost: 2 } });
  }
  const page = await loginAs(browser, PHONES.owner);
  await page.goto("/stock/buy");
  await page.getByPlaceholder("Search by name").filter({ visible: true }).first().fill(name);
  const branch = page.getByLabel("Branch");
  const pick = () =>
    page
      .getByRole("row", { name: new RegExp(name) })
      .getByRole("checkbox")
      .check();
  await branch.selectOption({ label: "Garden Road" });
  await pick();
  await expect(page.getByText("1 picked")).toBeVisible();
  await branch.selectOption({ label: "Main Street" });
  await expect(page.getByText("1 picked")).toHaveCount(0);
  await pick();
  await page.getByRole("button", { name: "Make an order" }).click();
  await page.getByLabel("How many").fill("77");
  await branch.selectOption({ label: "Garden Road" });
  await page.waitForLoadState("networkidle");
  await expect(page.getByLabel("How many")).toHaveValue("77");
  // In the meantime somebody received it: then the page says why it is not here.
  await branch.selectOption({ label: "Main Street" });
  await testDb.batch.updateMany({ where: { productId: p.id }, data: { qty: 100 } });
  await page.reload();
  await expect(page.getByText("1 product that you picked is not here")).toBeVisible();
  await testDb.batch.updateMany({ where: { productId: p.id }, data: { qty: 0 } });
  await testDb.product.update({ where: { id: p.id }, data: { active: false } });
});

// Bug: the picked products of one branch were taken out while the list showed another branch.
test("expiry dates: another branch starts with nothing picked", async ({ browser }) => {
  const page = await loginAs(browser, PHONES.owner);
  await page.goto("/stock/expiry?show=90");
  const branch = page.getByLabel("Branch");
  await branch.selectOption({ label: "Main Street" });
  await page.getByRole("row").nth(1).getByRole("checkbox").check();
  await expect(page.getByText("1 picked")).toBeVisible();
  await branch.selectOption({ label: "Garden Road" });
  await expect(page.getByText("1 picked")).toHaveCount(0);
});

// Bug: the page of the order was open for some time. A coworker received a part. "Receive" still asked for everything.
test("receive an order: the numbers are of now, not of the time when the order was opened", async ({ browser }) => {
  const p = await newProduct();
  const manager = await login(PHONES.manager);
  const supplier = await call(manager, "POST", "/suppliers", { name: `Fresh ${unique()}` });
  const order = await call(manager, "POST", "/orders", {
    supplierId: supplier.data.supplier.id,
    lines: [{ productId: p.id, unitSize: 100, qty: 5, cost: 60 }],
  });
  const orderId = order.data.order.id as string;
  const page = await loginAs(browser, PHONES.manager);
  await page.goto(`/buying/orders/${orderId}`);
  await expect(see(page, "Ordered")).toBeVisible();
  const part = { productId: p.id, unitSize: 100, qty: 2, cost: 60, batchNo: "F1", expiry: "2099-01-31" };
  expect((await call(manager, "POST", "/deliveries", { orderId, lines: [part] })).status).toBe(200);
  await page.getByRole("button", { name: "Receive" }).click();
  await expect(page.getByLabel("How many")).toHaveValue("3");
});
