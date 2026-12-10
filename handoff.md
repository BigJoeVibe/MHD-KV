# Handoff — EXECUTOR spec (PHASE 1 "Quality & cleanup", v0.4.0)

> **LANGUAGE:** this file, code comments, commit messages, `changelog.md` entries and the `RESULT` section are
> **English**. Czech stays only in: UI strings (quoted below verbatim — do not reword), stop names from the data,
> and the owner's docs (`CLAUDE.md`, `STATUS.md`, `TASK.md`, `docs/*.md` — the manager maintains them; do not
> translate or restructure them).

> 🔴 **ACTIVE SPEC (manager, 2026-12-10 evening).** Phase 0 (v0.3.0) is live; first green data run #142.
> Joe approved Phase 1 in full: 1A whole package · 2A deleting files OK · 3A noreply commit e-mail · 4A Tabule
> remembers the stop. **Joe does nothing unless strictly necessary** — you do all GitHub steps yourself (`gh` if
> available; never install/log in to `gh`). Previous spec (Phase 0) is archived in `docs/archive/handoff_phase0_2026-12-10.md`.

> **Nothing beyond the spec** (ideas → RESULT → "Suggestions"). Small commits, one concern each. Branch
> `feat/phase1-quality`, merge into `main` when everything below passes.

## How to start
1. "Use skill **kod-jadro**." Read `CLAUDE.md` (new, slim) and this file.
2. `git status` → the manager left **uncommitted docs**: new `CLAUDE.md`, `STATUS.md`, `TASK.md`, `README.md`,
   `docs/DATA_FORMAT.md`, `docs/ROADMAP.md`, `docs/DATA_SOURCES.md`, this `handoff.md`, and moved/added files in
   `docs/archive/` (old docs moved there with plain `mv`). Commit them first on `main`:
   `git add -A docs CLAUDE.md STATUS.md TASK.md README.md handoff.md` → `docs: slim docs, STATUS.md, archive (phase 1 prep)`.
   Then `git pull --rebase` (the robot commits `data/*` daily) and push.
3. **P1-0 first:** tag the released v0.3.0: `git tag v0.3.0 bb3fb91` (the docs commit right after the Phase 0
   merge `69fd809`, before the first robot data commit) and `git push origin v0.3.0`.
4. `git checkout -b feat/phase1-quality`.

## Hard rules (unchanged)
- Never commit `data/*` by hand (local test builds: `git checkout -- data/` before committing).
- Resolve stops by name; `S#/P#/C#` change every build.
- UI strings exactly as quoted. New user-facing text only where this spec quotes it.

---

## A — App truthfulness (`index.html`, `scripts/*.js`)

**P1-1 Stale-data banner.** On start also fetch `data/data_source_state.json` with `{cache: 'no-store'}`
(failure → no banner, never block the app). If `lastChecked` (fallback `updatedAt`) is **older than 3 days**
(Prague time), show above the content of every tab (reuse `.data-banner`):
`Jízdní řády se naposledy podařilo obnovit {d. m. yyyy} – údaje můžou být neaktuální.`
In Nastavení → „Verze dat" add a line `Naposledy zkontrolováno: {d. m. yyyy H:MM}`.

**P1-2 Saved route with a stop that no longer exists.** In Moje trasy, when `from` or `to` of a pair cannot be
resolved (`resolveStopId(s)` returns nothing), the card shows instead of the empty-board text:
`Zastávku „{name}“ v aktuálním jízdním řádu nenacházím – uprav trasu.` and the existing editor button stays reachable.
Same for Tabule with a remembered stop (P1-7) → fall back to `Tržnice` silently.

**P1-3 Load error with retry.** Replace the bare error with: if `navigator.onLine === false`
`Nejsi připojený k internetu.` else `Data se nepodařilo načíst.`, plus a button `Zkusit znovu` that re-runs the fetch
(no page reload). Must work on every tab (all tabs re-render after load/error — keep the Phase 0 fix).

