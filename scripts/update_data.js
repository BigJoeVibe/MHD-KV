// update_data.js — J8a: stahne aktualni GTFS, vyfiltruje MHD KV, prestavi network.json, guard.
//
// Spusteni z korene repa: node scripts/update_data.js
// Zdroj+filtr: docs/DATA_SOURCES.md.
//
// Steps: pre-check Last-Modified (skip the download when the source did not change)
//   -> download ZIP -> filter MHD KV (agency 48364282 + route_short_name 425xxx) inside the
//   date window -> data_raw/kv_gtfs/ -> build_network.js -> guard -> keep new data or roll back.
// Every file of the national feed is STREAMED line by line, so memory depends on the size
// of the KV subset, not on the size of the source.
// A short outage of the source is tolerated while our data is fresh (see outageDecision).
// --force (or env FORCE=1/true) skips the pre-check (workflow_dispatch, tests).
// Env ACCEPT_DROP=1 (manual run only) lets a checked drop in trips through the guard.
// Env TODAY / WINDOW_START override the dates (tests).

const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { spawn, spawnSync } = require("child_process");
const { addDays, pragueDate, todayStr, defaultWindowStart, lastActiveDate, dateRange } = require("./pipeline_dates.js");
const { tripCountOn, activeServicesOn, dataRange } = require("./timetable.js");

const ROOT = path.join(__dirname, "..");
const SRC_URL = "https://data.jr.ggu.cz/results/latest/JDF_merged_GTFS.zip";
const TMP_DIR = path.join(ROOT, "data_raw", "_tmp");
const ZIP_PATH = path.join(TMP_DIR, "JDF_merged_GTFS.zip");
const HEADERS_PATH = path.join(TMP_DIR, "headers.txt");
const KV_DIR = path.join(ROOT, "data_raw", "kv_gtfs");
const NETWORK_JSON = path.join(ROOT, "data", "network.json");
const NETWORK_BACKUP = path.join(TMP_DIR, "network.json.bak");
const STATE_PATH = path.join(ROOT, "data", "data_source_state.json");
const BUILD_SCRIPT = path.join(ROOT, "scripts", "build_network.js");
const VERIFY_SCRIPT = path.join(ROOT, "scripts", "verify_network.js");

const AGENCY_ID_PREFIX = "JDFA-48364282";
const LINE_RE = /^425\d{3}$/;

// curl exit codes that mean the source is unreachable: DNS, connect, partial file, timeout,
// TLS connect, empty reply, send/receive error. 22 (-f) counts only with HTTP 5xx.
const OUTAGE_CURL_EXITS = [5, 6, 7, 18, 28, 35, 52, 55, 56];

// Guard limits (docs/DATA_SOURCES.md -> Test/QA B).
const GUARD = {
  minDayRatio: 0.7,          // new trips per date vs. previous build, same date
  maxNoGpsRatio: 0.1,        // stops without a position: a few only warn, more = broken source
  minBytes: 20 * 1024,
  maxBytes: 1.5 * 1024 * 1024,
  box: { latMin: 50.10, latMax: 50.35, lonMin: 12.65, lonMax: 13.05 }, // Karlovy Vary area
  warnValidDays: 14,
  expiringDays: 7,           // open the "timetable ends" issue this many days ahead
  warnStopRatio: 0.8,
  warnMinLines: 15,
  maxOutageDays: 3,          // source outage is tolerated this long after the last check (app banner rule)
};

function log(...args) {
  console.log(...args);
}

// --- CSV -------------------------------------------------------------------

// One CSV record -> fields. Fast path for the feed's usual form "a","b","c".
// `fields.open` is set when the line ends inside a quoted field.
function parseCsvLine(line) {
  if (line.length > 1 && line[0] === '"' && line[line.length - 1] === '"') {
    const parts = line.slice(1, -1).split('","');
    if (!parts.some((p) => p.includes('"'))) return parts;
  }
  const out = [];
  let f = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') {
        if (line[i + 1] === '"') { f += '"'; i++; continue; }
        q = false; continue;
      }
      f += c; continue;
    }
    if (c === '"') { q = true; continue; }
    if (c === ",") { out.push(f); f = ""; continue; }
    f += c;
  }
  out.push(f);
  if (q) out.open = true;
  return out;
}

// A substring cut from a stream chunk may keep the whole chunk alive — copy what we keep.
function own(s) {
  return Buffer.from(s, "utf8").toString("utf8");
}

