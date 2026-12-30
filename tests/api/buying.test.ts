// Suppliers, orders, bills, payments and products that go back, on the running app.
import { beforeAll, describe, expect, it } from "vitest";
import { BASE, branch, call, login, PHONES } from "./helpers";
import { testDb } from "./db";

const tag = `B${Date.now()}`;
let owner = "",
  manager = "",
  stock = "",
  cashier = "",
  accountant = "",
  other = "",
  main = "";
beforeAll(async () => {
  [owner, manager, stock, cashier, accountant, other] = await Promise.all(
    [PHONES.owner, PHONES.manager, PHONES.stock, PHONES.cashier, PHONES.accountant, PHONES.otherManager].map((p) =>
      login(p),
    ),
  );
  main = (await branch("Main Street")).id;
});

let n = 0;
const supplier = async () =>
  (await call(manager, "POST", "/suppliers", { name: `${tag} Supplier ${++n}`, phone: "123" })).data.supplier
    .id as string;
const product = async () =>
  (
    await call(owner, "POST", "/products", {
      name: `${tag} P${++n}`,
      units: [
        { name: "box", size: 100, price: 100 },
        { name: "strip", size: 10, price: 11 },
        { name: "pill", size: 1, price: 1.2 },
      ],
    })
  ).data.product.id as string;
const line = (productId: string, more: object = {}) => ({
  productId,
  unitSize: 100,
  qty: 3,
  cost: 60,
  batchNo: "B1",
  expiry: "2099-01-31",
  ...more,
});
const receive = (lines: object[], more: object = {}, token = manager) =>
  call(token, "POST", "/deliveries", { lines, ...more });
const bills = async (supplierId: string) =>
  (await call(accountant, "GET", `/bills?supplierId=${supplierId}&page=1`)).data.bills as {
    id: string;
    billNo: string;
    total: number;
    paid: number;
    left: number;
  }[];
const paid = async (supplierId: string) => Object.fromEntries((await bills(supplierId)).map((b) => [b.billNo, b.paid]));
const debt = async (supplierId: string) =>
  (await call(accountant, "GET", `/suppliers/${supplierId}`)).data.owe.debt as number;
const pay = (supplierId: string, body: object, token = accountant) =>
  call(token, "POST", `/suppliers/${supplierId}/payments`, { kind: "CASH", ...body });
const batchOf = async (productId: string) =>
  testDb.batch.findFirstOrThrow({ where: { productId, branchId: main }, orderBy: { createdAt: "asc" } });

