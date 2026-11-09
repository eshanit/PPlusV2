# Live server prep: demo of monitoring + reporting (November 2026)

Handoff for the Claude session running on the live VM. Written 2026-11-09 from
the developer laptop. Read `CLAUDE.md` and `DEMO_ENVIRONMENT.md` first; this file
adds what happened since 2026-11-04 and what the server still needs.

**Rules for this work**

- Inspect before changing anything. The laptop session could not see the server,
  so where this file says "probably", check it.
- Never touch the client's real data: CouchDB `penplus_*` (no `_demo`) and MySQL
  `ncdpplus`. Back up before anything destructive.
- Never write passwords into this file, other docs, commits, or chat output.
- Ask the user before resetting demo data (see §5): the client may have entered
  test data since 2026-11-07.
- Don't commit or push unless the user asks.

---

## 1. Goal

The client has been sent one YouTube video covering both apps
(https://youtu.be/VkFAAJgvItQ) and these two demo links:

| App | URL | Must show |
|---|---|---|
| Monitoring | http://penplus-monitoring.solidarmed.net:3005 | Demo data (`penplus_demo_*`) |
| Reporting | http://penplus-monitoring.solidarmed.net:8002 | Demo data (`ncdpplus_demo`), latest code |

Both must run the code in commit `194cd0f` (or later) and show the showcase
dataset, so what the client clicks matches the video.

---

## 2. What changed since DEMO_ENVIRONMENT.md (2026-11-04)

### Code (commit `c8a8b7a`, merged as `194cd0f`)

Reporting only. **The monitoring app (`monitoring/app`, `nuxt.config.ts`) has
not changed since `1c073d3`**, so the 3005 build doesn't need rebuilding if it
was built from `1c073d3`.

Reporting changes the server needs:

- **New migration** `2026_11_07_000001_day_progress_against_latest_earlier_scores`
  (replaces the `v_day_progress` view). Run `migrate`.
- **Front-end changes** (Vue pages, new components). Run `npm run build`.
- **New route** `/echo-activity` (Echo Activity report, marked Pro).
- **Report logic changes**: item-level figures use each journey's latest score
  (`v_latest_item_scores`), the heatmap's Latest column and day deltas, gap status,
  overdue and history on the gap reports, Mentor wording (`scoreMeanings.js`),
  not-assessable marks, the Not assessable dashboard card, and fixed district
  filters on Needs Attention and Evaluator Activity. Clear report caches after
  deploying: `php artisan cache:clear-reports --all`.
- New cache key `report:dashboard:not_assessable` (already in `ClearReportCache`
  and `SyncCouchDb`).
- No new Composer or npm packages that we know of. Run `composer install` and
  `npm ci` anyway if the lock files changed.

### Server (done by the user; details unknown to the laptop)

Between 2026-11-04 and 2026-11-07 the user, following advice from the laptop
session:

- **Backed up** CouchDB and MySQL. Locations unknown. Ask the user, and also
  check for `backups/refresh-2026-11-04/` from the earlier session.
- **Turned off the reporting scheduler** (the cron line running
  `php artisan schedule:run`), so nothing syncs CouchDB into MySQL on its own.
- **Kept the 2026-11-04 setup** (confirmed by the user on 2026-11-09): the demo
  uses the `penplus_demo_*` databases on the existing CouchDB on port 5984, and
  `ncdpplus_demo` in MySQL. There is no Docker: CouchDB, MySQL, Node and PHP
  run directly on the VM.

Port 3005 has been serving the monitoring demo to the client since about
2026-11-07. Port 8002 has not been sent to the client before the email with the
new video, so it may still point at the real `ncdpplus` database (that was the
state on 2026-11-04).

---

## 3. Survey first (read-only)

Report the answers to the user before changing anything.

1. **Code version**: `git log -1 --oneline` and `git status` in the repo
   (expected `/var/www/html/PPlusV2`). Note any local changes on the server.
2. **CouchDB**: the existing CouchDB on 5984. List `_all_dbs` and confirm all
   five `penplus_demo_*` databases are there, alongside the real `penplus_*` ones
   (leave those alone).
3. **Two-backend problem** (`DEMO_ENVIRONMENT.md` §2): read
   `penplus_demo_sessions` `doc_count` and `update_seq` about 20 times with fresh
   connections (`curl -H 'Connection: close'`). If they ever differ, stop and tell
   the user: syncing into reporting is unsafe until it's fixed.
4. **Monitoring on 3005**: find the process (`pgrep -af index.mjs`). Check that
   the build uses the demo prefix
   (`grep -c penplus_demo monitoring/.output/server/chunks/nitro/nitro.mjs`) and
   when it was built (`ls -l --time-style=full-iso monitoring/.output`).
5. **Reporting on 8002**: find the process (`pgrep -af 'artisan serve'`, or
   Nginx/Apache config) and how it was started. Which `.env` does it use? Is there
   a config cache (`reporting/bootstrap/cache/config.php`)? Which database does it
   read? Check in the browser or with curl: the showcase mentee **Tendai Moyo**
   should appear on Journey Status if it's the demo.
6. **Scheduler**: confirm it's still off (`crontab -l`, `sudo crontab -l`,
   `sudo crontab -u www-data -l`, `/etc/cron.d/`).
