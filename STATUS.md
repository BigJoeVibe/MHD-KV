# STATUS — MHD KV „Jedeme MHD"

Jediný zdroj pravdy o aktuálním stavu. Manager aktualizuje po každém uzavřeném kroku (max. ~60 řádků).
**Stav k 22. 12. 2026 (13:50).**

## Nasazeno

- **Verze:** v0.4.0 (Fáze 1 „Kvalita a úklid", sloučeno do `main` 10. 12. 2026 21:30, merge `ba65290`). Tagy `v0.3.0` i `v0.4.0` hotové (10. 12.).
- **Oprava 22. 12. 2026** (commit `5192ab5`, bez nového tagu): zastávka bez polohy ve zdroji už neshodí obnovu dat, jen se vypíše
  jako varování. Víc než 10 % zastávek bez polohy obnovu dál zastaví.
- **Data:** běh #155 (22. 12. 13:47, zelený): 23 linek, 149 zastávek, 3 415 spojů, 52 kalendářů, okno od 15. 12. 2026.
  Zdroj z 21. 12. 2026. Kontrola `verify_network.js` 19/19.
- **Výkon:** první vykreslení Moje trasy na PC 0,13 s (dřív 12–20 s). Telefon zatím neověřen.

## Zdraví datové pipeline

- Denní běh `update-data` (plánovaný start podle GitHubu obvykle odpoledne, ne v cron čase).
- Pád → GitHub Issue „Obnova dat selhala" (stará data zůstanou). Data končí do 7 dní → Issue „Jízdní řád v aplikaci končí …".
- **Jízdní řád 2027 dorazil 22. 12. 2026.** Od 1. 1. 2027 nově linka 10 a zastávka „Krajský úřad rozcestí" (linky 1, 10, 52).
- ⚠️ **Zdroj uvádí platnost až do 31. 12. 2033**, což nebude skutečný konec JŘ. Issue „Jízdní řád v aplikaci končí …" se proto
  prakticky neozve; změny JŘ se dál přebírají denně.

## Rozpracováno

- Nic. Fáze 1 (v0.4.0) hotová, obnova dat funguje.

## Čeká na Joea (nic nezbytného)

- Volitelně: test appky na mobilu. Pokud místo svých tras uvidí „Nádraží–Centrum", přidat je přes „✎ Upravit Moje trasy".
- Po Novém roce zkontrolovat odkazy na dpkv.cz a doplnit linku 10 (manager, viz `TASK.md`).

## Otevřená rozhodnutí

- Jak zacházet s koncem platnosti dat v roce 2033 (upozornění na konec JŘ prakticky nefunguje).
- Aplikace Claude na GitHubu (push z cloudu) — zatím ne (10. 10.); git dělá executor.
- Mapa / Leaflet (1. externí závislost) — až s GPS (Fáze 2).

## Další na řadě

Fáze 2 „Funkce": offline (PWA), GPS „nejbližší zastávka", přístupnost, 2 přestupy v čase. Viz `TASK.md`.
