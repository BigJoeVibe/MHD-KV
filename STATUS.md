# STATUS — MHD KV „Jedeme MHD"

Jediný zdroj pravdy o aktuálním stavu. Manager aktualizuje po každém uzavřeném kroku (max. ~60 řádků).
**Stav k 10. 12. 2026 (večer).**

## Nasazeno

- **Verze:** v0.3.0 (Fáze 0 „Záchrana", sloučeno do `main` 10. 12. 2026 20:48). Tag `v0.3.0` — viz Fáze 1, krok P1-0.
- **Data:** první zelený běh nové obnovy #142 (10. 12. 20:54): `network.json` 97 kB (dřív 3,2 MB), 22 linek,
  148 zastávek, 1 653 spojů, 26 kalendářů, okno 3. 12. – **31. 12. 2026**. Zdroj z 9. 12. 2026.
- **Výkon:** první vykreslení Moje trasy na PC 0,13 s (dřív 12–20 s). Telefon zatím neověřen.

## Zdraví datové pipeline

- Denní běh `update-data` (plánovaný start podle GitHubu obvykle odpoledne, ne v cron čase).
- Pád → GitHub Issue „Obnova dat selhala" (stará data zůstanou). Data končí do 7 dní → Issue „Jízdní řád v aplikaci končí …".
- ⚠️ **Zdroj zatím nemá jízdní řád na rok 2027.** Pokud nedorazí, kolem 24. 12. přijde Issue; od 1. 1. appka ukáže
  hlášku + orientační časy. Rozhodnuto 10. 12.: čekat (varianta 1), nic víc nedržet.

## Rozpracováno

- **Fáze 1 „Kvalita a úklid" (v0.4.0)** — zadáno 10. 12. 2026, spec v `handoff.md`. Rozhodnutí Joe: 1A celý balík,
  2A mazání souborů ano, 3A noreply e-mail, 4A Tabule si pamatuje zastávku.

## Čeká na Joea (nic nezbytného)

- Volitelně: test appky na mobilu. Pokud místo svých tras uvidí „Nádraží–Centrum", přidat je přes „✎ Upravit Moje trasy".
- Po změně JŘ (prosinec) zkontrolovat odkazy na dpkv.cz (manager, postup v `docs/DATA_FORMAT.md`).

## Otevřená rozhodnutí

- Aplikace Claude na GitHubu (push z cloudu) — zatím ne (10. 10.); git dělá executor.
- Mapa / Leaflet (1. externí závislost) — až s GPS (Fáze 2).

## Další na řadě

Fáze 2 „Funkce": offline (PWA), GPS „nejbližší zastávka", přístupnost, 2 přestupy v čase. Viz `TASK.md`.