**P1-4 Europe/Prague time.** `getRealNow()` (and anything deriving the date/minutes) uses
`Intl.DateTimeFormat('cs-CZ', {timeZone: 'Europe/Prague', …}).formatToParts()` so a phone set to another time zone
still sees Karlovy Vary times. "Jindy" input values stay as typed (they are already local KV intent).

**P1-5 Midnight edges.**
- (a) **After midnight, trips of the previous service day.** Stop times can exceed 1440 (a trip starting 23:50
  reaches later stops after 00:00). When `nowMin < 360`, `nextDepartures`, `directItineraries` and the leg-1 loop of
  `transferItineraries` must also consider trips active on **date − 1** whose time at the stop is ≥ 1440, using
  `time − 1440`. Find a real example in the fixture (likely line 51) and test it.
- (b) **Evening of the last data day.** If shifted next-morning trips would fall on `validUntil + 1`, show under the
  results (reuse `.orient-label`): `Spoje po půlnoci ({d. m. yyyy}) v jízdním řádu zatím nejsou.` (no fallback rows).

**P1-6 Escape all data-derived strings.** Rename `escapeAttr` → `escapeHtml` (keep behaviour) and use it for every
string from the data or from the user that goes into `innerHTML`: stop names (picker rows ~1541, headsigns ~1633,
cards, Tabule, Hledat), line labels. Add a test that a stop name containing `<img onerror>` renders as text (jsdom
not available → test the helper + grep-style check that no template inserts `p.headsign`/`n` raw).

**P1-7 Tabule remembers the stop (Joe 4A).** Store the chosen stop name in `localStorage['mhdkv.board.v1']` via
`storageGet/storageSet`; default `Tržnice`; unknown stored name → `Tržnice` (see P1-2).

## B — Data pipeline reliability (`scripts/update_data.js`, workflow)

**P1-8 `accept_drop`.** `workflow_dispatch` input `accept_drop` (boolean, default false) → env `ACCEPT_DROP=1` → the
like-for-like check (guard FAIL 2) becomes a WARN with a summary line `like-for-like drop accepted by manual run`.
Scheduled runs never accept.

**P1-9 Parser/guard NITs** (from the Phase 0 review):
- a stray unbalanced `"` must not swallow following lines: cap a quoted field at 10 000 chars → count the row as
  malformed and resync at the next physical line;
- malformed-row counts per file go into `$GITHUB_STEP_SUMMARY`; if KV `stop_times` rows were dropped as malformed → FAIL;
- write the filtered `stop_times` header from the parsed header array, not `Object.keys(col)`;
- prev `network.json` unparsable → restore the backup (same as the catch path), never delete;
- compute "today" once and pass it to `verify_network.js` (env `TODAY`);
- `direction_id` optional (missing → `0`).

## C — Tests & CI

**P1-10 Frozen fixture.** Copy the current live build to `scripts/fixtures/network-2026-12.json` (window 20261203–20261231)
and **never regenerate it automatically**. All `*.test.js` read `process.env.NET_PATH || fixture`. Re-date the
legacy suites (`routing`, `timetable`, `journey`) to dates inside the fixture, replace snapshot counts by tolerant
checks (e.g. `exact == loose`, `direct ≥ 1`), and make every suite set `process.exitCode = 1` on any FAIL.
`verify_network.js` keeps running on the live data (guard) — unchanged except P1-9.
New `scripts/run_tests.js`: runs all suites (incl. `phase0.test.js`), prints a summary, exits non-zero on any failure.
Target: all green, total runtime < 60 s.

**P1-11 CI.** `.github/workflows/test.yml`: on `push` and `pull_request` (`paths-ignore: ['data/**', '**/*.md']`),
`ubuntu-latest`, checkout v7 + setup-node v7, node 24, `node scripts/run_tests.js`. No secrets, read-only permissions.

## D — Cleanup (Joe 2A: deleting is OK; git history keeps everything)

**P1-12**
- `git rm index_raw.html` — `index.html` is the only source from now on. Update anything that references
  `index_raw.html` in code/tests/workflows (the manager already updated `CLAUDE.md`).
