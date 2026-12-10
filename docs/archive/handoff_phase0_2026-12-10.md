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

> 🟢 **2026-12-10 manager review: APPROVED. Before merging do P0-11 + P0-12 — see "MANAGER REVIEW" at the end.**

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

**Status 2026-12-10:** all P0 tasks implemented and verified locally, branch `fix/phase0-pipeline` pushed,
**not merged**. The workflow has never run on a GitHub runner with these changes.

### Commits
| commit | task | content |
|---|---|---|
| `e94d5d0` | – | manager notes 2026-11-09 + this spec |
| `710b91b` | P0-9 | memoize `activeServicesOn` |
| `039f09b` | P0-7 | night trips use the next day's calendar |
| `b8ea0ae` | P0-9 | Tabule no longer stuck on loading |
| `ec224f0` | P0-10 | neutral default routes and board stop |
| `003a6b9` | P0-8 | message + orientation fallback outside the data |
| `a41a204` | P0-2/3 | date window, canonical services, schema 2 |
| `2748b98` | P0-1/4/6 | streaming filter, new guard, state file |
| `03878c2` | P0-5 | `verify_network.js` independent of the snapshot |
| `3ae4479` | P0-6 | workflow |
| `1d5f013` | – | `scripts/phase0.test.js` |
| (last) | – | this RESULT + changelog |

`data/*` was not committed.

### Measurements (local run, `--max-old-space-size=384 update_data.js --force`, 68.8 s)
- Source: Last-Modified `Wed, 09 Dec 2026 22:22:33 GMT`, ZIP 145.7 MB. `calendar_dates.txt` is 249 MB
  uncompressed, so the 250 MB buffer workaround would have broken too.
- Filter: 1 653 of 10 053 trips; `stop_times` 16 236 869 rows read, 22 591 kept; no malformed rows.
- Output: 97 237 B raw (previous build 3 246 619 B), 15 074 B gzip.
- 22 lines, 148 stops, 199 patterns, 1 653 trips, 26 services.
- `windowStart` 20261203, **`validUntil` 20261231** (the source has no 2027 data yet).
- Peak RSS: `update_data.js` 204 MB, build 118 MB.
- First render of Moje trasy, 2 cards (Krátká and Okružní → Tržnice, clock fixed to 10 Dec 08:00,
  headless Chrome on this PC, median of 3, from `network.json` received to cards in the DOM):
  **before 12 715 ms, after 24 ms**, 6+6 rows in both. A run with 4× CPU throttling (phone-like) was
  stopped after about 11 minutes, still computing the old version, so there are no throttled numbers.
- Old vs new data: identical trip counts on every date 10–31 Dec; 748 board/journey cases without a real
  difference (3 mismatches were ties at the 10th board row).

### Guard summary of the local run
PASS, no guard warnings (the build warns that the `tesco` coordinate override is unused).
Trips per date, previous = new: 10 Dec 922, 11 Dec 936, 12 Dec 589, 13 Dec 595, 14 Dec 918, 15 Dec 922,
16 Dec 918. `verify_network.js`: 19 PASS, 0 FAIL.

### Tests
- `phase0.test.js`: 47/47 on the new build and on the old committed data.
- Browser (headless Chrome, 390 px, new build): all 16 functional checks of verification step 4 pass.
  0 console errors; one deprecation warning that predates this work (`apple-mobile-web-app-capable`).
- Legacy suites (all exit 0), FAIL lines on the new data: `routing` 4, `timetable` 7, `journey` 25.
  On the old data: 4 / 0 / 0, identical for the old and the new code, so the extra lines come from the
  data window (hardcoded dates), not from code changes.

### Own decisions / deviations from spec
- Extra guard **failure**: the source has no timetable from today on. The previous data is kept, because
  replacing it would only remove the weeks used as the „orientační“ fallback.
- `verify_network.js`: representative weekday/Saturday = first of the next 21 days with ≥ 90 % of the
  maximum trips (SKIP with a warning if none); backbone line counts aggregated over all matching
  patterns; co-located and exception checks no longer require a non-zero count; honours `TODAY`.
