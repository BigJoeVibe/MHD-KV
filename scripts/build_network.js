// build_network.js — GTFS (MHD KV subset) → kompaktní data/network.json pro appku.
//
// Vstup:  data_raw/kv_gtfs/*.txt  (filtr MHD KV z JrUtil GTFS, viz docs/DATA_SOURCES.md)
// Výstup: data/network.json       (~100–300 KB; víc znamená, že protekla historie)
//
// Spuštění z kořene repa:   node scripts/build_network.js [--window-start=YYYYMMDD]
// (data_raw/ NEjde do repa — je v .gitignore; skript se pouští při obnově dat, viz J8.)
// Optional args (passed by update_data.js): --window-start, --source-url, --last-modified,
// --zip-bytes. Without --window-start the window starts 7 days before today (Prague).
//
// Model (meta.schema 2):
//   meta      { schema, generated, windowStart, validUntil, source:{url,lastModified,zipBytes}, sourceNote, lines }
//   stops     { S0: {n,lat,lon}, ... }              zastávky (n = jméno bez prefixu "Karlovy Vary,")
//   patterns  { P0: {line,dir,headsign,stops[],off[]} }  linka×směr×varianta trasy; off = min. offsety od startu
//   trips     { P0: [[start,svc] | [start,svc,offs]] }   spoje: čas startu + service; offs jen když se liší od šablony
//   services  { C0: {d:[po..ne], s,e, add[], rem[]} }    kalendář + výjimky; one entry per distinct set of
//                                                        active dates in [windowStart, validUntil]
//
// POZOR na omezení dat (viz docs/DATA_SOURCES.md):
//   - "zastávka na znamení" (pickup/drop_off_type) GTFS nese nespolehlivě (v KV jen linka 8) → NEspoléhat.
//   - Zachyceny jen PLÁNOVANÉ výluky nahlášené do CIS JŘ; náhlé same-day ne.

const fs = require('fs');
const path = require('path');
const { addDays, isServiceActive, defaultWindowStart, weekdayIndex, dateRange, lastActiveDate } = require('./pipeline_dates.js');
const SRC = 'data_raw/kv_gtfs';
const OUT = 'data/network.json';
const DEFAULT_SOURCE_URL = 'https://data.jr.ggu.cz/results/latest/JDF_merged_GTFS.zip';

const argValue = (name) => {
  const found = process.argv.find(a => a.startsWith(`--${name}=`));
  return found ? found.slice(name.length + 3) : null;
};
const WINDOW_START = argValue('window-start') || defaultWindowStart();
if (!/^\d{8}$/.test(WINDOW_START)) {
  console.error(`CHYBA: window-start "${WINDOW_START}" is not YYYYMMDD`);
  process.exit(1);
}

function parseCSV(txt) {
  const rows = []; let i = 0, f = '', row = [], q = false;
  while (i < txt.length) {
    const c = txt[i];
    if (q) { if (c === '"') { if (txt[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; } f += c; i++; continue; }
    if (c === '"') { q = true; i++; continue; }
    if (c === ',') { row.push(f); f = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; i++; continue; }
    f += c; i++;
  }
  if (f.length || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift();
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, k) => [h, r[k]])));
}
const load = f => parseCSV(fs.readFileSync(path.join(SRC, f), 'utf8'));
const toMin = t => { if (!t) return null; const [a, b] = t.split(':'); return (+a) * 60 + (+b); };

const routes = load('routes.txt');
const trips = load('trips.txt');
const stopsRaw = load('stops.txt');
const cal = load('calendar.txt');
const calDates = load('calendar_dates.txt');

// veřejné číslo linky = route_short_name - 425000 (viz DATA_SOURCES.md)
const lineOf = {};
for (const r of routes) lineOf[r.route_id] = parseInt(r.route_short_name) - 425000;

// stop_times seskupené podle spoje, seřazené podle pořadí
const stByTrip = {};
{
  const st = parseCSV(fs.readFileSync(path.join(SRC, 'stop_times.txt'), 'utf8'));
  for (const s of st) (stByTrip[s.trip_id] || (stByTrip[s.trip_id] = [])).push(s);
  for (const t in stByTrip) stByTrip[t].sort((a, b) => (+a.stop_sequence) - (+b.stop_sequence));
}