function toCSV(header, rows) {
  const esc = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
  const lines = [header.map(esc).join(",")];
  for (const r of rows) lines.push(r.map(esc).join(","));
  return lines.join("\n") + "\n";
}

// --- extrakce ze ZIPu: unzip (Linux/GH Actions/git-bash), fallback tar/bsdtar (Windows) ---
function detectExtractor() {
  const probe = (cmd, args) => !spawnSync(cmd, args, { stdio: "ignore" }).error;
  if (probe("unzip", ["-v"])) return "unzip";
  if (probe("tar", ["--version"])) return "tar";
  throw new Error("Nenalezen 'unzip' ani 'tar' pro rozbaleni ZIP.");
}

function extractorArgs(extractor, zipPath, member) {
  return extractor === "unzip" ? ["-p", zipPath, member] : ["-xOf", zipPath, member];
}

const MAX_RECORD_CHARS = 10000; // a quoted value longer than this is a stray quote, not a value

// Streams one member of the ZIP. onRow(fields, col, line, head) — col maps column name -> index.
// Malformed rows (wrong number of fields, or a quote that does not close) are skipped, counted
// and passed to onMalformed(line); reading resumes at the next physical line.
// Resolves with { head, total, skipped }.
function streamCSV(extractor, zipPath, member, onRow, required = [], onMalformed = () => {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(extractor, extractorArgs(extractor, zipPath, member), { stdio: ["ignore", "pipe", "pipe"] });
    const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    let head = null, col = null;
    let pending = []; // physical lines of a record whose quoted value is still open
    let total = 0, skipped = 0, failure = null;
    let linesDone = false, exitCode;
    let stderr = "";

    // The record that starts at pending[0] is broken: count that one line and give back the
    // lines after it, so that each of them can start a record of its own.
    const dropFirst = () => {
      total++;
      skipped++;
      onMalformed(pending[0]);
      return pending.splice(0).slice(1);
    };

    const take = (physical) => {
      if (pending.length === 0) {
        if (!physical) return;
        const fields = parseCsvLine(physical); // the normal case: one line, one record
        if (!fields.open && fields.length === head.length) {
          total++;
          onRow(fields, col, physical, head);
          return;
        }
      }
      const queue = [physical];
      while (queue.length > 0) {
        const next = queue.shift();
        if (pending.length === 0 && !next) continue;
        pending.push(next);
        const line = pending.join("\n");
        const fields = parseCsvLine(line);
        if (!fields.open && fields.length === head.length) {
          pending = [];
          total++;
          onRow(fields, col, line, head);
        } else if (!fields.open || line.length > MAX_RECORD_CHARS) {
          queue.unshift(...dropFirst());
        } // else: wait for the closing quote
      }
    };

    // A record still open at the end of the file can only be a stray quote.
    const flush = () => {
      while (pending.length > 0) dropFirst().forEach(take);
    };

    const finish = () => {
      if (!linesDone || exitCode === undefined) return;
      if (!failure) {
        try { flush(); } catch (e) { failure = e; }
      }
      if (failure) return reject(failure);
      // unzip exits 1 for warnings only; anything else means the member was not read whole.
      const exitOk = exitCode === 0 || (extractor === "unzip" && exitCode === 1);
      if (!exitOk || head === null) {
        return reject(new Error(`Extrakce '${member}' selhala (exit ${exitCode}). stderr: ${stderr}`));
      }
      if (skipped > 0) log(`CSV: ${member} — skipped ${skipped} malformed row(s)`);
      resolve({ head, total, skipped });
    };

    child.stderr.on("data", (d) => { stderr += d; });
    child.on("error", reject);
    child.on("close", (code) => { exitCode = code === null ? -1 : code; finish(); });
    rl.on("close", () => { linesDone = true; finish(); });

    rl.on("line", (raw) => {
      if (failure) return;
      try {
        if (head === null) {
          head = parseCsvLine(own(raw.replace(/^\uFEFF/, "")));
          col = Object.fromEntries(head.map((h, i) => [h, i]));
          const missing = required.filter((name) => !(name in col));
          if (missing.length) throw new Error(`${member}: chybi sloupec ${missing.join(", ")}`);
          return;
        }
        take(raw);
      } catch (e) {
        failure = e;
        child.kill();
      }
    });
  });
}

// --- filter ----------------------------------------------------------------

