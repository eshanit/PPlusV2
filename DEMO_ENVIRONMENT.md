# Demo Environment & the 2026-11-04 Data Refresh

This document is the trail for a single work session on 2026-11-04. It covers:

1. A request to wipe and reseed CouchDB + MySQL, which uncovered that the live
   CouchDB endpoint serves data from **two different, inconsistent backends**.
2. The decision this forced: instead of touching real field data, build a
   parallel **demo environment** (separate CouchDB databases, separate MySQL
   database) seeded with the showcase dataset.
3. Switching the live monitoring web app (the URL the client uses) over to
   that demo environment, so the client can explore the app without any risk
   to real mentor/mentee data.

Keep this file updated if the demo environment's shape changes. Related:
`CLAUDE.md` §7 (Current State), `monitoring/UTILITIES.md` (demo data seeding
scripts).

---

## 1. Why this exists

The ask was: *"i need to refresh and reseed couchdb and mysql"*, immediately
followed by: *"i just want the client to access the live url and play around
with it, its not me who will be doing the demo. I have already demo'd it on
the youtube video."*

So the real requirement was never "wipe production" — it was "give the client
a safe sandbox on the URL they already have." The path to that conclusion is
recorded below because the detour (discovering the CouchDB server problem)
has consequences that outlast this session.

---

## 2. Finding: the live CouchDB endpoint serves two datasets

**Endpoint:** `http://admin:1234@penplus-monitoring.solidarmed.net:5984`
(resolves to `196.27.126.103`, which is also this VM's own public IP — the
"remote" CouchDB is hosted on the same box this session ran on).

While verifying a CouchDB wipe, repeated reads of `penplus_sessions` returned
**different, mutually inconsistent states** depending on which TCP connection
the request landed on:

| Probe | `instance_start_time` | `doc_count` | `update_seq` | `_users`/`_replicator` present | `penplus_facilities` exists |
|---|---|---|---|---|---|
| 1 | 1785255766 | 24 | 37 | yes | no |
| 2 | 1793789570 | 47 | 47 | yes | yes |
| 3 | 1785250931 | 21 | 40 | no | no |

Thirty consecutive fresh-connection (`Connection: close`) probes landed 30/30
on one state, then a later burst of 24 landed 24/24 on a *different* state —
i.e. not random per-request flipping, but sustained windows on one backend or
the other, consistent with connection/session affinity to one of two
backends behind the address.

**Why this rules out caching, CouchDB clustering, or normal replication:**

- `doc_count`/`update_seq` on a single CouchDB database can only move forward.
  Observed sequence: 37 → 40 → 47 → 40. A real CouchDB instance cannot produce
  that pattern.
- `curl -D -` showed no proxy/cache headers — `Server: CouchDB/3.5.1 (Erlang
  OTP/26)` direct, `Cache-Control: must-revalidate`.
- `GET /_membership` reported a single node (`{"all_nodes":["couchdb@127.0.0.1"],
  "cluster_nodes":["couchdb@127.0.0.1"]}`) and `GET /penplus_sessions` showed
  `"cluster":{"q":2,"n":1,"w":1,"r":1}` — not a multi-node cluster.
- Both states reported the **same server UUID** (`64089875a0b66d2a7e6f41b52db7ebfa`)
  despite having different `instance_start_time`, different doc counts, and a
  different set of databases in `_all_dbs` (16 vs 17, the 17-db listing missing
  `_users`/`_replicator` and including extra legacy-looking databases like
  `ncd_pen_districts`, `pp_mentees`).

**Working theory:** two CouchDB processes/VMs — likely cloned from the same
disk image (hence the identical server UUID, which CouchDB normally generates
once and persists) — sit behind one address, probably an L4/TCP load balancer
or NAT rule that is invisible at the HTTP layer. One of the two has fallen
behind (missing `penplus_facilities`, missing `_users`, older session data).

**Consequence:** any write to this endpoint lands on one backend
nondeterministically, and any read may return either backend's state. This
also means the existing production `sync:couchdb` job has been importing into
MySQL from whichever backend it happened to connect to on each run.

**This is unresolved.** It needs one backend taken out of rotation (or the
two backends reconciled) by whoever manages that VM/load balancer before the
live CouchDB endpoint can be trusted for anything, demo or real. Saved to
agent memory as `couchdb-endpoint-serves-two-datasets` so it isn't
rediscovered from scratch next session.

---

## 3. Backups taken (before any deletion)

Path: `backups/refresh-2026-11-04/` (added to a new root `.gitignore` this
session — see §9 — local to this VM only).

