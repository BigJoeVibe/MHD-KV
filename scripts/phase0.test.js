// Phase 0 tests: night-trip calendar, data coverage / fallback day, canonical services,
// guard, CSV parsing. Synthetic fixtures plus checks against the frozen network fixture with
// dates derived from the data. Run: node scripts/phase0.test.js  (exit code 1 on any failure)

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const T = require("./timetable.js");
const J = require("./journey.js");
const { parseCsvLine, runChecks, expiryStatus } = require("./update_data.js");
const { coLocatedGroups } = require("./routing.js");
const { weekdayIndex, dateRange } = require("./pipeline_dates.js");

let failed = 0;
let passed = 0;
function check(condition, msg) {
  if (condition) passed++;
  else { failed++; process.exitCode = 1; }
  console.log(`${condition ? "PASS" : "FAIL"}: ${msg}`);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// --- CSV -------------------------------------------------------------------
console.log("--- CSV ---");
check(same(parseCsvLine('"a","b,c",""'), ["a", "b,c", ""]), "quoted fields with a comma and an empty value");
check(same(parseCsvLine('trip_id,arrival_time,stop_id'), ["trip_id", "arrival_time", "stop_id"]), "unquoted header");
check(same(parseCsvLine('"x ""y""","z"'), ['x "y"', "z"]), "escaped quotes");
check(same(parseCsvLine('"a",5,"d"'), ["a", "5", "d"]), "mixed quoted and unquoted");

// --- Night trips use the next day's calendar (synthetic) -------------------
console.log("\n--- Night trips: synthetic ---");
const FRI = "20260102", SAT = "20260103";
const range = { s: "20251229", e: "20260111", add: [], rem: [] };
const stop = (n) => ({ n, lat: 50.2, lon: 12.8 });
const night = {
  meta: {},
  stops: { A: stop("A"), B: stop("B"), C: stop("C") },
  patterns: {
    P1: { line: 1, headsign: "B", stops: ["A", "B"], off: [0, 10] },
    P2: { line: 2, headsign: "C", stops: ["B", "C"], off: [0, 10] },
  },
  trips: {
    // 04:37 and 06:55 run Mon-Fri only, 05:10 runs Sat/Sun only
    P1: [[277, "WD"], [310, "WE"], [415, "WE"]],
    P2: [[292, "WD"], [325, "WE"], [430, "WE"]],
  },
  services: { WD: { d: [1, 1, 1, 1, 1, 0, 0], ...range }, WE: { d: [0, 0, 0, 0, 0, 1, 1], ...range } },
};
const deps = (rows) => rows.map((r) => r.depMin);
check(same(deps(T.nextDepartures(night, "A", FRI, 1380, { limit: 10 })), [1750, 1855]),
  "board Fri 23:00 shows Saturday's 05:10 and 06:55, not the Mon-Fri 04:37");
check(same(deps(T.nextDepartures(night, "A", SAT, 1380, { limit: 10 })), [1750, 1855]),
  "board Sat 23:00 uses Sunday's calendar");
check(same(deps(T.nextDepartures(night, "A", "20260101", 1380, { limit: 10 })), [1717]),
  "board Thu 23:00 uses Friday's calendar");
const direct = J.planJourney(night, "A", "B", { date: FRI, nowMin: 1380, windowMin: 600 });
check(same(deps(direct), [1750, 1855]), "planJourney direct: only Saturday's rides");
check(direct.some((r) => r.depMin === 1855 && r.arrMin === 1865), "06:55 -> 07:05 keeps both times on the next day");
check(same(deps(J.planBoard(night, "A", "B", { date: FRI, nowMin: 1380 })), [1750, 1855]), "planBoard: only Saturday's rides");
const viaB = J.planJourney(night, "A", "C", { date: FRI, nowMin: 1380, windowMin: 600 });
check(viaB.length > 0 && viaB.every((r) => r.legs[0].depMin !== 1717 && r.legs[1].depMin !== 1732),
  `transfer rides never use a Mon-Fri trip after Friday midnight (${viaB.length} rides)`);
const evening = J.planJourney(night, "A", "C", { date: "20260101", nowMin: 480, windowMin: 1440 });
check(evening.length > 0 && evening[0].legs[0].depMin === 1717,
  "transfer rolled to the next morning is checked against that day (Thu 08:00 -> Fri 04:37)");

// --- Night trips: real data ------------------------------------------------
console.log("\n--- Night trips: network fixture ---");
const { net } = require("./fixtures/load.js");
const { windowStart, validUntil } = T.dataRange(net);
const firstDay = windowStart || T.addDays(validUntil, -27);
const friday = dateRange(firstDay, T.addDays(validUntil, -1)).find((d) => weekdayIndex(d) === 4);

if (!friday) {
  console.log("WARN: SKIP — no Friday with a following day inside the data");
} else {
  const saturday = T.addDays(friday, 1);
  const onFri = T.activeServicesOn(net, friday), onSat = T.activeServicesOn(net, saturday);
  let onlyFriday = 0, onlySaturday = 0, mismatched = 0;
  for (const stopId in net.stops) {
    const expected = [];
    for (const pid in net.patterns) {
      const p = net.patterns[pid];
      const i = p.stops.indexOf(stopId);
      if (i === -1 || i === p.stops.length - 1) continue;
      for (const t of net.trips[pid]) {
        const raw = t[0] + (t[2] || p.off)[i];
        if (raw < 420) {
          if (onSat.has(t[1])) expected.push(`${pid}|${raw + 1440}`);
          if (onSat.has(t[1]) && !onFri.has(t[1])) onlySaturday++;
          if (onFri.has(t[1]) && !onSat.has(t[1])) onlyFriday++;
        } else if (raw >= 1440 && onFri.has(t[1])) {
          expected.push(`${pid}|${raw}`); // Friday's own trip running past midnight
        }
      }
    }
    const got = T.nextDepartures(net, stopId, friday, 1380, { limit: 100000 })
      .filter((r) => r.depMin >= 1440).map((r) => `${r.patternId}|${r.depMin}`);
    if (!same(got.sort(), expected.sort())) mismatched++;
  }
  console.log(`INFO: Friday ${friday}: early departures only on Friday ${onlyFriday}, only on Saturday ${onlySaturday}`);
  check(onlyFriday > 0 && onlySaturday > 0, "the data does distinguish the two mornings (test is meaningful)");
  check(mismatched === 0, `board after midnight equals Saturday's timetable at every stop (${mismatched} stops differ)`);

  // Every leg planned across midnight must be backed by a trip running on that day.
  // (loop patterns pass the same stop twice, so every occurrence counts)
  const backed = (leg) => {
    const p = net.patterns[leg.patternId];
    return p.stops.some((s, i) => s === leg.from && net.trips[leg.patternId].some((t) => [0, 1, 2].some((k) =>
      t[0] + (t[2] || p.off)[i] === leg.depMin - k * 1440 && T.activeServicesOn(net, T.addDays(friday, k)).has(t[1]))));
  };
  const pairs = [];
  for (const pid in net.patterns) {
    const p = net.patterns[pid];
    const early = net.trips[pid].find((t) => t[0] < 420 && onSat.has(t[1]) && !onFri.has(t[1]));
    if (early && p.stops[0] !== p.stops[p.stops.length - 1]) pairs.push({ from: p.stops[0], to: p.stops[p.stops.length - 1], pid, trip: early });
  }
  let missing = 0, unbacked = 0, rides = 0;
  for (const pair of pairs.slice(0, 12)) {
    const journeys = J.planJourney(net, pair.from, pair.to, { date: friday, nowMin: 1380, windowMin: 600, limit: 200 });
    const wanted = pair.trip[0] + 1440;
    if (!journeys.some((r) => r.depMin === wanted)) missing++;
    const board = J.planBoard(net, pair.from, pair.to, { date: friday, nowMin: 1380 });
    for (const r of [...journeys, ...board]) {
      rides++;
      if (!r.legs.every(backed)) unbacked++;
    }
  }
  check(pairs.length > 0, `found ${pairs.length} routes with a Saturday-only early ride`);
  check(missing === 0, `planJourney on Friday 23:00 shows those Saturday rides (${missing} missing)`);
  check(unbacked === 0, `planJourney/planBoard: all ${rides} rides run on their calendar day (${unbacked} do not)`);
}

// --- Memoized active services ---------------------------------------------
console.log("\n--- activeServicesOn ---");
const probe = windowStart || validUntil;
const fresh = Object.keys(net.services).filter((id) => T.isServiceActive(net.services[id], probe));
check(same([...T.activeServicesOn(net, probe)], fresh), "memoized result equals a fresh computation");
check(T.activeServicesOn(net, probe) === T.activeServicesOn(net, probe), "same Set is returned for the same date");

// --- Coverage and fallback day (synthetic) ---------------------------------
console.log("\n--- Data coverage ---");
// Window 2026-12-04 .. 2026-12-31; Friday 25 Dec is a holiday with a single trip.
const year = {
  meta: { windowStart: "20261204", validUntil: "20261231" },
  stops: {}, patterns: {},
  services: {
    WD: { d: [1, 1, 1, 1, 1, 0, 0], s: "20261204", e: "20261231", add: [], rem: ["20261225"] },
    HOL: { d: [0, 0, 0, 0, 0, 0, 0], s: "20261225", e: "20261225", add: ["20261225"], rem: [] },
  },
  trips: { P: [[480, "WD"], [500, "WD"], [520, "WD"], [540, "WD"], [600, "HOL"]] },
};
check(T.referenceDate(year, "20270101") === "20261218", "Friday after the data -> last normal Friday, not 25 Dec");
check(T.referenceDate(year, "20270104") === "20261228", "Monday after the data -> last Monday");
check(T.referenceDate(year, "20270102") === null, "no Saturday traffic in the data -> no stand-in day");
check(same(T.dateCoverage(year, "20261203"), { status: "tooOld", date: null, validUntil: "20261231" }), "before the window -> tooOld");
check(same(T.dateCoverage(year, "20261204"), { status: "ok", date: "20261204", validUntil: "20261231" }), "first day of the window -> ok");
check(same(T.dateCoverage(year, "20261231"), { status: "ok", date: "20261231", validUntil: "20261231" }), "validUntil itself -> ok");
check(same(T.dateCoverage(year, "20270101"), { status: "beyond", date: "20261218", validUntil: "20261231" }), "after validUntil -> beyond + stand-in day");
check(T.dateCoverage(year, "NaNNaNNaN").status === "ok", "an unreadable date is left alone");
const oldShape = { meta: {}, services: { x: { d: null, s: null, e: null, add: ["20270105"], rem: [] }, y: { d: [1, 1, 1, 1, 1, 1, 1], s: "20200101", e: "20261231", add: [], rem: [] } }, trips: {} };
check(same(T.dataRange(oldShape), { windowStart: null, validUntil: "20270105" }), "old data without meta: validUntil derived, no windowStart");

// --- Canonical services (build on a synthetic feed) -------------------------
console.log("\n--- build_network.js ---");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mhdkv-build-"));
try {
  const dir = path.join(tmp, "data_raw", "kv_gtfs");
  fs.mkdirSync(dir, { recursive: true });
  const write = (name, rows) => fs.writeFileSync(path.join(dir, name), rows.join("\n") + "\n");
  write("routes.txt", ["route_id,route_short_name", "R1,425001", "R2,425002"]);
  write("trips.txt", ["route_id,service_id,trip_id,trip_headsign,direction_id",
    "R1,weekly,t1,B,0", "R1,listed,t2,B,0", "R2,history,t3,B,0", "R1,sundays,t4,B,0"]);
  write("stops.txt", ["stop_id,stop_name,stop_lat,stop_lon", "a,A,50.2,12.8", "b,B,0,0", "old,Old,50.22,12.82"]);
  write("stop_times.txt", ["trip_id,arrival_time,departure_time,stop_id,stop_sequence",
    "t1,08:00:00,08:00:00,a,0", "t1,08:10:00,08:10:00,b,1", "t2,09:00:00,09:00:00,a,0", "t2,09:10:00,09:10:00,b,1",
    "t3,10:00:00,10:00:00,old,0", "t3,10:10:00,10:10:00,b,1", "t4,11:00:00,11:00:00,a,0", "t4,11:10:00,11:10:00,b,1"]);
  write("calendar.txt", ["service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date",
    "weekly,1,1,1,1,1,0,0,20250101,20260116", "history,1,1,1,1,1,1,1,20200101,20251231", "sundays,0,0,0,0,0,0,1,20260101,20260118"]);
  // "listed" runs on exactly the same days as "weekly" inside the window, written date by date
  const listed = dateRange("20251229", "20260116").filter((d) => weekdayIndex(d) < 5);
  write("calendar_dates.txt", ["service_id,date,exception_type", ...listed.map((d) => `listed,${d},1`), "weekly,20250601,2"]);

  const build = spawnSync(process.execPath, [path.join(__dirname, "build_network.js"), "--window-start=20260101"], { cwd: tmp, encoding: "utf8" });
  check(build.status === 0, `build succeeds ${build.status === 0 ? "" : build.stderr}`);
  const out = JSON.parse(fs.readFileSync(path.join(tmp, "data", "network.json"), "utf8"));
  check(out.meta.schema === 2 && out.meta.windowStart === "20260101" && out.meta.validUntil === "20260118",
    `meta: window ${out.meta.windowStart} - ${out.meta.validUntil}`);
  check(Object.keys(out.services).length === 2, `identical calendars are merged (${Object.keys(out.services).join(", ")})`);
  check(same(out.meta.lines, [1]) && !Object.values(out.stops).some((s) => s.n === "Old"), "the history-only trip, its line and stop are gone");
  const noGps = Object.values(out.stops).find((s) => s.n === "B");
  check(noGps.lat === null && noGps.lon === null, "a stop at 0,0 in the source gets null coordinates");
  const dates = Object.values(out.services).flatMap((s) => [s.s, s.e, ...s.add, ...s.rem]);
  check(dates.every((d) => d >= "20260101" && d <= "20260118"), "no service date outside the window");
  check(T.tripCountOn(out, "20260102") === 2 && T.tripCountOn(out, "20260103") === 0 && T.tripCountOn(out, "20260104") === 1,
    "trip counts: Friday 2, Saturday 0, Sunday 1");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

// --- Guard -------------------------------------------------------------------
console.log("\n--- Guard ---");
const TODAY = "20261210";
function fakeNet(tripCount, end = "20270131", extraStop) {
  const trips = Array.from({ length: tripCount }, (_, i) => [300 + i, "C0"]);
  return {
    meta: { lines: Array.from({ length: 20 }, (_, i) => i + 1), windowStart: "20261203", validUntil: end },
    stops: { A: stop("A"), B: extraStop || stop("B") },
    patterns: { P: { line: 1, headsign: "B", stops: ["A", "B"], off: [0, 5] } },
    trips: { P: trips },
    services: { C0: { d: [1, 1, 1, 1, 1, 1, 1], s: "20261203", e: end, add: [], rem: [] } },
  };
}
const KB = 1024;
const failures = (prev, next, size = 100 * KB, today = TODAY) => runChecks(prev, next, size, today).failures;
check(failures(fakeNet(100), fakeNet(100)).length === 0, "same data passes");
check(failures(null, fakeNet(100)).length === 0, "first build without a previous file passes");
check(failures(fakeNet(100), fakeNet(70)).length === 0, "70 % of the previous trips still passes");
check(failures(fakeNet(100), fakeNet(69)).some((f) => f.includes("dropped")), "69 % fails");
check(failures(fakeNet(100), fakeNet(0)).some((f) => f.includes("no trips today")), "empty today fails");
check(failures(fakeNet(100, "20261201"), fakeNet(100)).length === 0, "dates the previous build did not cover are skipped");
check(failures(fakeNet(100), fakeNet(100), 10 * KB).length === 1, "too small file fails");
check(failures(fakeNet(100), fakeNet(100), 2000 * KB).length === 1, "too large file fails");
check(failures(null, fakeNet(5, "20270131", { n: "Zero", lat: 0, lon: 0 })).length === 1, "stop at 0,0 fails");

// A few stops without a position warn; many of them mean a broken source.
const manyStops = (withoutGps) => {
  const net = fakeNet(5);
  for (let i = 0; i < 18; i++) net.stops[`X${i}`] = i < withoutGps ? { n: `X${i}`, lat: null, lon: null } : stop(`X${i}`);
  return net;
};
const noPosition = runChecks(null, manyStops(2), 100 * KB, TODAY);
check(noPosition.failures.length === 0 && noPosition.warnings.some((w) => w.includes("X0, X1")), "2 of 20 stops without coordinates only warn, by name");
check(failures(null, manyStops(3)).some((f) => f.includes("no coordinates")), "3 of 20 stops without coordinates fail");
check(coLocatedGroups({ stops: { A: { n: "A", lat: null, lon: null }, B: { n: "B", lat: null, lon: null } } }).length === 0,
  "stops without coordinates are never the same place");

const broken = fakeNet(3);
broken.trips.P[0] = [300, "C9"];
check(failures(null, broken).length === 1, "trip with an unknown service fails");
broken.trips.P[0] = [300, "C0", [0]];
check(failures(null, broken).length === 1, "trip offsets of the wrong length fail");
check(failures(null, fakeNet(5, "20261209")).some((f) => f.includes("from today on")), "nothing from today on fails");
const soon = runChecks(null, fakeNet(5, "20261220"), 100 * KB, TODAY);
check(soon.failures.length === 0 && soon.warnings.some((w) => w.includes("valid only until")), "short validity warns but does not block");

// --- Expiry ------------------------------------------------------------------
console.log("\n--- Expiry ---");
const endsOn = (offset) => expiryStatus(fakeNet(5, T.addDays(TODAY, offset)), TODAY);
check(endsOn(6).expiring && !endsOn(6).expired, "ends in 6 days -> expiring");
check(!endsOn(7).expiring, "ends in 7 days -> not yet expiring");
check(!endsOn(0).expired && endsOn(-1).expired && endsOn(-1).expiring, "last day is still valid, the day after is expired");

// The "source unchanged" path of the real script, run in a temporary copy. A preload
// answers the HTTP HEAD request, so nothing is downloaded.
function runSkip(validUntil) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mhdkv-skip-"));
  try {
    fs.mkdirSync(path.join(dir, "scripts"));
    fs.mkdirSync(path.join(dir, "data"));
    for (const f of ["update_data.js", "pipeline_dates.js", "timetable.js", "routing.js"]) {
      fs.copyFileSync(path.join(__dirname, f), path.join(dir, "scripts", f));
    }
    fs.writeFileSync(path.join(dir, "stub.js"), `
      const cp = require("child_process");
      const real = cp.spawnSync;
      cp.spawnSync = (cmd, ...rest) => cmd === "curl"
        ? { status: 0, stdout: "HTTP/2 200\\r\\nlast-modified: SAME\\r\\n\\r\\n", stderr: "" }
        : real(cmd, ...rest);`);
    const file = (...p) => path.join(dir, ...p);
    fs.writeFileSync(file("data", "network.json"), JSON.stringify(fakeNet(5, validUntil)));
    fs.writeFileSync(file("data", "data_source_state.json"), JSON.stringify({ lastModified: "SAME" }));
    const run = spawnSync(process.execPath, ["-r", file("stub.js"), file("scripts", "update_data.js")], {
      encoding: "utf8",
      env: { ...process.env, FORCE: "", TODAY, GITHUB_OUTPUT: file("output.txt"), GITHUB_STEP_SUMMARY: file("summary.md") },
    });
    const read = (...p) => (fs.existsSync(file(...p)) ? fs.readFileSync(file(...p), "utf8") : "");
    return {
      status: run.status,
      output: read("output.txt"),
      summary: read("summary.md"),
      state: JSON.parse(read("data", "data_source_state.json")),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const expired = runSkip("20261209");
check(expired.status === 1 && expired.summary.includes("data expired on 20261209"), `source unchanged + expired data -> exit code ${expired.status}`);
check(!expired.state.lastChecked && expired.output === "", "the failed run writes neither the state file nor outputs");
const ending = runSkip("20261216");
check(ending.status === 0 && ending.output === "expiring=true\nvalid_until=20261216\n" && Boolean(ending.state.lastChecked),
  "source unchanged, ends in 6 days -> success, expiring=true");
const fine = runSkip("20261217");
check(fine.status === 0 && fine.output === "expiring=false\nvalid_until=20261217\n", "source unchanged, ends in 7 days -> expiring=false");

console.log(`\n=== PASS: ${passed}, FAIL: ${failed} ===`);