describe("suppliers", () => {
  it("add, change, turn off; one name one time", async () => {
    const id = await supplier();
    const name = `${tag} Same`;
    expect((await call(manager, "POST", "/suppliers", { name })).status).toBe(200);
    expect((await call(manager, "POST", "/suppliers", { name: name.toUpperCase() })).status).toBe(409);
    expect((await call(manager, "PUT", `/suppliers/${id}`, { name })).status).toBe(409);
    expect((await call(manager, "POST", "/suppliers", { name: "" })).status).toBe(400);
    expect((await call(manager, "POST", "/suppliers", { name: `${tag} x`, email: "no" })).status).toBe(400);
    const r = await call(manager, "PUT", `/suppliers/${id}`, { name: `${tag} New`, taxNumber: "T1" });
    expect(r.data.supplier).toMatchObject({ name: `${tag} New`, taxNumber: "T1" });
    await call(manager, "PATCH", `/suppliers/${id}`, { active: false });
    const p = await product();
    expect((await receive([line(p)], { supplierId: id })).status).toBe(400);
  });
  // Bug: a window that was open for some time put back everything that a coworker had changed in the meantime.
  it("a change of one thing leaves the other things as they are: supplier, bill, batch, branch", async () => {
    const [id, p] = [await supplier(), await product()];
    const put = (body: object) => call(manager, "PUT", `/suppliers/${id}`, body);
    await put({ note: "Calls on Monday" });
    expect((await put({ phone: "456" })).data.supplier).toMatchObject({ note: "Calls on Monday", phone: "456" });
    expect((await put({ name: "" })).status).toBe(400);

    const delivery = (await receive([line(p)], { supplierId: id, billNo: `${tag}-1` })).data.delivery.id;
    const bill = (body: object) => call(manager, "PATCH", `/deliveries/${delivery}`, { lines: [], ...body });
    expect((await bill({ dueDate: "2099-05-01" })).status).toBe(200);
    expect((await bill({ billNo: `${tag}-2` })).status).toBe(200);
    const d = (await call(manager, "GET", `/deliveries/${delivery}`)).data.delivery;
    expect(d).toMatchObject({ supplierId: id, billNo: `${tag}-2`, dueDate: "2099-05-01" });

    const b = await batchOf(p);
    for (const body of [{ expiry: "2099-03-31" }, { batchNo: "B9" }])
      expect((await call(manager, "PATCH", `/stock/batches/${b.id}`, body)).status).toBe(200);
    const now = await batchOf(p);
    expect([now.batchNo, now.expiry?.toISOString().slice(0, 10)]).toEqual(["B9", "2099-03-31"]);
    await call(manager, "PATCH", `/stock/batches/${b.id}`, { expiry: null });
    expect((await batchOf(p)).expiry).toBeNull();

    for (const body of [{ shelf: "A1" }, { lowStock: 5 }])
      expect((await call(manager, "PUT", `/stock/product/${p}`, body)).status).toBe(200);
    const place = { productId: p, branchId: main };
    expect(await testDb.productPlace.findFirst({ where: place })).toMatchObject({ shelf: "A1", lowStock: 5 });
    await call(manager, "PUT", `/stock/product/${p}`, { shelf: null });
    expect(await testDb.productPlace.findFirst({ where: place })).toMatchObject({ shelf: null, lowStock: 5 });
  });
  it("rights", async () => {
    const id = await supplier();
    const tests: [string, string, string, object | undefined, number][] = [
      [cashier, "GET", "/suppliers", undefined, 403],
      [cashier, "GET", "/orders", undefined, 403],
      [cashier, "GET", "/bills", undefined, 403],
      [stock, "GET", "/suppliers", undefined, 200],
      [stock, "GET", "/bills", undefined, 403],
      [stock, "POST", "/suppliers", { name: `${tag} no` }, 403],
      [stock, "POST", "/orders", {}, 403],
      [stock, "POST", "/supplier-returns", {}, 403],
      [manager, "GET", "/bills", undefined, 403],
      [manager, "POST", `/suppliers/${id}/payments`, { amount: 1, kind: "CASH" }, 403],
      [manager, "POST", `/suppliers/${id}/old-bill`, { total: 1 }, 403],
      [accountant, "POST", "/orders", {}, 403],
      [accountant, "GET", "/bills", undefined, 200],
    ];
    for (const [token, method, path, body, status] of tests)
      expect((await call(token, method, path, body)).status, `${method} ${path}`).toBe(status);
    for (const path of ["/suppliers", "/orders", "/bills", "/supplier-returns"])
      expect((await call(null, "GET", path)).status, path).toBe(401);
    expect((await call(manager, "GET", `/suppliers/${id}`)).data.owe).toBeNull();
    expect((await call(manager, "GET", "/suppliers")).data.suppliers[0].owe).toBeNull();
  });
});

