# Handoff — EXECUTOR spec (FIX "source outage tolerance", no new tag)

> **LANGUAGE:** this file, code comments, commit messages, `changelog.md` entries and the `RESULT` section are
> **English**. Czech stays only in the owner's docs (`CLAUDE.md`, `STATUS.md`, `TASK.md`, `docs/*.md` — the manager
> maintains them) and in UI strings. This task changes no UI.

> 🔴 **ACTIVE SPEC (manager, 2026-12-29).** Joe approved variant B: a short outage of the timetable source must not
> fail the run; report it only when our data is more than 3 days old. The previous spec (Phase 1, done) is in git history.

> **Nothing beyond the spec** (ideas → RESULT → "Suggestions"). Joe does nothing by hand.

## Why
Run #162 (2026-12-29, https://github.com/BigJoeVibe/MHD-KV/actions/runs/52503157271) failed with
`curl: (28) Connection timed out after 30002 milliseconds`, 3 attempts. The server `data.jr.ggu.cz` was down; our data
(last good run #161, 2026-12-28) was fine. A one-day outage does no harm, but it produced a failure e-mail and an issue.

## How to start
1. "Use skill **kod-jadro**." Read `CLAUDE.md` and this file.
2. `git status`. If `handoff.md` or other docs of the manager are uncommitted, commit them first:
   `docs: handoff for source outage tolerance`. Then `git pull --rebase` (the robot commits `data/*` daily).
3. Small change: work directly on `main`, push only when all tests pass.

## Hard rules
- Never commit `data/*` by hand. No force push, no history rewriting.
- Do not download the real source in a loop or for testing; tests use a stubbed `curl`.

---

## S1 — `scripts/update_data.js`: recognise an outage

**What counts as an outage** (only for the ZIP download, where the script now throws `Stazeni ZIPu selhalo`):
- curl exit 5, 6, 7, 18, 28, 35, 52, 55, 56 (DNS, connect, partial file, timeout, TLS connect, empty reply, send/receive error);
- curl exit 22 (`-f`) **only** when the HTTP status is 5xx.

**Everything else fails at once, as today:** HTTP 4xx (the source may have moved), certificate errors (exit 60), a ZIP that is
too small, extraction, filter, build, guard and verify errors.

**What the run does in an outage:**
1. Read `data/data_source_state.json` and `data/network.json`.
2. **Tolerate** only if all of these hold: `network.json` is readable and not expired (`expiryStatus`), and `lastChecked`
   (fallback `updatedAt`) is a valid time whose Prague date is **at most 3 calendar days** before `today`.
   Same rule as the app's banner (`renderStaleBanner` in `index.html`): stale when `addDays(checkedDate, 3) < today`.
   Example: last good run 12-28 → 12-29, 12-30 and 12-31 are tolerated, 01-01 fails.
3. Tolerated → exit code 0, and:
   - do **not** write the state file. `lastChecked` must keep its old value, otherwise the age never grows;
   - leave `network.json` untouched and clean up `TMP_DIR`;
   - write the outputs `expiring` / `valid_until` for the current data as usual, plus `source_down=true`;
   - print a GitHub annotation `::warning::` and a job summary headed `## update-data: SOURCE UNAVAILABLE (tolerated)`
     with the curl error, the last successful check and the date from which an outage will fail the run.
     Annotation text must be a single line (curl's stderr has several).
4. Not tolerated → exit code 1 with the reason in the summary (data older than 3 days / unknown age / expired / unreadable).

The rule is the same for scheduled and manual runs. Put the limit next to the other limits as a named constant, and keep
the decision in a small pure function (exported for tests).

**Also:** add `--retry-max-time 540` to the download. Today `--max-time 540` applies to each of the 3 attempts, so a slow
server can run into the 15-minute step timeout, which would bypass the logic above.

## S2 — `.github/workflows/update-data.yml`
- Step "Close the failure issue after a good run" must **not** run when `steps.update.outputs.source_down == 'true'`:
  a tolerated outage is not a good run. The issue opened by run #162 has to stay open until a real success.
- "Commit changes" needs no change (nothing changed → nothing to commit). "Warn about an expiring timetable" needs no
  change, but it relies on the outputs from S1: with an empty `EXPIRING` it would close an open `data-expiring` issue.

## S3 — Tests
Extend the existing suites; reuse the temporary-copy + stubbed `curl` approach (`runSkip` in `phase0.test.js`,
`runUpdate` in `phase1.test.js`). Cover:
- timeout (exit 28), last check 1 day ago → exit 0, state file and `network.json` byte-identical, outputs contain
  `source_down=true`, `expiring=…` and `valid_until=…`, summary says tolerated;
- boundary: 3 calendar days → tolerated, 4 → exit 1;
- missing or invalid `lastChecked` and `updatedAt` → exit 1;
- expired data and unreadable `network.json` → exit 1;
- HTTP 503 → tolerated; HTTP 404 → exit 1 even with fresh data;
- a normal successful / "source unchanged" run does not write `source_down=true`.

## Verification & rollout
1. `node scripts/run_tests.js` and `node scripts/verify_network.js` green.
2. `changelog.md` entry (English): `fix: short source outages no longer fail the data update`. No version bump, no tag.
3. Commit `fix: tolerate short outages of the timetable source`, `git pull --rebase`, push. Check that CI `test.yml` is
   green (if `gh` is unavailable, use the public page or API; otherwise write "CI not checked").
4. Do not trigger `update-data` just for this; the daily schedule runs it.

## Out of scope
Backup data source, longer retries inside one run, changes to the app or its banner, the 2033 validity question.

---

## RESULT (executor fills in)
- **Commits:** `ecd513f` (docs: handoff, incl. the manager's STATUS/TASK), `114356a` (fix: tolerate short outages of
  the timetable source), plus this docs commit. No version bump, no tag. `update-data` not triggered.
- **Tests (run_tests, verify_network, CI):** run_tests 6/6, verify_network 19/19, CI `test` #5 green on `114356a`,
  Pages deployed. The outage path is tested with a stubbed curl only; it has not run on GitHub yet.
- **Own decisions / deviations:**
  - The age rule follows the app exactly (`lastChecked || updatedAt`): a present but invalid `lastChecked` does not fall
    back to `updatedAt`.
  - "Date from which an outage fails" is the earlier of: last check + 4 days, data expiry + 1 day.
  - The success-run test replaces `verify_network.js` with an empty script (it needs a full-size network).
- **Suggestions (not implemented):**
  - `--retry-max-time 540` does not fully protect the 15-minute step timeout: it only stops new retries, and an attempt
    started just before the limit may run another 540 s (about 18 min in the worst case; curl docs). `--max-time 270`
    with the same `--retry-max-time 540` would cap it at about 13.5 min, if 270 s is enough for the ~90 MB download.
  - `docs/DATA_SOURCES.md` could describe the outage rule (manager's file).