| File | Contents | Verified against live |
|---|---|---|
| `penplus_sessions.json` | Full `_all_docs?include_docs=true` dump, 24 docs | yes, exact match |
| `penplus_gaps.json` | 3 docs | yes |
| `penplus_users.json` | 14 docs | yes |
| `penplus_districts.json` | 4 docs | yes |
| `ncdpplus.sql` | `mysqldump --databases ncdpplus`, 232 KB, 15 `INSERT INTO` statements | — |
| `config.cache.php.bak` | Copy of `reporting/bootstrap/cache/config.php` before it was cleared | diffed field-by-field against `.env` first — identical |

These are the only full-fidelity snapshots of the pre-refresh state. If the
real `penplus_*` CouchDB databases or `ncdpplus` MySQL database ever need to
be reconstructed to this point in time, start here.

---

## 4. What happened to the real databases

1. The four real CouchDB databases (`penplus_sessions`, `penplus_gaps`,
   `penplus_users`, `penplus_districts`) were deleted and recreated empty via
   `php artisan couchdb:setup`, intending a clean reseed.
2. `reporting/database/seeders/RoleUsersSeeder.php` was patched (see §6) and
   `php artisan migrate:fresh --seed` was run against the real `ncdpplus`
   database — this is a legitimate, complete rebuild: 37 migrations + 3
   seeders ran cleanly from zero, producing 11 tools / 252 items / 19 advanced
   items / 3 role users, all matching the counts in `CLAUDE.md` §8.
3. `php artisan couchdb:push-users` pushed the 3 fresh role users to the real
   `penplus_users`.
4. The showcase seed (`monitoring/scripts/seed-showcase-couchdb.ts`) was run
   against the real `penplus_*` databases (10 mentees, 15 journeys, 47
   sessions, 14 gaps) — **before** the dual-backend problem was understood.
5. `php artisan sync:couchdb --reset` was run — it imported from whichever
   CouchDB backend it connected to, which turned out to be the **stale**
   backend (the one still holding the pre-refresh field data, 21 sessions,
   missing `penplus_facilities`). 20 of those 21 sessions synced into MySQL;
   one failed a `mentee_id` foreign key constraint (that mentee's user doc
   wasn't present in the stale backend's `penplus_users`).
6. The dual-backend problem was identified at this point (§2). To avoid
   compounding it, the showcase demo docs that had landed in the real
   `penplus_*` databases were removed with
   `scripts/clear-demo-couchdb.ts` (47 sessions / 14 gaps / 13 users deleted,
   confirmed by the `demo: true` tag the seed script sets).

**Net result for the real environment:**

- **MySQL `ncdpplus`**: schema and reference data (districts, facilities,
  tools, evaluation items, roles, role users) are freshly and correctly
  rebuilt. **Field data (sessions/scores/gaps) is stale** — it reflects
  whichever CouchDB backend `sync:couchdb --reset` happened to hit, missing
  one session to an FK error. It should be re-synced once the dual-backend
  issue is fixed, not trusted as-is.
- **CouchDB real `penplus_*` databases**: demo pollution removed. Contents are
  whatever that backend held at delete-time — not verified further, because
  further reads are unreliable until the dual-backend issue is fixed.
- **Nothing real was destroyed without a backup.** The pre-refresh snapshot is
  in §3.

---

## 5. The pivot: a separate demo environment

Once it was clear the live CouchDB couldn't be reliably wiped/reseeded, and
separately that the client only needed to explore the app (not that the real
environment needed resetting), the approach changed to: **leave real data
alone, build an isolated demo copy, point the live app at the copy.**

### 5.1 Demo CouchDB databases

Created via `php artisan couchdb:setup` with the database-name env vars
overridden, run while `reporting/bootstrap/cache/config.php` was cleared (see
the config-cache gotcha in §5.4):

```
penplus_demo_sessions
penplus_demo_gaps
penplus_demo_users
penplus_demo_districts
penplus_demo_facilities
```

Seeded with `monitoring/scripts/seed-showcase-couchdb.ts` run with
`ALLOW_REMOTE_DEMO_SEED=1` (required because the target host isn't
localhost) and the `COUCHDB_DB_*` env vars pointed at the `_demo` names.
Result: 10 mentees, 15 journeys, 47 sessions, 14 gaps, 4 districts. Verified
stable across 15 consecutive fresh-connection reads (no dual-backend
symptoms on these databases — they only exist on whichever backend the
`couchdb:setup` call happened to create them on, so there's nothing to
diverge from yet).

