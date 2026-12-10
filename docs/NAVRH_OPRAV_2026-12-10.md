# MHD KV – diagnóza a návrh oprav (10. 12. 2026)

Stav: **SCHVÁLENO Joem 10. 12. 2026: 1A, 2B, 3A+B** (viz kap. 4). Zadání pro executora: `handoff.md` (Fáze 0).
Podklad: 3 audity subagentů (datová pipeline, výkon a kód, repo/dokumentace/UX) + nezávislá revize. Klíčová tvrzení ověřil manager v kódu a na datech.
Značky: **FAKT** = ověřeno v kódu nebo měřením · **[ODHAD]** · **[úsudek]**

---

## 1. Diagnóza – co se děje a proč

| # | Problém | Příčina | Důkaz |
|---|---|---|---|
| D1 | **Noční aktualizace dat padá od 29. 11.** (10× za sebou) | Skript načítá celé celostátní soubory (spoje, kalendáře) naráz do paměti; zdroj narostl a Node.js došla paměť (exit 134). | FAKT: `update_data.js:106-114, 320-352`; syntetický test: 100 MB souboru = 2 GB paměti, stejný pád. Přesný log je jen pro přihlášené – mechanismus sedí, hláška neověřena. |
| D2 | **V datech je historie od roku 2020** | Filtr ani build nikde neřeží podle data, kopírují všechno. Historie tam byla vždy. | FAKT: první build 19. 7. už měl data od 2020-01-01. 84 % spojů (8 400 z 10 053) už nikdy nepojede. |
| D3 | **Proč data narostla 5×** (594 kB → 3,2 MB, 9. 11.) | Zdroj (JrUtil) změnil schéma: místo 388 sdílených kalendářů má teď **každý spoj vlastní kalendář** (10 053), i když různých je jen 380. | FAKT: build z 13. 10. = 388 služeb, z 9. 11. = 10 211. |
| D4 | **Pomalost (~5 s)** | Nejde o stahování, ale o **výpočet v telefonu**: funkce „které spoje jedou dnes" prochází všech 10 053 kalendářů, a to ~2 000–3 800× na jednu kartu. | FAKT (měřeno): karta Krátká→Tržnice 20,6 s na serveru; po ořezu a sloučení kalendářů ~0,1 s. Telefon [ODHAD] 3–6× pomalejší. |
| D5 | **Data končí 31. 12. 2026** | Na rok 2027 v datech nic není a nová data kvůli D1 nepřitékají. | FAKT: 1.–5. 1. = 0 spojů. Appka by tvrdila „Dnes už nic nejede". |
| D6 | **Kontrola kvality (guard) by odmítla i správná data** | Natvrdo: ≥ 9 000 spojů, max. 20% pokles, přesně 23 linek, testovací data z února 2026. | FAKT: `update_data.js:34-35`, `verify_network.js:33, 173-174`. |
| D7 | **Chyba nočních spojů** | Po půlnoci appka bere ranní spoje podle kalendáře *dnešního* dne, ne zítřejšího. | FAKT: každý pátek večer ukáže 131 spojů, které v sobotu nejedou (a 46 chybí); 31. 12. ukáže 146 neexistujících. |
| D8 | **Tabule se zasekne na „Načítám síť…"** | Po načtení dat se tab Tabule nepřekreslí. | FAKT: `index_raw.html:968`. |
| D9 | **Nikdo se o pádu nedozví** | Workflow nemá upozornění; keepalive se při pádu nespustí → GitHub za 60 dní noční běh sám vypne. | FAKT: `update-data.yml`. Stejně tiše selhávalo i 14. 10.–8. 11. |

**Opravy mých dřívějších tvrzení:** (a) pomalost jsem původně tipoval na zpracování JSONu; je to výpočet (D4). (b) Rychlá záplata „víc paměti" by sama nestačila: guard by pak správná data stejně odmítl (D6).

---

## 2. Jak to vyřešit definitivně (princip)

1. **Zpracovávat jen nutné:** okno = **dnes − 7 dní až konec dat zdroje** (bez horní hranice, takže nový JŘ přiteče sám).
2. **Číst zdroj po řádcích** (stream), ne celý naráz → paměť nezávisí na velikosti celostátního souboru (měřeno: 210 MB = 77 MB paměti).
3. **Slučovat stejné kalendáře** (1 653 → 26) → appka je rychlá i bez dalších triků a změna schématu zdroje už nevadí.
4. **Guard porovnává jablka s jablky:** nový × předchozí build na stejné dny. Budoucí pokrytí a platnost jen varují, nesmí blokovat.

**Výsledek měřený na dnešních datech:** `network.json` **3,2 MB → 96 kB** (po síti 118 kB → 15 kB). Odpovědi appky byly v okně identické (1 450 porovnaných případů, 0 rozdílů).

---

## 3. Plán po fázích

### Fáze 0 – „Záchrana" (hned; cíl před vánočními svátky, nejpozději do 31. 12.) → v0.3.0