7. **Demo data state**: count sessions and gaps in `penplus_demo_*` and in
   `ncdpplus_demo`. The fresh showcase seed is 47 sessions and 14 gaps across 15
   journeys (10 mentees). More than that means the client (or anyone) has added
   data.

---

## 4. Point reporting on 8002 at the demo

`DEMO_ENVIRONMENT.md` §5.4 explains the trap: **a config cache makes `--env=demo`
do nothing**, so Laravel silently uses whatever was cached.

**Recommended:** nobody uses the real reporting now (the user confirmed the old
apps are no longer in use), so make the demo the server's default reporting
config rather than relying on `--env=demo`:

1. Back up `reporting/.env` (for example to `reporting/.env.real`, kept out of git).
2. Put the demo values in `reporting/.env`: `DB_DATABASE=ncdpplus_demo` and the
   five `COUCHDB_DB_*=penplus_demo_*` names (copy from `reporting/.env.demo`).
3. `php artisan config:clear`, then check `php artisan db:show` (should show
   `ncdpplus_demo`) and `php artisan config:show couchdb` (database names should
   all be `penplus_demo_*`; this prints the password, so don't echo it to the user).
4. Restart the 8002 process.

The alternative is to keep `.env` real and start 8002 with `APP_ENV=demo`
(`php artisan serve` passes `APP_ENV` to its child process, which then loads
`.env.demo`). Verify in the browser either way. Don't run `config:cache` while
two environments share one folder.

Either way, write down how 8002 is started. On 2026-11-04 it was a plain
`php artisan serve`, which won't survive a reboot.

---

## 5. Deploy the code and data

1. `git pull` (resolve any server-side local changes with the user first).
2. Reporting:
   ```bash
   cd reporting
   composer install --no-dev --optimize-autoloader   # if composer.lock changed
   npm ci && npm run build
   php artisan migrate --force          # against ncdpplus_demo; check db:show first
   php artisan cache:clear-reports --all
   ```
   Leave the real `ncdpplus` alone for now. The new migration only replaces a
   view, so it can be run on `ncdpplus` at go-live.
3. Monitoring: rebuild only if `monitoring/app` or `nuxt.config.ts` changed
   between the build's commit and `HEAD`. If you rebuild, keep
   `NUXT_PUBLIC_COUCHDB_PREFIX=penplus_demo` in `monitoring/.env` and restart the
   same way as `DEMO_ENVIRONMENT.md` §7.1.
4. **Demo data. Ask the user first.** The client may have entered sessions
   while trying the app, and resetting removes them. The options are:
   - **Keep the data:** run `php artisan sync:couchdb` so reporting catches up
     with whatever was added on the tablet.
   - **Reset to the state shown in the video:** follow the steps below.
     `sync:couchdb` never deletes, so MySQL has to be rebuilt too.

     ```bash
     # monitoring/: COUCHDB_DB_* MUST be the demo names, as the script
     # defaults to the real penplus_* names otherwise
     ALLOW_REMOTE_DEMO_SEED=1 SHOWCASE_RESET=1 \
     COUCHDB_URL=... COUCHDB_USER=... COUCHDB_PASSWORD=... \
     COUCHDB_DB_SESSIONS=penplus_demo_sessions COUCHDB_DB_GAPS=penplus_demo_gaps \
     COUCHDB_DB_USERS=penplus_demo_users COUCHDB_DB_DISTRICTS=penplus_demo_districts \
     pnpm dlx tsx scripts/seed-showcase-couchdb.ts

     # reporting/ (demo .env active, checked with db:show)
     php artisan migrate:fresh --seed --force
     php artisan couchdb:push-users
     php artisan sync:couchdb --reset
     php artisan cache:clear-reports --all
     ```
     `SHOWCASE_RESET=1` removes sessions and gaps added to the 15 seeded
     journeys, but journeys created from scratch stay in CouchDB. `migrate:fresh
     --seed` resets the dashboard logins to the default password (step 6).
     `RoleUsersSeeder` pins Evaluator User's ID, which the seed script needs.
     Run `pnpm dlx` from `monitoring/` and check that `pnpm-workspace.yaml`
     didn't gain a placeholder line afterwards (`DEMO_ENVIRONMENT.md` §5.5).
5. **Turn the scheduler back on** once `.env` points at the demo: uncomment the
   cron line (and fix its path if needed). After a few minutes, check that a
   session saved on 3005 appears on 8002 without a manual sync.
6. **Logins:** the seeder gives `admin@penplus.local`, the district admin and
   `evaluator@penplus.local` the password `password`. Ask the user which login
   the client should use and set a new password for it. Don't print it in chat.
   The user will send it to the client separately.

---

## 6. Check it matches the video

Open each app in a private window (no old site data).

**Monitoring (3005)**
- Setup lists Evaluator User and the colleague evaluators. Pick Evaluator User,
  and the sync line reaches **Up to date**.
- Ten demo mentees, including Tendai Moyo and Simbarashe Gumbo. The Gaps button
  badge is red, because Simbarashe's gap is overdue.

**Reporting (8002)**
- The dashboard shows the Not assessable card, and the competent links open
  Journey Status filtered to competent.
- Journey Status shows Tendai Moyo's Diabetes journey at 35 of 37 required
  (before any new visit).
- Tendai's heatmap has a **Latest** column and the score key with Mentee and
  Mentor meanings.
- Gap Report or Journey Gaps shows Simbarashe's gap as overdue, with its history.
- Needs Attention and Evaluator Activity: choosing Masvingo district changes the
  results.
- Echo Activity (`/echo-activity`, Pro) loads with Kudzai Banda's echo journey.
- Tool Analysis, Hot Spots and Score Distribution load without errors
  (`storage/logs/laravel.log`).

**End to end**
- Save a test session on 3005 and see it on 8002 (after a sync or the scheduler).
  Remove it afterwards, or tell the user it's there.

---

## 7. Still open (tell the user, don't fix unasked)

- The CouchDB two-backend problem (`DEMO_ENVIRONMENT.md` §2), unless §3.3 shows
  it's gone.
- No HTTPS: browsers show "Not secure", and CouchDB logins travel in plain text.
  This is acceptable for demo data only.
- `reporting/.env copy` and `monitoring/.env.example` are tracked in git and may
  hold a real CouchDB login. Change that password before real use.
- Port 3005 (`nohup node`) and 8002 (`artisan serve`) don't restart after a
  reboot. Consider systemd units or pm2.
- Going live later means putting the real `.env` back, rebuilding monitoring
  without the demo prefix, running the new migration on `ncdpplus`, and having
  every device clear its site data first (`DEMO_ENVIRONMENT.md` §7.3).

When done, add a short dated section to `DEMO_ENVIRONMENT.md` saying what was
changed on the server, so the next session starts from facts.