describe("orders", () => {
  const order = (supplierId: string, lines: object[], token = manager) =>
    call(token, "POST", "/orders", { supplierId, lines });
  const read = async (id: string) => (await call(manager, "GET", `/orders/${id}`)).data;
  it("receive a part, then the rest; a second worker at the same moment", async () => {
    const [s, p, q] = [await supplier(), await product(), await product()];
    const r = await order(s, [
      { productId: p, unitSize: 100, qty: 5, cost: 60 },
      { productId: q, unitSize: 10, qty: 4, cost: 5 },
    ]);
    expect(r.status).toBe(200);
    const id = r.data.order.id;
    expect((await read(id)).order.status).toBe("ORDERED");
    expect((await receive([line(p, { qty: 2 })], { orderId: id, billNo: "O1" })).status).toBe(200);
    const part = await read(id);
    expect(part.order.status).toBe("PART");
    expect(part.lines.find((l: { productId: string }) => l.productId === p).gotBase).toBe(200);
    // What is still coming is known in "What to buy".
    expect((await call(manager, "PUT", `/orders/${id}`, { supplierId: s, lines: [line(p)] })).status).toBe(409);
    // Two workers receive the rest at the same moment: one gets a message, nothing is there two times.
    const rest = [line(p, { qty: 3 }), line(q, { unitSize: 10, qty: 4, cost: 5 })];
    const two = await Promise.all([1, 2].map((i) => receive(rest, { orderId: id, billNo: `O2-${i}` })));
    expect(two.map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await read(id)).order.status).toBe("DONE");
    const sum = await testDb.batch.aggregate({ where: { productId: p }, _sum: { qty: true } });
    expect(sum._sum.qty).toBe(500);
    expect(await debt(s)).toBe(120 + 180 + 20);
  });
  // Bug: the last one who saved threw away the products that the other one had added.
  it("two people change the same order: the second one is told to open it again", async () => {
    const [s, p, p2] = [await supplier(), await product(), await product()];
    const one = { productId: p, unitSize: 100, qty: 5, cost: 60 };
    const id = (await order(s, [one])).data.order.id;
    const seen = (await call(manager, "GET", `/orders/${id}`)).data.lines[0].id;
    const save = (lines: object[]) => call(manager, "PUT", `/orders/${id}`, { supplierId: s, lines, seen });
    expect((await save([one, { ...one, productId: p2 }])).status).toBe(200);
    const second = await save([{ ...one, qty: 6 }]);
    expect([second.status, second.data.error]).toEqual([409, expect.stringContaining("Someone else changed")]);
    expect((await call(manager, "GET", `/orders/${id}`)).data.lines).toHaveLength(2);
  });
  // Bug: two workers opened "Receive" for the same order. Both saved, and the same boxes were in the stock twice.
  it("two workers receive the same order: only the first one", async () => {
    const [s, p] = [await supplier(), await product()];
    const id = (await order(s, [{ productId: p, unitSize: 100, qty: 5, cost: 60 }])).data.order.id;
    const answers = await Promise.all([
      receive([line(p, { qty: 2 })], { orderId: id, seen: 0 }),
      receive([line(p, { qty: 2 })], { orderId: id, seen: 0 }, stock),
    ]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    expect((await batchOf(p)).qty).toBe(200);
    expect((await receive([line(p)], { orderId: id, seen: 1 })).status).toBe(200);
  });
  it("correct the bill of one delivery, while the next one of the same order comes in: nobody waits for ever", async () => {
    const [s, p] = [await supplier(), await product()];
    const id = (await order(s, [{ productId: p, unitSize: 100, qty: 5000, cost: 60 }])).data.order.id;
    const first = (await receive([line(p, { qty: 1 })], { orderId: id })).data.delivery.id;
    const l = (await testDb.deliveryLine.findFirstOrThrow({ where: { deliveryId: first } })).id;
    // Paid too much already: then a new price also changes how much of this bill is paid.
    expect((await pay(s, { deliveryId: first, amount: 500, more: true })).status).toBe(200);
    const answers = [];
    for (let i = 1; i <= 25; i++)
      answers.push(
        ...(await Promise.all([
          call(owner, "PATCH", `/deliveries/${first}`, {
            supplierId: s,
            billNo: "",
            dueDate: null,
            lines: [{ id: l, cost: 60 + i }],
          }),
          receive([line(p, { qty: 1 })], { orderId: id }),
          receive([line(p, { qty: 1 })], { orderId: id }),
        ])),
      );
    expect(answers.filter((r) => r.status !== 200).map((r) => r.data)).toEqual([]);
    expect(await debt(s)).toBe(85 + 50 * 60 - 500);
  }, 60_000);
  it("change and stop", async () => {
    const [s, p, q] = [await supplier(), await product(), await product()];
    const id = (await order(s, [{ productId: p, unitSize: 100, qty: 5, cost: 60 }])).data.order.id;
    const body = { supplierId: s, lines: [{ productId: q, unitSize: 10, qty: 7, cost: 5 }] };
    expect((await call(manager, "PUT", `/orders/${id}`, body)).status).toBe(200);
    expect((await read(id)).lines.map((l: { productId: string; qty: number }) => [l.productId, l.qty])).toEqual([
      [q, 7],
    ]);
    expect((await call(other, "GET", `/orders/${id}`)).status).toBe(404);
    expect((await call(other, "PUT", `/orders/${id}`, body)).status).toBe(404);
    expect((await call(manager, "POST", `/orders/${id}/stop`, { reason: "" })).status).toBe(400);
    expect((await call(manager, "POST", `/orders/${id}/stop`, { reason: "Too expensive" })).status).toBe(200);
    expect((await read(id)).order.status).toBe("CANCELLED");
    expect((await receive([line(q)], { orderId: id })).status).toBe(409);
    expect((await call(manager, "POST", `/orders/${id}/stop`, { reason: "again" })).status).toBe(409);
  });
  it("wrong orders", async () => {
    const [s, p] = [await supplier(), await product()];
    const good = { productId: p, unitSize: 100, qty: 1, cost: 60 };
    for (const lines of [[], [{ ...good, qty: 0 }], [{ ...good, qty: 1.5 }], [{ ...good, cost: -1 }], [good, good]])
      expect((await order(s, lines)).status).toBe(400);
    expect((await order("", [good])).status).toBe(400);
    expect((await order("nope", [good])).status).toBe(400);
    expect((await order(s, [{ ...good, unitSize: 7 }])).status).toBe(409);
  });
  it("the PDF for the supplier has no buying prices for a stock worker", async () => {
    const [s, p] = [await supplier(), await product()];
    const id = (await order(s, [{ productId: p, unitSize: 100, qty: 5, cost: 60 }])).data.order.id;
    const get = (token: string) =>
      fetch(`${BASE}/api/v1/orders/${id}/pdf?prices=1`, { headers: { authorization: `Bearer ${token}` } });
    const pdf = await get(manager);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(
      Buffer.from(await pdf.arrayBuffer())
        .subarray(0, 4)
        .toString(),
    ).toBe("%PDF");
    const seen = await call(stock, "GET", `/orders/${id}`);
    expect(seen.data.lines[0].cost).toBeNull();
    expect((await get(cashier)).status).toBe(403);
  });
});

