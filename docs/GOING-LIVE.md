# Going live (put PharmacyMS on the internet)

PharmacyMS runs on one server on the internet, and all your computers and phones open it. For that you need a few accounts.
**These accounts are yours.** You make them, and you keep the passwords.

**Each pharmacy gets its own server, its own database and its own keys.** Never put two pharmacies in one system, and never use a server that already runs another system.

## What you need

| What | Why | Example companies |
|---|---|---|
| A server or hosting | The computer on the internet that runs PharmacyMS | A cloud server (VPS) like DigitalOcean, Hetzner, AWS Lightsail. |
| A domain | The web address, like `pharmacy.yourcompany.com` | Any domain seller (Namecheap, GoDaddy, Cloudflare...) |
| Twilio (optional) | SMS for password codes | twilio.com. Type the keys in Settings > SMS. |
| Cloud storage | The second copy of your backups, in another place | Cloudflare R2 or Amazon S3 |

Pick a server location **close to the pharmacy** so the system is fast. Test the speed from a branch before you decide.

## Make the server

Background work (emails, stock alerts, Watchdog) runs by itself. Photos stay on the server.

1. Make a cloud server with **Ubuntu**, 2 CPU and 4 GB memory is enough to start for one pharmacy with a few branches.
2. In your domain settings, add an **A record**: `pharmacy` -> the server IP address. (Do the same for `demo` only if you want the demo website online. A pharmacy does not need it.)
3. Log in to the server and install Docker: https://docs.docker.com/engine/install/ubuntu/
4. Get the code and fill the settings:
   ```
   git clone https://github.com/kulmiss/pharmacyms.git
   cd pharmacyms
   cp .env.example .env
   nano .env
   ```
   (Is the project on GitHub private? Then read "Private project on GitHub" below first.)

   Fill in: `SUPERADMIN_NAME`, `SUPERADMIN_PHONE`, `SUPERADMIN_PASSWORD` (your own password, 10 letters and numbers or more; the setup refuses the example password `change-me-now`), `DB_PASSWORD` (see "Database password" below), `BACKUP_PASSWORD` (see "Password for the backup files" below), `DOMAIN`, `DEMO_DOMAIN`, `CRON_SECRET` (any long random text), `SETTINGS_KEY` (any long random text, 32 letters or more; never change it), and Twilio if you have it (or type the Twilio keys later in Settings > Messages (Twilio)).
5. Start:
   ```
   docker compose -f docker-compose.yml -f docker-compose.server.yml up -d --build
   ```
6. Open `https://your-domain`. HTTPS (the lock) is made by itself in about 1 minute.

**Update later:** run `bash update.sh` in the pharmacyms folder. It makes a backup first, gets the newest code, starts it and tests it. If something goes wrong, the old version comes back by itself. Or use the button "Update now": see [UPDATE-AND-BACKUP.md](UPDATE-AND-BACKUP.md).

**Make the server safe (do this once, right after you make the server):**
- Turn on the firewall (the wall that blocks other doors). Only 3 doors stay open: 22 (your login to the server), 80 and 443 (the website):
  ```
  sudo ufw allow 22 && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
  ```
- Turn on automatic safety updates for Ubuntu: `sudo apt install unattended-upgrades && sudo dpkg-reconfigure -plow unattended-upgrades`
- Log in to the server with an SSH key, not a password, if your server company offers it.
- Logs cannot fill the disk: each box keeps at most 50 MB of logs.

**Backups:** a copy of the databases AND the photos is made every day in the `backups` folder on the server. Copies are kept 14 days. A backup on the same server is not enough if the server breaks, so also set up the **second copy** (below). Then it is sent to another place by itself every day.

- The system looks every minute if the last good backup is 24 hours old. A computer that was off or asleep makes its backup soon after it wakes up. A backup that failed is tried again after 10 minutes, and then every 6 hours.
- If a backup does not work, the super admin sees a red alert in the system ("The daily backup is not working"). `https://your-domain/api/health` also shows `"backup": "ok"`, `"failed"` or `"old"`.
- A broken day never deletes good copies. Old copies are removed only after a new good copy is made.

### Password for the backup files

The backup files hold your sales, prices, and the names and phone numbers of your workers. Lock them with a password, so nobody else can read them.

1. In `.env` set `BACKUP_PASSWORD="..."`. Use 20 or more letters and numbers.
2. **Write the password on paper and keep it in a safe place** (not only on this computer).
   If you lose it, nobody can open the backups. There is no other way in.
3. Run the start command again (`update.bat` or `start.bat` on Windows).

- From the next backup, each file is locked and its name ends with `.gpg`, like `pharmacyms_2026-12-16_0300.dump.gpg`.
- Older files in the `backups` folder are locked at the next backup too.
- A folder second copy: an old open file is removed there when its locked copy has arrived. Cloud storage: old open files stay until they are 30 days old. Delete them by hand if you want them gone sooner.
- To put a locked backup back, `BACKUP_PASSWORD` in `.env` must be the password the file was locked with. Use the full file name with `.gpg`.
- Do not change the password without a reason. Files made with the old password still need the old password.
- The Watchdog page shows "Backup files have a password".
- With a password, PharmacyMS can also send the locked database file to your Telegram after each backup (see [ALERTS.md](ALERTS.md)).