### 5.2 Demo MySQL database

`ncdpplus_demo`, created by the user directly in MySQL (the `penplus` DB user
only has grants on `ncdpplus`, and this VM's `root` account needs a sudo
password this session didn't have):

```sql
CREATE DATABASE ncdpplus_demo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
GRANT ALL PRIVILEGES ON ncdpplus_demo.* TO 'penplus'@'localhost';
FLUSH PRIVILEGES;
```

`reporting/.env.demo` was added, containing real CouchDB/MySQL credentials
(copied from `.env`) alongside `DB_DATABASE=ncdpplus_demo` and the five
`COUCHDB_DB_*` vars pointed at the `_demo` databases. It was initially
untracked but **not** gitignored — `reporting/.gitignore` only listed `.env`,
`.env.backup`, `.env.production`. Added `.env.demo` to that list this session
so it can't be committed by an unqualified `git add`.

Populated with, in order:

```bash
php artisan config:clear   # see §5.4 — config:cache would make --env=demo a no-op
php artisan --env=demo migrate:fresh --seed --force --no-interaction
php artisan --env=demo couchdb:push-users
php artisan --env=demo sync:couchdb --reset
php artisan config:cache   # restore the real environment's cache
```

Final state, verified by direct query against `ncdpplus_demo` (not `tinker`
assumptions): 17 users, 4 districts, 19 facilities, 11 tools, 252 items (19
advanced), 47 sessions, 1,284 scores, 14 gaps, 15 distinct journeys. Zero
sync errors. Cross-checked that `ncdpplus.users` (real) stayed at 27 while
`ncdpplus_demo.users` sat at 3 immediately after the fresh seed, before the
CouchDB push added the colleague evaluators — confirming the two databases
never crossed.

### 5.3 Code change: database name prefix

The monitoring app had `penplus_sessions`/`penplus_gaps`/`penplus_users`/
`penplus_districts` hardcoded in 9 places across 3 files — both as local
PouchDB names and as the CouchDB database names used for sync. That made a
demo/real split at the app level impossible without a second checkout, so it
was made prefix-driven:

- **`monitoring/app/composables/useDb.ts`** — added `dbPrefix()` (reads
  `useRuntimeConfig().public.couchdbPrefix`, default `'penplus'`) and
  `dbName(kind)` (returns `` `${prefix}_${kind}` ``). `useDb()` now builds its
  four `PouchDB` instances lazily on first call instead of at module load,
  because runtime config isn't available at module scope in Nuxt.
- **`monitoring/nuxt.config.ts`** — added `runtimeConfig.public.couchdbPrefix`,
  sourced from `process.env.NUXT_PUBLIC_COUCHDB_PREFIX ?? 'penplus'`.
- **`monitoring/app/stores/syncStore.ts`** (6 call sites) and
  **`monitoring/app/pages/sync.vue`** (3 call sites) — replaced the hardcoded
  `'penplus_sessions'` etc. string literals with `dbName('sessions')` etc.

Critically, **the prefix covers the local PouchDB database names too**, not
just the CouchDB remote URL. A device running the demo build stores its local
IndexedDB data under `penplus_demo_sessions` etc., completely separate from
any `penplus_sessions` IndexedDB a real device might have — so demo and real
data cannot mix even if someone opened both builds in the same browser
profile.

Typecheck: ran `node_modules/.bin/nuxt typecheck` directly (the `pnpm
typecheck` script failed on an unrelated pre-existing `pnpm-workspace.yaml`
issue, §5.5) — zero errors in any of the four changed files. 22 pre-existing
errors remain in files this change didn't touch (click-handler return-type
mismatches in `sessions/new.vue`, `preview.vue`, `session.vue`, and others).

### 5.4 Gotcha recorded: `config:cache` defeats `--env=demo`

`reporting/bootstrap/cache/config.php` existed from an earlier `php artisan
config:cache` run (Oct 19). Laravel's `--env=demo` flag only changes which
`.env.*` file gets loaded — if a config cache already exists, Laravel skips
loading any `.env` file at all and serves the cached array regardless of
`--env`. The first attempt to create the demo CouchDB databases with
`COUCHDB_DB_SESSIONS=penplus_demo_sessions php artisan couchdb:setup`
silently created the *real* database names again because of this.

