# MHD KV — „Jedeme MHD"

Neoficiální webová appka s odjezdy a spojeními MHD autobusů v Karlových Varech. Statická stránka na
GitHub Pages, laděná na mobil: **https://bigjoevibe.github.io/MHD-KV/**

## Použití

Čtyři taby: **Moje trasy** (vlastní oblíbené trasy, „✎ Upravit Moje trasy"), **Tabule** (všechno, co jede ze
zastávky), **Hledat** (spojení A → B) a **Nastavení** (vyhledávání, přestupy, záloha a přenos tras).
Přepínač **Teď** × **Jindy**. Klepnutím na číslo linky otevřeš její jízdní řád na dpkv.cz.
Trasy a nastavení se ukládají jen ve tvém prohlížeči (zálohu udělá Nastavení → Exportovat).

## Spuštění lokálně

Bez buildu a instalace. Ve složce repa spusť `python -m http.server 8000` a otevři `http://localhost:8000`
(otevření `index.html` přímo ze souboru nefunguje — prohlížeč nepustí načtení dat).

## Data

Jízdní řády: CIS JŘ (Ministerstvo dopravy ČR) přes JrUtil GTFS, denně obnovované přes GitHub Actions.
Polohy zastávek © přispěvatelé OpenStreetMap (ODbL). Data mohou obsahovat chyby — časy vždy ověřte na
[dpkv.cz](https://www.dpkv.cz). Appka není službou Dopravního podniku Karlovy Vary.

## Verze

Aktuální: **v0.4.0** (viz `changelog.md`; stav projektu `STATUS.md`).
