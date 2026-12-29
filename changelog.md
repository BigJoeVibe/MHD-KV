# Changelog — MHD KV „Jedeme MHD"

Zápis po každém uzavřeném celku (ne po každém řádku kódu).
Formát: datum + verze + 2–4 odrážky CO a PROČ. Nejnovější nahoře.
Verze dle SemVer; 0.x = vývojové/testovací verze (viz CLAUDE.md).
Backlog byl přesunut do `TASK.md`.

---

## 2026-12-29 — fix: short source outages no longer fail the data update

- **An unreachable source is tolerated** (timeout, connection errors, HTTP 5xx) while the data is not expired and the
  last successful check is at most 3 days old: the run passes with a warning and leaves data and state untouched.
- **Why:** run #162 reported a failure for a short outage of the source although the data was fine. Other errors
  (HTTP 4xx, certificate, broken ZIP, build, guard) fail at once, and an open failure issue stays open until a real success.

## 2026-12-22 — fix: data update and stops without coordinates

- **Stops without coordinates no longer fail the data update:** a stop with no position in the source gets `null`
  coordinates and is reported as a warning; the run still fails when more than 10 % of stops have none.

## 2026-12-10 — v0.4.0 (Phase 1 "Quality & cleanup") — merged to `main`, tagged `v0.4.0`

- **The app says what it does not know:** a banner when the timetable has not been refreshed for over 3 days, the
  stop named when a saved route no longer matches, a load error with „Zkusit znovu“, a note on the last data
  evening. Also: Prague time on any device, yesterday's trips after midnight, Tabule remembers the stop.
- **Pipeline:** a manual run can accept a drop in trips (`accept_drop`); a damaged CSV line no longer swallows the
  following ones, and damaged MHD KV stop times fail the run.
- **Tests and CI:** frozen network sample, `node scripts/run_tests.js` (6 suites), `test.yml` on every push.
- **Cleanup and privacy:** dead F1 code, the day-type badge, `index_raw.html`, `Linka3.pdf` and `proto_routing.py`
  removed; overridden stop coordinates now come from OpenStreetMap; new section „O aplikaci“ with attribution.

## 2026-12-10 — v0.3.0 (Phase 0 "Rescue": data pipeline + app correctness) — merged to `main`, first data run pending

- **Nightly data update fixed** (failing since 2026-11-29, out of memory): every file of the national feed is
  streamed, only trips running from today−7 are kept and identical calendars are merged. `network.json`
  3.2 MB → 95 KB; first render of Moje trasy 12.7 s → 24 ms (headless Chrome on a PC).
- **New guard and workflow:** per-day trip comparison, integrity checks and a run summary; a failed run opens
  the issue „Obnova dat selhala“; Node 24; a daily `lastChecked` commit replaces the keepalive.
- **App:** trips after midnight follow the next day's calendar; dates past the end of the timetable show a
  message plus „orientační“ results; Tabule no longer stays on loading; neutral default routes (saved routes
  are untouched).
- **After review:** an expired timetable now fails the run and an issue warns 7 days ahead; new wording of the
  „orientační“ label. The tag `v0.3.0` waits for the first green data run. The legacy test suites print FAIL
  on the new data (hardcoded dates, Phase 1).

## 2026-11-09 — data pipeline (verze appky beze změny, 0.2.0)

- **Oprava robota `update-data` (GitHub Actions):** od 14. 10. každou noc padal s `spawnSync unzip ENOBUFS`.
  Kalendáře celostátního zdroje (`calendar.txt` / `calendar_dates.txt`) přerostly strop 50 MB
  ve funkci `extractText()` v `scripts/update_data.js`. Appka mezitím běžela na datech z 13. 10. (rollback).
- **Fix:** výchozí `maxBuffer` 50 → 250 MB (ř. 109, stejně jako už měl `trips.txt`). Upraveno Joem přímo
  na GitHubu, commit `6a2d7cf`.
- **Ověřeno:** ruční běh workflow prošel celý (guard + `verify_network.js`), datový commit `ff25e91`,
  zdroj z 8. 11. 2026 (ZIP 123 MB), počty beze změny: 23 linek / 160 zastávek / 10 211 spojů.

## 2026-10-10 (2) — v0.2.0 (Nastavení v appce, vlastní Moje trasy, odkazy na DPKV)

- **Odkazy DPKV:** odznak linky je nově odkaz na stránku linky na dpkv.cz (všechny 3 taby, nový společný
  `lineBadgeHtml()` místo tří kopií kódu). Tabulka `DPKV_LINE_URLS` ze stránky „Denní linky" (19 linek),
  51/52 a 20/44 vedou na přehledy nočních / zvláštních linek.
- **Nastavení (tab Nastavení):** Hledat — okno a limit; Moje trasy — výchozí režim přestupů, minimální
  úspora, počet spojů v kartě; nejkratší čas na přestup. Uloženo v `localStorage`, vše obalené `try/catch`.
  Sekce „Verze dat" nově ukazuje skutečné datum `network.json` (dřív natvrdo 12. 5. 2026).
- **Vlastní Moje trasy:** editor skupin a tras (`renderRouteEditor`), režim přestupů u každé trasy,
  Export/Import + Vrátit zpět + Výchozí trasy. `ROUTE_GROUPS` (natvrdo) nahrazeno `routeGroups`
  z prohlížeče, výchozí = Výchozí trasy jako dřív.
- **`scripts/journey.js` — `planBoard(opts.transfers)`:** `'gain'` (výchozí, beze změny chování),
  `'direct'` (jen přímé; když přímý neexistuje, ukáže přestupy, aby karta nebyla prázdná), `'all'`
  (bez pravidel 3+4). `opts.minTransfer` se předává do `planJourney`.
- **Ověřeno:** nový blok testů SETTINGS v `journey.test.js` (7 kontrol); proklikáno v headless Chromiu
  jako mobil: přidání trasy (i chybná zastávka), uložení po obnovení stránky, limit v Hledat, export →
  import na „čistém zařízení" → Vrátit zpět, prohlížeč se zablokovaným úložištěm — 0 JS chyb.
  Verze **0.1.0 → 0.2.0** (nové funkce).

## 2026-10-10 — v0.1.0 (FIX-DIRECT: přímé spoje už nic nesmaže)

- **Nález (Joe, pá 9. 10. 18:11, Okružní → Tržnice):** v „Moje trasy" chyběly přímé spoje
  **15 18:11 → 18:23**, **13 19:10 → 19:23** a **15 19:11 → 19:23** (u Krátké 15 19:10). Data je měla,
  vyhodil je Pareto filtr v `journey.js`: přestup `15→22` s čekáním 0 min dorazil o 1 min dřív, a 13 v 19:10
  „zastínila" přímá 15 v 19:11 se stejným příjezdem. Pravidlo `planBoard` „při shodě vyhrává přímý" se
  spouštělo až po filtru, takže nemělo co zachránit. Totéž postihovalo i směr zpět a tab Hledat.
- **`scripts/journey.js` — `paretoFilter`:** přímé spoje se **nefiltrují vůbec** (okno a stropy platí dál),
  přestupy se dál filtrují proti všemu. **`planBoard` (Moje trasy) — nové pravidlo 4:** přestup se ukáže,
  jen když dorazí aspoň o **3 min** (`opts.minGain`) dřív než nejlepší přímý, který ještě stihneš; když
  žádný přímý není, zůstává. (Joeovo zadání: verze 2 + 3 — v Moje trasách hlavně přímé.)
- **`index_raw.html`/`index.html` — Hledat:** `limit 8 → 20` a vlastní odjezdové okno **180 min**
  (`SEARCH_WINDOW_MIN`, předává se do `planJourney`; default 90 v jádru beze změny). Pátek 18:11 Okružní →
  Tržnice: dřív 4–5 karet, teď 16 (11 přímých).