(For the IT person: the lock is `gpg --symmetric` with AES-256. Open one by hand with `gpg -d file.gpg > file`.)

### Second copy (in another place, by itself)

Every day, right after the backup, PharmacyMS can send the copy to a second place. Use one or both:

**A. Cloud storage (best for a server).** We suggest **Cloudflare R2** (the first 10 GB are free; Amazon S3 also works).
1. In Cloudflare: R2 > **Create bucket**. Name it, for example, `pharmacyms-backups`. Use a new bucket only for backups (not the photos bucket).
2. R2 > **Manage API tokens** > **Create API token**. Choose "Object Read & Write", only for this bucket. Copy the **Access Key ID**, the **Secret Access Key** and the address (endpoint) `https://<account id>.r2.cloudflarestorage.com`.
3. In `.env` fill in:
   ```
   BACKUP_S3_BUCKET="pharmacyms-backups"
   BACKUP_S3_ENDPOINT="https://<account id>.r2.cloudflarestorage.com"
   BACKUP_S3_PROVIDER="Cloudflare"
   BACKUP_S3_REGION="auto"
   BACKUP_S3_ACCESS_KEY="..."
   BACKUP_S3_SECRET_KEY="..."
   ```
   For Amazon S3: leave `BACKUP_S3_ENDPOINT` empty, `BACKUP_S3_PROVIDER="AWS"`, and your region, like `eu-central-1`.

