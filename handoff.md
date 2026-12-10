# Handoff — EXECUTOR spec (PHASE 0 "Rescue": data pipeline + app correctness, v0.3.0)

> **LANGUAGE:** this file, your code comments, commit messages and the `RESULT` section below are
> **English**. Czech stays only in: stop names (from the data), UI strings shown to the user (quoted
> below verbatim — do not translate or reword them), and the project docs `CLAUDE.md` / `TASK.md` /
> `docs/*.md` (owner's docs — do not translate). Work internally in English.

> 🔴 **ACTIVE SPEC (manager, 2026-12-10). Time-critical.** The daily data refresh has failed every
> night since 2026-11-29, and all data in `network.json` ends **2026-12-31**. If this is not shipped
> before 31 Dec, the app shows "nothing runs" from 1 Jan. Ideally ship before ~20 Dec (night bug
> below hurts most over the holidays).
> Full diagnosis (Czech): `docs/NAVRH_OPRAV_2026-12-10.md`. Joe approved: Phase 0 in full (1A),
> neutral default routes (2B), and for dates beyond the data: honest message **and** an
> "orientační" fallback (3A+B).

> **Handoff for the executor.** Implement per the bullets, **nothing beyond the spec** (ideas →
> `RESULT` → "Suggestions"). You do the git. Small commits, one concern per commit.

## How to start
1. "Use skill **kod-jadro**." Read `CLAUDE.md` (skim), this file fully, then the files you touch.
2. `git status`. The working tree has **uncommitted manager docs** (`TASK.md`, `changelog.md`,
   `CLAUDE.md`, `docs/NAVRH_OPRAV_2026-12-10.md`, this `handoff.md`). Commit them first:
   `docs: manager notes 2026-11-09 + phase 0 spec`. Ignore pure line-ending (CRLF) noise.
3. `git pull --rebase` — the local clone is **behind origin** (origin has data commits up to
   2026-11-28 and Joe's web edit `6a2d7cf` of `update_data.js`). On a conflict in `TASK.md` /
   `changelog.md` keep both sides.
4. Create branch `fix/phase0-pipeline`. All work goes there (rollout below).

## Hard rules
- **Never commit `data/network.json` or `data/data_source_state.json` by hand.** Only the workflow
  writes them. (Local test builds: restore with `git checkout -- data/` before committing.)
- `index.html` must stay **byte-identical** to `index_raw.html` (edit `index_raw.html`, copy over).
- Do not touch the legacy test files beyond what is listed. New tests go to a **new**
  `scripts/phase0.test.js` that sets `process.exitCode = 1` on any failure.
- **Expected:** after the window trim, the *legacy* suites (`routing.test.js`, `timetable.test.js`,
  `journey.test.js`) will print FAIL lines — they hardcode Feb/Aug/Oct 2026 dates and snapshot
  counts. **Do not "fix" them now** (re-dating = Phase 1). Just report the counts in RESULT.
- Internal ids `S#`/`P#` (and the new `C#`) change on every build. Never hardcode them; resolve stops
  by name.
- Dates/"today" everywhere in the pipeline: **Europe/Prague**, format `YYYYMMDD`. Helper:
  `new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(d).replace(/-/g,'')`.

---

## Root causes (verified — so you know *why*)
- **OOM:** `update_data.js` `extractText()` + `parseCSV()` load whole **national** `trips.txt`,
  `stops.txt`, `calendar.txt`, `calendar_dates.txt` into memory as row objects (~11× file size on the
  heap). The source grew → exit 134 (heap OOM). Only `stop_times.txt` is streamed today.
- **History:** no date filtering anywhere (filter by route→trip→service_id; build copies every
  `add`/`rem` date). Data reach back to 2020; 84 % of trips never run again.
- **Growth ×5 since 9 Nov:** the source switched to **one service_id per trip** (388 → 10 211
  services, only 380 distinct; 26 distinct in the current window).
- **Slowness:** `timetable.js` `activeServicesOn()` scans all ~10k services, called ~2–4k× per card.
- **Guard rejects correct data:** `THRESHOLDS` trips≥9000, `MAX_DROP_RATIO` 0.2,
  `verify_network.js:33` `meta.lines.length === 23`, `:173-174` fixed dates 20260202/20260207, and
  the "services with exceptions > 0" check.

---

## Tasks

### P0-1 Streaming filter with bounded memory (`scripts/update_data.js`)
- Add `streamCSV(extractor, zip, member, onRow)`: `spawn` unzip/tar → `readline`, parse the
  **header** and map columns **by name** (no positional `parseFields(line, 4)`); count/skip rows whose
  field count ≠ header length (log the count). CSV quoting as in the existing parser.
- Order (keep exactly): `agency` → `routes` (KV filter as today) → `trips` (keep `route_id ∈ KV`,
  collect `service_id`s) → `calendar` (keep `service_id ∈ set`) → `calendar_dates` (keep
  `service_id ∈ set` **and** `date ≥ WINDOW_START`) → compute services active on ≥ 1 date in
  `[WINDOW_START, ∞)` → drop trips without such a service → `stop_times` (stream, keep trips left) →
  `stops` (keep used).
- Remove `extractText`/whole-file parsing for these files (small `agency`/`routes` may stream too).
- **Acceptance:** `node --max-old-space-size=384 scripts/update_data.js --force` completes locally on
  Joe's PC (proves memory no longer depends on the national file size). Report peak RSS if easy
  (`/usr/bin/time -v` or `process.memoryUsage()` log).

### P0-2 Date window
- `WINDOW_START = Prague today − 7 days`. Computed **once** in `update_data.js`, passed to the build as
  `--window-start=YYYYMMDD`. `build_network.js` computes the same value if the arg is missing (manual
  runs). Allow override via env `WINDOW_START` (tests). **No upper cap** — the source's own end is the
  limit, so a new timetable flows in by itself.
- The build applies the window **again** (defence in depth; it must never leak history even when run
  by hand on an old subset).

### P0-3 Canonical, de-duplicated services + window trim (`scripts/build_network.js`)
- `validUntil` = last date on which **any** kept trip runs.
- For each service compute its active dates in `[WINDOW_START, validUntil]`; re-encode in the
  **same shape** `{d, s, e, add, rem}` (s clamped to WINDOW_START, add/rem only inside the window, no
  redundant exceptions); de-duplicate by the **active-date set** → ids `C0…Cn`; trips reference them.
  The app's `isServiceActive` must give **identical** answers for every date in the window (add a
  build-time self-check: for every original service and every window date, original vs canonical →
  0 differences, else exit 1).
- Drop patterns with no trips in the window; drop stops not used by any kept pattern;
  `meta.lines` = lines with ≥ 1 trip in the window (seasonal line 23 will disappear and come back
  automatically).
- `meta`: `{schema: 2, generated: <ISO datetime>, windowStart, validUntil, source: {url,
  lastModified, zipBytes}, lines}`. Keep the existing `meta.source` text as `meta.sourceNote`.
- `COORD_OVERRIDES`: an unused override (e.g. Tesco, not served now) must stay a **WARN**, not fail.
- **Reference values** (manager's simulation on the 2026-11-28 data, window 20261203):
  1 653 trips · 199 patterns · 22 lines · 148 served stops · 26 services · ~96 KB raw / ~15 KB gzip;
  trips per day ≈ 920 weekdays, ≈ 590 weekends, min 397 (25 Dec). Your real run uses a **newer**
  source (likely incl. the December timetable change) → numbers will differ, same order of magnitude.
  Anything > ~300 KB means history leaked.

### P0-4 New guard (replaces `THRESHOLDS`/`MAX_DROP_RATIO`/`runGuard`)
"prev" = the network.json before this run, "new" = freshly built. Count trips per date with the
app's own `isServiceActive` logic (handle prev's old service shape).
- **FAIL** (→ rollback, exit 1):
  1. invalid JSON / schema integrity: every trip's service exists, every pattern's stops exist,
     `off.length === stops.length`, per-trip `offs` length matches, every kept stop has non-zero
     coordinates inside lat 50.10–50.35, lon 12.65–13.05;
  2. **like-for-like per date:** for each date in `[today, today+6]` where prev has > 0 trips:
     `new(d) < 0.7 × prev(d)` → fail (lists dates). Dates where prev has 0 are skipped;
  3. file size outside 20 KB – 1.5 MB;
  4. `new(today) === 0` while `prev(today) > 0`;
  5. `verify_network.js` fails (after P0-5).
- **WARN only** (logged + summary, never blocks): `validUntil < today + 14`; a line that has trips in
  prev during `[today, today+13]` but none in new; served stops < 0.8 × prev; lines < 15.
- Write a short report to `$GITHUB_STEP_SUMMARY` when set (counts, windowStart, validUntil, per-day
  trips today..+6 prev vs new, warnings, failures).
- First run note: prev is the history-heavy build — like-for-like on the same dates passes (manager
  compared 1 450 board/journey cases on 3–31 Dec: 0 differences).

### P0-5 `scripts/verify_network.js`
- Replace fixed dates with dates derived from `new`: the next weekday and the next Saturday within
  `[today, validUntil]` that have active trips (if none, SKIP with a WARN — not FAIL).
- Replace `meta.lines.length === 23` with `>= 15`. Remove the "services with exceptions > 0" check (or
  make it informational). Review every remaining check for snapshot assumptions; list changes in
  RESULT.

### P0-6 State file + workflow (`data/data_source_state.json`, `.github/workflows/update-data.yml`)
- State file gets `lastChecked` (ISO datetime) written on **every successful run, including the
  "source unchanged → skip" path**. This replaces the keepalive (the repo gets a tiny commit daily,
  so GitHub's 60-day auto-disable cannot trigger). Delete the keepalive step.
- Workflow: `actions/checkout` + `actions/setup-node` → current major (v5 or newer — check the
  Marketplace), `node-version: '24'`. Commit step: `git pull --rebase` before `git push`.
- `permissions: contents: write, issues: write`. Add a final step `if: failure()` using `gh` (preinstalled,
  `GH_TOKEN: ${{ github.token }}`): if an **open** issue labelled `data-update-failed` exists → add a
  comment with the run URL; otherwise create it (title `Obnova dat selhala`, body with run URL).
  Add a step `if: success()` that closes such an open issue with a comment "OK again: <run URL>".
  Create the label if missing (`gh label create ... || true`).

### P0-7 Night trips use the next day's calendar (`timetable.js`, `journey.js`)
- Bug: when a departure is shifted by +1440 (evening view, `nowMin ≥ 1080 && raw < 420`, see
  `timetable.js` ~140, `journey.js` `nightAdjust` ~30 and its callers ~55/61, and the
  `while (dep1 < nowMin) dep1 += 1440` roll in the transfer builder ~101), the trip is still checked
  against **today's** active services. Trips are encoded on their own service day (max startMin is
  1435), so a shifted trip must be checked against `activeServicesOn(net, addDays(date, k))` where
  k = number of +1440 shifts. Apply consistently to every place that shifts.
- Reference (simulation): every Friday evening the board showed 131 next-morning trips that do not
  run on Saturday and missed 46 that do; 31 Dec showed 146 non-existent trips. Example: a line 51 trip
  at 04:37 running Mon–Fri appeared on Friday 23:00 at "Garáže MHD".
- Tests in `phase0.test.js` with dates **derived from the data** (find a Friday F in the window with
  F+1 also in the window): at F 23:00 no shifted result comes from a service inactive on F+1, and
  shifted results active on F+1 do appear (board + planBoard + planJourney).

### P0-8 Dates beyond the data: honest message + "orientační" fallback (`index_raw.html`)
- Read `NET.meta.windowStart` / `NET.meta.validUntil`. If missing (old cached JSON from Pages):
  derive `validUntil` = max over services of `e` and `add`; no windowStart → no min.
- "Jindy" date input: `min = windowStart` (formatted for the input). A typed date < windowStart →
  show `Starší data než týden zpět aplikace nemá.` and no results.
- Selected date **D > validUntil** (applies to Moje trasy, Hledat, Tabule; in "Teď" mode too — i.e.
  from 1 Jan if no new data arrived):
  1. Banner (exact text): `Pro {D} zatím nemám jízdní řád – data v aplikaci platí do {validUntil}.`
     (dates as `d. m. yyyy`).
  2. Fallback: reference date **R** = the most recent date ≤ validUntil with the **same weekday** as D
     whose active-trip count ≥ 0.7 × the median count of same-weekday dates in the window (skips
     holidays like 25 Dec); if none qualifies, the most recent same-weekday date with any trips.
     Compute results for R with the same time of day; render them **visually distinct** (muted
     colour / dashed border) under the label (exact text):
     `Orientačně podle jízdního řádu z {weekday} {R} – skutečné časy se mohou lišit, ověřte na dpkv.cz.`
     ({weekday} lowercase Czech, e.g. `pátek`; reuse existing day names if present).
  3. Countdowns ("za 5 min") stay on orientační rows in "Teď" mode (times map onto today's clock);
     the label stays visible above the list.
- Also add to Nastavení → "Verze dat": `Jízdní řád platí do: {validUntil}` (keep existing line).

### P0-9 Small app fixes (`index_raw.html`, `scripts/timetable.js`)
- Tabule stuck on "Načítám síť…": in the `fetch('data/network.json')` `.then` (~968) also re-render
  when `currentTab === 'board'`; in `.catch` (~972) also for `'board'` and `'settings'`.
- Memoize `activeServicesOn(net, dateStr)`: `WeakMap(net) → Map(dateStr) → Set`. Callers must not
  mutate the returned Set (check; copy if any does). Same results, much faster.

### P0-10 Neutral defaults (privacy, Joe's decision 2B)
- `DEFAULT_ROUTE_GROUPS` → `{ name: 'Nádraží–Centrum', pairs: [{from:'Horní nádraží', to:'Tržnice'},
  {from:'Dolní nádraží', to:'Tržnice'}] }` (transfers `'default'`). Default `boardStop = 'Tržnice'`.
- Users with stored routes are unaffected (`storageGet` wins) — verify. Do **not** touch docs/tests
  mentioning home stops (Phase 1).

---

## Verification (you, before merge)
1. `node scripts/update_data.js --force` locally (with the 384 MB heap flag once) → guard PASS,
   summary printed; output size / counts vs the reference values; then `git checkout -- data/`.
2. `node scripts/verify_network.js` on the new build → all PASS (or justified SKIPs).
3. `node scripts/phase0.test.js` → exit 0. Legacy suites: run, record FAIL counts (expected).
4. Serve locally (`python -m http.server 8000`, open `http://localhost:8000`) with the new build in
   `data/` (do not commit it): all 4 tabs load fast; Tabule loads while it is the active tab;
   "Jindy" min date works; set "Jindy" to a date after validUntil → banner + orientační rows; Friday
   23:00 board at Garáže MHD has no Mon–Fri-only 04:37 line 51 trip. 0 console errors.
5. Timing: log ms for the first render of Moje trasy (2 cards) before/after (expect seconds → ~0.1 s).

## Rollout (git)
1. Push `fix/phase0-pipeline`. Tell Joe (RESULT) to run the workflow **on the branch**: GitHub →
   Actions → `update-data` → "Run workflow" → branch `fix/phase0-pipeline` → Run. It commits fresh
   data to the branch (Pages is unaffected — it deploys from `main`).
2. After a green run with a sane summary: merge into `main` (fast-forward or merge commit; on a
   conflict in `data/*` take the **branch** version). Push.
3. Joe runs the workflow once more on `main` (manual = FORCE). Then Pages updates in ~1 min.
4. Version **v0.3.0**, tag after Joe's OK. `changelog.md` entry (English, 2–4 bullets).

## Out of scope (Phase 1/2 — do not do now)
Stale-data banner via `lastChecked`, unknown-stop message in saved routes, day-level `boardCache`,
Prague TZ in the UI clock, escaping data strings, re-dating legacy tests / fixtures / CI, removing
`index_raw.html` duplication, dead F1 code, `Linka3.pdf`, `proto_routing.py`, docs restructure,
attribution footer, PWA/offline, GPS.

---

## RESULT (executor fills in)
- Commits:
- Measurements (size raw/gzip, counts, windowStart, validUntil, per-day trips, peak memory, render ms):
- Guard summary of the local run:
- Legacy test FAIL counts (expected):
- Own decisions / deviations from spec:
- Suggestions (not implemented):
- What Joe must do next (workflow run on branch, test on phone):