- **Testy:** `journey.test.js` nový blok FIX-DIRECT — Joeův případ v Hledat i Moje trasy, žádný zbytečný
  přestup v Moje trasy, a datově nezávislý invariant „každý přímý spoj v okně je ve výsledcích"
  (5 dvojic × 4 časy, 72 přímých). Ověřeno, že na starém kódu blok **selže** (10× FAIL). Pareto invariant
  nově kontroluje jen přestupy. Ostatní scénáře beze změny výstupu; `verify_network.js` 20/20.
  📌 `routing.test.js` má 4 FAIL **už před touto změnou** — natvrdo počet variant 1296 ze starého snímku
  dat (dnes 1280), exit 0. Viz TASK.md.
- **Ověřeno v prohlížeči** (headless Chromium, hodiny nastavené na 9. 10. 18:11): Moje trasy ukazují
  15 18:11 TEĎ i 13 19:10, Hledat 16 výsledků, žádná JS chyba.

## 2026-08-22 — v0.1.0 (UI-2: "show all stops" button on the shared picker)

- **`index_raw.html` — new toggle button in `stopPickerHtml()`**, shared by `Odkud`/`Kam` (Hledat) and
  the stop field (Tabule): a 40×40 px `▾`/`▴` button at the right edge of the field, opening the
  **complete** stop list (`getStopNames()`) independently of focus or typing — Joe's request, so the
  list on a phone never jumps over the departures just because the field was touched. New
  `pickerShowAll[fieldId]` flag drives it; `togglePickerShowAll()` flips it, `onPickerFocus` now
  returns early while it's set (focusing must not replace the full list), `onPickerInput` clears it on
  the first keystroke (typing always wins back to the filtered list). `showPickerSuggestions()` was
  split so both the filtered and full-list paths render through one `renderPickerItems()`.
- **Outside click closes it** — one `document.addEventListener('click', ...)` registered once at the
  bottom of the script (not per render, nothing to tear down), checking per field whether the click
  landed inside *that field's own* `.stop-picker` before closing it, since two fields can have their
  full lists open independently.
- **Mobile list constraints:** `.stop-picker-suggestions` gets `max-height: min(50vh, 320px)` +
  `overflow-y: auto` (was unbounded — 155 rows would have run off the screen) and `z-index` raised
  20 → 101, above the sticky header (100) and tab bar (99), which a half-screen list can otherwise
  slide under. Selection stays on `click` (unchanged from UI-1a) so scrolling never eats a tap.
- **Self-found consistency fix:** `onPickerBlur`'s existing 150 ms timer now also clears the
  `pickerShowAll` flag/icon before closing the list — without it, blurring an open full list without
  typing (e.g. Tab away) left the toggle showing "open" while the list was actually closed.
- **Verified:** all three test suites exit clean, `verify_network.js` 20/20 PASS, `scripts/*`
  untouched, `index.html` re-synced (`diff -q` clean), inline `<script>` passes `node --check`. **Not
  tested in a browser** — the toggle/focus/blur interplay and real touch scrolling were traced by hand
  against the spec's Checks table rather than simulated; visual and device testing is Joe's, on
  desktop and phone. Detail in `handoff.md` → RESULT.

## 2026-08-21 (2) — v0.1.0 (UI-1: suggestion click ignored + Jindy inputs dropping digits)

- **BUG 1 (`fdcd384`) — clicking a stop suggestion did nothing on desktop.** `onPickerBlur`'s
  150ms delayed timer closed the suggestion list before a slow mouse click (press held >150ms)
  could complete, so the browser never dispatched `click` at all (mouse order is `mousedown` →
  `blur` → release → `mouseup` → `click`, and a removed target skips `click` entirely). Fix:
  `onmousedown="event.preventDefault()"` on `.stop-picker-item` suppresses the blur, so the list
  survives to `click`. Selection itself stays on `onclick`, not `mousedown` — a future scrollable
  full-stop-list button needs drag-to-scroll to not trigger selection.
- **BUG 2 (`9196ae1`) — the `Jindy` date/time fields dropped digits while typing.**
  `onCustomDateChange`/`onCustomTimeChange` ended in a full `render()`, rebuilding the whole tab
  including the `<input>` being typed into — the browser tore it down mid-entry, losing focus and
  the next digit. Extracted the three byte-identical `time-toggle` blocks (Moje trasy / Tabule /
  Hledat) into a shared `timeToggleHtml()`; the info line now has a stable `id="custom-time-info"`
  refreshed on its own via `updateCustomTimeInfo()`. The two change handlers now only update the
  clock, that info line, and the current tab's results (`renderDepartureCards()` /
  `renderBoardRows()`) — never `render()`. Hledat's results are deliberately left untouched, since
  it only (re)computes on its submit button; re-rendering old `searchResults` against a new time
  would silently show stale cards as if fresh.
- **Verified:** all three test suites exit clean, `verify_network.js` 20/20 PASS, no `scripts/*`
  touched. Additionally ran the real inline script + the three `<script src>` modules through an ad
  hoc Node `vm` sandbox (minimal `document`/`fetch` shim, not committed) — confirmed a date/time
  change no longer rewrites `content`'s `innerHTML` (proving no full re-render), does refresh
  `custom-time-info` with the new date/day-type, and that `renderBoardRows()` fires on Tabule; also
  confirmed the generated suggestion markup carries the new `onmousedown` attribute. **Not tested
  visually** — the touch-timing and real typing/focus behaviour are Joe's to check on desktop and
  phone. Detail in `handoff.md` → RESULT.

## 2026-08-21 — v0.1.0 (STEP B: real DPKV line colours on the badges)

- **The bug:** `KNOWN_LINE_CLASSES` was a `Set` of strings (`'3'`, `'9'`, …) but `leg.line`/`row.line`
  from `network.json` is a number, so `.has()` never matched — the coloured badge never applied, in
  any of the three tabs, since the app existed. Fixing only the type would still leave the old F1
  palette (5 lines) covering a 23-line network, so per Joe's decision (14. 8.) this replaces it
  outright with the real DPKV palette from the official line schema (`docs/DPKV_BARVY.md`).