// Ruční doplnění GPS pro zastávky, které zdroj (CIS/GTFS) nemá (0,0).
// coordinates © OpenStreetMap contributors (ODbL)
// Platform nodes matched by stop name; two poles -> midpoint. "tesco" has no node of that
// name any more and uses the platform standing there ("Shopland").
// PROVIZORNÍ single-point na uzel — přesné směrové pozice řeší epic J9.
// Klíč = normalizovaný název (ne JDFS-/S# id!) — ta jsou per-build volatilní, JrUtil je
// při každé obnově přečísluje (viz docs/DATA_SOURCES.md, nález 2026-07-23). Název zastávky
// je naopak stabilní. Aplikuje se JEN když zdroj GPS nemá → nikdy nepřepíše validní data
// (proto "lázně i" sedí i pro totožnou zastávku, která GPS má).
const normalizeName = (n) => (n || '').replace(/^Karlovy Vary,/, '').trim().toLowerCase();
const COORD_OVERRIDES = {
  'kpt.jaroše':        [50.225598, 12.838591],  // 1 platform ("Kapitána Jaroše") — směr. pozice → J9
  'mattoniho nábřeží': [50.239267, 12.888979],  // střed 2 označníků (A, B)
  'nádraží dalovice':  [50.255936, 12.885515],
  'na pasece':         [50.252537, 12.882426],
  'globus':            [50.217759, 12.806492],
  'tesco':             [50.226049, 12.823117],
  'lázně i':           [50.219527, 12.880935],
};
const overrideUsed = new Set();

// služby: týdenní kalendář + výjimky (add = jede navíc, rem = nejede)
const rawServices = {};
for (const c of cal) {
  rawServices[c.service_id] = {
    d: [c.monday, c.tuesday, c.wednesday, c.thursday, c.friday, c.saturday, c.sunday].map(Number),
    s: c.start_date, e: c.end_date, add: [], rem: [],
  };
}
for (const cd of calDates) {
  const sv = rawServices[cd.service_id] || (rawServices[cd.service_id] = { d: null, s: null, e: null, add: [], rem: [] });
  if (cd.exception_type === '1') sv.add.push(cd.date); else sv.rem.push(cd.date);
}

// Date window: only trips that still run on some date >= WINDOW_START. Applied here again
// (update_data.js already filters) so that a manual build can never leak history.
const lastDateByService = new Map();
const lastDateOf = (serviceId) => {
  if (!lastDateByService.has(serviceId)) {
    const sv = rawServices[serviceId];
    lastDateByService.set(serviceId, sv ? lastActiveDate(sv, WINDOW_START) : null);
  }
  return lastDateByService.get(serviceId);
};
const windowTrips = trips.filter(t => stByTrip[t.trip_id] && lastDateOf(t.service_id) !== null);
if (windowTrips.length === 0) {
  console.error(`CHYBA: no trip runs on or after ${WINDOW_START}`);
  process.exit(1);
}
let validUntil = WINDOW_START;
for (const t of windowTrips) if (lastDateOf(t.service_id) > validUntil) validUntil = lastDateOf(t.service_id);

// Canonical services: one entry per distinct set of active dates in the window, re-encoded
// in the same {d,s,e,add,rem} shape (weekday = on when it runs on most of those days).
const windowDates = dateRange(WINDOW_START, validUntil);

function encodeService(activeDates) {
  const on = new Set(activeDates);
  const span = dateRange(activeDates[0], activeDates[activeDates.length - 1]);
  const total = [0, 0, 0, 0, 0, 0, 0], runs = [0, 0, 0, 0, 0, 0, 0];
  for (const d of span) { total[weekdayIndex(d)]++; if (on.has(d)) runs[weekdayIndex(d)]++; }
  const mask = total.map((n, w) => (runs[w] * 2 > n ? 1 : 0));
  return {
    d: mask,
    s: span[0],
    e: span[span.length - 1],
    add: span.filter(d => on.has(d) && !mask[weekdayIndex(d)]),
    rem: span.filter(d => !on.has(d) && mask[weekdayIndex(d)]),
  };
}

const services = {};
const canonicalOf = {};            // original service_id -> C#
const canonicalByDates = new Map(); // active dates -> C#
for (const t of windowTrips) {
  if (t.service_id in canonicalOf) continue;
  const active = windowDates.filter(d => isServiceActive(rawServices[t.service_id], d));
  const key = active.join(',');
  let id = canonicalByDates.get(key);
  if (!id) {
    id = 'C' + canonicalByDates.size;
    canonicalByDates.set(key, id);
    services[id] = encodeService(active);
  }
  canonicalOf[t.service_id] = id;
}

// Self-check: the app must get the same answer from the canonical service as from the
// original one on every date of the window.
{
  let differences = 0;
  for (const original in canonicalOf) {
    for (const d of windowDates) {
      if (isServiceActive(rawServices[original], d) !== isServiceActive(services[canonicalOf[original]], d)) differences++;
    }
  }
  if (differences > 0) {
    console.error(`CHYBA: canonical services differ from the originals in ${differences} service/date pairs`);
    process.exit(1);
  }
}