Fix applied: diffed `bootstrap/cache/config.php` against the live `.env`
field-by-field (`APP_ENV`, `DB_DATABASE`, `DB_USERNAME`, `COUCHDB_URL`,
`COUCHDB_USER`, `APP_KEY`) to confirm the cache was safe to discard, backed it
up to `backups/refresh-2026-11-04/config.cache.php.bak`, ran `config:clear`,
did all demo work, then ran `config:cache` again at the end to restore the
real environment's cache. **Documented inline in `reporting/.env.demo`** so
the next person doesn't lose an hour to this.

### 5.5 Unrelated fix found along the way: `pnpm-workspace.yaml`

Running `seed-showcase-couchdb.ts` via `pnpm dlx tsx ...` triggered pnpm to
rewrite `monitoring/pnpm-workspace.yaml`, inserting a literal placeholder:

```yaml
ffmpeg-static: set this to true or false
```

This is pnpm 10/11's prompt text for an unresolved `onlyBuiltDependencies`
entry, written to disk instead of asked interactively (non-interactive
`dlx` run). It broke `pnpm install` and `pnpm typecheck` outright
(`[ERR_PNPM_IGNORED_BUILDS]`). Fixed by setting it to `true` — `ffmpeg-static`
was already in `package.json`'s `pnpm.onlyBuiltDependencies` allowlist (it's
used by `monitoring/scripts/record-walkthrough.ts`), so `true` matches
existing intent. Verified with a clean `pnpm install`.

---

## 6. Code change: `RoleUsersSeeder` evaluator ID is now pinned

**File:** `reporting/database/seeders/RoleUsersSeeder.php`

**Before:** every seeded user, including `evaluator@penplus.local`, got
`(string) Str::uuid()` — a fresh random ID on every `migrate:fresh --seed`.

**Problem:** `monitoring/scripts/seed-showcase-couchdb.ts` hardcodes
`PRESENTER_ID = 'a0476c4f-f589-4407-abe3-457cf2a56a18'` and reads that exact
document out of the CouchDB users database by ID; if it's missing, the script
throws (`Evaluator ... is not in penplus_users. Run php artisan
couchdb:push-users first.`). A random evaluator ID meant the showcase seed
would hard-fail after every fresh migrate — which is exactly what would have
happened in this session's `--env=demo` run had it not been caught first
against the real database.

**Fix:**

```php
private const USERS = [
    ['role' => 'admin', ...],
    ['role' => 'district_admin', ...],
    ['role' => 'evaluator', 'firstname' => 'Evaluator', 'lastname' => 'User',
     'email' => 'evaluator@penplus.local',
     'id' => 'a0476c4f-f589-4407-abe3-457cf2a56a18'],
];
...
if (! $user->exists) {
    $user->id = $data['id'] ?? (string) Str::uuid();
}
```

Admin and district-admin users are unaffected — they still get random UUIDs,
since nothing downstream depends on their ID being stable.

Verified harmless: sessions in the showcase seed take `facilityId`/
`districtId` from the **mentee**, not the evaluator, so the evaluator having
no facility/district assigned doesn't affect journey data.

---

## 7. Switching the live monitoring URL to demo data

The client needed to explore the app at the **same URL** already shown in the
YouTube walkthrough. Investigation found exactly one deployed instance:

- Process: `node .output/server/index.mjs --name penplus-monitoring`
- Port: `3005` (bound `0.0.0.0`), reachable at whatever public hostname/IP
  points to this VM
- It is a Nuxt **production build** (`.output/`), not a dev server — originally
  built and started 2026-10-19.
- Its process environment (`/proc/<pid>/environ`) had **no** `COUCHDB_*`
  variables at all. Nuxt/Nitro bakes `process.env.NUXT_PUBLIC_*` values into
  the build output's defaults at **build time**; since nothing in the live
  process's runtime environment matched, it was serving whatever `.env` said
  back on 2026-10-19 — editing `.env` alone does nothing to a running build.
- Confirmed via a user question that this URL is **demo/sales-only** so far —
  no field mentors depend on it for real data entry. (If that were not the
  case, repointing it would have silently redirected any mentor's next
  page-load to the demo database — flagged and confirmed before acting.)

### 7.1 Steps taken

```bash
# 1. Add the demo prefix to the app's own env file
#    (monitoring/.env, after the existing NUXT_PUBLIC_COUCHDB_URL line)
NUXT_PUBLIC_COUCHDB_PREFIX=penplus_demo

# 2. Rebuild — bakes the new prefix-aware code and the new default in
cd monitoring && pnpm build
# confirmed via: grep -c 'penplus_demo' .output/server/chunks/nitro/nitro.mjs  -> 1

# 3. Stop the old build
kill 362988        # the PID that had been running since Oct 19

# 4. Start the new build, detached, same invocation style as before
nohup env PORT=3005 HOST=0.0.0.0 node .output/server/index.mjs \
  --name penplus-monitoring > /tmp/penplus-monitoring.log 2>&1 < /dev/null &
disown
# new PID: 853170, started 2026-11-04 13:48:03

# 5. Verified
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3005/   # -> 200
```