describe("a corrected buying price", () => {
  it("goes also to the products that are in another branch already, or on the way", async () => {
    const garden = (await branch("Garden Road")).id;
    const [s, p] = [await supplier(), await product()];
    // The stock worker does not see prices, and the product is new: the price is 0.
    const d = await receive([line(p, { cost: null, qty: 10 })], { supplierId: s }, stock);
    expect(d.status, JSON.stringify(d.data)).toBe(200);
    const from = await testDb.batch.findFirstOrThrow({ where: { productId: p } });
    expect(Number(from.cost)).toBe(0);
    const send = async (batchId: string, qty: number, fromBranchId: string, toBranchId: string, arrive = true) => {
      const t = await call(owner, "POST", "/transfers", { fromBranchId, toBranchId, items: [{ batchId, qty }] });
      expect(t.status, JSON.stringify(t.data)).toBe(200);
      const id = (
        await testDb.transferLine.findFirstOrThrow({
          where: { batchId },
          orderBy: { transfer: { number: "desc" } },
        })
      ).transferId;
      if (arrive) expect((await call(owner, "POST", `/transfers/${id}`, { do: "receive" })).status).toBe(200);
      return id;
    };
    await send(from.id, 100, main, garden);
    await send(from.id, 100, main, garden);
    const there = await testDb.batch.findFirstOrThrow({ where: { productId: p, branchId: garden } });
    expect([there.qty, Number(there.cost)]).toEqual([200, 0]);
    await send(there.id, 30, garden, main); // back again
    const onTheWay = await send(from.id, 50, main, garden, false);

    const l = await testDb.deliveryLine.findFirstOrThrow({ where: { productId: p } });
    const correct = (cost: number) =>
      call(owner, "PATCH", `/deliveries/${l.deliveryId}`, {
        supplierId: s,
        billNo: "",
        dueDate: null,
        lines: [{ id: l.id, cost }],
      });
    const costs = async () =>
      (await testDb.batch.findMany({ where: { productId: p }, orderBy: { qty: "asc" } })).map((b) => Number(b.cost));
    expect((await correct(60)).status).toBe(200);
    expect(await costs()).toEqual([0.6, 0.6]);
    expect(Number((await testDb.transferLine.findFirstOrThrow({ where: { transferId: onTheWay } })).cost)).toBe(0.6);
    expect((await call(owner, "POST", `/transfers/${onTheWay}`, { do: "receive" })).status).toBe(200);
    expect(await testDb.batch.count({ where: { productId: p } })).toBe(2);

    // The branch gets 220 more for 1.20 each into the same batch number: that price stays.
    const own = await receive(
      [line(p, { unitSize: 1, qty: 220, cost: 1.2 })],
      { supplierId: s, branchId: garden },
      owner,
    );
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    expect((await correct(90)).status).toBe(200);
    expect((await costs()).sort()).toEqual([0.9, 0.9, 1.2]);
  });
  it("also when the other branch corrected the batch number after it came", async () => {
    const garden = (await branch("Garden Road")).id;
    const [s, p] = [await supplier(), await product()];
    await receive([line(p)], { supplierId: s });
    const from = await testDb.batch.findFirstOrThrow({ where: { productId: p } });
    const items = [{ batchId: from.id, qty: 100 }];
    await call(owner, "POST", "/transfers", { fromBranchId: main, toBranchId: garden, items });
    const { transferId } = await testDb.transferLine.findFirstOrThrow({ where: { batchId: from.id } });
    expect((await call(owner, "POST", `/transfers/${transferId}`, { do: "receive" })).status).toBe(200);
    const there = await testDb.batch.findFirstOrThrow({ where: { productId: p, branchId: garden } });
    const name = { batchNo: "B1-NEW", expiry: "2099-02-28" };
    expect((await call(owner, "PATCH", `/stock/batches/${there.id}`, name)).status).toBe(200);
    const l = await testDb.deliveryLine.findFirstOrThrow({ where: { productId: p } });
    const lines = [{ id: l.id, cost: 90 }];
    const bill = { supplierId: s, billNo: "", dueDate: null, lines };
    expect((await call(owner, "PATCH", `/deliveries/${l.deliveryId}`, bill)).status).toBe(200);
    expect(Number((await testDb.batch.findUniqueOrThrow({ where: { id: there.id } })).cost)).toBe(0.9);
  });
  it("while the other branch receives and sends the same products: nobody waits for ever", async () => {
    const garden = (await branch("Garden Road")).id;
    const s = await supplier();
    const list: string[] = [];
    for (let i = 0; i < 6; i++) list.push(await product());
    await receive(
      list.map((p) => line(p)),
      { supplierId: s },
    );
    const mine = await testDb.batch.findMany({ where: { productId: { in: list } } });
    const move = (batches: { id: string }[], fromBranchId: string, toBranchId: string) =>
      call(owner, "POST", "/transfers", {
        fromBranchId,
        toBranchId,
        items: batches.map((b) => ({ batchId: b.id, qty: 5 })),
      });
    const waiting = () =>
      testDb.transfer.findMany({ where: { status: "SENT", lines: { some: { productId: { in: list } } } } });
    const receiveAll = async () =>
      (await waiting()).map((t) => call(owner, "POST", `/transfers/${t.id}`, { do: "receive" }));
    await move(mine, main, garden);
    await Promise.all(await receiveAll());
    const there = await testDb.batch.findMany({ where: { productId: { in: list }, branchId: garden } });
    const ls = await testDb.deliveryLine.findMany({ where: { productId: { in: list } } });
    for (let round = 1; round <= 8; round++) {
      const sent = await Promise.all([1, 2, 3].map((k) => move(k % 2 ? mine : [...mine].reverse(), main, garden)));
      expect(sent.map((r) => r.status)).toEqual([200, 200, 200]);
      const all = await Promise.all([
        ...(await receiveAll()),
        call(owner, "PATCH", `/deliveries/${ls[0].deliveryId}`, {
          supplierId: s,
          billNo: "",
          dueDate: null,
          lines: ls.map((l) => ({ id: l.id, cost: 60 + round })),
        }),
        move([...there].reverse(), garden, main),
      ]);
      expect(all.map((r) => r.status)).toEqual(all.map(() => 200));
    }
    await Promise.all(await receiveAll());
    const costs = await testDb.batch.findMany({ where: { productId: { in: list } } });
    expect([...new Set(costs.map((b) => Number(b.cost)))]).toEqual([0.68]);
  });
});