**Pipeline**
- 0.1 Stream všech velkých souborů, sloupce podle hlavičky (ne podle pořadí).
- 0.2 Okno: datum v Praze − 7 dní, spočítat jednou a předat filtru i buildu.
- 0.3 Sloučené kalendáře (C0…Cn), vyhodit spoje, varianty a zastávky bez provozu v okně. Seznam linek podle okna (sezónní linka 23 teď vypadne a v létě se vrátí sama).
- 0.4 Nové údaje v datech: začátek okna, „platí do", zdroj, poslední kontrola.
- 0.5 Nový guard: porovnání na stejné dny s předchozím buildem, minimum na dnešek, rozumná velikost souboru. Budoucí pokrytí, „platí do" a chybějící linky jen varují. Staré prahy smazat, test s relativními daty.
- 0.6 Workflow: Node 22 + actions v5, `git pull --rebase` před push, **při selhání jedno GitHub Issue** (přijde ti mail i notifikace v mobilu), denní zápis „poslední kontrola" místo keepalive.

**Appka (malé, ale před svátky nutné)**
- 0.7 Noční spoje podle kalendáře dalšího dne (D7).
- 0.8 Hláška „Pro toto datum nemám jízdní řád (platí do …)" + omezení výběru data v „Jindy" na okno dat.
- 0.9 Oprava zaseknuté Tabule (D8) + paměť pro výpočet aktivních spojů (malá a bezpečná pojistka rychlosti).

**Nasazení:** větev → ruční běh workflow na větvi → kontrola → merge → ruční běh na main → tvůj test na mobilu.
⚠️ Staré testy budou po ořezu hlásit „FAIL" (mají natvrdo data z února a srpna). To je očekávané; executor dostane pokyn je nehonit a testy se předatují ve fázi 1.

### Fáze 1 – „Kvalita a úklid" (po svátcích)
- Banner „data nejsou aktuální" (podle poslední kontroly, > 3 dny), hláška u uložené trasy s neznámou zastávkou, tlačítko „Zkusit znovu" při chybě načtení.
- Cache výpočtu karet na celý den (dnes se přepočítává každou minutu), čas vždy v pásmu Praha, ošetření textů z dat (bezpečnost).
- Testy: zamrzlý vzorek dat + relativní data + skutečný chybový kód.
- Úklid: jeden `index.html` (místo dvou identických), smazat mrtvý kód staré F1, `Linka3.pdf`, `proto_routing.py`, nepoužité CSS.
- Dokumentace: krátký `STATUS.md` jako jediný zdroj stavu, zeštíhlit `CLAUDE.md` (dnes přes `@` načítá ~136 kB do každé session executora), vyprázdnit `handoff.md` (leží v něm hotové zadání z srpna), doplnit changelog.
- Atribuce: „Data: CIS JŘ (MD ČR) přes JrUtil · polohy © přispěvatelé OpenStreetMap · neoficiální aplikace".
- Soukromí výchozích tras (viz rozhodnutí 2).

### Fáze 2 – „Funkce"
- Offline režim (PWA) – appka se otevře i na zastávce bez signálu.
- **GPS „Moje poloha" → nejbližší zastávka** (souřadnice v datech jsou, tlačítko už v UI je; technicky malý krok).
- Přístupnost (zoom, čtečky), časová vrstva pro 2 přestupy, mapa později (poloha označníků ve zdroji není → epic J9).

### Vyřazeno jako zbytečné (revize)
Stabilní klíč zastávek, deterministický výstup kvůli gitu, cache topologie (~6 ms), samostatné CI.

---

## 4. K rozhodnutí (Joe)

1. **Rozsah Fáze 0:** A = celá dle plánu (doporučeno) · B = jen pipeline (0.1–0.6), appku později · C = upravit.
2. **Výchozí trasy ve veřejném repu** (Krátká/Okružní → Tržnice + tvůj e-mail v commitech): A nechat · **B nahradit neutrálním příkladem** (doporučeno; tvoje trasy zůstávají uložené v prohlížeči) · C poznámky mimo git · D soukromé repo (Pages pak chce GitHub Pro).
3. **Když data na 2027 nepřijdou včas:** **A jen poctivá hláška** (doporučeno) · B zobrazit minulý týden jako „orientační".
4. **Realizace:** jako dřív, manager napíše `handoff.md`, Claude Code implementuje a pushne. Potřeba připojit složku `MHDKV` (připojené jsou jen prázdné „MHD KV" a „MH KV").

## 5. Otevřená rizika
- [ODHAD] Celostátní změna JŘ kolem 13. 12.; adresy linek na dpkv.cz dnes sedí, zkontrolovat po změně.
- Kdy zdroj zveřejní data na 2027, neovlivníme. Proto hláška „platí do".
- Velikost celostátních souborů nelze ze sandboxu ověřit (zdroj je blokovaný); diagnóza paměti je z kódu a syntetického testu.