- Remove dead F1 code from `index.html`: `DATA.routes` (~682–836), `DATA.holidays`, `DATA.holidayPeriods`,
  `getDayType` and the header **day-type badge** that uses them (it ignores Easter and school breaks — remove the
  badge, do not replace it), `getEffectiveDayType`, `getUpcomingDepartures`, `getActiveWarnings`, and the unused CSS
  classes (`route-warning`, `dep-notes`, `dep-legend*`, `timetable-*`, `has-note`, `current-hour`, `legend*`,
  `dpkv-link` — verify each with grep before removing).
- `timetable.js`: use `normalizeName`/`normalizeLoose` exported from `routing.js` instead of the copies;
  `verify_network.js`: import `isServiceActive` from `timetable.js` instead of the copy.
- `git rm Linka3.pdf proto_routing.py`.
- Report in RESULT: lines removed from `index.html`, any behaviour change (there must be none except the badge).

## E — Attribution & privacy

**P1-13 Attribution.** In Nastavení add a section `O aplikaci` with exactly:
`Neoficiální aplikace, nejde o službu Dopravního podniku Karlovy Vary. Jízdní řády: CIS JŘ (Ministerstvo dopravy ČR) přes JrUtil. Polohy zastávek © přispěvatelé OpenStreetMap (ODbL). Časy vždy ověřte na dpkv.cz.`
Keep the existing „Verze dat" section.

**P1-14 Coordinates from OSM.** `build_network.js` `COORD_OVERRIDES` (7 stops) were read off Mapy.cz (terms restrict
that). Replace them with coordinates from OpenStreetMap: local `data_raw/osm_kv.json` (Overpass export, July 2026) —
match `highway=bus_stop` / `public_transport=platform` nodes by name; for stops with 2 poles take the midpoint (as
today). Report old vs new coordinates and the distance (must be < 150 m, else keep the old value and say so). Add a
comment `// coordinates © OpenStreetMap contributors (ODbL)`.

**P1-15 Privacy.**
- Remove wording that marks stops as the owner's home ("domov", "domovské", "Domov–Centrum", "home stops") from
  code comments and test descriptions (`scripts/*.js`). Stop names used as test cases may stay.
- Commit e-mail: `curl -s https://api.github.com/users/BigJoeVibe` → `id` → in THIS repo only
  `git config user.email "<id>+BigJoeVibe@users.noreply.github.com"` (keep `user.name`). Do not rewrite history.
  Report the configured address.

## Verification & rollout
1. `node scripts/run_tests.js` green; `node scripts/verify_network.js` green on live data.
2. Local server check (`python -m http.server`): all tabs, 0 console errors; P1-1 by temporarily serving an old
   `lastChecked`; P1-2 with a saved route containing an unknown stop; P1-3 by renaming the data file locally;
   P1-4 by running Chrome with `TZ=America/New_York` or overriding in DevTools; P1-5 at 00:20 with "Jindy";
   P1-7 reload keeps the Tabule stop. Restore everything afterwards.
3. Push the branch → CI `test.yml` must be green (check with `gh run list --branch feat/phase1-quality` if `gh` works;
   otherwise note "CI not checked").
4. Merge into `main` (pull --rebase first), push. If `gh` works: `gh workflow run update-data.yml --ref main` once and
   check it is green (P1-8/9 touched the pipeline). Else the schedule runs it.
5. Tag `v0.4.0` after a green data run on `main` (if you cannot see it, leave the tag for the manager to request).
   `changelog.md` entry (English), README version → v0.4.0.

## Out of scope (Phase 2 — do not do)
PWA/service worker, GPS, 2-transfer time layer, accessibility work, map, colour saturation, self-hosted fonts,
day-level board cache, stop-name dedup in the build.

---

## RESULT (executor fills in)
- Commits / tags:
- Tests (run_tests summary, CI run):
- Lines removed from index.html; behaviour changes:
- OSM coordinates (old → new, distance):
- Noreply e-mail configured:
- Data run after merge:
- Own decisions / deviations:
- Suggestions (not implemented):
