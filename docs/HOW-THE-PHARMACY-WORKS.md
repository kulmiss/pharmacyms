# How the pharmacy part works (for developers)

Read this before you change products, stock, selling, money or reports.
The folders and the commands are in [HOW-THE-CODE-IS-BUILT.md](HOW-THE-CODE-IS-BUILT.md).

## Counting: box, strip, pill

- Each product has units, for example box = 100, strip = 10, pill = 1. The smallest unit always has the size 1.
- The database saves **only the smallest unit**, as a whole number. 3 boxes, 4 strips and 5 pills are saved as 345.
- `src/lib/units.ts` turns the number back into words (`formatStock`). Never do this in a screen by hand.

## Stock

- Stock is saved for each **batch** in each branch (`Batch.qty`). A batch has a batch number, an expiry date and a buying price.
- `src/modules/stock/move.ts` is the **only** place that changes stock. First `lockStock`, then `moveStock`.
  `moveStock` also writes the history (`StockMove`). The database refuses to change or delete the history.
- A sale takes the batch that expires first, and never an expired one (when "block expired" is on). See `src/lib/batches.ts`.
- **Always lock in this order**, or two workers can wait for each other for ever:
  order → supplier → sale → stock → shift.

## Money

- Money is `Decimal` in the database. In code, round only with `roundTo(n, decimals)` from `src/lib/money.ts`.
- The number of decimals comes from the currency in Settings (KES has 2, UGX has 0, KWD has 3).
- Tax is counted for each line in `src/lib/tax.ts`: inside the price, or added at the end.
- A sale keeps its own copy of prices, tax, names and buying prices. A later change never changes an old sale.
- Only people with the right `costs.view` get buying prices and profit from the server. Check this in each new answer.

## Selling

1. The computer at the counter keeps the products of its branch (`src/modules/sell/idb.ts`, IndexedDB in the browser).
   It never gets buying prices.
2. "Finish" writes the sale on this computer first, then sends it (`src/modules/sell/engine.ts`).
3. The server checks everything again and saves it (`src/modules/sales/save.ts`).
4. The computer makes the id of the sale. So the same sale sent two times is saved one time.
5. Each computer has its own letter and its own numbers: A-000123. Two computers never make the same number.

**A sale with internet** is refused when something is wrong (sold out, other price).
**A sale without internet** already happened. It is always saved. If something is wrong, `Sale.problem` says what,
the stock may go below 0, and a manager gets an alert.

Without internet a worker starts with a PIN. The computer keeps only a check of the PIN, and the list of waiting sales
can be saved as a locked file. The page itself comes from the service worker `public/counter-sw.js`.

## After the sale

- A sale can not be deleted. The database refuses it. It can be **cancelled**, with a reason and a name (`cancelSale`).
- Things that come back (`takeBack`) wait first. A pharmacist then decides: on sale again, or thrown away (`decide`).
- The cash that should be in the box is counted in one place: `expectedCash` in `src/modules/sales/shifts.ts`.
  start + cash sales − cash given back − money out − cash to suppliers.

## Reports

All numbers come from `src/modules/reports/service.ts`. Home and the emails use the same functions, so they always agree.

- A cancelled sale does not count.
- A return counts on the day that it came back, not on the day of the sale.
- Net sales = sold − given back. Profit = net sales − tax − buying price.
  The buying price comes back only for products that go on sale again.
- Rows are exact. Only the numbers on the screen are rounded. If you round each row first, two reports differ by some cents.
- A day starts at midnight in the time zone of the pharmacy (`localDayStart`).

## Rights and branches

- A worker can have more than one role. The rights are added together. See `src/lib/permissions.ts`.
- Every route says which right it needs. A worker who sees only one branch gets only that branch: use the helpers of
  `src/modules/stock/branch.ts`, and test it with a worker of the other branch.

## Add a new page, step by step

1. Add the right in `src/lib/permissions.ts`, and an on/off switch in `src/modules/registry.ts`.
2. Tables: change `prisma/schema.prisma`, then make a migration. A new version only **adds** things. It never deletes data.
3. Put the rules and the database work in `src/modules/<name>/service.ts`.
4. Make the route with `route({ perm, feature }, ...)`.
5. Make the page, and add it to the menu in `src/components/nav.ts`.
6. Write its help in `src/modules/help/`. A test fails when a page in the menu has no help.
7. Add tests: the rules, the API (also with a worker who has no right), and the page.

## Space for later

These parts are **not built**. This is where they fit:

| Part | Where |
| --- | --- |
| Health insurance | A new kind of `SalePayment` (a sale can already have more than one payment), and a table for claims |
| Pay later | A new kind of `SalePayment`, and a table for what a customer owes, like `src/modules/buying/debts.ts` for suppliers |
| Online orders | A new table for orders. When the customer comes for it, it becomes a normal sale |
| Doctor's papers | A table that belongs to `SaleLine`. This is private health data: ask a lawyer first, and lock the pictures |
| Second language | All words are in the screens and in `src/modules/help/`. They must first move to one file for each language |