### 7.2 Current state (as of end of session)

- **Live monitoring URL → demo data.** Anyone opening it now sees the 10
  showcase mentees / 15 journeys and picks their identity from the demo
  evaluators (Evaluator User, Memory Chuma, Grace Mapfumo, Raviro Mutsvedu,
  Blessing Nyathi) — no real mentee or mentor data is reachable from this URL.
- `monitoring/.env` has the `NUXT_PUBLIC_COUCHDB_PREFIX=penplus_demo` line
  added, with a comment explaining it and how to remove it.
- The reporting dashboard (`php artisan serve`, port 8002) was **not**
  touched and still points at the real `ncdpplus` database — it was not part
  of this ask, and the Laravel config cache was restored to the real `.env`
  at the end of §5.2.

### 7.3 Rollback: switch the live URL back to real data

```bash
cd /var/www/html/PPlusV2/monitoring

# 1. Remove (or comment out) this line in .env:
#      NUXT_PUBLIC_COUCHDB_PREFIX=penplus_demo

# 2. Rebuild
pnpm build

# 3. Stop the demo build and start the real one
kill $(pgrep -f '.output/server/index.mjs')
nohup env PORT=3005 HOST=0.0.0.0 node .output/server/index.mjs \
  --name penplus-monitoring > /tmp/penplus-monitoring.log 2>&1 < /dev/null &
disown
```

Note: per §4, the real MySQL field data is stale and the real CouchDB can't be
trusted to read consistently until §2 is resolved — rolling back the *web app*
doesn't by itself fix either of those.

---

## 8. Outstanding / handoff items

1. **CouchDB dual-backend issue (§2) is unresolved** and needs
   infrastructure-level attention (whoever manages the load balancer/VMs
   behind `penplus-monitoring.solidarmed.net`), not an application-level fix.
2. **Real `ncdpplus` field data is stale** (§4) — one session short, synced
   from an indeterminate backend. Re-run `php artisan sync:couchdb --reset`
   against the real databases once §1 is fixed; do not treat current counts
   as authoritative in the meantime.
3. **Pre-refresh backups** live at `backups/refresh-2026-11-04/` (gitignored,
   local only) — move them somewhere durable if the real environment's prior
   state needs to be recoverable long-term.
4. **Demo environment is self-contained** and safe to reseed/reset at will —
   it only touches `penplus_demo_*` (CouchDB) and `ncdpplus_demo` (MySQL),
   never the real databases. Re-run §5.1/§5.2's commands to refresh it.
5. **When the client is done demoing**, run §7.3 to put the live URL back on
   real data — or leave it on demo indefinitely if that URL is to stay
   demo-only going forward (worth deciding explicitly rather than leaving
   it ambiguous).

---

## 9. Files touched this session

```
 monitoring/app/composables/useDb.ts            | prefix-aware db naming, lazy init
 monitoring/app/pages/sync.vue                  | use dbName() instead of literals
 monitoring/app/stores/syncStore.ts              | use dbName() instead of literals
 monitoring/nuxt.config.ts                      | + runtimeConfig.public.couchdbPrefix
 monitoring/pnpm-workspace.yaml                 | fix pnpm-injected placeholder
 monitoring/.env                                | + NUXT_PUBLIC_COUCHDB_PREFIX=penplus_demo (gitignored)
 reporting/database/seeders/RoleUsersSeeder.php | pin evaluator UUID to PRESENTER_ID
 reporting/.env.demo                            | new — demo MySQL + CouchDB db names + credentials
 reporting/.gitignore                           | + .env.demo
 .gitignore                                     | new (repo root) — ignores /backups/
 backups/refresh-2026-11-04/*                   | new — pre-refresh snapshots
 DEMO_ENVIRONMENT.md                            | this file
```

`monitoring/.env` was already gitignored before this session
(`monitoring/.gitignore:12`). `reporting/.env.demo` and `backups/` were
untracked but **not** ignored by anything until this session added the
`.gitignore` entries above — before that, either could have been swept into
a commit by an unqualified `git add -A`. None of the untracked/ignored files
are committed as of writing. The six source files under `monitoring/` and
`reporting/database/seeders/` are modified but **not committed**; commit them
explicitly when ready.