describe("bills and payments", () => {
  it("one bill, all bills, too much, and a payment taken back", async () => {
    const [s, p] = [await supplier(), await product()];
    await receive([line(p)], { supplierId: s, billNo: "A", dueDate: "2027-05-01" }); // 180
    await receive([line(p, { qty: 1 })], { supplierId: s, billNo: "B", dueDate: "2026-01-01" }); // 60, too late
    expect(await debt(s)).toBe(240);
    expect((await call(accountant, "GET", `/suppliers/${s}`)).data.owe).toMatchObject({ overdue: 60, bills: 2 });
    const late = await call(accountant, "GET", `/bills?supplierId=${s}&show=late&page=1`);
    expect(late.data.bills.map((b: { billNo: string }) => b.billNo)).toEqual(["B"]);

    const a = (await bills(s)).find((b) => b.billNo === "A")!;
    expect((await pay(s, { deliveryId: a.id, amount: 100 })).status).toBe(200);
    expect(await paid(s)).toEqual({ A: 100, B: 0 });
    expect((await pay(s, { amount: 141 })).status).toBe(400); // more than we owe
    expect((await pay(s, { amount: 70 })).status).toBe(200); // first the late one
    expect(await paid(s)).toEqual({ A: 110, B: 60 });
    expect((await pay(s, { amount: 100, more: true })).status).toBe(200);
    expect(await debt(s)).toBe(-30); // they owe us
    // The next bill uses the money that is left.
    await receive([line(p, { qty: 1 })], { supplierId: s, billNo: "C" });
    expect(await debt(s)).toBe(30);
    expect(await paid(s)).toEqual({ A: 180, B: 60, C: 30 });

    const list = (await call(accountant, "GET", `/suppliers/${s}/payments?page=1`)).data.payments;
    const wrong = list.find((x: { amount: number }) => x.amount === 100 && true);
    expect((await call(accountant, "POST", `/supplier-payments/${wrong.id}/remove`, { reason: "" })).status).toBe(400);
    const back = await Promise.all(
      [1, 2].map(() => call(accountant, "POST", `/supplier-payments/${wrong.id}/remove`, { reason: "Typed wrong" })),
    );
    expect(back.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await debt(s)).toBe(130);
    const now = (await call(accountant, "GET", `/suppliers/${s}/payments?page=1`)).data.payments;
    expect(now).toHaveLength(list.length); // the line stays
    expect(now.find((x: { id: string }) => x.id === wrong.id)).toMatchObject({ removedWhy: "Typed wrong" });
  });
  it("two people pay the same bill at the same moment: paid one time", async () => {
    const [s, p] = [await supplier(), await product()];
    await receive([line(p)], { supplierId: s, billNo: "A" });
    const [b] = await bills(s);
    const r = await Promise.all(
      [accountant, owner, accountant].map((t) => pay(s, { deliveryId: b.id, amount: 180 }, t)),
    );
    expect(r.map((x) => x.status).sort()).toEqual([200, 400, 400]);
    expect(await debt(s)).toBe(0);
  });
  it("mobile money and bank need the service and the payment number", async () => {
    const [s, p] = [await supplier(), await product()];
    await receive([line(p)], { supplierId: s });
    const place = (
      (await call(owner, "GET", "/settings")).data.settings.payments.mobile as {
        id: string;
        name: string;
        on: boolean;
      }[]
    ).find((x) => x.on)!;
    const m = { kind: "MOBILE", placeId: place.id, amount: 10 };
    expect((await pay(s, m)).status).toBe(400);
    expect((await pay(s, { ...m, placeId: "nope", number: "X1" })).status).toBe(400);
    expect((await pay(s, { ...m, number: "X1" })).status).toBe(200);
    expect((await pay(s, { ...m, number: "X1" })).status).toBe(409); // the same number two times
    for (const amount of [0, -5, 1.234, "5"]) expect((await pay(s, { amount })).status).toBe(400);
  });
  it("the same paper bill cannot come in two times; an old bill has only money", async () => {
    const [s, p] = [await supplier(), await product()];
    expect((await receive([line(p)], { supplierId: s, billNo: "Z-9" })).status).toBe(200);
    expect((await receive([line(p)], { supplierId: s, billNo: "z-9" })).status).toBe(409);
    const old = (body: object) => call(accountant, "POST", `/suppliers/${s}/old-bill`, { branchId: main, ...body });
    expect((await old({ billNo: "Z-9", total: 5 })).status).toBe(409);
    expect((await old({ billNo: "OLD", total: 0 })).status).toBe(400);
    expect((await old({ billNo: "OLD", total: 99.5, dueDate: "2026-02-31" })).status).toBe(400);
    expect((await old({ billNo: "OLD", total: 99.5, dueDate: "2026-02-28" })).status).toBe(200);
    expect(await debt(s)).toBe(279.5);
    expect((await batchOf(p)).qty).toBe(300);
  });
});