- **`index_raw.html` — new `LINE_COLORS`** (plain object, number keys, 21 lines from the DPKV schema)
  replaces `KNOWN_LINE_CLASSES`. New `lineBadgeStyle(line)` (+ WCAG `relativeLuminance`/
  `contrastRatio` helpers) returns `{bg, fg}` or `null`; `fg` is computed per line (white or
  `#0a0c0f`, whichever has higher contrast against `bg` — 16 of 21 DPKV colours fail 4.5:1 with a
  flat white numeral, worst case line 9 at 1.56:1). Background applies inline on the `.line-badge`
  div; the numeral colour applies inline **on the `<span>` itself**, not the div — `color` is
  inherited and an inline style on the parent loses to any explicit rule on the child regardless of
  specificity, so setting it anywhere but the span would have silently done nothing. Lines 20 and 44
  (outside DPKV's main schema) return `null` and fall back to the existing neutral badge
  (`var(--bg4)` bg, white numeral via the untouched `.line-badge span` rule).
- **Deleted** the old `.line-3`/`.line-9`/`.line-13`/`.line-15`/`.line-51`/`.line-51 span` CSS rules
  and `KNOWN_LINE_CLASSES` + its three call sites (Moje trasy, Tabule, Hledat). `DATA.routes` and its
  `colorClass` fields left alone (scheduled for its own cleanup, out of scope here).
- **Verified (no UI test harness, so by hand):** `routing.test.js`/`journey.test.js`/
  `timetable.test.js` all exit clean; `verify_network.js` 20/20 PASS; a throwaway Node snippet against
  the live `data/network.json` confirmed all 23 lines in the data resolve to `{bg,fg}` or `null`
  (never `undefined`), worst-case contrast 4.58:1 (line 13, matches the doc), and lines 20/44 fall
  back cleanly. **Finding:** the number/string mismatch that broke `Set.has()` doesn't reproduce on a
  plain object — JS object keys are always coerced to strings on access, so `LINE_COLORS[13]` and
  `LINE_COLORS['13']` hit the same property either way; the number-keyed object is still the honest
  choice since it matches the data's real type, but the fix isn't relying on that coercion happening
  to save it. `index.html` re-synced from `index_raw.html`. **Not tested visually** — no browser here,
  Joe checks on Pages. This closes the D → C → B sequence from the 14. 8. manager plan.

## 2026-08-14 (3) — v0.1.0 (STEP C: diacritics-tolerant stop resolution + honest empty state)

- **The bug:** the picker's suggestion matching (`matchStopNames`) already ignores diacritics, but
  the resolvers it feeds into (`resolveStopId` in `routing.js`, `resolveStopIds` in `timetable.js`)
  demanded them exactly — text that autocompleted fine (e.g. `kratka` → suggests `Krátká`) resolved
  to nothing if the user typed free text and blurred instead of tapping a suggestion. On a phone,
  where most people type without diacritics, this made the Tabule board print `Dnes už odsud nic
  nejede.` for a perfectly real stop — a lie, not a timetable fact. Joe's decision (14. 8.): fix
  both halves — tolerant resolution *and* an honest empty state.
- **`scripts/routing.js`/`scripts/timetable.js` — new `normalizeLoose(name)`** next to each module's
  existing `normalizeName` (left untouched — it still drives `coLocatedGroups`'/`buildSameNameMap`'s
  exact-name matching). Both resolvers get a second pass: only when the exact pass finds nothing do
  they retry with every stop name diacritics-stripped. `resolveStopId(net, "kratka")` and
  `resolveStopId(net, "Krátká")` now both resolve to the same id; `resolveStopId(net,
  "zzz-neexistuje")` still returns `null` — the loose pass can't invent a match for genuine nonsense.
  `normalizeName`/`normalizeLoose` now exported from both modules.
- **`index_raw.html` — snap on blur (STEP C2a):** the existing 150ms delayed blur callback
  (`onPickerBlur`) now resolves whatever the user typed via the now-tolerant `resolveStopId` before
  closing the suggestion list; on a hit it writes the canonical stop name back into the input and
  the field's state, making a tolerant guess **visible** instead of silent. `selectPickerStop` now
  clears the field's pending blur timer first — a tap fires blur before its click, so without this
  the delayed callback would still fire ~150ms later and now do real snap/onCommit work instead of
  a harmless list close.
- **`index_raw.html` — honest empty state (STEP C2b):** `renderBoardRows` now distinguishes "stop
  doesn't resolve at all" (`Zastávku neznám. Vyber ji ze seznamu.`) from "stop resolves, nothing
  left today" (`Dnes už odsud nic nejede.`, unchanged) via `resolveStopIds(...).length`. Hledat
  already had this distinction and needed no change — it inherits the tolerant resolution for free
  since `doSearch` calls `resolveStopId` directly.
- **Tests:** `routing.test.js` new STEP C block — tolerant `resolveStopId` equality, tolerant
  `search("kratka","trznice")` matching the exact-name count (1296 variants, 7 direct), and a data
  guard asserting no two distinct exact stop names collapse to the same diacritics-stripped string
  (measured **155 → 155, 0 collisions** on today's data — would fail loudly if a future data refresh
  ever broke this). `timetable.test.js` new STEP C block — tolerant `resolveStopIds` equality,
  `boardDepartures("lazne i", …)` byte-identical to `boardDepartures("Lázně I", …)` including the
  line-20 row, and `resolveStopIds("zzz-neexistuje")` staying `[]`.
- **Verified:** `routing.test.js`/`journey.test.js`/`timetable.test.js` all exit 0, zero "fail"
  occurrences in any output; `verify_network.js` **20/20 PASS** (exact-name path — the exact pass in
  both resolvers is byte-identical, confirmed by this guard staying green and by the STEP D
  no-regression check, `Krátká → Tržnice` 1296/7, still holding). `index.html` re-synced from
  `index_raw.html`, `diff -q` clean. Detail, before/after numbers and a flagged judgment call around
  2a's `onCommit()` timing in `handoff.md` → RESULT.

## 2026-08-14 (2) — v0.1.0 (STEP D: same-name stop ids in the routing core)

- **`scripts/routing.js` — new `buildSameNameMap(net)`** next to `buildCoLocatedMap`: groups all stop
  ids by `normalizeName(net.stops[id].n)`, maps every id to its full same-name group including
  itself. Fixes the routing-core counterpart of the "Lázně I" blind spot J7-P2 already fixed for the
  Tabule board (`resolveStopIds`/`boardDepartures` in `timetable.js`) — `resolveStopId` only ever
  returns the first id sharing a name, so `search()` was blind to whichever line lived on the other
  id (here: line 20, a two-stop shuttle Lázně I ↔ Parkoviště KOME). Expansion goes **id → same-name
  siblings**, not name → ids, because `planJourney` already resolves A/B to ids before calling
  `search()` — a name-based expansion would never fire on that call path.
- **`search()`** now resolves `stopA`/`stopB` to `originIds`/`destIds` sets right after the
  `!stopA || !stopB` guard and uses them in all three blocks (`transfers: 0`, `1`, `2`): an extra
  `for (const a of originIds)` loop level around the existing `forwardSegments` calls, and a new
  `firstIndexIn(arr, set)` helper replacing the scalar `indexOf`/`includes`/`===` checks against
  `stopB`/`stopA`. Mechanical change per spec — loop shapes unchanged, dedup by `resultKey` still
  collapses anything the wider origin set produces twice. `normalizeName`, `resolveStopId`,
  `coLocatedGroups`/`buildCoLocatedMap`/`transferPoints` (different concern: nearby stops, not
  same-name ones) and the final sort are all untouched.
- **`scripts/routing.test.js`** — new "STEP D" block: `Lázně I → Parkoviště KOME` now finds the direct
  line-20 shuttle (was 0 variants, now 1, `transfers: 0`), same for the reverse direction, and a
  no-regression check that `Krátká → Tržnice` (a single-id name) still returns exactly 1296 variants
  (7 direct) — unchanged from before the fix. All ids resolved by name at run time, no `S#`/`P#`
  literals (J8 reshuffles them on every data refresh).
- **Verified:** `routing.test.js`/`journey.test.js`/`timetable.test.js` all exit clean, no `FAIL`
  lines; `verify_network.js` **20/20 PASS** (guard untouched). `search(net, "Krátká", "Tržnice")`
  timing ~3.8–5.6 ms across runs, in line with the ~7 ms baseline — the extra loop level is free since
  only a handful of the 156 stop names has more than one id. `index_raw.html`/`index.html` not touched
  (confirmed via `git status` and `diff -q`) — the fix stayed entirely inside the routing core, as
  intended. Detail in `handoff.md` → RESULT.
- **Oprava managera (14. 8., revize D):** číslo „1 ze 156 názvů" ve specu i v tomhle zápisu bylo
  **chybné — moje chyba v zadání**. Měřil jsem duplicitní názvy bez `toLowerCase()`, kdežto
  `normalizeName` lowercase dělá. Skutečnost: **2 názvy ze 156** mají víc id — `Lázně I` (S1+S154,
  0 m, linky 2/11/52 × 20) a **`Andělská Hora,Dolní obec`** (S57+S80, 0 m, obojí linka 8, liší se
  jen velikostí písmene v `Dolní`/`dolní` ve zdrojových datech). D tedy opravilo **dvě** zastávky,
  ne jednu: ověřeno, `Andělská Hora,Dolní obec → Kolová,ObÚ` vrací nově **2 přímé varianty**
  (patterny P38 z S57 a P51 z S80), dřív jen jednu — druhý směr byl neviditelný. Sloučení je
  v obou případech správné (0 m, stejná linka). Perf závěr platí dál, 2 názvy nic nezmění.

## 2026-08-14 — v0.1.0 (J7-P2: "Tabule" tab, shared stop picker, merged same-name stops)

- **`scripts/timetable.js` — new `resolveStopIds(net, stopIdOrName)`:** same matching rule as
  `resolveStopId` (prefix-strip + trim + lowercase, duplicated locally since `routing.js` is
  off-limits for this handoff), but returns **every** id sharing the name instead of the first
  match. Fixes the "Lázně I" blind spot (`S63` lines 2/11/52, `S143` line 20 only) for the new
  board — `resolveStopId`/`planJourney` themselves are untouched, same blind spot in Hledat is a
  separate handoff per `TASK.md`.
- **New `boardDepartures(net, stopIdOrName, dateStr, nowMin, opts)`:** runs `nextDepartures` over
  every id from `resolveStopIds`, merges, sorts by `depMin`, slices to `limit` (default 10) — the
  night-crossing math stays inside `nextDepartures`, not duplicated here.
  **New `matchStopNames(names, query, limit)`:** diacritics/case-insensitive substring matcher for
  the picker (NFD strip, `starts-with` ranked before plain substring, alphabetical `cs` within each
  group) — pure and Node-testable, no DOM. All three exported from `MHDTimetable`.
- **New shared stop picker in `index_raw.html`** (`stopPickerHtml`/`onPickerInput`/`onPickerFocus`/
  `onPickerBlur`/`onPickerKeydown`/`selectPickerStop`/`showPickerSuggestions`), replacing the native
  `<datalist>` in Hledat (iOS Safari ignores it) and used again in the new Tabule tab. State is keyed
  per field id (`searchFrom`/`searchTo`/`board`) through a small `PICKER_FIELDS` dispatch table, so
  both Hledat inputs run independently on one screen. Blur closes the suggestion list after a 150 ms
  delay so a tap on a suggestion (which fires blur first on touch) still registers before the list
  disappears; Enter takes the first suggestion or commits free text; Escape closes. Free text stays
  valid input — final resolution is still `resolveStopId`/`resolveStopIds`, the picker never filters
  what can be submitted.
- **New `Tabule` tab** (internal id `board`, between Moje trasy and Hledat): Teď/Jindy toggle → stop
  picker (default `Krátká`, session-only, no `localStorage`) → chronological rows from
  `boardDepartures()`, reusing the existing `.route-card`/`.departure-row`/`dep-countdown` look.
  Empty state: `Dnes už odsud nic nejede.` Wired into `showTab`'s tab-index array, `render()`'s
  switch, and `tick()`'s once-a-minute refresh (same pattern as `departures`).
- **`scripts/timetable.test.js`** — new J7-P2 block: `resolveStopIds` by name (2 ids) and by id (1
  id), merged Lázně I board contains a line-20 row with the right first row, chronological order and
  `limit` respected, Tržnice hub first row, Krátká night board non-empty with no row before `nowMin`,
  all four `matchStopNames` queries from the spec plus an unknown-query-returns-`[]` case. All OK.
- **Verified:** `timetable.test.js`/`journey.test.js`/`routing.test.js` all exit 0, no `FAIL` lines;
  `verify_network.js` 20/20 PASS (guard untouched). Additionally ran the real `index_raw.html` inline
  script plus the three `<script src>` modules through a Node `vm` context with a minimal `document`/
  `fetch` shim (ad hoc, not committed): confirmed the merged Lázně I board actually renders a line-20
  row after picking it via the shimmed suggestion click, confirmed the two Hledat picker fields keep
  independent suggestion lists, and exercised Enter/Escape/blur on the picker without throwing.
  **Not a substitute for Joe's touch test on Pages** — the blur/tap timing is the one thing here that
  can only really be judged on a phone. Detail and open flags in `handoff.md` → RESULT.

## 2026-08-12 — v0.1.0 (J7-P1: "Moje trasy" tab on network.json)

- **`scripts/journey.js` — STEP 1a perf fix:** the departure window is now pushed down into the
  build itself instead of filtering a whole-day itinerary list afterwards. `directItineraries`/
  `transferItineraries` take a `maxDep` cutoff; a new `buildItineraries(net, variants, date, nowMin,
  minTransfer, maxDep)` runs one window-ladder step (90 → 240 → unbounded), re-running the build
  (not re-filtering) when a step comes back empty. Measured on 6 stop pairs (`20260805` 10:00):
  **689.9 ms pruned vs 2541.2 ms unpruned**, output `JSON.stringify`-identical for all 6 — matches
  the manager's own pre-check (681 / 2509 ms). `buildItineraries`/`mergeDuplicates`/`applyCaps`/
  `paretoFilter`/`SORTERS` are now also exported (test-only use, same convention as `routing.js`'s
  internals export) so the perf test can reconstruct the old pipeline for an apples-to-apples diff
  instead of duplicating the logic inline.
- **`scripts/journey.js` — new `planBoard(net, A, B, opts)`:** favourites-board rules on top of
  `planJourney({limit: 40, maxTransfers: 1})` — rows sharing `(depMin, arrMin)` collapse to the
  fewest-transfer one (kills the "same ride, pointless option to change buses" duplicate), transfer
  rows detouring more than `maxDetour` (default 10) past the best direct ride are dropped unless no
  direct exists at all, sorted by `depMin`, `limit: 6` by default.
- **`index_raw.html`/`index.html` — `Odjezdy` tab replaced by `Moje trasy`** (internal id
  `departures` kept unchanged): renders a hardcoded `ROUTE_GROUPS` ("Výchozí trasy": Krátká↔Tržnice,
  Okružní↔Tržnice) as one card per pair via `planBoard`, replacing the old `DATA.routes` /
  `travelMinutes` loop that caused the wrong-arrival-time bug (board said 1:28, reality 1:30). Each
  group gets a `Tam`/`Zpět` toggle (reuses the Teď/Jindy toggle markup) that swaps every pair in the
  group and re-renders. Rows are cached per render minute, keyed
  `groupIndex|reversed|from|to|date|nowMin`. `Jízdní řády` tab removed (button, `case 'timetable'`,
  `renderTimetable`); "Sledované linky" removed from Nastavení. `DATA.routes` and its helpers
  (`getUpcomingDepartures`, `getActiveWarnings`, `getEffectiveDayType`, `getNoteLetters`) are left in
  the file, now fully dead — confirmed via grep, no remaining call sites — kept for a safe rollback
  until J7-P2 per spec.
- **Extracted `transferInfoLine(it)`** (shared by the Hledat search-results card and the new board
  cards) out of `renderSearchResults`'s previously inline three-branch transfer-label logic — pure
  refactor, identical output, avoids the board and search cards drifting apart on the same fields.
- **`scripts/journey.test.js`** — new "J7-P1 STEP 1a" block (pruned-vs-unpruned byte-identical check
  + timing) and "J7-P1 STEP 1b" block (board-midday all-direct/5–6 rows/first-row check, board-morning
  first-row, no-direct-exists returns non-empty all-transfer rows for Krátká→Horní nádraží, no two
  rows share `(depMin, arrMin)`, no transfer row breaches the detour cap — checked across every
  scenario). All existing scenarios unchanged and still passing.
- **Verified:** `journey.test.js`/`routing.test.js`/`timetable.test.js` all exit 0,
  `verify_network.js` 20/20 PASS (guard untouched). Additionally ran the real `index_raw.html` inline
  script plus the three `<script src>` modules together through a Node `vm` context with a minimal
  `document`/`fetch` shim (ad hoc, not committed) — confirms the new render path executes without
  throwing, produces the expected group/card/toggle markup in both directions, and that Nastavení/
  Hledat still render correctly. **Not a substitute for the manager's visual pass on Pages** — no
  layout/CSS assessment was possible from here. Detail and open flags (toggle placement guess, kept
  the walk-note in the board's transfer sub-line) in `handoff.md` → RESULT.

## 2026-08-05 — v0.1.0 (J4-sort-2: Pareto ordering + through-running services)

- **`scripts/journey.js`:** `minTransfer` default `3 → 0` (Joe's decision 2026-08-04 — tight
  terminus-to-origin transfers like line 13→11 @Horní nádraží no longer get thrown away). New
  `throughService` flag on transfer itineraries (last stop of leg1's pattern === first stop of
  leg2's pattern) — label only, never a filter, since GTFS `block_id` is empty for all trips and
  can't prove same-vehicle. New `paretoFilter()`: drops any itinerary dominated by another that
  departs no earlier and arrives no later; single sweep, not O(n²). `SORTERS.smart` rewritten —
  time decides first (`depMin`, then `arrMin`), direct-vs-transfer is now only the tie-break
  instead of the primary rule. `planJourney` pipeline order: merge → caps → window ladder →
  **Pareto** (new) → sort → limit; Pareto runs after the window so an out-of-window itinerary can
  never delete a visible one.
- **`index_raw.html` / `index.html`:** transfer card label now distinguishes `throughService`
  ("bus navazuje okamžitě"), a tight `waitMin <= 2` wait ("velmi těsné"), and the normal case.
- **`scripts/journey.test.js`:** added Joe's live-test scenario (Okružní→Tržnice, Tue 11:21) —
  asserts the 13→11 through-transfer is now first, with `throughService === true` and `waitMin ===
  0`. Added a Pareto-invariant check (no result dominated by another) run across every J4-sort
  scenario. Rewrote the duplicate-merge assertion — with `minTransfer: 0` the old
  14:26→15:09/`viaStops.length===3` result is now itself dominated and gone (expected, not a
  regression); the check now asserts merging still happens on whatever the pipeline returns.
- **Verified:** `journey.test.js` all scenarios OK; `routing.test.js`/`timetable.test.js` unchanged;
  `verify_network.js` 20/20 PASS. Manual check against the manager's pre-verified simulation table
  for Okružní→Tržnice 11:21 matches exactly, all six results in the same order. Detail in
  `handoff.md` → RESULT.

## 2026-08-04 — v0.1.0 (J4-sort: pravidla malého města ve výsledcích hledání)

- **`scripts/journey.js` — nové domain limity a přepracované pořadí operací v `planJourney`**
  (spec `handoff.md`, rozhodnutí Joe 4. 8.): nové `opts.windowMin` (90), `opts.maxTotal` (75),
  `opts.maxWait` (40); nový výchozí `SORTERS.smart` (přímé spoje napřed, pak chronologicky podle
  odjezdu/příjezdu/počtu přestupů) nahrazuje `departure` jako default. Staré klíče řazení beze změny.
- **Sloučení identických jízd** — `itineraryKey` přepsán na `depMin|arrMin|linky` (bez per-leg časů,
  jinak by se tři jízdy lišící se jen přestupní zastávkou nesloučily); nová `mergeDuplicates()`
  sbírá přestupní zastávky duplicit do `it.viaStops`, `transferStop` zůstává pro zpětnou kompatibilitu.
- **Tvrdé stropy** (`applyCaps`) a **odjezdové okno se žebříkem rozšíření** 90 → 240 → bez omezení
  (`applyWindowLadder`) — řeší noc (přímý spoj 91 min daleko, mimo základní okno) i hluchá období
  (Globus→Nádraží Dalovice, první spoj až za 104 min). **Limit `slice(0, limit)` přesunut na úplný
  konec** pořadí operací — byla to přímá příčina původní chyby (limitovalo se, než se stihlo filtrovat
  podle času).
- **`index_raw.html`/`index.html`** — `doSearch` už neposílá `sort:'departure'` (bere nový default);
  nová hláška „Nejbližší spoj až v HH:MM." nad kartami, když první výsledek odjíždí až za oknem
  (recyklováno `.search-empty`, žádné nové CSS); karta přestupu vypisuje všechny `viaStops` místo
  jedné zastávky.
- **`scripts/journey.test.js`** — nový blok scénářů „J4-sort" (den ráno/odpoledne, noc s žebříkem
  oken, sloučení duplicit, hluché období) + globální invarianty (`totalMin<=75`, `waitMin<=40`).
  Všechny sedí přesně na čísla, která si manager předem nasimuloval nad daty bez zásahu do kódu.
- **Ověřeno:** `journey.test.js` 0 FAIL, `routing.test.js`/`timetable.test.js` beze změny PASS,
  `verify_network.js` 20/20 PASS (guard nedotčen; 20/20 je současný baseline od J8-hotfixu, ne
  regrese — `handoff.md` čekal zastaralé „26/26"). Ruční kontrola Tržnice→Okružní 8:00: 1. karta
  přímo linka 13 08:06→08:18, žádná z 8 karet nemá `totalMin > 75`. Detail v `handoff.md` → VÝSLEDEK.
- **Neověřeno vizuálně na Pages** (executor prohlížeč nemá) — dělá manager/Joe.

## 2026-08-03 (2) — v0.1.0 (J4-fix: noční přestup přes půlnoc — zápor v `journey.js`)

- **Nález (manager, vizuální test J4 na Pages):** noční hledání (pozdní odjezd leg1, přestup na
  leg2 až ráno druhý den) vracelo **záporné `totalMin`** a řadilo se úplně nahoru — `transferItineraries`
  počítala časy nohou nezávisle přes `nightAdjust` s pevným prahem místo jednotné osy.
- **`scripts/journey.js` — `transferItineraries` přepsána na monotónní osu** (`dep1 ≤ arr1 ≤ dep2 ≤ arr2`
  vždy): `dep1`/`dep2` = nejbližší odjezd na sdílené ose (cyklus `+= 1440`, dokud není `>=` prahu),
  `arr1`/`arr2` dopočteny z rozdílu offsetů (ne samostatný `nightAdjust`). Aktivní služby 2. nohy se
  teď posuzují **per-trip** pro kalendářní den `addDays(date, ⌊dep2/1440⌋)` — nahrazuje starý
  jednorázový `dateStr2`/`dayOffset2` patchwork, který nezvládal různé posuny dne pro různé spoje.
  `planJourney` má navíc pojistku, co zahodí `arrMin<=depMin`/`waitMin<0` (nikdy se v testech
  neuplatnila, ale je levná).
- **`scripts/journey.test.js`** — nový scénář „noční hledání" (23:22, přestup až ráno), assert že
  každý vrácený itinerář má `arrMin>depMin`, `totalMin>0`, `waitMin>=0`.
- **Ověřeno:** repro z `handoff.md` po fixu vrací `totalMin 15` (přímo linka 51) místo `-975`;
  `journey.test.js` (nový noční test PASS) i `verify_network.js` (20/20 PASS, smoke test
  Krátká→Tržnice beze změny) v pořádku. HTML se neměnilo.

## 2026-08-03 — v0.1.0 (J4 Předávka 1: UI „Hledat spojení" — 4. tab v appce)

- **UMD obal jádra (J4-1):** `scripts/routing.js`/`timetable.js`/`journey.js` teď fungují i jako
  `<script src>` v prohlížeči (`window.MHDRouting`/`MHDTimetable`/`MHDJourney`), beze změny logiky.
  **Nález + oprava:** UMD kód dle spec (`const routing = require(...) || window.MHDRouting`) v
  prohlížeči kolidoval — 3 `<script src>` tagy sdílejí top-level scope, `const resolveStopId`
  narážel na `function resolveStopId` z `routing.js` → `SyntaxError`, modul by se v prohlížeči
  vůbec nenačetl. Opraveno obalením obsahu všech 3 souborů do IIFE (izoluje scope, ven jen
  `window.MHD*`). Ověřeno DOM shimem (`vm.runInThisContext`, věrně napodobuje sdílený scope
  `<script>` tagů) — před opravou SyntaxError, po ní funkční end-to-end.
- **Síť za běhu (J4-2):** appka na startu fetchne `data/network.json` (`let NET`), neblokuje
  ostatní taby (Odjezdy/Jízdní řády jedou dál na inline `DATA`).
- **4. tab „Hledat" (J4-3–J4-5):** pořadí Odjezdy/Jízdní řády/Hledat/Nastavení. Formulář
  Odkud/Kam s datalist našeptávačem (názvy zastávek z `NET.stops`), swap tlačítko, sdílený
  Teď/Jindy toggle (`useCustomTime`), „Moje poloha" jako disabled placeholder (GPS = Předávka 2).
  `doSearch()` volá `planJourney(NET, from, to, {date, nowMin, sort:'departure', limit:8})`,
  karty výsledků: čas odjezd→příjezd (mono), celková doba, liniové odznaky, info o přestupu
  (zastávka, čekání, „stejné místo" pro co-located), „+1 d" pro přesah půlnoci.
- **Diffnuto, že staré taby (Odjezdy/Jízdní řády/Nastavení) zůstaly beze změny** — jediná úprava
  mimo nový kód je rozšíření pole tabů v `showTab` o `'search'`.
- **Neověřeno vizuálně v reálném prohlížeči** (chromium-cli/Playwright v tomto prostředí chybí) —
  logika ověřena DOM shimem nad reálnými daty (Krátká→Tržnice přímo, Krátká→Růžový vrch s
  přestupem, neexistující zastávka, swap). Joe otestuje vizuálně na mobilu dle `handoff.md`.

## 2026-07-23 (6) — v0.1.0 (J8b-4: ověřeno na reálném GH Actions runneru — J8 kompletní)

- Joe spustil `workflow_dispatch` ručně (Actions tab, `main`, `FORCE=1`). **Výsledek: Success, 42 s**
  (krok `update` 38 s). Guard prošel, commit `b43ad7f` proběhl — obsahuje jen bump `updatedAt` v
  `data/data_source_state.json` (`network.json` beze změny, protože zdroj se od dřívějšího lokálního
  `--force` běhu ze stejného dne nezměnil — build je deterministický). Přesně očekávané chování:
  `workflow_dispatch` vždy stáhne+rebuilduje (FORCE obchází Last-Modified pre-check) → timestamp se
  liší → guard OK → commit. **Ostrý denní cron (bez FORCE) takhle zbytečně nekomituje** — při
  nezměněném zdroji skončí už v levném pre-checku, žádné stažení ani commit.
- `data_raw/` se v repu neobjevilo (zůstává gitignored) — potvrzeno v obsahu commitu.
- **Drobný neblokující nález:** GH Actions log hlásí Node 20 deprecation warning (`setup-node@v4` s
  `node-version: '20'`, runner vynuceně použil Node 24). Funkčně bez dopadu, zapsáno jako nápad do
  `TASK.md` (bump na `'22'`/`'24'` příště).
- **J8 (celý epic: J8a + J8-fix + J8b) je tímto HOTOVÝ end-to-end** — automatická denní obnova dat
  běží bez lidského zásahu, guard chrání `main` před špatnými daty, keepalive chrání workflow před
  tichým 60denním vypnutím GitHubem.

## 2026-07-23 (5) — v0.1.0 (J8b: GitHub Actions — auto-obnova dat bez lidí, kroky 1–3)

- **`scripts/update_data.js` (J8b-1):** levný pre-check přes HTTP HEAD na zdrojovou URL — porovná
  `Last-Modified` s `data/data_source_state.json`, při shodě skončí hned (exit 0, nestahuje 123 MB
  zbytečně). Přepínač `--force`/env `FORCE=1` pre-check obchází (pro `workflow_dispatch` a testy).
  Fallback na plné stažení, když HEAD selže nebo hlavička chybí. Otestováno 3× lokálně: beze změny
  (0,2 s), `--force` (plný běh, guard 26/26 PASS, 51,4 s), znovu bez force (opět přeskočeno).
- **`.github/workflows/update-data.yml` (J8b-2):** denní cron `0 3 * * *` UTC + `workflow_dispatch`
  (ruční tlačítko, posílá `FORCE=1`). Commit `data/network.json` + `data_source_state.json` jen když
  se liší; guard uvnitř `update_data.js` — při FAIL skript skončí nenulově, job zčervená (e-mail),
  žádný commit se nestane (auto-commit do `main` je bezpečný přesně proto).
- **Keepalive (J8b-3):** další krok ve stejném workflow, spustí se jen když datový krok nic
  necommitnul; spočítá stáří posledního commitu a při `>=50` dnech bumpne `lastChecked` v
  `data_source_state.json` (proti tichému 60dennímu vypnutí scheduled workflow GitHubem). Idempotentní,
  běžný den beze změny = žádný šum v historii.
- **Otevřeno:** J8b-4 (ověření na reálném runneru přes `workflow_dispatch`) čeká na Joeovu ruční akci
  v Actions tabu — executor nemá k dispozici `gh` CLI ani token pro spuštění. Detail a instrukce v
  `handoff.md` → VÝSLEDEK.

---

## 2026-07-23 (4) — v0.1.0 (J8-fix: refresh-stabilita — klíčování na název/linku, ne volatilní id)

- **`scripts/build_network.js`** — `COORD_OVERRIDES` překlíčován ze 7× `JDFS-…` (volatilní GTFS
  stop_id) na normalizovaný název zastávky; aplikuje se JEN když zdroj GPS chybí/je `0`, jinak
  nikdy nepřepíše validní data. Oprava i latentní chyby (string `"0"` bylo dřív vyhodnoceno jako
  pravdivé). Nepoužitý override klíč hlásí `console.warn` (self-check proti přejmenování/zániku
  zastávky).
- **`scripts/verify_network.js`** — natvrdo zadané `P50`/`P5` nahrazeny dohledáním přes nové
  helpery `findPattern(net, line, fromName, toName)` a `findLoopPattern(net, line)` (linka +
  názvy zastávek). Žádné `S#`/`P#`/`JDFS-` literály. `routing.test.js`/`journey.test.js`/
  `timetable.test.js` už na id nespoléhaly, beze změny.
- **`docs/DATA_SOURCES.md`** — nová trvalá sekce „Stabilní vs. volatilní identifikátory" +
  starší nález o nestabilitě id označen jako vyřešený.
- **Důkaz refresh-stability (klíčové ověření):** `update_data.js` spuštěn na živé čerstvé stažení
  (ne cache) — celý pipeline (stažení → filtr → build → guard) proběhl za 57,9 s, **guard
  `verify_network.js` 26/26 PASS**. Patterny se v běhu skutečně přečíslovaly přesně jako v
  původním nálezu (`P50` linka 3→9, `P5`→jiná linka), ale dynamické dohledání (`findPattern`/
  `findLoopPattern`) je i tak správně našlo (nově `P206`/`P120`) — přímý důkaz, že fix řeší
  přesně popsaný problém. Commitnut i přestavěný `data/network.json` (23 linek, 157 zastávek
  vše s validní GPS, 290 patternů, 10 151 spojů) + nový `data/data_source_state.json`.
- **Výsledek:** J8b (GitHub Actions workflow pro automatickou obnovu) je teď odblokován —
  guard bude reálně procházet i bez lidského zásahu. Detail v `handoff.md` → VÝSLEDEK.

## 2026-07-23 (3) — v0.1.0 (J8a: update_data.js — ruční obnova dat + regression guard)

- **`scripts/update_data.js`** — stáhne aktuální `JDF_merged_GTFS.zip`, vyfiltruje MHD KV (agency
  48364282 + `route_short_name` `425xxx`), **streamuje** `stop_times.txt` (~1,38 GB, readline řádek
  po řádku, nikdy celé v paměti) → `data_raw/kv_gtfs/`, zavolá `build_network.js`, prožene výsledek
  regresním guardem (validní JSON, prahy linky≥20/zast≥140/spoje≥9000, pokles ≤20 % oproti předchozí
  verzi, celý `verify_network.js` musí PASS) → při FAIL rollback `data/network.json` + nenulový exit,
  při OK zapíše `data/data_source_state.json`. Extraktor ZIPu: `unzip` s fallbackem na `tar` (Windows
  bsdtar) — funguje bez node_modules navíc.
- **Otestováno end-to-end na reálném čerstvém stažení** (22.7. data, ~55 s běh): 16 749 428 řádků
  `stop_times.txt` celé ČR → 144 766 po filtru, build 23 linek/157 zastávek/10 151 spojů. Guard
  ověřen oběma cestami — reálný FAIL z `verify_network.js` i uměle vynucený FAIL z prahu — v obou
  případech správný rollback (`data/network.json` beze změny, čisté `git status`).
- **Nález (zapsáno do `TASK.md`/`docs/DATA_SOURCES.md`, blokuje J8b):** GTFS `stop_id` (`JDFS-xxxxx`)
  ani interní `network.json` id (`S#`/`P#`) **nejsou stabilní mezi obnovami dat** — čerstvé stažení
  přečíslovalo zastávky i patterny. Proto `COORD_OVERRIDES` (klíč = `JDFS-` id, JH 23.7.) po obnově
  přestane sedět a natvrdo zadané `P50`/`P5` ve `verify_network.js` už neodpovídají původním linkám.
  Guard fungoval přesně jak má (odmítl commit), ale J8b (auto-commit bez lidí) v tomto stavu neprojde
  — návrh oprav u manažera před stavbou J8b.
- **Docs fix:** `docs/DATA_SOURCES.md` — uvedena na pravou míru tvrzení o GPS (zdroj 7 zastávek nemá,
  řeší `COORD_OVERRIDES` v buildu, ne trvale).

## 2026-07-23 (2) — v0.1.0 (JH Předávka 1: zpevnění jádra — GPS, routing, řazení)

- **H0 (data-integrita):** 7 zastávek mělo v GTFS zdroji `(0,0)` misto GPS (`build_network.js`
  bralo string `"0"` jako pravdivé) — ruční override klíčovaný `JDFS-` stop_id (Kpt.Jaroše,
  Mattoniho nábřeží, Nádraží Dalovice, Na Pasece, Globus, Tesco, Lázně I), rebuild `network.json`.
  `verify_network.js` nově hlásí `lat===0||lon===0` jako FAIL.
- **H1a (routing.js):** zrušen topologický Pareto filtr (`filterDominated` na transfers×totalHops) —
  zahazoval přestupové varianty dřív, než se vůbec podívalo na čas. `search()` teď vrací všechny
  rozumné (dedup) varianty, o pořadí rozhoduje až `journey.js` podle skutečného času.
- **H1b:** `search()` umí řetěz o 2 přestupech (`opts.maxTransfers: 2`, opt-in, default zůstává 1).
  Přidán index zastávka→patterny pro výkon (O(1) místo O(patternů) při opakovaném dotazu).
- **H1c:** okružní patterny (2× výskyt stejné zastávky, např. P5/linka 12) — nový `forwardSegments()`
  vrací dopředný úsek pro každý výskyt, ne jen první přes `indexOf`. Legy nesou explicitní
  `fromIdx`/`toIdx`, `journey.js` je používá přímo (oprava latentní chyby u smyček).
- **H1d:** propojení fakticky totožných zastávek s různým ID (`coLocatedGroups`, haversine ≤30 m
  + shoda názvu) — nalezeny 4 skupiny (Lázně I S116↔S155, Andělská Hora horní/dolní obec,
  Shopland↔Tesco). Přestup mezi nimi teď funguje (dřív se nenašel — jiné ID = jiný uzel grafu).
- **H2 (journey.js):** přepínatelné řazení `opts.sort` = departure (default) / arrival / duration /
  transfers, připravené pro budoucí UI filtry. Default `limit` zvednut z 5 na 8. Přestupní itineráře
  nově nesou `walkMin: 0` (všechny přestupy v této předávce jsou "same-place" — reálný pěší přestup
  30–200 m řeší až epic J9).
- **H4:** `verify_network.js` rozšířen o kontroly H0–H1d (26/26 PASS, bylo 20/20), `routing.test.js`
  a `journey.test.js` doplněny o ukázky 2 přestupů, smyčky, co-located přestupu a srovnání řazení.
- **Otevřeno pro příště:** časová vrstva pro `transfers: 2` v `journey.js` zatím chybí (topologie
  hotová, časové skládání řetězu přes 2 uzly ne — `journey.js` je explicitně přeskakuje).
  `maxTransfers: 2` je pomalé na hub↔hub dotazy (~700 ms) — vhodné jen jako opt-in, ne default v UI.

## 2026-07-23 — v0.1.0 (J3 KROK B: journey.js — časové plánování spojení A→B)

- **`scripts/journey.js`** — `planJourney(net, A, B, opts)`: kombinuje topologii
  (`routing.js` `search()`) s časy (`net.trips`/`net.services`, stejné pravidlo
  `trip[2] || pattern.off` jako v KROKU C) do konkrétních itinerářů (přímo / 1
  přestup), řazeno podle odjezdu. Řeší předěl typu dne přes půlnoc u přestupu
  (2. noha k `date+1`, když dojezd na uzel padne po půlnoci) a noční přesah linky
  51 (`nightAdjust`, stejné pravidlo jako `timetable.js`). `minTransfer` (default 3)
  jako parametr. Beze změny v `routing.js`/`timetable.js` (jen import).
- **`scripts/journey.test.js`** — čitelný výpis 3 scénářů (přímo Krátká→Tržnice,
  přestup Krátká→Růžový vrch, přes půlnoc Okružní→Garáže MHD linkou 51).
  **`verify_network.js`** rozšířen o 2 kontroly (návaznost přestupu, konzistence
  `totalMin`) — souhrn 20/20 PASS.
- **Ověřeno proti reálnému JŘ DPKV (raw HTML, ne AI shrnutí):** linka 15 Krátká
  hodina 13 = `18S 42` → odjezd 13:18 sedí na minutu; linka 19 Elite (směr Garáže
  MHD) hodina 13 = `18 48K` → odjezd 13:48 sedí na minutu. Přestup 21 min ≥
  minTransfer. Přesný příjezd do Růžového vrchu nešlo jednoznačně dohledat (linka
  19 je smyčka, stejná zastávka 2× v datech DPKV) — bráno jako odvozené z ověřené
  GTFS logiky.
- **Známé omezení (zapsáno, neřešeno):** přechod letní/zimní čas (2×/rok) — `planJourney`
  ho neošetřuje, viz `handoff.md` → VÝSLEDEK.

## 2026-07-22 — v0.1.0 (J3 KROK C: časová vrstva timetable.js)

- **`scripts/timetable.js`** — `isServiceActive`/`activeServicesOn`/`patternDeparturesOn`/`nextDepartures`. Zatím **neintegrováno** do `routing.js` search() (to je KROK B).
- **Nález:** ~45 % spojů má vlastní `off` (odchylné mezičasy špička/sedlo) jako 3. prvek v `trips[patternId]` — `nextDepartures` to musí použít místo šablony patternu, jinak by čas sedl jen pro ~55 % spojů. Ošetřeno.
- **`scripts/timetable.test.js`** — čitelný výpis odjezdů (Krátká/Tržnice/Horní nádraží, všední/sobota, + linka 51 kolem půlnoci). **`verify_network.js`** rozšířen o 4 časové kontroly (neprázdné pole, rostoucí časy, všední > sobota, žádný záporný čas) — souhrn 18/18 PASS.
- **Namátkově ověřeno proti reálnému JŘ DPKV (stažen raw HTML, ne jen shrnutí):** linka 3 Krátká 08:27 → Stará Kysibelská (přesná shoda); linka 51 Okružní 22:46/23:26/01:16/03:06 → Garáže MHD (přesná shoda ve všech 4 časech, včetně přechodu přes půlnoc).

## 2026-07-21 (4) — v0.1.0 (J2: routing modul A→B + verify_network.js)

- **`scripts/routing.js`** — topologický routing (bez času): `search()` najde přímé spoje + 1 přestup přes libovolnou sdílenou zastávku (varianta 1B), dedup, Pareto filtr dominovaných variant, řazení (přestupy → hub → délka). Bez závislostí, funguje v Node i prohlížeči.
- **Nález a oprava:** okružní patterny (linka 12, P5) obsahují stejné ID zastávky 2×; `indexOf` počítal `hops` ze špatného výskytu (záporná hodnota). Opraveno výpočtem z `stopsAfter()` slice.
- **`scripts/routing.test.js`** — Node test nad testovací sadou (huby + hlavní zastávky). **`scripts/verify_network.js`** — 14 sanity kontrol dat, vše PASS.
- Namátkově ověřeno proti reálnému JŘ DPKV (linka 3, linka 13) — pořadí zastávek i počty hopů sedí přesně.

## 2026-07-21 (3) — v0.1.0 (git: repo napojeno na GitHub)

- git: repo napojeno na GitHub, první commit nové základny (adoptována F1 historie přes `reset --soft origin/main`, push na `BigJoeVibe/MHD-KV` main).

## 2026-07-21 — v0.1.0 (návrh J8: automatická obnova dat)

- Rešerše zdrojů (dadof.ggu.cz, JrUtil): potvrzen JrUtil GTFS (má GPS, denně) jako hlavní; CIS MHD JDF (`portal.cisjr.cz/pub/draha/mestske/`) jako záložní/primární bez GPS.
- Navržena architektura obnovy: **GitHub Actions** (runner, bez lokálu) + denní cron + `Last-Modified` check → build jen při změně → commit `network.json` → Pages. Ověřen zdroj (122 MiB, denní Modified) i objem (`stop_times` 1,38 GB → streamovat).
- Zdokumentováno riziko **60denního auto-vypnutí** scheduled workflow (→ keepalive) a předpoklad, že appka musí `network.json` fetchovat za běhu. Detail `docs/DATA_SOURCES.md` + `DECISIONS.md`, podúkoly v `TASK.md`.

## 2026-07-19 (2) — v0.1.0 (J1: síťový model network.json)

- **`data/network.json`** vygenerován z `kv_gtfs/` skriptem **`scripts/build_network.js`** (Node): 23 linek, 157 zast. (všechny s GPS), 290 patternů, 10 151 spojů. ~62 KB gzip.
- Model: `stops` + `patterns` (linka×směr×varianta + `headsign`) + `trips` (start+service, odchylné mezičasy 45 % plně) + `services` (kalendář+výjimky). Ověřena logika typů dne (všední×sobota) proti realitě.
- **Nálezy:** legenda F1 (zkrácené/jiné konečné) = řešeno patterny+headsign; **výluky/svátky/prázdniny = přes aktivní služby** (ověřeno výlukou Bohatice do 11.9.2026); odjezdy musí být **směrové**.
- **GAP zdokumentován:** „na znamení" GTFS nese nespolehlivě (v KV jen linka 8) → nespoléhat. Korekce: 0 zastávek bez GPS.
- `.gitignore` += `data_raw/` (syrová data mimo repo). Docs: `DATA_SOURCES.md`, `DECISIONS.md`, `TASK.md`.

## 2026-07-19 — v0.1.0 (datová základna pro vyhledávání A→B)

- Rešerše zdrojů: OSM (Overpass) má jen část linek KV → nestačí; DPKV DIC portál = interní API (ToS) → jen ruční kontrola.
- Nalezen autoritativní zdroj: **CIS JŘ → GTFS přes JrUtil** (`data.jr.ggu.cz`), denně. Ruší dřívější „GTFS neexistuje".
- Stažen `JDF_merged_GTFS.zip`, vyfiltrována **MHD KV** (agency DPKV 48364282, `route_short_name` 425xxx; linka = číslo−425000) → `data_raw/kv_gtfs/` (23 linek, 157 zast./150 s GPS, časy). Ověřeno.
- Ověřen prototyp logiky A→B (přímé + 1 přestup) na reálné síti; vyjasněny zastávky Okružní/Krátká (hlavní, linky 15/51).
- Nové/aktualizované docs: `DATA_SOURCES.md`, `DECISIONS.md`, `TASK.md`, `ROADMAP.md`, `handoff.md`. Rizika: licence, neucelená data, varianty linek.

## 2026-07-17 — v0.1.0 (dokumentace: přechod na metodiku kod-jadro)

- Dokumentace sladěna se šablonami `_sablony-kod/` a skillem kod-jadro.
- `CLAUDE.md` přepsán do struktury šablony (hlavička, dělba rolí, git režim);
  zachovány všechny non-obvious konvence a reálný stav F1.
- Nově založeny `TASK.md` (backlog F2–F6+), `README.md`, `.gitignore`, `handoff.md`.
- Před zásahem záloha celého projektu do `MHD_test/` (mimo repo).
- Rozhodnuto schéma verzí (0.x = testovací) a scope linky 9 (viz TASK.md).

## 2026-05-13 — v0.1.0 (F1 komplet)

- Přepis appky: nový zdroják `index_raw.html` + deploy jako `index.html`.
- 5 linek: 3 (Krátká), 9 (Krátká, výluka), 13 (Okružní), 15 (Okružní), 51 (Okružní, noční).
- 5 typů dne: workday, workday_holiday, weekend, xmas_night, nye_night + fallback logika.
- Systém výluk: `warnings: [{text, validUntil}]`, automatické skrytí po datu expirace.
- Legenda zkratek per karta — jen písmena přítomná v aktuálních odjezdech.
- Design: Nunito + JetBrains Mono, indigo paleta, animovaný dot, violet mód při „Jindy".
- Hlavička „úterý, 12. května · 20:00"; přidán `favicon.svg` (ikona autobusu).

## 2026-05-11 — v0.0.1 (inicializace handoff packu)

- Založen `CLAUDE.md` (projektový kontext) a `changelog.md`.
- Vytvořen adresář `docs/`: `ROADMAP.md`, `DATA_FORMAT.md`, `DECISIONS.md`,
  `F1_SPEC.md`, `DATA_INTAKE.md`.
- Identifikovány bugy v `index_raw.html` (linka 51 `holiday` = kopie `workday`;
  linka 3 `weekend` špatná data) a fakt, že `index.html` byl uložená viewer
  stránka, ne zdroják (skutečný zdroják = `index_raw.html`).
