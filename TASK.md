# TASK.md — backlog MHD KV „Jedeme MHD"

Jen otevřená práce. Stav projektu: `STATUS.md`. Hotové a historické sekce (J1–J8, UI-1/2, FIX-DIRECT, Fáze 0):
`docs/archive/TASK_2026-12-10.md`. Přeplánování zapisuj s datem.

## TEĎ

- Fáze 1 (v0.4.0) hotová a označená 10. 12. 2026.
- **Po Novém roce (zapsáno 22. 12. 2026):**
  - Linka 10 (nová od 1. 1. 2027): doplnit barvu (`LINE_COLORS`) a odkaz (`DPKV_LINE_URLS`); zkontrolovat ostatní odkazy na dpkv.cz.
  - Zastávka „Krajský úřad rozcestí": doplnit polohu do `COORD_OVERRIDES` (22. 12. nedohledána, ani na DPKV).
  - Rozhodnout, jak zacházet s koncem platnosti dat 31. 12. 2033.
- Drobnosti z RESULT Fáze 1: předchozí den po půlnoci i pro 2. nohu přestupu · odstranit nepoužitý override `tesco` · Tabule zastávka do Exportu/Importu · v `docs/DATA_SOURCES.md` popsat `accept_drop` a smazat zmínky o `DATA.routes`.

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
  Od 22. 12. 2026 zdroj uvádí konec až 31. 12. 2033, takže se tahle pojistka prakticky neuplatní.
- Náhlé výluky „ode dneška" v datech nejsou (jen plánované v CIS).
- Letní/zimní čas: časy jsou nominální minuty, posun hodin kolem 2–3 h neověřen.
- Odkazy na dpkv.cz se mohou změnit s novým JŘ.