describe("correct the buying prices", () => {
  it("a delivery of a stock worker: the manager types the real prices", async () => {
    const [s, p] = [await supplier(), await product()];
    const r = await receive(
      [line(p, { cost: null }), line(p, { cost: null, unitSize: 10, qty: 5, batchNo: "B2" })],
      { supplierId: s, billNo: "K" },
      stock,
    );
    const id = r.data.delivery.id;
    const d = (await call(manager, "GET", `/deliveries/${id}`)).data.delivery;
    expect(d).toMatchObject({ priced: false, total: 0 });
    const lines = d.lines.map((l: { id: string; unitSize: number }) => ({
      id: l.id,
      cost: l.unitSize === 100 ? 70 : 7.5,
    }));
    const body = { supplierId: s, billNo: "K", dueDate: null, lines };
    expect((await call(stock, "PATCH", `/deliveries/${id}`, body)).status).toBe(403);
    expect((await call(other, "PATCH", `/deliveries/${id}`, body)).status).toBe(404);
    expect(
      (await call(manager, "PATCH", `/deliveries/${id}`, { ...body, lines: [{ id: "nope", cost: 1 }] })).status,
    ).toBe(404);
    expect((await call(manager, "PATCH", `/deliveries/${id}`, body)).status).toBe(200);
    const now = (await call(manager, "GET", `/deliveries/${id}`)).data.delivery;
    expect(now).toMatchObject({ priced: true, total: 247.5 }); // 3 x 70 + 5 x 7.5
    const b = await testDb.batch.findMany({ where: { productId: p }, orderBy: { batchNo: "asc" } });
    expect(b.map((x) => Number(x.cost))).toEqual([0.7, 0.75]);
    expect(await debt(s)).toBe(247.5);
    // The history of buying prices: 7.50 for a strip is 7.1% more than 70 for a box.
    const h = (await call(manager, "GET", `/stock/product/${p}/buying`)).data.lines;
    expect(h.map((x: { change: number | null }) => Math.abs(x.change ?? 0))).toContain(0);
    expect((await call(stock, "GET", `/stock/product/${p}/buying`)).status).toBe(403);
  });
  it("another supplier: the debt goes with the bill, but not when it is paid", async () => {
    const [s, t, p] = [await supplier(), await supplier(), await product()];
    const id = (await receive([line(p)], { supplierId: s, billNo: "M" })).data.delivery.id;
    const body = { supplierId: t, billNo: "M", dueDate: null, lines: [] };
    expect((await call(manager, "PATCH", `/deliveries/${id}`, body)).status).toBe(200);
    expect([await debt(s), await debt(t)]).toEqual([0, 180]);
    await pay(t, { deliveryId: id, amount: 10 });
    expect((await call(manager, "PATCH", `/deliveries/${id}`, { ...body, supplierId: s })).status).toBe(400);
    expect((await batchOf(p)).supplierId).toBe(t);
  });
});

