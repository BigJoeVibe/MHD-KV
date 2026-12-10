# TASK.md — backlog MHD KV „Jedeme MHD"

Jen otevřená práce. Stav projektu: `STATUS.md`. Hotové a historické sekce (J1–J8, UI-1/2, FIX-DIRECT, Fáze 0):
`docs/archive/TASK_2026-12-10.md`. Přeplánování zapisuj s datem.

## ⭐ TEĎ — Fáze 1 „Kvalita a úklid" (v0.4.0), zadáno 10. 12. 2026 → `handoff.md`

Rozhodnutí Joe 10. 12.: 1A celý balík · 2A mazání souborů ano · 3A noreply e-mail · 4A Tabule si pamatuje zastávku.
Obsah: tag v0.3.0 · banner zastaralých dat · hláška u zmizelé zastávky · „Zkusit znovu" · čas Europe/Prague ·
okraje kolem půlnoci · escapování textů z dat · paměť Tabule · `accept_drop` · drobnosti parseru · testy nad fixture
+ CI · úklid (jeden `index.html`, mrtvý kód F1, `Linka3.pdf`, `proto_routing.py`) · atribuce · souřadnice z OSM ·
soukromí (dokumenty bez „domovských" zastávek, noreply e-mail).

## PŘÍŠTĚ — Fáze 2 „Funkce"

| # | Úkol | Předpoklad / pozn. |
|---|------|--------------------|
| F2-1 | **Offline (PWA)** — manifest + service worker; `network.json` network-first, appka cache-first | hotová Fáze 1 |
| F2-2 | **GPS „Moje poloha" → nejbližší zastávka** (Tabule, Hledat „Odkud") | rozhodnout: započítává se docházka do stropu 75 min? |
| F2-3 | **Časová vrstva pro 2 přestupy** (opt-in „další možnosti") | ~20 z 26 dvojic bez spojení by šlo přes 2 přestupy; pozor na výkon |
| F2-4 | **Poctivé prázdné stavy v Hledat** (bez trasy × dnes nic nejede × poslední spoj ujel) | — |
| F2-5 | **Přístupnost** — povolit zoom, `role=tablist`, `aria-live`, combobox ARIA, urgence nejen barvou | — |
| F2-6 | Mapa (Leaflet) + epic **J9** (pozice označníků, pěší přestupy) | rozhodnutí o 1. závislosti; data označníků chybí (DPKV) |

## NÁPADY / DROBNOSTI (neplánováno)

- Sytost barev linek na tmavém pozadí (blízké dvojice 9×17, 17×22, 11×21) — zápis do `docs/DPKV_BARVY.md`.
- Enter nad plným seznamem zastávek vybere první položku abecedy místo nejlepší shody.
- Duplicitní názvy lišící se velikostí písmen (`Andělská Hora,Dolní obec` × `,dolní obec`) — sjednotit v buildu.
- „Lázně I" = 2 záznamy ve zdroji — sjednotit v `build_network.js` místo léčení v appce.
- Asymetrie přímé × přestupy v `journey.js` (přímé se neposouvají na zítřek, přestupy ano).
- Večerní/víkendová tolerance odjezdového okna (90 min) — doladit podle testu.
- Stránkování výsledků Hledat.
- Ruční overlay „na znamení" (GTFS ho nese jen u linky 8).
- Linka, která dnes už dojezdila / jede sezónně — informovat v UI (např. 44, 23).
- Self-host fontů (Google Fonts posílá IP návštěvníka).
- Cache výpočtu karet na celý den (dnes přepočet každou minutu; po Fázi 0 už levné).

## RIZIKA / ZNÁMÁ OMEZENÍ

- Zdroj může zveřejnit JŘ na nový rok pozdě → hláška + orientační režim (Fáze 0), Issue 7 dní předem.
- Náhlé výluky „ode dneška" v datech nejsou (jen plánované v CIS).
- Letní/zimní čas: časy jsou nominální minuty, posun hodin kolem 2–3 h neověřen.
- Odkazy na dpkv.cz se mohou změnit s novým JŘ.
