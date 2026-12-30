# Run PharmacyMS on a Windows laptop

This guide is in easy steps. You do it one time. After that, you only double-click **start.bat**.

Each laptop has its **own database**. Data is not shared between laptops.

## What you need (one time)

1. **Docker Desktop** — a free program that runs PharmacyMS in a safe box.
   - Download: https://www.docker.com/products/docker-desktop/
   - Install it. Restart the laptop if it asks.
   - Open Docker Desktop. Wait until it says "Engine running".
2. **Git** — a program that gets the code from GitHub.
   - Download: https://git-scm.com/download/win
   - Install it. You can click "Next" on every step.

## Get the code (one time)

1. Open the **Command Prompt** (press the Windows key, type `cmd`, press Enter).
2. Type these lines. Press Enter after each one:

```
cd %USERPROFILE%\Documents
git clone https://github.com/kulmiss/pharmacyms.git
cd pharmacyms
copy .env.example .env
notepad .env
```

3. Notepad opens the settings file. Change these lines:
   - `SUPERADMIN_PHONE` — your phone, like `+254700111222`
   - `SUPERADMIN_PASSWORD` — a strong password
   - `DB_PASSWORD` — a password for the database (letters and numbers only, 20 or more). You never type it anywhere else.
     If PharmacyMS already runs on this laptop, you can still add it: your data stays.
4. Save and close Notepad.

## Start PharmacyMS

- Double-click **start.bat** in the `pharmacyms` folder.
- The first time takes 5 to 10 minutes. Next times are fast.
- Your browser opens:
  - **Real system:** http://localhost:3000 — log in with the phone and password from `.env`.
  - **Demo website:** http://localhost:3001 — dummy data for testing. Password for all demo accounts: `demo1234`.

## Stop PharmacyMS

- Double-click **stop.bat**. Your data stays safe.

## Get the newest version

- Double-click **update.bat**. It gets the new code from GitHub and restarts PharmacyMS.
- At the end it says "PharmacyMS is updated." If it says "PharmacyMS is NOT updated", read the text above it. The most
  common reasons: no internet, or Docker Desktop is not open.

The 3 files also work when the `pharmacyms` folder is inside Ubuntu (WSL, the small Linux in Windows).

## Backups

- A copy of both databases and the photos is made every day in the `backups` folder.
- The last 14 days are kept.
- **Password:** the files hold your sales, prices, and the names and phone numbers of your workers. In `.env` set `BACKUP_PASSWORD` to lock them.
  Write the password on paper. If you lose it, nobody can open the backups.
- **Second copy:** if this laptop breaks or is stolen, the `backups` folder is lost too.
  So send each copy to a second place as well. In `.env` set `BACKUP_COPY_DIR` to a USB disk or to your
  OneDrive or Google Drive folder, like `BACKUP_COPY_DIR="C:/Users/YourName/OneDrive/PharmacyMS-backups"`
  (use `/`, not `\`). Then double-click **start.bat** again. See "Second copy" in [GOING-LIVE.md](GOING-LIVE.md).

## Problems?

| Problem | What to do |
|---|---|
| start.bat says "Something went wrong" | Open Docker Desktop and wait until it is running. Try again. |
| The page does not open | Wait one more minute, then refresh the page. |
| "Port is already allocated" | Another program uses port 3000 or 5432. Close it, or restart the laptop. |
| I forgot the super admin password | Change `SUPERADMIN_PASSWORD` only works for a new database. Ask the developer for help. |

## SMS

The system sends SMS for one thing: the code when a worker forgot the password. The super admin sets it up in
**Settings > SMS** (with an account at twilio.com). Without it, a manager sets a new password on the Workers page.