// remap stop_id na krátké S0,S1,... (úspora bytů)
const stopIdx = {}, stops = {}; let sc = 0;
const sid = gid => { if (!(gid in stopIdx)) stopIdx[gid] = 'S' + (sc++); return stopIdx[gid]; };
const stopMeta = Object.fromEntries(stopsRaw.map(s => [s.stop_id, s]));

const patterns = {}, patKey = {}, tripsByPat = {}; let pc = 0, tripCount = 0, devCount = 0;

// Patterns, stops and lines come only from trips inside the window.
for (const t of windowTrips) {
  const rows = stByTrip[t.trip_id];
  const line = lineOf[t.route_id];
  const seqStops = rows.map(r => sid(r.stop_id));
  const times = rows.map(r => toMin(r.departure_time || r.arrival_time));
  const start = times[0];
  const offs = times.map(x => x - start);
  const dir = t.direction_id || '0'; // optional in GTFS
  const key = line + '|' + dir + '|' + seqStops.join(',');
  let pid = patKey[key];
  if (pid === undefined) {
    pid = 'P' + (pc++); patKey[key] = pid;
    patterns[pid] = { line, dir: +dir, headsign: t.trip_headsign, stops: seqStops, off: offs };
    tripsByPat[pid] = [];
  }
  tripCount++;
  const base = patterns[pid].off;
  const same = offs.length === base.length && offs.every((v, k) => v === base[k]);
  if (same) tripsByPat[pid].push([start, canonicalOf[t.service_id]]);
  else { devCount++; tripsByPat[pid].push([start, canonicalOf[t.service_id], offs]); } // odchylné mezičasy (špička×sedlo)
  for (const gid of rows.map(r => r.stop_id)) {
    const k = stopIdx[gid];
    if (!(k in stops)) {
      const m = stopMeta[gid];
      const rawLat = m.stop_lat ? +(+m.stop_lat).toFixed(5) : null;
      const rawLon = m.stop_lon ? +(+m.stop_lon).toFixed(5) : null;
      const missingGps = !rawLat || !rawLon; // 0/prazdne/null = chybi (validni GPS v KV neni 0,0)
      const nameKey = normalizeName(m.stop_name);
      const override = missingGps ? COORD_OVERRIDES[nameKey] : null;
      if (override) overrideUsed.add(nameKey);
      stops[k] = {
        n: (m.stop_name || '').replace(/^Karlovy Vary,/, ''),
        // No position anywhere -> null, never 0,0 (the guard only warns about null).
        lat: override ? override[0] : missingGps ? null : rawLat,
        lon: override ? override[1] : missingGps ? null : rawLon,
      };
    }
  }
}

for (const nameKey of Object.keys(COORD_OVERRIDES)) {
  if (!overrideUsed.has(nameKey)) {
    console.warn(`WARN: COORD_OVERRIDES["${nameKey}"] se nepoužil (zastávka s tímto názvem se v datech nevyskytla, nebo už má vlastní GPS) — zkontroluj, jestli se přejmenovala/zmizela.`);
  }
}

const net = {
  meta: {
    schema: 2,
    generated: new Date().toISOString(),
    windowStart: WINDOW_START,
    validUntil,
    source: {
      url: argValue('source-url') || DEFAULT_SOURCE_URL,
      lastModified: argValue('last-modified'),
      zipBytes: argValue('zip-bytes') ? Number(argValue('zip-bytes')) : null,
    },
    sourceNote: 'CIS JR / JrUtil GTFS, filtr MHD KV (agency 48364282, route 425xxx)',
    lines: [...new Set(Object.values(patterns).map(p => p.line))].sort((a, b) => a - b),
  },
  stops, patterns, trips: tripsByPat, services,
};

fs.mkdirSync('data', { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(net));

const kb = JSON.stringify(net).length / 1024;
console.log('OK →', OUT);
console.log('  zastávek:', Object.keys(stops).length, '| patternů:', Object.keys(patterns).length,
  '| spojů:', tripCount, '| service_id:', Object.keys(services).length);
console.log('  spojů s odchylnými mezičasy:', devCount, '(' + (100 * devCount / tripCount).toFixed(1) + '%)');
console.log('  velikost:', kb.toFixed(0), 'KB (nekomprimovaně)');
console.log('  window:', WINDOW_START, '-', validUntil, '| lines:', net.meta.lines.length,
  '| build peak RSS:', Math.round(process.resourceUsage().maxRSS / 1024), 'MB');