**B. A folder (best for a laptop).** A USB disk, or your OneDrive / Google Drive folder (they send it to the cloud by themselves).
In `.env`: `BACKUP_COPY_DIR="D:/PharmacyMS-backups"` (on Windows use `/`, not `\`).

Then run the start command again (`start.bat`, or the `docker compose ... up -d --build` command). To test at once:
`docker compose exec backup env ONCE=1 sh /backup.sh` . It prints "Second copy ... done".

- The files are kept **30 days** in the second place (change it with `BACKUP_COPY_KEEP_DAYS`). Old ones are removed only after a good new copy.
- Space: each day has a full copy of the photos. 30 days × the size of your photos is needed. Check the size in your cloud account after a few weeks.
- If the second copy does not work, the owner gets a red alert ("The second backup copy is not working"), also on Telegram. `https://your-domain/api/health` shows `"backupCopy": "ok"`, `"failed"`, `"old"` or `"off"` (not set up).
- To put back a copy from the second place: download the files into the `backups` folder on the server, then follow "Put a backup back" below.

**Put a backup back (restore):**
The backup first goes into a new database. It takes the place of the old one only when everything is in. A broken file changes nothing.

1. Look at the file names: `ls backups`
2. Stop the app: `docker compose stop app demo`
3. Put the copy back (use your file names):
   `docker compose run --rm --entrypoint sh backup /restore.sh pharmacyms_2026-12-16_0300.dump photos-uploads_2026-12-16_0300.tar.gz`
4. Start the app: `docker compose start app demo`
5. Log in and check the newest items.

Practice this once before you go live (for example on the demo database: `pharmacyms_demo_....dump`), so you know it works.

**Database password:** set `DB_PASSWORD` in `.env` to a long password (letters, numbers, `-` and `_` only, 20 or more). You never type it anywhere else.
- On a real web address the app **will not start** while the password is still `postgres`. It prints why.
- You can change it at any time, also when the database already has data: change `DB_PASSWORD` in `.env` and run the start command again. The database gets the new password by itself. Nothing is lost.
- If you lose it: just type a new one in `.env` and start again.

## Private project on GitHub

When the project on GitHub is private, a server can only get new versions with its own key. Without the key the page
**Update and backup** says that GitHub did not give the new version. The pharmacy keeps working, but it gets no updates.

**The server runs already.** Do this *before* you make the project private:

1. In the `pharmacyms` folder on the server, run `bash update-helper.sh key`. It shows a line that starts with `ssh-ed25519`.
2. Open the address that it shows. Put the line in the box **Key**. Do **not** tick "Allow write access". Press **Add key**.
3. Run `bash update-helper.sh key` again. It must say **"The key works"**.
4. Now make the project private: on GitHub, **Settings > General > Danger Zone > Change visibility**.
5. On the page **Update and backup**, press **Look for a new version**. There must be no error.

**A new server, and the project is private already:**

```
ssh-keygen -t ed25519 -N "" -f ~/.ssh/pharmacyms && cat ~/.ssh/pharmacyms.pub
```

Add that line on GitHub (the project > **Settings > Deploy keys > Add deploy key**, without write access). Then:

```
GIT_SSH_COMMAND="ssh -i ~/.ssh/pharmacyms" git clone git@github.com:kulmiss/pharmacyms.git
cd pharmacyms && bash update-helper.sh key
```

- Each server has its own key. The key can only read, and only this one project.
- A server is stolen or sold? Delete its key on GitHub. It can not get the code any more.
- GitHub gives a private project only some free test minutes each month. One check of a change uses about 26 minutes.
  See **Settings > Billing** on GitHub.

**Before you sell to another pharmacy:** today every server gets the *full code*, and builds the program from it. That is
fine for your own pharmacy. A customer with their own server could read and copy the code. So keep the servers of
customers in your own account, or first let a developer change the update, so that it sends only the finished program.

## HTTPS is required

On a real web address, the system only works with **https** (the lock in the browser).
- If `APP_URL` is a real web address with `http://`, the system **will not start**. It prints why.
- If someone opens the `http://` address, they are sent to `https://`. Saving over plain `http://` is refused.
- Phones and computers are told to always use https (this is called HSTS).
- On your own laptop or office network (`localhost`, `192.168...`, `10....`) http still works.

## Two-step login (owner, super admin, and every role that sees all branches)

The owner, the super admin and every worker whose role **sees all branches** log in with **password + a 6-digit code** from an authenticator app on their phone (Google Authenticator, Microsoft Authenticator, Authy...). Other workers use only the password.
- **First login:** the system shows a picture (QR code). Scan it with the app, type the code, and **save the 10 backup codes** on paper.
- **Lost phone (owner):** the super admin opens Workers, the owner, then **Reset authenticator app**. The owner sets it up again at the next login.
- **Lost phone (super admin):** use a backup code. If none are left, run on the server: `docker compose exec app npm run reset-2fa -- +254700111222`
- 5 wrong codes lock the account for 1 hour, the same as wrong passwords. The super admin can change both numbers in Settings > Login safety.
- The demo website does not ask for the code.

## The first day (checklist)

**The server**
- [ ] `DB_PASSWORD` and `BACKUP_PASSWORD` are set in `.env`. The backup password is on paper, in a safe place.
- [ ] The firewall is on (see "Make the server safe").
- [ ] The second backup copy is set up, and the files show up there.
- [ ] `last-backup.json` in the folder `backups` says `"ok":true`, `"locked":true` and `"copy":"ok"`.
- [ ] You put one backup back as a test (see "Put a backup back").
- [ ] The update helper runs: `bash update-helper.sh install`. A private project has its key.

**The settings**
- [ ] Log in as super admin. Set up the authenticator app and save the backup codes on paper.
- [ ] Fill in the setup page: name, country, money and the first branch.
- [ ] Settings, together with a local expert: tax, the words on the receipt, medicine that needs a doctor's paper, expired medicine. We suggest: **do not sell expired medicine**.
- [ ] The names of your mobile money services and banks.
- [ ] Feature Switches: turn OFF what you do not use yet.
- [ ] Emails: fill in Settings > Email, press **Send a test**, then type the addresses of the people. See [EMAIL.md](EMAIL.md).
- [ ] SMS for password codes (optional): type the Twilio keys and send a test.
- [ ] Phone alerts (optional): set up Telegram and the outside checker, then press **Send a test alert** on the Watchdog page. See [ALERTS.md](ALERTS.md).

**Products and people**
- [ ] Products, units and prices (with Excel, if there are many). Check ten of them by hand: how many pills are in a strip, how many strips are in a box, and each price.
- [ ] The first stock, with batches and expiry dates.
- [ ] Workers and roles. Each worker has their own account. Nobody shares a password.

**The counter**
- [ ] Each computer: Chrome or Edge, its own Windows password, and not a private window. Open **Sell** one time and pick the branch. It gets its own letter.
- [ ] Print a test receipt on the real printer.
- [ ] Do one full test sale. Look at the stock. Then cancel the sale, and look at the stock again.
- [ ] Turn off the internet at the counter and sell one thing. Turn it on again: the sale must come in by itself.
- [ ] Close the shift: count the cash, and see that the difference is 0.

**The first two weeks**
- [ ] Keep your old way (paper or Excel) next to the system for some days, and compare the money each evening.
- [ ] Count the stock of 20 products each week, and compare.
- [ ] Look at the Watchdog page each morning.

## Full test on a safe copy first (staging)

Before you go live, and before each big update, test everything on a **copy** of the server setup.
The copy has its own name and its own data. It never touches your real data.
On a Linux computer or server with Docker (or Windows with WSL), in the pharmacyms folder:

```
bash scripts/staging/run.sh        # about 10 minutes: builds, starts the copy, runs every test
```

It prints OK or FAIL for each check and saves the result in `staging-backups/results.txt`.
The copy keeps running, so you can try it: open https://pharmacyms.localhost (all passwords: demo1234).
Messages, Telegram alerts and emails go to a fake server, so nobody gets a real SMS or email.
GitHub runs this full test for every pull request. You can also start it by hand: **Actions > Full test > Run workflow**.