describe("back to the supplier", () => {
  it("out of the stock and off the bill; never more than there is", async () => {
    const [s, p] = [await supplier(), await product()];
    const id = (await receive([line(p)], { supplierId: s, billNo: "R" })).data.delivery.id;
    const b = await batchOf(p);
    const back = (qty: number, more: object = {}) =>
      call(manager, "POST", "/supplier-returns", {
        supplierId: s,
        deliveryId: id,
        reason: "Broken",
        items: [{ batchId: b.id, qty }],
        ...more,
      });
    expect((await back(301)).status).toBe(409);
    expect((await back(0)).status).toBe(400);
    expect((await back(1, { reason: "" })).status).toBe(400);
    expect((await back(1, { reason: "Other" })).status).toBe(400);
    const r = await Promise.all([back(200), back(200)]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await batchOf(p)).qty).toBe(100);
    expect(await debt(s)).toBe(60); // 180 - 200 pills at 0.60
    const m = await testDb.stockMove.findFirstOrThrow({ where: { productId: p }, orderBy: { id: "desc" } });
    expect(m).toMatchObject({ kind: "SUPPLIER", qty: -200, after: 100 });
    // The supplier gives less than we paid.
    expect((await back(100, { total: 50 })).status).toBe(200);
    expect(await debt(s)).toBe(10);
    const list = (await call(manager, "GET", `/supplier-returns?supplierId=${s}&page=1`)).data;
    expect(list.total).toBe(2);
    expect(list.returns[0]).toMatchObject({ total: 50, reason: "Broken" });
    expect((await call(other, "GET", `/supplier-returns?supplierId=${s}&page=1`)).data.total).toBe(0);
  });
});
