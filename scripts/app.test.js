// Phase 1 tests of the app: the inline script of index.html runs in a Node vm with a
// minimal DOM stand-in (elements only remember innerHTML / value) over the fixture.
// Run: node scripts/app.test.js  (exit code 1 on any failure)

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { net } = require("./fixtures/load.js");

let failed = 0;
let passed = 0;
function check(condition, msg) {
  if (condition) passed++;
  else { failed++; process.exitCode = 1; }
  console.log(`${condition ? "PASS" : "FAIL"}: ${msg}`);
}

const read = (...p) => fs.readFileSync(path.join(__dirname, "..", ...p), "utf8");
const html = read("index.html");
const modules = ["routing.js", "timetable.js", "journey.js"].map((f) => read("scripts", f));
const inline = html.match(/<script>([\s\S]*?)<\/script>/)[1];

const tick = () => new Promise((resolve) => setImmediate(resolve));
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };

// Starts the app. `files` maps a URL to its JSON; a missing URL answers 404. Both `files`
// and `navigator` may be changed later by the test.
async function start({ files = { "data/network.json": net }, storage = {}, onLine = true } = {}) {
  const elements = {};
  const element = (id) => elements[id] || (elements[id] = {
    innerHTML: "", textContent: "", value: "", dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    querySelector: () => null, closest: () => null, focus() {}, select() {},
  });
  const context = {
    document: { getElementById: element, querySelectorAll: () => [], addEventListener() {} },
    localStorage: {
      getItem: (k) => (k in storage ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
    },
    navigator: { onLine },
    setInterval() {}, setTimeout, clearTimeout, console,
    fetch: async (url) => (url in files
      ? { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(files[url])) }
      : { ok: false, status: 404 }),
  };
  context.window = context;
  context.window.scrollTo = () => {};
  vm.createContext(context);
  for (const code of modules) vm.runInContext(code, context);
  vm.runInContext(inline, context);
  await settle();
  const run = (code) => vm.runInContext(code, context);
  const at = (date, time) => run(`useCustomTime = true; customDate = ${JSON.stringify(date)}; customTime = ${JSON.stringify(time)}; render();`);
  return { run, at, element, elements, files, storage, context, html: (id) => element(id).innerHTML };
}

const routes = (pairs) => JSON.stringify([{ name: "Test", pairs: pairs.map(([from, to]) => ({ from, to, transfers: "default" })) }]);
const WED = "2026-12-09";