// National feed -> KV subset with services that still run on or after windowStart.
// Order matters: agency, routes, trips, calendar, calendar_dates, services, stop_times, stops.
async function filterFeed(extractor, zipPath, windowStart, kvDir, tmpDir) {
  const malformed = {}; // file -> number of skipped rows
  const stream = async (member, required, onRow, onMalformed) => {
    const info = await streamCSV(extractor, zipPath, member, onRow, required, onMalformed);
    if (info.skipped > 0) malformed[member] = info.skipped;
    return info;
  };

  const agencyIds = new Set();
  await stream("agency.txt", ["agency_id"], (f, col) => {
    if (f[col.agency_id].startsWith(AGENCY_ID_PREFIX)) agencyIds.add(own(f[col.agency_id]));
  });
  if (agencyIds.size === 0) throw new Error(`Zadny agency_id nezacina na '${AGENCY_ID_PREFIX}' — zdroj se zmenil?`);
  log(`FILTR: agency_id (DPKV) = ${agencyIds.size}`);

  const routeIds = new Set();
  const routes = [];
  const routesInfo = await stream("routes.txt", ["route_id", "agency_id", "route_short_name"], (f, col) => {
    if (agencyIds.has(f[col.agency_id]) && LINE_RE.test(f[col.route_short_name])) {
      routeIds.add(own(f[col.route_id]));
      routes.push(f.map(own));
    }
  });
  if (routeIds.size === 0) throw new Error("Filtr routes.txt nenasel zadnou linku MHD KV (425xxx) — zdroj se zmenil?");
  log(`FILTR: routes MHD KV (425xxx) = ${routeIds.size}`);

  const allTrips = [];
  const serviceIds = new Set();
  const tripsInfo = await stream("trips.txt", ["route_id", "service_id", "trip_id", "trip_headsign"], (f, col) => {
    if (!routeIds.has(f[col.route_id])) return;
    const row = f.map(own);
    allTrips.push(row);
    serviceIds.add(row[col.service_id]);
  });
  if (allTrips.length === 0) throw new Error("Filtr trips.txt nenasel zadny spoj pro MHD KV routes — zdroj se zmenil?");
  log(`FILTR: trips MHD KV = ${allTrips.length} (service_id: ${serviceIds.size})`);

  const services = new Map(); // service_id -> {d,s,e,add,rem} as in the build
  const calendarRows = new Map();
  const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  const calendarInfo = await stream("calendar.txt", ["service_id", ...DAYS, "start_date", "end_date"], (f, col) => {
    if (!serviceIds.has(f[col.service_id])) return;
    const row = f.map(own);
    calendarRows.set(row[col.service_id], row);
    services.set(row[col.service_id], {
      d: DAYS.map((day) => Number(row[col[day]])),
      s: row[col.start_date], e: row[col.end_date], add: [], rem: [],
    });
  });

  const dateStrings = new Map(); // one shared string per distinct date
  const sharedDate = (s) => {
    let d = dateStrings.get(s);
    if (d === undefined) { d = own(s); dateStrings.set(d, d); }
    return d;
  };
  const exceptionsInfo = await stream("calendar_dates.txt", ["service_id", "date", "exception_type"], (f, col) => {
    if (f[col.date] < windowStart || !serviceIds.has(f[col.service_id])) return;
    let service = services.get(f[col.service_id]);
    if (!service) {
      service = { d: null, s: null, e: null, add: [], rem: [] };
      services.set(own(f[col.service_id]), service);
    }
    (f[col.exception_type] === "1" ? service.add : service.rem).push(sharedDate(f[col.date]));
  });

  const tripCol = Object.fromEntries(tripsInfo.head.map((h, i) => [h, i]));
  const running = new Set();
  for (const [serviceId, service] of services) {
    if (lastActiveDate(service, windowStart) !== null) running.add(serviceId);
  }
  const trips = allTrips.filter((t) => running.has(t[tripCol.service_id]));
  const tripIds = new Set(trips.map((t) => t[tripCol.trip_id]));
  const keptServices = new Set(trips.map((t) => t[tripCol.service_id]));
  log(`FILTR: window from ${windowStart} — trips ${trips.length} of ${allTrips.length}`);
  if (trips.length === 0) throw new Error(`Zdroj nema zadny spoj MHD KV od ${windowStart}.`);

  log("STREAMUJI stop_times.txt (~1,4 GB nekomprimovane, muze trvat minuty)...");
  fs.mkdirSync(tmpDir, { recursive: true });
  const stopTimesTmp = path.join(tmpDir, "stop_times.filtered.txt");
  const out = fs.createWriteStream(stopTimesTmp);
  const stopIds = new Set();
  let kept = 0;
  let kvDropped = 0; // malformed rows that belong to a KV trip
  const stopTimesInfo = await stream("stop_times.txt", ["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence"], (f, col, line, head) => {
    if (!tripIds.has(f[col.trip_id])) return;
    if (kept === 0) out.write(toCSV(head, [])); // header, in source column order
    kept++;
    stopIds.add(own(f[col.stop_id]));
    out.write(Buffer.from(line + "\n")); // Buffer = a copy, does not pin the source chunk
  }, (bad) => {
    if (bad.split(/[",]+/).some((token) => tripIds.has(token))) kvDropped++;
  });
  await new Promise((resolve, reject) => { out.on("error", reject); out.end(resolve); });
  if (kvDropped > 0) {
    throw new Error(`stop_times.txt: ${kvDropped} radek(u) MHD KV je poskozenych (malformed) — ${malformedReport(malformed)}`);
  }
  log(`FILTR: stop_times — precteno ${stopTimesInfo.total} radku, ponecheno ${kept}, zastavek pouzitych ${stopIds.size}`);
  if (kept === 0) throw new Error("Stream filtr stop_times.txt neponechal zadny radek.");

  const stops = [];
  const stopsInfo = await stream("stops.txt", ["stop_id", "stop_name", "stop_lat", "stop_lon"], (f, col) => {
    if (stopIds.has(f[col.stop_id])) stops.push(f.map(own));
  });
  log(`FILTR: stops pouzite v MHD KV = ${stops.length}`);

  const calendar = [];
  for (const [serviceId, row] of calendarRows) if (keptServices.has(serviceId)) calendar.push(row);
  const calendarDates = [];
  for (const serviceId of keptServices) {
    const service = services.get(serviceId);
    for (const d of service.add) calendarDates.push([serviceId, d, "1"]);
    for (const d of service.rem) calendarDates.push([serviceId, d, "2"]);
  }
  log(`FILTR: calendar = ${calendar.length}, calendar_dates = ${calendarDates.length}`);

  fs.mkdirSync(kvDir, { recursive: true });
  fs.writeFileSync(path.join(kvDir, "routes.txt"), toCSV(routesInfo.head, routes));
  fs.writeFileSync(path.join(kvDir, "trips.txt"), toCSV(tripsInfo.head, trips));
  fs.writeFileSync(path.join(kvDir, "stops.txt"), toCSV(stopsInfo.head, stops));
  fs.writeFileSync(path.join(kvDir, "calendar.txt"), toCSV(calendarInfo.head, calendar));
  fs.writeFileSync(path.join(kvDir, "calendar_dates.txt"), toCSV(["service_id", "date", "exception_type"], calendarDates));
  fs.copyFileSync(stopTimesTmp, path.join(kvDir, "stop_times.txt"));
  log(`OK, ${path.relative(ROOT, kvDir)} prepsano.`);

  return { trips: trips.length, allTrips: allTrips.length, malformed };
}

// Summary line with the malformed rows per file of the source feed.
function malformedReport(malformed) {
  const list = Object.entries(malformed).map(([file, n]) => `${file}: ${n}`);
  return `malformed CSV rows skipped: ${list.length ? list.join(", ") : "none"}`;
}

// --- guard -----------------------------------------------------------------

// Stops the source has no position for (build_network.js writes null).
function stopsWithoutGps(net) {
  return Object.values(net.stops).filter((s) => s.lat === null && s.lon === null);
}

// Structural problems that would break the app.
function integrityErrors(net) {
  for (const key of ["meta", "stops", "patterns", "trips", "services"]) {
    if (!net || !net[key] || typeof net[key] !== "object") return [`network.json: missing "${key}"`];
  }
  const errors = [];
  for (const [pid, p] of Object.entries(net.patterns)) {
    if (!Array.isArray(p.stops) || !Array.isArray(p.off) || p.off.length !== p.stops.length) errors.push(`pattern ${pid}: off/stops length`);
    else if (p.stops.some((s) => !net.stops[s])) errors.push(`pattern ${pid}: unknown stop`);
  }
  for (const [pid, trips] of Object.entries(net.trips)) {
    const p = net.patterns[pid];
    if (!p) { errors.push(`trips: unknown pattern ${pid}`); continue; }
    for (const t of trips) {
      if (!net.services[t[1]]) errors.push(`pattern ${pid}: trip with unknown service ${t[1]}`);
      if (t[2] && t[2].length !== p.stops.length) errors.push(`pattern ${pid}: trip offsets length`);
    }
  }
  const { latMin, latMax, lonMin, lonMax } = GUARD.box;
  const noGps = stopsWithoutGps(net);
  if (noGps.length > GUARD.maxNoGpsRatio * Object.keys(net.stops).length) {
    errors.push(`${noGps.length} of ${Object.keys(net.stops).length} stops have no coordinates`);
  }
  for (const s of Object.values(net.stops)) {
    if (s.lat === null && s.lon === null) continue;
    if (!(s.lat >= latMin && s.lat <= latMax && s.lon >= lonMin && s.lon <= lonMax)) {
      errors.push(`stop "${s.n}": coordinates ${s.lat},${s.lon} outside the KV area`);
    }
  }
  return errors.length > 5 ? [...errors.slice(0, 5), `... and ${errors.length - 5} more integrity errors`] : errors;
}

// Lines and stops that have at least one trip on any of the dates.
function servedOn(net, dates) {
  const active = new Set();
  for (const d of dates) for (const id of activeServicesOn(net, d)) active.add(id);
  const lines = new Set(), stops = new Set();
  for (const [pid, trips] of Object.entries(net.trips)) {
    if (!trips.some((t) => active.has(t[1]))) continue;
    lines.add(net.patterns[pid].line);
    for (const s of net.patterns[pid].stops) stops.add(s);
  }
  return { lines, stops };
}

function countsOf(net) {
  return {
    lines: net.meta.lines.length,
    stops: Object.keys(net.stops).length,
    patterns: Object.keys(net.patterns).length,
    trips: Object.values(net.trips).reduce((n, t) => n + t.length, 0),
    services: Object.keys(net.services).length,
  };
}

// New build vs. the previous one. `prev` may be null (first build) or have the old schema.
function runChecks(prev, net, sizeBytes, today, { acceptDrop = false } = {}) {
  const failures = integrityErrors(net);
  const warnings = [];
  if (sizeBytes < GUARD.minBytes || sizeBytes > GUARD.maxBytes) {
    failures.push(`file size ${(sizeBytes / 1024).toFixed(0)} KB outside ${GUARD.minBytes / 1024}–${GUARD.maxBytes / 1024} KB`);
  }
  if (failures.length > 0) return { failures, warnings, perDay: [], counts: null };

  const noGps = stopsWithoutGps(net).map((s) => s.n);
  if (noGps.length) warnings.push(`stops without coordinates (add them to COORD_OVERRIDES): ${noGps.join(", ")}`);

  const perDay = dateRange(today, addDays(today, 6)).map((date) => ({
    date,
    prev: prev ? tripCountOn(prev, date) : null,
    next: tripCountOn(net, date),
  }));
  const dropped = perDay.filter((x) => x.prev > 0 && x.next < GUARD.minDayRatio * x.prev);
  if (dropped.length) {
    const detail = `trips dropped below ${GUARD.minDayRatio * 100} % of the previous build on: ${dropped.map((x) => `${x.date} (${x.prev} -> ${x.next})`).join(", ")}`;
    if (acceptDrop) warnings.push(`like-for-like drop accepted by manual run — ${detail}`);
    else failures.push(detail);
  }
  if (perDay[0].prev > 0 && perDay[0].next === 0) failures.push(`no trips today (${today}) although the previous build has ${perDay[0].prev}`);

  const { validUntil } = dataRange(net);
  // Replacing data with a build that has nothing from today on would only throw away the
  // weeks the app uses as its "orientační" fallback.
  if (!validUntil || validUntil < today) failures.push(`the source has no timetable from today on (valid until ${validUntil})`);
  else if (validUntil < addDays(today, GUARD.warnValidDays)) warnings.push(`timetable is valid only until ${validUntil}`);

  if (prev) {
    const twoWeeks = dateRange(today, addDays(today, 13));
    const before = servedOn(prev, twoWeeks), after = servedOn(net, twoWeeks);
    const lost = [...before.lines].filter((l) => !after.lines.has(l));
    if (lost.length) warnings.push(`lines running in the previous build but not in the new one (next 14 days): ${lost.join(", ")}`);
    if (after.stops.size < GUARD.warnStopRatio * before.stops.size) {
      warnings.push(`served stops dropped: ${before.stops.size} -> ${after.stops.size}`);
    }
  }
  if (net.meta.lines.length < GUARD.warnMinLines) warnings.push(`only ${net.meta.lines.length} lines`);

  return { failures, warnings, perDay, counts: countsOf(net) };
}

// How long the timetable still lasts: `expired` = nothing from today on,
// `expiring` = it ends less than GUARD.expiringDays days from today.
function expiryStatus(net, today) {
  const { validUntil } = dataRange(net);
  return {
    validUntil,
    expired: !validUntil || validUntil < today,
    expiring: !validUntil || validUntil < addDays(today, GUARD.expiringDays),
  };
}

// --- source outage ---------------------------------------------------------

function isOutage(curlExit, httpStatus) {
  if (curlExit === 22) return httpStatus >= 500 && httpStatus <= 599;
  return OUTAGE_CURL_EXITS.includes(curlExit);
}

// May the run pass although the source is down? Yes while our data is usable and the last
// successful check is at most GUARD.maxOutageDays calendar days (Prague) old — the same rule
// as the app's "not refreshed" banner (renderStaleBanner in index.html).
function outageDecision(net, state, today) {
  if (!net) return { tolerate: false, reason: "data/network.json is missing or unreadable" };
  const expiry = expiryStatus(net, today);
  if (expiry.expired) return { tolerate: false, reason: `data expired on ${expiry.validUntil}` };
  const lastChecked = state && (state.lastChecked || state.updatedAt);
  const instant = new Date(lastChecked || NaN);
  if (isNaN(instant)) return { tolerate: false, reason: "age of the data unknown (no valid lastChecked or updatedAt)" };
  const checkedDate = pragueDate(instant);
  const lastFreshDay = addDays(checkedDate, GUARD.maxOutageDays);
  if (lastFreshDay < today) {
    return { tolerate: false, reason: `last successful check ${lastChecked} is more than ${GUARD.maxOutageDays} days old` };
  }
  // Expired data ends the tolerance too, whichever comes first.
  const lastDay = lastFreshDay < expiry.validUntil ? lastFreshDay : expiry.validUntil;
  return { tolerate: true, lastChecked, failsFrom: addDays(lastDay, 1), expiry };
}

function reportText(net, result, sizeBytes) {
  const ok = result.failures.length === 0;
  const out = [`## update-data: ${ok ? "PASS" : "FAIL"}`, ""];
  if (result.counts) {
    const c = result.counts;
    out.push(`- window: ${net.meta.windowStart} – valid until ${net.meta.validUntil}`);
    out.push(`- lines ${c.lines}, stops ${c.stops}, patterns ${c.patterns}, trips ${c.trips}, services ${c.services}, size ${(sizeBytes / 1024).toFixed(0)} KB`);
    out.push("", "| date | previous | new |", "|---|---|---|");
    for (const x of result.perDay) out.push(`| ${x.date} | ${x.prev === null ? "–" : x.prev} | ${x.next} |`);
  }
  if (result.warnings.length) out.push("", "**Warnings**", ...result.warnings.map((w) => `- ${w}`));
  if (result.failures.length) out.push("", "**Failures**", ...result.failures.map((f) => `- ${f}`));
  return out.join("\n") + "\n";
}

function writeSummary(text) {
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + "\n");
}

// Read by the workflow step that opens or closes the "data-expiring" issue.
function writeOutputs({ expiring, validUntil }) {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `expiring=${expiring}\nvalid_until=${validUntil}\n`);
}

function readNetwork(file) {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function runGuard(prev, today) {
  let net;
  try {
    net = JSON.parse(fs.readFileSync(NETWORK_JSON, "utf8"));
  } catch (e) {
    const result = { failures: [`network.json neni validni JSON: ${e.message}`], warnings: [], perDay: [], counts: null };
    return { result, report: reportText(null, result, 0) };
  }
  const sizeBytes = fs.statSync(NETWORK_JSON).size;
  const result = runChecks(prev, net, sizeBytes, today, { acceptDrop: process.env.ACCEPT_DROP === "1" });

  // Same "today" as the rest of this run, even across midnight.
  const vr = spawnSync(process.execPath, [VERIFY_SCRIPT], { cwd: ROOT, encoding: "utf8", env: { ...process.env, TODAY: today } });
  console.log((vr.stdout || "") + (vr.stderr || ""));
  if (vr.status !== 0) result.failures.push("verify_network.js failed (see the log above)");

  return { result, report: reportText(net, result, sizeBytes) };
}

// --- main ------------------------------------------------------------------

function parseHeaderValue(headersText, name) {
  const re = new RegExp("^" + name + ":\\s*(.+?)\\r?$", "gim");
  let m, last = null;
  while ((m = re.exec(headersText))) last = m[1].trim();
  return last;
}

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

function isForced() {
  const flag = process.env.FORCE;
  return process.argv.includes("--force") || flag === "1" || flag === "true";
}

// Levny pre-check bez stazeni celeho ZIPu — jen HTTP HEAD hlavicky.
function headLastModified(url) {
  const r = spawnSync("curl", ["-sI", "-f", "--connect-timeout", "30", "--max-time", "60", url], { encoding: "utf8" });
  if (r.status !== 0 || !r.stdout) return null;
  return parseHeaderValue(r.stdout, "Last-Modified");
}

function readState(statePath) {
  if (!fs.existsSync(statePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(statePath, "utf8"));
  } catch {
    return null;
  }
}

// HTTP status of the last response in a curl header dump (the final one after redirects).
function lastHttpStatus(headersPath) {
  if (!fs.existsSync(headersPath)) return null;
  const all = [...fs.readFileSync(headersPath, "utf8").matchAll(/^HTTP\/\S+\s+(\d{3})/gm)];
  return all.length ? Number(all[all.length - 1][1]) : null;
}

// A tolerated outage: the run passes, but writes neither the state (its age must keep
// growing) nor the data. `source_down` keeps the workflow from closing the failure issue.
function reportOutage(error, decision) {
  const oneLine = error.replace(/\s+/g, " ").trim();
  log(`::warning::Source unavailable, tolerated until ${decision.failsFrom}: ${oneLine.replace(/%/g, "%25")}`);
  writeSummary([
    "## update-data: SOURCE UNAVAILABLE (tolerated)",
    "",
    `- ${oneLine}`,
    `- last successful check: ${decision.lastChecked}`,
    `- an outage will fail the run from: ${decision.failsFrom}`,
  ].join("\n") + "\n");
  writeOutputs(decision.expiry);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, "source_down=true\n");
}

// lastChecked changes on every successful run, so the workflow commits daily — that also
// keeps GitHub from disabling the schedule after 60 days without activity.
function writeState(state) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + "\n");
  log(`STAV: zapsano ${path.relative(ROOT, STATE_PATH)}`);
}

