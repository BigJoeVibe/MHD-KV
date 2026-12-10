// Casova vrstva nad data/network.json — "jede/nejede k datu" a "nejblizsi odjezdy".
// Zadne zavislosti. Pouzitelne v Node (test) i v prohlizeci (pozdeji J4).
// POZOR: zatim se NEintegruje do routing.js search() — to je az KROK B.

// IIFE: viz routing.js — izoluje top-level jmena od ostatnich <script src> modulu.
(function () {

const routing = (typeof require !== "undefined" && typeof module !== "undefined") ? require("./routing.js") : window.MHDRouting;
const { resolveStopId, normalizeName, normalizeLoose } = routing;

function isServiceActive(service, dateStr) {
  if (service.rem.includes(dateStr)) return false;
  if (service.add.includes(dateStr)) return true;
  if (dateStr < service.s || dateStr > service.e) return false;
  const date = new Date(
    Number(dateStr.slice(0, 4)),
    Number(dateStr.slice(4, 6)) - 1,
    Number(dateStr.slice(6, 8))
  );
  const dow = (date.getDay() + 6) % 7; // Po=0 ... Ne=6
  return service.d[dow] === 1;
}

const DAY_MIN = 1440;
const NIGHT_FROM = 18 * 60;          // from 18:00 on, early-morning trips mean tomorrow
const PREVIOUS_DAY_UNTIL = 6 * 60;   // until 06:00, yesterday's late trips may still be running

function addDays(dateStr, days) {
  const dt = new Date(Number(dateStr.slice(0, 4)), Number(dateStr.slice(4, 6)) - 1, Number(dateStr.slice(6, 8)) + days);
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${dt.getFullYear()}${mm}${dd}`;
}

const PRAGUE_CLOCK = new Intl.DateTimeFormat("cs-CZ", {
  timeZone: "Europe/Prague", hourCycle: "h23",
  year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
});

// A Date whose LOCAL fields (getDate, getHours, ...) show the Europe/Prague wall clock of
// `instant`, so the app works in Karlovy Vary time whatever zone the device is set to.
function pragueTime(instant = new Date()) {
  const p = {};
  for (const { type, value } of PRAGUE_CLOCK.formatToParts(instant)) p[type] = Number(value);
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

// Memoized per network object: one board card asks for the same date thousands of
// times. Callers must treat the returned Set as READ-ONLY.
const activeServicesCache = new WeakMap(); // net -> Map(dateStr -> Set)

function activeServicesOn(net, dateStr) {
  let byDate = activeServicesCache.get(net);
  if (!byDate) { byDate = new Map(); activeServicesCache.set(net, byDate); }
  let active = byDate.get(dateStr);
  if (!active) {
    active = new Set();
    for (const serviceId in net.services) {
      if (isServiceActive(net.services[serviceId], dateStr)) active.add(serviceId);
    }
    byDate.set(dateStr, active);
  }
  return active;
}

// Trips of the PREVIOUS service day that run past midnight (times >= 24:00) are still on
// the road in the small hours. Returns that day's active services, or null later in the day.
function previousDayServices(net, dateStr, nowMin) {
  return nowMin < PREVIOUS_DAY_UNTIL ? activeServicesOn(net, addDays(dateStr, -1)) : null;
}

const tripsPerServiceCache = new WeakMap(); // net -> Map(serviceId -> number of trips)

// Number of trips (all lines) that run on one date.
function tripCountOn(net, dateStr) {
  let perService = tripsPerServiceCache.get(net);
  if (!perService) {
    perService = new Map();
    for (const patternId in net.trips) {
      for (const trip of net.trips[patternId]) perService.set(trip[1], (perService.get(trip[1]) || 0) + 1);
    }
    tripsPerServiceCache.set(net, perService);
  }
  let n = 0;
  for (const serviceId of activeServicesOn(net, dateStr)) n += perService.get(serviceId) || 0;
  return n;
}

// Date range covered by the data. Schema 2 builds carry it in meta; an older cached
// network.json does not, so validUntil is derived and windowStart stays null.
function dataRange(net) {
  const meta = net.meta || {};
  let validUntil = meta.validUntil || null;
  if (!validUntil) {
    for (const serviceId in net.services) {
      const s = net.services[serviceId];
      if (s.e && (!validUntil || s.e > validUntil)) validUntil = s.e;
      for (const d of s.add) if (!validUntil || d > validUntil) validUntil = d;
    }
  }
  return { windowStart: meta.windowStart || null, validUntil };
}

// Stand-in for a date beyond the data: the latest date <= validUntil with the same
// weekday whose trip count is >= 70 % of the median of same-weekday dates in the window
// (skips holidays such as 25 Dec). If none qualifies, the latest same-weekday date with
// any trips. Returns null when there is no such date at all.
function referenceDate(net, dateStr) {
  const { windowStart, validUntil } = dataRange(net);
  if (!validUntil) return null;
  const start = windowStart || addDays(validUntil, -55); // pre-schema-2 data: look 8 weeks back
  const weekday = (d) => new Date(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8))).getDay();
  let d = validUntil;
  while (weekday(d) !== weekday(dateStr)) d = addDays(d, -1);
  const days = []; // latest first, only dates with traffic
  for (; d >= start; d = addDays(d, -7)) {
    const n = tripCountOn(net, d);
    if (n > 0) days.push({ date: d, n });
  }
  if (days.length === 0) return null;
  const sorted = days.map((x) => x.n).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return (days.find((x) => x.n >= 0.7 * median) || days[0]).date;
}

// What the UI should do with a selected date:
//   ok     -> compute for `date`
//   tooOld -> before the data window, nothing to compute
//   beyond -> after validUntil; compute for the stand-in `date` (may be null) and say so
function dateCoverage(net, dateStr) {
  const { windowStart, validUntil } = dataRange(net);
  if (!/^\d{8}$/.test(dateStr)) return { status: "ok", date: dateStr, validUntil };
  if (windowStart && dateStr < windowStart) return { status: "tooOld", date: null, validUntil };
  if (validUntil && dateStr > validUntil) return { status: "beyond", date: referenceDate(net, dateStr), validUntil };
  return { status: "ok", date: dateStr, validUntil };
}

// Evening of the last day in the data: the results would continue with tomorrow's early
// trips, but that day is not in the timetable. `computedDate` is the date the results were
// computed for. Returns the missing date (after the SELECTED date), or null.
function missingNightDate(net, computedDate, selectedDate, nowMin) {
  return nowMin >= NIGHT_FROM && computedDate === dataRange(net).validUntil ? addDays(selectedDate, 1) : null;
}

function patternDeparturesOn(net, patternId, dateStr) {
  const trips = net.trips[patternId] || [];
  const active = activeServicesOn(net, dateStr);
  const startMins = [];
  for (const [startMin, serviceId] of trips) {
    if (active.has(serviceId)) startMins.push(startMin);
  }
  startMins.sort((a, b) => a - b);
  return startMins;
}

// Unlike resolveStopId (first match only), returns EVERY stop id sharing the name —
// e.g. "Lázně I" is split across S63 (lines 2/11/52) and S143 (line 20 only).
function resolveStopIds(net, stopIdOrName) {
  if (net.stops[stopIdOrName]) return [stopIdOrName];
  const target = normalizeName(stopIdOrName);
  const ids = [];
  for (const id in net.stops) {
    if (normalizeName(net.stops[id].n) === target) ids.push(id);
  }
  if (ids.length > 0) return ids;
  const loose = normalizeLoose(stopIdOrName);
  for (const id in net.stops) {
    if (normalizeLoose(net.stops[id].n) === loose) ids.push(id);
  }
  return ids;
}

// Board for a stop name/id: merges nextDepartures() across every id resolveStopIds
// finds, so a name split across stop ids (see resolveStopIds) still shows all lines.
function boardDepartures(net, stopIdOrName, dateStr, nowMin, opts = {}) {
  const limit = opts.limit != null ? opts.limit : 10;
  const ids = resolveStopIds(net, stopIdOrName);
  const rows = [];
  for (const id of ids) {
    rows.push(...nextDepartures(net, id, dateStr, nowMin, { limit: limit * 4 }));
  }
  rows.sort((a, b) => a.depMin - b.depMin);
  return rows.slice(0, limit);
}

// Diacritics- and case-insensitive substring matcher for the stop picker (STEP 2).
// Pure/testable in Node — no DOM.
function normalizeForMatch(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function matchStopNames(names, query, limit = 8) {
  const limitN = limit != null ? limit : 8;
  const q = normalizeForMatch(String(query).trim());
  if (!q) return [];
  const starts = [];
  const contains = [];
  for (const name of names) {
    const norm = normalizeForMatch(name);
    if (norm.startsWith(q)) starts.push(name);
    else if (norm.includes(q)) contains.push(name);
  }
  starts.sort((a, b) => a.localeCompare(b, "cs"));
  contains.sort((a, b) => a.localeCompare(b, "cs"));
  return [...starts, ...contains].slice(0, limitN);
}

function firstNonLastIndex(stops, stopId) {
  // Prvni vyskyt stopId, ktery NENI posledni zastavkou patternu (smerove, konzistentni
  // se stopsAfter — z konecne se dal neodjizdi). Okruzni linky mivaji stopId 2x.
  for (let i = 0; i < stops.length; i++) {
    if (stops[i] === stopId && i < stops.length - 1) return i;
  }
  return -1;
}

function nextDepartures(net, stopIdOrName, dateStr, nowMin, opts = {}) {
  const limit = opts.limit != null ? opts.limit : 5;
  const stopId = resolveStopId(net, stopIdOrName);
  const results = [];
  if (!stopId) return results;

  const activeToday = activeServicesOn(net, dateStr);
  const activeTomorrow = nowMin >= NIGHT_FROM ? activeServicesOn(net, addDays(dateStr, 1)) : null;
  const activeYesterday = previousDayServices(net, dateStr, nowMin);

  for (const patternId in net.patterns) {
    const pattern = net.patterns[patternId];
    const stopIndex = firstNonLastIndex(pattern.stops, stopId);
    if (stopIndex === -1) continue;

    const trips = net.trips[patternId] || [];
    for (const trip of trips) {
      const [startMin, serviceId, tripOffs] = trip;
      // Pozor: ~45 % spoju ma vlastni "offs" (spicka/sedlo se lisi od sablony
      // patternu) — 3. prvek tripu. Kdyz chybi, pouzit sablonu pattern.off.
      const offset = (tripOffs || pattern.off)[stopIndex];
      let depMin = startMin + offset;
      if (activeYesterday && depMin >= DAY_MIN && depMin - DAY_MIN >= nowMin && activeYesterday.has(serviceId)) {
        results.push({ line: pattern.line, headsign: pattern.headsign, patternId, stopIndex, depMin: depMin - DAY_MIN });
      }
      // Noční přesah (linka 51 a pod.): kolem půlnoci se pozdní odjezd počítá vůči "dnešku" i po přechodu do dalšího dne.
      // A trip shifted to the next day runs on TOMORROW's calendar, not today's.
      let active = activeToday;
      if (nowMin >= NIGHT_FROM && depMin < 420) {
        depMin += DAY_MIN;
        active = activeTomorrow;
      }
      if (!active.has(serviceId)) continue;
      if (depMin >= nowMin) {
        results.push({ line: pattern.line, headsign: pattern.headsign, patternId, stopIndex, depMin });
      }
    }
  }

  results.sort((a, b) => a.depMin - b.depMin);
  return results.slice(0, limit);
}

const MHDTimetable = {
  isServiceActive, activeServicesOn, patternDeparturesOn, nextDepartures,
  resolveStopIds, boardDepartures, matchStopNames, normalizeName, normalizeLoose,
  addDays, tripCountOn, dataRange, referenceDate, dateCoverage, pragueTime,
  previousDayServices, missingNightDate
};

if (typeof module !== "undefined" && module.exports) module.exports = MHDTimetable;
if (typeof window !== "undefined") window.MHDTimetable = MHDTimetable;

})();