- Date helpers live in the new `scripts/pipeline_dates.js`; coverage logic (`dataRange`,
  `referenceDate`, `dateCoverage`) lives in `timetable.js` so Node tests can reach it.
- `journey.js`: the arrival gets the same night shift as the departure (rides such as 06:55 → 07:05 were
  silently dropped before).
- Nastavení parses the ISO `meta.generated`; the reset message now names „Nádraží–Centrum“.
- The „served stops dropped“ warning compares stops served in the next 14 days.
- Hledat shows the banner after submit (it only computes on submit).
- Workflow: `checkout`/`setup-node` v7; 15-minute step timeout so that a hang counts as a failure;
  explicit branch in `git pull --rebase` and `git push`; `GH_REPO` set for `gh`.
- The run summary and the new log lines are in English.

### Suggestions (not implemented)
- **Year-end fallback — needs Joe's decision.** If the source never publishes 2027 data, the guard passes
  until 31 Dec, then fails daily and keeps the last data. In January the stand-in day is: Mon → 28 Dec,
  Tue → 29, Wed → 30, **Thu → 31 Dec (New Year's Eve, 768 trips, passes the 70 % rule)**, Sat → 26,
  Sun → 27, and Fri → 18 Dec with today's build but **25 Dec (Christmas, 397 trips)** once the last build
  before expiry only holds 24–31 Dec. Options: keep about 5 weeks of data when the source is about to end,
  and/or never use 24 Dec – 1 Jan as a stand-in. The first one changes the „max 7 days back“ rule.
- The spec's UI text reads „z čtvrtek 31. 12. 2026“, which is ungrammatical Czech. Possible wording:
  „Orientačně podle jízdního řádu pro čtvrtek 31. 12. 2026 – …“.
- When the stand-in day equals `validUntil`, next-morning trips are not shown; on the evening of 31 Dec
  the next morning is empty without a banner.
- Pre-existing: after midnight, trips of the previous service day that cross midnight are not shown.
- `README.md` still says v0.2.0 — update when v0.3.0 is released.

### What Joe must do next
1. On the phone and the PC, back up the routes: Nastavení → Záloha a přenos → Exportovat → Kopírovat,
   paste into a note. Browsers that never saved their own routes will show the new neutral default.
2. GitHub → Actions → `update-data` → "Run workflow" → branch `fix/phase0-pipeline` → Run workflow.
3. Expect a green run and a summary starting with `update-data: PASS`. Then the executor merges into
   `main`, Joe runs the workflow once more on `main`, tests on the phone, and v0.3.0 gets tagged.

---

## MANAGER REVIEW (2026-12-10) — APPROVED, plus 2 small additions before merge

**Verdict: approved, no blockers.** Reviewed by the manager: app diff (night shift in `timetable.js` /
`journey.js`, `dateCoverage`/`referenceDate`, UI banner/orient/Tabule/defaults), `phase0.test.js` 47/47,
`verify_network.js` 19/19. Independent pipeline review: full `main()` end-to-end on a synthetic national
feed rebuilt from the committed data (BOM, CRLF, quoted fields, noise rows) -> identical trips stop by stop
for every date 3-31 Dec (0 differences); memory flat (~115 MB peak with a 4x larger feed); edge-case feed
(column order, embedded commas/quotes, d=null, zero mask, future-only service) OK; self-check mutation
exits 1; guard failure and download failure restore network.json and do not write the state file; skip
path writes `lastChecked`; `actions/checkout` and `actions/setup-node` v7 tags exist; `git pull --rebase`
+ push to the feature branch works. Good work.

**Joe's decisions (2026-12-10):** year-end fallback = option 1 (wait; no extra history), made safe by
P0-11 below. Label wording = P0-12.

### P0-11 Expiry must never be silent (`scripts/update_data.js`, workflow)
- **Skip path** ("source unchanged"): if `dataRange(current network.json).validUntil < today` -> exit 1
  with a summary line `data expired on {validUntil}`, so the failure issue opens (today it would "succeed"
  and even close the issue).
- **Every successful run (build or skip):** compute `expiring = validUntil < today + 7`. Write
  `expiring=true|false` and `valid_until=YYYYMMDD` to `$GITHUB_OUTPUT` (when set). Workflow step (after
  the commit step, `if: success()`): if expiring -> open or update (comment) ONE issue labelled
  `data-expiring`, title `Jízdní řád v aplikaci končí {d. m. yyyy}`, body with validUntil and run URL.
  If not expiring and such an issue is open -> close it with a comment. Same `gh` pattern as the
  failure issue (label create `|| true`). This does **not** fail the run.
- The "source has no timetable from today on" failure path stays as is (failure issue opens daily).
- Tests in `phase0.test.js`: skip path with validUntil < today -> exit code 1; `expiring` true/false at
  the boundary (today+6 vs today+7).

### P0-12 Wording of the "orientační" label (`index_raw.html`, copy to `index.html`)
Exact text: `Orientačně podle jízdního řádu ze dne {d. m. yyyy} ({weekday}) – skutečné časy se mohou lišit, ověřte na dpkv.cz.`
`{weekday}` = nominative lowercase from `CZ_DAYS` (e.g. `čtvrtek`). Reason: "z / pro + weekday" needs
declension (středu, sobotu, neděli); this form avoids it.

### Deferred to Phase 1 — do NOT do now (manager logged them in TASK.md)
`accept_drop` workflow input for a legitimate large cut (S2); parser NITs (stray quote gluing lines,
skipped-row counts into the summary + limit, stop_times header from `head`, restore-vs-delete
inconsistency when prev is unparsable, compute "today" once, `direction_id` optional); 31 Dec evening
shows an empty next morning without a banner; after midnight, trips of the previous service day that
cross midnight are not shown; README version.

### Then — rollout CHANGED (manager, 2026-12-10 20:45): Joe does nothing unless strictly necessary
1. Implement P0-11 + P0-12 on `fix/phase0-pipeline` (2 commits), run `phase0.test.js` + `verify_network.js`, push.
2. **Skip the branch run.** Merge `fix/phase0-pipeline` into `main` yourself (`git pull --rebase` on main
   first; on a conflict in `data/*` take main's version — the branch has no data commits). Push `main`.
   Safe: the new app code handles the old schema-1 `network.json` (tests pass on it), and a failing data
   run keeps the old data and opens an issue.
3. Trigger the data run yourself if possible: `gh auth status`; if `gh` is installed and authenticated,
   `gh workflow run update-data.yml --ref main`, then `gh run watch` and `gh run view --log-failed` on
   failure. Do NOT install or log in to `gh` (that would need Joe). If `gh` is unavailable, the nightly
   schedule (03:00 UTC) runs it; the manager checks the result in the morning.
4. If the run is green: tag `v0.3.0` (`git tag v0.3.0 && git push origin v0.3.0`) and bump README to v0.3.0.
   If it fails: do not retry blindly — paste the failing log lines into the addendum and stop.
5. Fill **RESULT — addendum** below (5–8 lines: commits, tests, merge commit, run result/URL or "left to the schedule").

## RESULT — addendum (executor fills in)
- Commits: `5822005` review notes · `e0beb4a` P0-11 · `bc15f7f` P0-12 · merge `69fd809` (`--no-ff`) pushed to `main`
  2026-12-10 20:48 CET, no `data/*` changes. Live site checked: all tabs render, no errors, still the data of 28 Nov.
- Tests: `phase0.test.js` 54/54 and `verify_network.js` 19/19 on old and new data; the issue steps' shell run
  locally with a fake `gh`; new code on the **old** data in headless Chrome: 16 functional checks pass, first
  render of Moje trasy 19.3 s (old code) -> 0.13 s.
- Data run: **left to the schedule** (`gh` not installed). The workflow has not run on a GitHub runner yet.
- **Do not expect it in the morning:** scheduled runs start late. Over the last two weeks they started between
  01:54 and 20:44 UTC, mostly 11:30–18:00. Today's run (17:54 UTC, failed) was before the merge, so the next one is
  due 11 Dec, probably in the CET afternoon. "Run workflow" on `main` would run it at once.
- Pending after the first green run: tag `v0.3.0` + README version. If it fails, the old data stays and the issue
  „Obnova dat selhala“ opens.
