# STATUS — MHD KV „Jedeme MHD"

Jediný zdroj pravdy o aktuálním stavu. Manager aktualizuje po každém uzavřeném kroku (max. ~60 řádků).
**Stav k 10. 12. 2026 (21:45).**

## Nasazeno

- **Verze:** v0.4.0 (Fáze 1 „Kvalita a úklid", sloučeno do `main` 10. 12. 2026 21:30, merge `ba65290`). Tag `v0.3.0` hotový; **tag `v0.4.0` čeká na první zelený datový běh po sloučení.**
- **Data:** první zelený běh nové obnovy #142 (10. 12. 20:54): `network.json` 97 kB (dřív 3,2 MB), 22 linek,
  148 zastávek, 1 653 spojů, 26 kalendářů, okno 3. 12. – **31. 12. 2026**. Zdroj z 9. 12. 2026.
- **Výkon:** první vykreslení Moje trasy na PC 0,13 s (dřív 12–20 s). Telefon zatím neověřen.

## Zdraví datové pipeline

- Denní běh `update-data` (plánovaný start podle GitHubu obvykle odpoledne, ne v cron čase).
- Pád → GitHub Issue „Obnova dat selhala" (stará data zůstanou). Data končí do 7 dní → Issue „Jízdní řád v aplikaci končí …".
- ⚠️ **Zdroj zatím nemá jízdní řád na rok 2027.** Pokud nedorazí, kolem 24. 12. přijde Issue; od 1. 1. appka ukáže
  hlášku + orientační časy. Rozhodnuto 10. 12.: čekat (varianta 1), nic víc nedržet.

## Rozpracováno

- Nic. Fáze 1 hotová a zrevidovaná 10. 12. (testy 6/6, verify 19/19, CI zelené). Zbývá tag `v0.4.0` (po zeleném datovém běhu) + commit úpravy archivu (soukromí).

## Čeká na Joea (nic nezbytného)

- Volitelně: test appky na mobilu. Pokud místo svých tras uvidí „Nádraží–Centrum", přidat je přes „✎ Upravit Moje trasy".
- Po změně JŘ (prosinec) zkontrolovat odkazy na dpkv.cz (manager, postup v `docs/DATA_FORMAT.md`).

## Otevřená rozhodnutí

- Aplikace Claude na GitHubu (push z cloudu) — zatím ne (10. 10.); git dělá executor.
- Mapa / Leaflet (1. externí závislost) — až s GPS (Fáze 2).

## Další na řadě

Fáze 2 „Funkce": offline (PWA), GPS „nejbližší zastávka", přístupnost, 2 přestupy v čase. Viz `TASK.md`.
