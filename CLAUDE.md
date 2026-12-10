# CLAUDE.md — MHD KV „Jedeme MHD" (kódovací projekt)

Řídí se globálním CLAUDE.md a skillem **kod-jadro**; tady je jen specifikum projektu.
**Aktuální stav je v `STATUS.md`** (jediný zdroj pravdy o stavu), backlog v `TASK.md`, historie v `changelog.md`.
Starší verze tohoto souboru (předávky J1–J8, F1): `docs/archive/CLAUDE_2026-12-10.md`.

## Hlavička

- **Cíl:** osobní webová appka s odjezdy a spojeními MHD Karlovy Vary — rychlé „kdy mi to jede".
- **Typ:** statická web app na GitHub Pages (`bigjoevibe.github.io/MHD-KV`), repo `BigJoeVibe/MHD-KV`, branch `main`.
- **Stack:** plain HTML + CSS + JS, bez frameworku, bez build stepu, bez backendu. Jediná stránka `index.html`
  (od Fáze 1; dřív kopie `index_raw.html`), moduly `scripts/routing.js`, `timetable.js`, `journey.js` přes `<script src>`.
- **Data:** `data/network.json` (schema 2, popis `docs/DATA_FORMAT.md`) — denně generuje GitHub Actions
  (`update-data.yml` → `scripts/update_data.js` → `scripts/build_network.js`). Zdroj: CIS JŘ přes JrUtil GTFS.
- **Verze:** SemVer, 0.x = vývojová; 1.0.0 až appka pokryje širší cíl (17. 7. 2026).

## Dělba rolí a orchestrace

- **Joe:** idea, cíle, testování (UI/UX arbitr), schvalování. V kódu amatér. **Nechce dělat nic, co není nezbytné**
  (10. 12. 2026) — ruční kroky na GitHubu dělá executor (`gh`) nebo je převezme plánovaný běh.
- **Manager (Cowork / cloud session):** plán, `handoff.md`, review, dokumentace (`CLAUDE.md`, `STATUS.md`, `TASK.md`,
  `docs/*`), komunikace s Joem. **Nikdy nespouští git nad touto složkou** (mount nechává `.git/index.lock`).
- **Executor (Claude Code na Joeově PC):** čte `handoff.md` + tento soubor, implementuje, testuje, **dělá git**
  (commit, push, merge, tag), vyplní `RESULT` v `handoff.md` + zápis do `changelog.md`.
- **Protokol:** manager napíše `handoff.md` → Joe řekne executorovi „Přečti `handoff.md` a `CLAUDE.md` a proveď" →
  executor pracuje → manager reviduje. Na souborech pracuje jen jeden agent naráz.
- **Jazyk:** `handoff.md`, kód, komentáře, commity, zápisy executora = **anglicky**. `CLAUDE.md`, `STATUS.md`,
  `TASK.md`, `docs/*.md`, komunikace s Joem = **česky**. Texty v UI a názvy zastávek se **nikdy nepřekládají**.
- **Složka projektu:** `C:\Users\josef\Documents\Claude\Projects\MHDKV` (bez mezery). Prázdné „MHD KV" / „MH KV"
  jsou omyl připojení v appce Claude, nepoužívat.

## Jak spustit / test

- **Lokálně:** `python -m http.server 8000` ve složce → `http://localhost:8000` (přes `file://` neprojde `fetch` dat).
- **Testy:** `node scripts/run_tests.js` (od Fáze 1; nad zamrzlým vzorkem `scripts/fixtures/`), `node scripts/verify_network.js`
  (nad živými daty, je součástí guardu). CI `test.yml` je pouští při každém push.
- **Obnova dat lokálně:** `node scripts/update_data.js --force` (pak `git checkout -- data/` — data ručně necommitovat).
- **Ruční běh obnovy na GitHubu:** `gh workflow run update-data.yml --ref main` (nebo Actions → update-data → Run workflow).
- **Nasazení:** push do `main` → Pages za ~1 min.