async function escaping() {
  console.log("--- Data strings are shown as text ---");
  const evil = '<img src=x onerror=alert(1)>';
  const bad = JSON.parse(JSON.stringify(net));
  const named = (n) => `${n} ${evil}`; // every stop name carries markup
  for (const s of Object.values(bad.stops)) s.n = named(s.n);
  for (const p of Object.values(bad.patterns)) { p.headsign = evil; p.line = `${p.line}${evil}`; }
  const app = await start({
    files: { "data/network.json": bad },
    storage: {
      "mhdkv.routes.v1": routes([[named("Tržnice"), named("Okružní")], [named("Krátká"), named("Horní nádraží")], [evil, named("Okružní")]]),
      "mhdkv.board.v1": JSON.stringify(named("Tržnice")),
    },
  });
  const seen = [];
  const collect = (...ids) => ids.forEach((id) => seen.push(app.html(id)));
  app.at(WED, "10:00");
  collect("departure-cards");
  app.run("showTab('board')");
  collect("content", "board-rows");
  app.run("togglePickerShowAll('board')");
  collect("picker-sugg-board");
  app.run("showTab('search')");
  app.element("picker-searchFrom").value = named("Krátká");
  app.element("picker-searchTo").value = named("Horní nádraží");
  app.run("doSearch()");
  collect("content", "search-results");
  app.run("showTab('departures'); openRouteEditor()");
  collect("route-editor");
  const all = seen.join("\n");
  check(!/<img/i.test(all), "no tab renders a data string as markup");
  check(all.includes("&lt;img src=x onerror=alert(1)&gt;"), "the name is visible as text");
  check(/Přestup: [^<]*&lt;img[^<]*·/.test(app.html("search-results")), "including the transfer stop names");
  // Templates must not insert stop names or headsigns directly.
  check(!/\$\{(?!escapeHtml\()[^}]*headsign/.test(inline) && !/\$\{n\}<\//.test(inline), "no template inserts a headsign or a stop name raw");
  check(!/escapeAttr/.test(inline), "only escapeHtml is used");
}

async function staleBanner() {
  console.log("\n--- Stale data banner ---");
  const days = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const withState = (state) => start({ files: { "data/network.json": net, "data/data_source_state.json": state } });
  const text = /Jízdní řády se naposledy podařilo obnovit \d{1,2}\. \d{1,2}\. \d{4} – údaje můžou být neaktuální\./;
  const old = await withState({ lastChecked: days(5), updatedAt: days(5) });
  check(text.test(old.html("stale-banner")), "5 days old -> banner");
  old.run("showTab('settings')");
  check(/Naposledy zkontrolováno: <strong[^>]*>\d{1,2}\. \d{1,2}\. \d{4} \d{1,2}:\d{2}</.test(old.html("content")), "Nastavení shows the last check");
  check(text.test(old.html("stale-banner")), "the banner stays on other tabs");
  check((await withState({ lastChecked: days(2) })).html("stale-banner") === "", "2 days old -> none");
  check(text.test((await withState({ updatedAt: days(6) })).html("stale-banner")), "updatedAt is the fallback");
  const none = await start();
  check(none.html("stale-banner") === "" && none.run("netStatus") === "ready", "no state file -> no banner, the app works");
}

async function loadError() {
  console.log("\n--- Load error and retry ---");
  const app = await start({ files: {} });
  const where = { departures: "departure-cards", board: "content", search: "content", settings: "content" };
  for (const [tab, id] of Object.entries(where)) {
    app.run(`showTab('${tab}')`);
    check(app.html(id).includes("Data se nepodařilo načíst.") && app.html(id).includes(">Zkusit znovu</button>"), `${tab}: message and button`);
  }
  app.context.navigator.onLine = false;
  app.run("showTab('board')");
  check(app.html("content").includes("Nejsi připojený k internetu."), "offline message");
  app.context.navigator.onLine = true;
  app.files["data/network.json"] = net;
  app.run("retryLoad()");
  await settle();
  check(app.run("netStatus") === "ready" && app.html("content").includes("picker-board"), "retry loads the data without a page reload");
}

async function savedStops() {
  console.log("\n--- Saved route with an unknown stop, remembered board stop ---");
  const app = await start({ storage: { "mhdkv.routes.v1": routes([["Zrušená zastávka", "Tržnice"], ["Krátká", "Tržnice"]]) } });
  app.at(WED, "10:00");
  const cards = app.html("departure-cards");
  check(cards.includes("Zastávku „Zrušená zastávka“ v aktuálním jízdním řádu nenacházím – uprav trasu."), "the card names the missing stop");
  check(cards.includes("Upravit Moje trasy") && cards.includes("departure-row"), "editor button and the other route still work");

  check(app.run("boardStop") === "Tržnice", "Tabule starts at Tržnice");
  app.run("showTab('board'); selectPickerStop('board', 'Krátká')");
  check(app.storage["mhdkv.board.v1"] === JSON.stringify("Krátká"), "the picked stop is stored by name");
  app.run("PICKER_FIELDS.board.set('Kr'); PICKER_FIELDS.board.onCommit()");
  check(app.storage["mhdkv.board.v1"] === JSON.stringify("Krátká"), "half-typed text is not stored");
  check((await start({ storage: app.storage })).run("boardStop") === "Krátká", "after a reload the stop is back");
  const gone = await start({ storage: { "mhdkv.board.v1": JSON.stringify("Zrušená zastávka") } });
  check(gone.run("boardStop") === "Tržnice", "unknown stored stop -> Tržnice");
}

async function lastDataDayAndAbout() {
  console.log("\n--- Last data day, O aplikaci ---");
  const note = "Spoje po půlnoci (1. 1. 2027) v jízdním řádu zatím nejsou.";
  const app = await start();
  app.at("2026-12-31", "21:00");
  check(app.html("departure-cards").includes(note), "Moje trasy on the last evening");
  app.run("showTab('board')");
  check(app.html("board-rows").includes(note), "Tabule on the last evening");
  app.run("showTab('search')");
  app.element("picker-searchFrom").value = "Krátká";
  app.element("picker-searchTo").value = "Tržnice";
  app.run("doSearch()");
  check(app.html("search-results").includes(note), "Hledat on the last evening");
  app.at("2026-12-30", "21:00");
  app.run("showTab('board')");
  check(!app.html("board-rows").includes("Spoje po půlnoci"), "no note a day earlier");
  app.run("showTab('settings')");
  check(app.html("content").includes(">O aplikaci<") && app.html("content").includes(
    "Neoficiální aplikace, nejde o službu Dopravního podniku Karlovy Vary. Jízdní řády: CIS JŘ (Ministerstvo dopravy ČR) přes JrUtil. " +
    "Polohy zastávek © přispěvatelé OpenStreetMap (ODbL). Časy vždy ověřte na dpkv.cz."), "attribution text");
}

(async () => {
  try {
    await escaping();
    await staleBanner();
    await loadError();
    await savedStops();
    await lastDataDayAndAbout();
  } catch (e) {
    check(false, `unexpected error: ${e.stack}`);
  }
  console.log(`\n=== PASS: ${passed}, FAIL: ${failed} ===`);
})();
