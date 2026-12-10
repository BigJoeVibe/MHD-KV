# DATA_FORMAT — data appky (`data/network.json`, schema 2)

Platí od Fáze 0 (v0.3.0, 10. 12. 2026). Popis starého modelu F1 (`DATA.routes`, typy dne) je v
`docs/archive/DATA_FORMAT_F1.md` — appka ho nepoužívá.

## Jak data vznikají

`update-data.yml` (GitHub Actions, denně) → `scripts/update_data.js`: stáhne celostátní `JDF_merged_GTFS.zip`,
**po řádcích** (stream) vybere MHD KV (agency `JDFA-48364282`, linky `425xxx`) a jen spoje, které jedou v okně
**dnes − 7 dní až konec dat zdroje** → `scripts/build_network.js` → guard → commit.
Okno se počítá v pásmu Europe/Prague, jednou, a předává se buildu (`--window-start=YYYYMMDD`).

## Struktura

```js
{
  meta: {
    schema: 2,
    generated: "2026-12-10T19:54:38.200Z",   // ISO čas buildu
    windowStart: "20261203",                 // nejstarší datum v datech (dnes − 7)
    validUntil: "20261231",                  // poslední den, kdy jede jakýkoli spoj
    source: { url, lastModified, zipBytes },
    sourceNote: "…",
    lines: [1, 2, 3, …]                      // linky s ≥ 1 spojem v okně (sezónní mizí a vrací se samy)
  },
  stops:    { "S0": { n: "Divadelní náměstí", lat: 50.22177, lon: 12.88231 }, … },   // jen obsluhované v okně
  patterns: { "P0": { line: 52, dir: 1, headsign: "Karlovy Vary,Doubí", stops: ["S0", …], off: [0, 2, …] }, … },
  trips:    { "P0": [[startMin, "C3", offs?], …], … },  // offs = vlastní odstupy spoje (~45 % spojů)
  services: { "C3": { d: [1,1,1,1,1,0,0] | null, s: "YYYYMMDD" | null, e: "YYYYMMDD" | null,
                      add: ["YYYYMMDD", …], rem: ["YYYYMMDD", …] }, … }
}
```

- **Služby (kalendáře) jsou sloučené:** stejné „dny provozu v okně" = jedna služba `C#` (typicky ~26 místo tisíců).
  Spoj jede v den X, když X ∈ `add`, nebo (X ∉ `rem` a `d[den v týdnu]` = 1 a `s ≤ X ≤ e`). Build to ověřuje
  self-checkem proti původním kalendářům (rozdíl = pád buildu).
- **`startMin`** = minuty od půlnoci dne služby (max. 1435); čas na zastávce = `startMin + (offs || off)[i]`
  a může přesáhnout 1440 (spoj přes půlnoc).
- **Id `S#` / `P#` / `C#` se mění při každém buildu** — nikdy je neukládat ani nedržet natvrdo.

## `data/data_source_state.json`

`{ lastModified, size, updatedAt, lastChecked, counts{…} }` — `lastChecked` se zapíše při každém úspěšném běhu
(i když se zdroj nezměnil). Appka z něj od Fáze 1 bere „data nejsou aktuální" (> 3 dny).

## Odkazy na DPKV

- `index.html` → `DPKV_LINE_URLS` (linka → stránka linky) + `DPKV_FALLBACK_URLS` (51/52 noční, 20/44 zvláštní).
  Neznámá linka → `https://www.dpkv.cz/cz/jizdni-rady/denni-linky/`. Tvar: `https://www.dpkv.cz/syslines/59/6/<id>/<linka>/`.
- ⚠️ **Po změně JŘ zkontrolovat.** Manager stáhne stránku „Denní linky" (WebFetch funguje; 10. 12. 2026 všech 19 sedělo)
  a porovná `syslines` odkazy s tabulkou.

## Uživatelská data v prohlížeči

- `mhdkv.settings.v1` = `{searchWindowMin, searchLimit, minTransfer, boardTransfers, boardMinGain, boardLimit}`
  (povolené hodnoty `SETTING_CHOICES`).
- `mhdkv.routes.v1` = `[{name, pairs: [{from, to, transfers}]}]`, `transfers` ∈ `default | direct | gain | all`.
  Zastávky **názvem**. Když trasy nikdy nebyly uložené, platí výchozí příklad „Nádraží–Centrum".
- `mhdkv.board.v1` (od Fáze 1) = název zastávky Tabule.
- Export = `{"app":"mhdkv","v":1,"routes":[…],"settings":{…}}`.