## Git

- Conventional commits (`feat|fix|perf|test|docs|chore|ci: …`), tag = vydání (`v0.3.0` …).
- **Robot denně commituje `data/*` do `main`** → před prací vždy `git pull --rebase`; `data/*` nikdy ručně necommitovat.
- Větší změny na větvi, merge do `main` po testech. Žádný force push, žádné přepisování historie.
- Commit e-mail: GitHub noreply adresa (od Fáze 1, kvůli soukromí — repo je veřejné).
- Push z cloudové session nejde (aplikace Claude na GitHubu není nainstalovaná) — git dělá executor.

## Konvence (non-obvious)

- **Mobile-first** (~380 px), **jen tmavý theme**, bez hover-only funkcí.
- **Interní id `S#` / `P#` / `C#` se mění při každém buildu.** Nikdy je nedrž natvrdo v kódu ani testech, zastávky
  dohledávej podle názvu. Zdrojová `JDFS-` id jsou taky nestálá.
- **Odjezdy a routing jsou směrové** (z A ke konečné / k B); výsledek nese `headsign`.
- **Okno dat:** dnes − 7 dní až konec dat zdroje (`meta.windowStart` / `meta.validUntil`). Za koncem dat appka ukáže
  hlášku a „orientační" časy z posledního stejného dne v týdnu. Starší než týden zpět nejde vybrat.
- **Noční spoje:** po 18:00 se ranní spoje (< 07:00) posouvají o +1440 a **ověřují se proti kalendáři dalšího dne**.
- **Guard obnovy dat** testuje invarianty (integrita, like-for-like na stejné dny vs. předchozí build, velikost),
  ne snímek. Pád = stará data zůstanou + GitHub Issue „Obnova dat selhala". 7 dní před koncem JŘ Issue „Jízdní řád končí".
- **Uživatelská data jen v `localStorage`** (`mhdkv.settings.v1`, `mhdkv.routes.v1`, od Fáze 1 `mhdkv.board.v1`),
  vždy přes `storageGet`/`storageSet`. Změna tvaru = nová verze klíče + převod starých dat (trasy se nesmí ztratit).
  Zastávky se ukládají **názvem**.
- **Texty z dat do `innerHTML` vždy přes `escapeHtml`** (od Fáze 1).
- **„Na znamení"** GTFS nese jen u linky 8 — nespoléhat.
- **Odkazy na dpkv.cz** (`DPKV_LINE_URLS`) — po změně JŘ zkontrolovat (postup v `docs/DATA_FORMAT.md`).
- **Čas:** appka počítá v pásmu Europe/Prague (od Fáze 1), nezávisle na nastavení zařízení.

## Struktura

```
index.html            appka (jediný zdroj UI)
scripts/              routing.js, timetable.js, journey.js (jádro, i pro Node)
                      update_data.js, build_network.js, pipeline_dates.js, verify_network.js (data)
                      *.test.js, run_tests.js, fixtures/ (testy)
data/                 network.json, data_source_state.json (generuje robot)
.github/workflows/    update-data.yml (denní obnova), test.yml (CI)
docs/                 DATA_FORMAT, DATA_SOURCES, DECISIONS, DPKV_BARVY, ROADMAP, NAVRH_OPRAV_2026-12-10, archive/
STATUS.md TASK.md changelog.md handoff.md README.md
data_raw/ MHD_test/ _zalohy/   lokální, mimo git
```

## Reference (číst podle potřeby, NE automaticky)

`STATUS.md` · `TASK.md` · `changelog.md` · `docs/DATA_FORMAT.md` · `docs/DATA_SOURCES.md` · `docs/DECISIONS.md` ·
`docs/NAVRH_OPRAV_2026-12-10.md` (diagnóza a fáze 0–2) · `docs/archive/` (historie)