async function main() {
  const t0 = Date.now();
  const seconds = () => ((Date.now() - t0) / 1000).toFixed(1);
  const today = todayStr(); // computed once for the whole run

  if (isForced()) {
    log("PRE-CHECK: preskoceno (--force/FORCE) — stahuji vzdy.");
  } else {
    log(`PRE-CHECK: HEAD ${SRC_URL} ...`);
    const remoteLM = headLastModified(SRC_URL);
    if (!remoteLM) {
      log("PRE-CHECK: Last-Modified se nepodarilo zjistit (HEAD selhal nebo hlavicka chybi) — pokracuji stazenim, at se pipeline nezasekne.");
    } else {
      const state = readState(STATE_PATH);
      const current = readNetwork(NETWORK_JSON); // unreadable -> do not skip, build again
      if (state && state.lastModified === remoteLM && current) {
        const expiry = expiryStatus(current, today);
        if (expiry.expired) {
          // Nothing to rebuild, but a "successful" run would hide that the app has no timetable.
          log(`PRE-CHECK: zdroj beze zmeny a data expired on ${expiry.validUntil}`);
          writeSummary(`## update-data: FAIL\n\n- data expired on ${expiry.validUntil}\n- source unchanged, Last-Modified: ${remoteLM}\n`);
          process.exitCode = 1;
          return;
        }
        log(`PRE-CHECK: zdroj beze zmeny (Last-Modified: ${remoteLM}) — preskoceno, nestahuji.`);
        writeOutputs(expiry);
        writeState({ ...state, lastChecked: new Date().toISOString() });
        writeSummary(`## update-data: source unchanged\n\n- Last-Modified: ${remoteLM}\n`);
        log(`\nCELKEM: preskoceno za ${seconds()} s.`);
        return;
      }
      log(`PRE-CHECK: zdroj zmenen (${(state && state.lastModified) || "(zadny predchozi stav)"} -> ${remoteLM}) — pokracuji.`);
    }
  }

  rmrf(TMP_DIR);
  fs.mkdirSync(TMP_DIR, { recursive: true });

  const rollback = () => {
    if (fs.existsSync(NETWORK_BACKUP)) {
      fs.copyFileSync(NETWORK_BACKUP, NETWORK_JSON);
      log("ROLLBACK: puvodni data/network.json obnoveno.");
    }
  };

  let csvNote = null;
  try {
    log(`STAHUJI ${SRC_URL} ...`);
    const dl = spawnSync(
      "curl",
      ["-sSL", "-f", "--retry", "2", "--connect-timeout", "30", "--max-time", "540", "--retry-max-time", "540", "-D", HEADERS_PATH, "-o", ZIP_PATH, SRC_URL],
      { encoding: "utf8" }
    );
    if (dl.status !== 0 || !fs.existsSync(ZIP_PATH)) {
      const error = `Stazeni ZIPu selhalo (curl exit ${dl.status}): ${dl.stderr || ""}`;
      if (!isOutage(dl.status, lastHttpStatus(HEADERS_PATH))) throw new Error(error);
      const decision = outageDecision(readNetwork(NETWORK_JSON), readState(STATE_PATH), today);
      if (!decision.tolerate) throw new Error(`${error.trim()}\n- outage not tolerated: ${decision.reason}`);
      reportOutage(error, decision);
      rmrf(TMP_DIR);
      return;
    }
    const zipSize = fs.statSync(ZIP_PATH).size;
    if (zipSize < 10 * 1024 * 1024) {
      throw new Error(`Stazeny ZIP je podezrele maly (${zipSize} B) — pravdepodobne chyba/HTML misto dat.`);
    }
    const lastModified = parseHeaderValue(fs.readFileSync(HEADERS_PATH, "utf8"), "Last-Modified");
    log(`OK, ZIP ${(zipSize / 1024 / 1024).toFixed(1)} MB, Last-Modified: ${lastModified}`);

    const extractor = detectExtractor();
    log(`Extraktor: ${extractor}`);

    const windowStart = defaultWindowStart(today); // computed once, handed to the build
    csvNote = malformedReport((await filterFeed(extractor, ZIP_PATH, windowStart, KV_DIR, TMP_DIR)).malformed);

    const prev = readNetwork(NETWORK_JSON);
    if (fs.existsSync(NETWORK_JSON)) fs.copyFileSync(NETWORK_JSON, NETWORK_BACKUP);

    log("BUILD: spoustim build_network.js ...");
    const buildArgs = [BUILD_SCRIPT, `--window-start=${windowStart}`, `--source-url=${SRC_URL}`, `--zip-bytes=${zipSize}`];
    if (lastModified) buildArgs.push(`--last-modified=${lastModified}`);
    const build = spawnSync(process.execPath, buildArgs, { cwd: ROOT, encoding: "utf8" });
    console.log((build.stdout || "") + (build.stderr || ""));
    if (build.status !== 0) {
      throw new Error(`build_network.js selhal (exit ${build.status}): ${build.stderr || ""}`);
    }

    log("\n=== GUARD ===");
    const { result, report } = runGuard(prev, today);
    log(report + "\n- " + csvNote);
    writeSummary(`${report}\n- ${csvNote}`);
    log(`MEMORY: update_data.js peak RSS ${Math.round(process.resourceUsage().maxRSS / 1024)} MB`);

    if (result.failures.length > 0) {
      // Restore whatever was there before, even if it could not be parsed; delete the
      // rejected build only when there was no file at all.
      if (fs.existsSync(NETWORK_BACKUP)) rollback();
      else fs.rmSync(NETWORK_JSON, { force: true });
      rmrf(TMP_DIR);
      log(`\nCELKEM: SELHALO za ${seconds()} s.`);
      process.exitCode = 1;
      return;
    }

    const now = new Date().toISOString();
    writeState({ lastModified, size: zipSize, updatedAt: now, lastChecked: now, counts: result.counts });
    writeOutputs(expiryStatus(readNetwork(NETWORK_JSON), today));

    rmrf(TMP_DIR);
    log(`\nCELKEM: OK za ${seconds()} s. Guard prosel, data/network.json aktualizovano.`);
  } catch (e) {
    console.error("\nCHYBA:", e.message);
    writeSummary(`## update-data: FAIL\n\n- ${e.message}\n${csvNote ? `- ${csvNote}\n` : ""}`);
    rollback();
    rmrf(TMP_DIR);
    process.exitCode = 1;
  }
}

module.exports = { parseCsvLine, streamCSV, detectExtractor, filterFeed, integrityErrors, runChecks, reportText, expiryStatus, isOutage, outageDecision };

if (require.main === module) main();
