// Phase 1 tests of the core and the data pipeline: trips after midnight, the last data
// evening, Prague time, the CSV reader, the guard and the build's optional columns.
// Run: node scripts/phase1.test.js  (exit code 1 on any failure)

const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const { spawnSync } = require("child_process");
const T = require("./timetable.js");
const J = require("./journey.js");
const { streamCSV, detectExtractor, runChecks } = require("./update_data.js");
const { net } = require("./fixtures/load.js");

let failed = 0;
let passed = 0;
function check(condition, msg) {
  if (condition) passed++;
  else { failed++; process.exitCode = 1; }
  console.log(`${condition ? "PASS" : "FAIL"}: ${msg}`);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// --- Trips of the previous service day (synthetic) --------------------------
console.log("--- After midnight: synthetic ---");
const MON = "20260105", TUE = "20260106";
const stop = (n, lat) => ({ n, lat, lon: 12.8 });
const week = { s: "20260101", e: "20260131", add: [], rem: [] };
const late = {
  meta: {},
  stops: { A: stop("A", 50.1), B: stop("B", 50.2), C: stop("C", 50.3), D: stop("D", 50.4) },
  patterns: {
    P1: { line: 1, headsign: "C", stops: ["A", "B", "C"], off: [0, 15, 25] }, // 23:50, B 00:05, C 00:15
    P2: { line: 2, headsign: "D", stops: ["C", "D"], off: [0, 10] },          // C 00:20
  },
  trips: { P1: [[1430, "MON"]], P2: [[20, "ALL"]] },
  services: { MON: { d: [1, 0, 0, 0, 0, 0, 0], ...week }, ALL: { d: [1, 1, 1, 1, 1, 1, 1], ...week } },
};
const deps = (rows) => rows.map((r) => r.depMin);
check(same(deps(T.nextDepartures(late, "B", TUE, 0)), [5]), "board Tue 00:00 shows Monday's 23:50 trip at 00:05");
check(same(deps(T.nextDepartures(late, "B", TUE, 10)), []), "not once it has left");
check(same(deps(T.nextDepartures(late, "B", "20260107", 0)), []), "Wed 00:00: Tuesday had no such trip");
check(same(deps(T.nextDepartures(late, "B", MON, 600)), [1445]), "Monday daytime still lists it as tonight's 00:05");
const ride = J.planJourney(late, "B", "C", { date: TUE, nowMin: 0 });
check(same(ride.map((r) => [r.depMin, r.arrMin]), [[5, 15]]), "direct ride 00:05 -> 00:15 from Monday's trip");
const change = J.planJourney(late, "B", "D", { date: TUE, nowMin: 0 });
check(change.length === 1 && change[0].depMin === 5 && change[0].legs[1].depMin === 20 && change[0].arrMin === 30,
  "transfer: first leg from Monday's trip, second leg 00:20");

// --- Trips of the previous service day (fixture) ----------------------------
console.log("\n--- After midnight: network fixture ---");
// First trip in the data that is still on the road after 24:00.
function findLateTrip() {
  const { windowStart, validUntil } = T.dataRange(net);
  for (const [pid, p] of Object.entries(net.patterns)) {
    for (const trip of net.trips[pid]) {
      const offs = trip[2] || p.off;
      const i = offs.findIndex((o, k) => trip[0] + o >= 1440 && k < p.stops.length - 1);
      if (i === -1) continue;
      for (let d = windowStart; d < validUntil; d = T.addDays(d, 1)) {
        if (T.isServiceActive(net.services[trip[1]], d)) {
          return { p, from: p.stops[i], to: p.stops[p.stops.length - 1], at: trip[0] + offs[i] - 1440, next: T.addDays(d, 1) };
        }
      }
    }
  }
  return null;
}
const found = findLateTrip();
if (!found) {
  console.log("WARN: SKIP - no trip runs past midnight in this data");
} else {
  const what = `line ${found.p.line} at ${net.stops[found.from].n}, ${found.next} 00:${String(found.at).padStart(2, "0")}`;
  check(T.nextDepartures(net, found.from, found.next, 0, { limit: 100 })
    .some((r) => r.line === found.p.line && r.depMin === found.at), `board shows ${what}`);
  check(J.planJourney(net, found.from, found.to, { date: found.next, nowMin: 0 })
    .some((r) => r.depMin === found.at && r.legs[0].line === found.p.line), `planJourney finds ${what}`);
}

// --- Evening of the last data day -------------------------------------------
console.log("\n--- Last data day ---");
const ends = { meta: { windowStart: "20261203", validUntil: "20261231" } };
check(T.missingNightDate(ends, "20261231", "20261231", 18 * 60) === "20270101", "31 Dec 18:00 -> 1 Jan is missing");
check(T.missingNightDate(ends, "20261231", "20261231", 17 * 60 + 59) === null, "before 18:00 nothing is said");
check(T.missingNightDate(ends, "20261230", "20261230", 23 * 60) === null, "the evening before is complete");
check(T.missingNightDate(ends, "20261231", "20270107", 20 * 60) === "20270108", "stand-in day = last day: date after the selected one");

// --- Europe/Prague time ------------------------------------------------------
console.log("\n--- Prague time ---");
for (const tz of ["America/New_York", "Asia/Tokyo", "UTC"]) {
  const script = `const T = require(${JSON.stringify(path.join(__dirname, "timetable.js"))});
    const f = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];
    console.log(JSON.stringify([f(T.pragueTime(new Date(Date.UTC(2026, 11, 10, 23, 30)))), f(T.pragueTime(new Date(Date.UTC(2026, 6, 1, 10, 0))))]));`;
  const run = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", env: { ...process.env, TZ: tz } });
  check(run.stdout.trim() === "[[2026,12,11,0,30],[2026,7,1,12,0]]", `device in ${tz}: winter and summer time are Prague's`);
}

// --- Guard: accepted drop ----------------------------------------------------
console.log("\n--- Guard: accept_drop ---");
function fakeNet(tripCount) {
  return {
    meta: { lines: Array.from({ length: 20 }, (_, i) => i + 1), windowStart: "20261203", validUntil: "20270131" },
    stops: { A: stop("A", 50.2), B: stop("B", 50.21) },
    patterns: { P: { line: 1, headsign: "B", stops: ["A", "B"], off: [0, 5] } },
    trips: { P: Array.from({ length: tripCount }, (_, i) => [300 + i, "C0"]) },
    services: { C0: { d: [1, 1, 1, 1, 1, 1, 1], s: "20261203", e: "20270131", add: [], rem: [] } },
  };
}
const refused = runChecks(fakeNet(100), fakeNet(40), 100 * 1024, "20261210");
check(refused.failures.some((f) => f.includes("dropped")), "a drop fails by default");
const accepted = runChecks(fakeNet(100), fakeNet(40), 100 * 1024, "20261210", { acceptDrop: true });
check(accepted.failures.length === 0 && accepted.warnings.some((w) => w.startsWith("like-for-like drop accepted by manual run")),
  "accept_drop turns it into a warning");
check(runChecks(fakeNet(100), fakeNet(0), 100 * 1024, "20261210", { acceptDrop: true }).failures.length > 0,
  "an empty today still fails");

// --- Pipeline on a synthetic ZIP --------------------------------------------
// Minimal ZIP writer (stored entries), so that no tool or package is needed.
function zip(entries) {
  const locals = [], central = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const n = Buffer.from(name), data = Buffer.from(content);
    const local = Buffer.alloc(30), dir = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(zlib.crc32(data), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    local.copy(dir, 16, 14, 26); // crc, sizes
    dir.writeUInt16LE(n.length, 28);
    dir.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    central.push(dir, n);
    offset += 30 + n.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
const lines = (...rows) => rows.join("\n") + "\n";

async function csvReader(tmp) {
  console.log("\n--- CSV reader: stray quotes ---");
  const filler = Array.from({ length: 800 }, (_, i) => `"r${i}","filler value"`);
  const file = path.join(tmp, "csv.zip");
  fs.writeFileSync(file, zip([
    ["stray.txt", lines("a,b", '"1","x"', '"2","broken', '"3","y"', '"4","z"')],
    ["long.txt", lines("a,b", '"2,"broken', ...filler)],
    ["pair.txt", lines("a,b", '"1","two', 'lines"', '"2","y"')],
    ["last.txt", lines("a,b", '"1","x"', '"2","broken')],
  ]));
  const read = async (member) => {
    const rows = [], bad = [];
    const info = await streamCSV(detectExtractor(), file, member, (f) => rows.push([...f]), ["a"], (l) => bad.push(l));
    return { rows, bad, skipped: info.skipped };
  };
  const stray = await read("stray.txt");
  check(same(stray.rows.map((r) => r[0]), ["1", "3", "4"]) && stray.skipped === 1 && same(stray.bad, ['"2","broken']),
    "one broken row is dropped, the following rows are read");
  const long = await read("long.txt");
  check(long.rows.length === filler.length && long.skipped === 1, `an open quote gives up after 10 000 chars (${long.rows.length} rows kept)`);
  const pair = await read("pair.txt");
  check(same(pair.rows, [["1", "two\nlines"], ["2", "y"]]) && pair.skipped === 0, "a real two-line value is still one record");
  const last = await read("last.txt");
  check(last.rows.length === 1 && last.skipped === 1, "a broken last row is counted");
}

// The whole update_data.js in a temporary copy of the project; a preload replaces curl.
function runUpdate(tmp, name, stopTimes) {
  const dir = path.join(tmp, name);
  const file = (...p) => path.join(dir, ...p);
  fs.mkdirSync(file("scripts"), { recursive: true });
  fs.mkdirSync(file("data"));
  for (const f of ["update_data.js", "build_network.js", "verify_network.js", "pipeline_dates.js", "timetable.js", "routing.js", "journey.js"]) {
    fs.copyFileSync(path.join(__dirname, f), file("scripts", f));
  }
  fs.writeFileSync(file("feed.zip"), zip([
    ["agency.txt", lines("agency_id,agency_name", "JDFA-48364282,DPKV")],
    ["routes.txt", lines("route_id,agency_id,route_short_name", "R1,JDFA-48364282,425001")],
    ["trips.txt", lines("route_id,service_id,trip_id,trip_headsign", "R1,S1,KV-1,B", "R1,S1,KV-2,B")], // no direction_id
    ["calendar.txt", lines("service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date", "S1,1,1,1,1,1,1,1,20261201,20261231")],
    ["calendar_dates.txt", lines("service_id,date,exception_type")],
    ["stop_times.txt", lines("trip_id,arrival_time,departure_time,stop_id,stop_sequence", ...stopTimes)],
    ["stops.txt", lines("stop_id,stop_name,stop_lat,stop_lon", "a,A,50.2,12.8", "b,B,50.21,12.81")],
    ["padding.bin", Buffer.alloc(11 * 1024 * 1024)], // the script refuses ZIPs under 10 MB
  ]));
  fs.writeFileSync(file("data", "network.json"), "previous file, not JSON {");
  fs.writeFileSync(file("stub.js"), `
    const cp = require("child_process"), fs = require("fs");
    const real = cp.spawnSync;
    cp.spawnSync = (cmd, args, options) => {
      if (cmd !== "curl") return real(cmd, args, options);
      fs.copyFileSync(${JSON.stringify(file("feed.zip"))}, args[args.indexOf("-o") + 1]);
      fs.writeFileSync(args[args.indexOf("-D") + 1], "HTTP/2 200\\r\\nlast-modified: X\\r\\n\\r\\n");
      return { status: 0, stdout: "", stderr: "" };
    };`);
  const run = spawnSync(process.execPath, ["-r", file("stub.js"), file("scripts", "update_data.js"), "--force"], {
    encoding: "utf8",
    env: { ...process.env, TODAY: "20261210", WINDOW_START: "", ACCEPT_DROP: "", GITHUB_OUTPUT: "", GITHUB_STEP_SUMMARY: file("summary.md") },
  });
  const read = (...p) => (fs.existsSync(file(...p)) ? fs.readFileSync(file(...p), "utf8") : "");
  return { status: run.status, log: run.stdout + run.stderr, read };
}

const GOOD = ["KV-1,08:00:00,08:00:00,a,0", "KV-1,08:05:00,08:05:00,b,1", "KV-2,09:00:00,09:00:00,a,0", "KV-2,09:05:00,09:05:00,b,1"];

function pipeline(tmp) {
  console.log("\n--- update_data.js: malformed rows, rejected build ---");
  // A broken row of another operator: the KV data is complete, the build runs.
  const other = runUpdate(tmp, "other", ['XX-9,"07:00:00,07:00:00,z,0', ...GOOD]);
  check(other.log.includes("OK → data/network.json"), "trips.txt without direction_id still builds");
  check(other.read("data_raw", "kv_gtfs", "stop_times.txt").startsWith('"trip_id","arrival_time","departure_time","stop_id","stop_sequence"\n'),
    "filtered stop_times header comes from the parsed header");
  check(other.read("summary.md").includes("malformed CSV rows skipped: stop_times.txt: 1"), "the summary counts malformed rows per file");
  // The guard rejects this tiny build (verify_network) and must put the old file back.
  check(other.status === 1 && other.read("data", "network.json") === "previous file, not JSON {",
    "rejected build: an unreadable previous network.json is restored, not deleted");
  check(other.log.includes("INFO: dnes 20261210"), "verify_network gets the same 'today'");

  const kv = runUpdate(tmp, "kv", [...GOOD, 'KV-1,"08:09:00,08:09:00,b,2']);
  check(kv.status === 1 && !kv.log.includes("BUILD:") && /stop_times\.txt: 1 radek/.test(kv.read("summary.md")),
    "a malformed MHD KV stop_times row fails the run before the build");
  check(kv.read("data", "network.json") === "previous file, not JSON {", "the previous file is untouched");
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mhdkv-p1-"));
  try {
    await csvReader(tmp);
    pipeline(tmp);
  } catch (e) {
    check(false, `unexpected error: ${e.stack}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`\n=== PASS: ${passed}, FAIL: ${failed} ===`);
})();
