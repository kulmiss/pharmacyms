# PharmacyMS

A complete system for a pharmacy: selling, stock, expiry dates, buying, workers, money and reports.
Each pharmacy gets its own copy with its own database. Nothing of one country is in the code:
the country, the money, the tax and the rules are in **Settings**.

- Sell by box, strip or pill. It also works when the internet stops.
- Stock by batch, with expiry dates and clear warnings.
- Suppliers, orders, bills and debts.
- Cashier shifts, returns, discounts and small costs.
- Reports (PDF and Excel), emails, alerts and daily locked backups.
- One or many branches. Seven ready-made roles, and the owner can change what each role may do.
- A small website with the branches, phones and opening hours.

The system gives **no medical advice** and saves **no patient or doctor data**.

## Start it on a Windows computer

See **[docs/SETUP-WINDOWS.md](docs/SETUP-WINDOWS.md)**. In short: install Docker Desktop, then double-click `start.bat`.

- Real system: http://localhost:3000 (starts empty, with a short setup page)
- Demo: http://localhost:3001 (made-up data, password `demo1234`)

## Guides

| Guide | What is in it |
| --- | --- |
| [GOING-LIVE.md](docs/GOING-LIVE.md) | Server, domain, HTTPS, backups, checklist |
| [UPDATE-AND-BACKUP.md](docs/UPDATE-AND-BACKUP.md) | New versions, the backup file, and putting it back |
| [ALERTS.md](docs/ALERTS.md) | Phone alerts (Telegram) when something stops working |
| [EMAIL.md](docs/EMAIL.md) | Reports and alerts by email |
| [HOW-THE-CODE-IS-BUILT.md](docs/HOW-THE-CODE-IS-BUILT.md) | For developers: folders, rules, commands |
| [HOW-THE-PHARMACY-WORKS.md](docs/HOW-THE-PHARMACY-WORKS.md) | For developers: stock, selling, money, reports |

## For developers

Next.js, TypeScript, Tailwind, PostgreSQL and Prisma. Use **Node 22**.

```
npm install
cp .env.example .env          # then fill in your values
npx prisma migrate deploy     # make the tables
npx tsx prisma/seed.ts        # roles + first super admin
npm run dev                   # http://localhost:3000
```

Demo data on a separate database: set `DEMO_MODE=true` and a demo `DATABASE_URL`, then `npm run demo:reset`.

## Rules

- Never put passwords or secret keys in this repository. Use `.env` (it is not uploaded).
- All words in the system use very easy English.
- Sales and stock history can not be changed or deleted. The database blocks it.
- The server checks the rights for every action. Hiding a button is not enough.
