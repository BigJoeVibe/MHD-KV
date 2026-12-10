// Casove planovani spojeni A->B nad data/network.json — KROK B (J3).
// Kombinuje topologii (routing.js: search) a casy (timetable.js: activeServicesOn).
// Zadne zavislosti, Node i prohlizec. Jadro je deterministicke — dostava `date` +
// `nowMin` jako vstup, samo necte systemovy cas (to resi UI v J4).

// IIFE: viz routing.js — izoluje top-level jmena od ostatnich <script src> modulu.
(function () {

const routing = (typeof require !== "undefined" && typeof module !== "undefined") ? require("./routing.js") : window.MHDRouting;
const timetable = (typeof require !== "undefined" && typeof module !== "undefined") ? require("./timetable.js") : window.MHDTimetable;
const { search, resolveStopId } = routing;
const { activeServicesOn, addDays, previousDayServices } = timetable;

const DAY_MIN = 1440;

// Nocni prevod (stejne pravidlo jako v timetable.js nextDepartures): kdyz uz je
// vecer (nowMin >= 1080) a cas padne do rana (raw < 420), bere se jako "dnesni
// noc pokracujici zitra" -> +1440, aby slo srovnavat na jedne ose s nowMin.
// Returns the shift itself: a shifted trip must be checked against TOMORROW's calendar.
function nightShift(nowMin, raw) {
  return nowMin >= 1080 && raw < 420 ? DAY_MIN : 0;
}

function stopOffsets(net, patternId, trip) {
  // trip[2] (vlastni offs spoje) ma prednost pred sablonou patternu — viz KROK C.
  return trip[2] || net.patterns[patternId].off;
}

function tripTimes(net, patternId, trip, idxFrom, idxTo) {
  const offs = stopOffsets(net, patternId, trip);
  return [trip[0] + offs[idxFrom], trip[0] + offs[idxTo]];
}

function directItineraries(net, leg, dateStr, nowMin, maxDep) {
  const activeToday = activeServicesOn(net, dateStr);
  const activeTomorrow = nowMin >= 1080 ? activeServicesOn(net, addDays(dateStr, 1)) : null;
  const trips = net.trips[leg.patternId] || [];
  // leg.fromIdx/leg.toIdx prijdou primo z routing.js (search()) — presna pozice
  // v ramci patternu, i pro smyckove patterny se 2 vyskyty stejne zastavky.
  const [idxFrom, idxTo] = [leg.fromIdx, leg.toIdx];
  const activeYesterday = previousDayServices(net, dateStr, nowMin);
  const out = [];

  function add(depMin, arrMin) {
    if (depMin < nowMin) return;
    // Perf (J7-P1 STEP 1a): usek okna se ridi az z planJourney (zebrik sirsich
    // oken) — nema smysl stavet itinerare, ktere zaruceni spadnou mimo aktualni
    // pokus. maxDep == null (posledni prazdny stupen zebriku) = bez omezeni.
    if (maxDep != null && depMin > maxDep) return;
    out.push({
      transfers: 0,
      depMin,
      arrMin,
      totalMin: arrMin - depMin,
      legs: [
        { line: leg.line, headsign: leg.headsign, patternId: leg.patternId, from: leg.from, to: leg.to, depMin, arrMin, hops: leg.hops },
      ],
    });
  }

  for (const trip of trips) {
    const [depRaw, arrRaw] = tripTimes(net, leg.patternId, trip, idxFrom, idxTo);
    // Yesterday's trip still running after midnight: one day earlier on the same axis.
    if (activeYesterday && depRaw >= DAY_MIN && activeYesterday.has(trip[1])) add(depRaw - DAY_MIN, arrRaw - DAY_MIN);
    // Same shift for departure and arrival, so a 06:55 -> 07:05 ride keeps arrMin > depMin.
    const shift = nightShift(nowMin, depRaw);
    if ((shift ? activeTomorrow : activeToday).has(trip[1])) add(depRaw + shift, arrRaw + shift);
  }
  return out;
}

function transferItineraries(net, variant, dateStr, nowMin, minTransfer, maxDep) {
  const [leg1, leg2] = variant.legs;
  const trips1 = net.trips[leg1.patternId] || [];
  const [idxFrom1, idxT1] = [leg1.fromIdx, leg1.toIdx];
  const [idxT2, idxB2] = [leg2.fromIdx, leg2.toIdx];
  const trips2 = net.trips[leg2.patternId] || [];
  const out = [];

  // Services running `k` days after dateStr — every +1440 shift below moves the trip
  // to the next calendar day, and it has to run on THAT day.
  const dayCache = [];
  function activeAfter(k) {
    return dayCache[k] || (dayCache[k] = activeServicesOn(net, k === 0 ? dateStr : addDays(dateStr, k)));
  }

  // Leg 2 for a leg 1 leaving at dep1 and arriving at arr1 (both on today's minute axis).
  function connect(dep1, arr1) {
    let best = null;

    for (const trip2 of trips2) {
      const [dep2Raw, arr2Raw] = tripTimes(net, leg2.patternId, trip2, idxT2, idxB2);

      // Nejblizsi odjezd 2. nohy na stejne ose >= arr1 + minTransfer (posun o
      // cele dny, dokud neplati) — nahrazuje puvodni dateStr2/dayOffset2/nightAdjust patchwork.
      let dep2 = dep2Raw;
      let days2 = 0;
      while (dep2 < arr1 + minTransfer) { dep2 += DAY_MIN; days2++; }

      // Aktivni sluzby 2. nohy se posuzuji pro kalendarni den, na ktery dep2
      // realne padne (muze byt ruzny spoj od spoje — proto kontrola az tady, ne
      // jednou pred smyckou).
      if (!activeAfter(days2).has(trip2[1])) continue;

      if (!best || dep2 < best.dep2) {
        const arr2 = dep2 + (arr2Raw - dep2Raw);
        best = { dep2, arr2 };
      }
    }
    if (!best) return;

    // throughService (J4-sort-2, label only): transfer stop is literally the
    // last stop of leg1's pattern AND the first stop of leg2's pattern — bus
    // is standing there and leaving now. NOT proof of "same vehicle" (block_id
    // is empty in the source data); a H1d co-located sibling never counts,
    // since it is a different stop ID by construction.
    const p1 = net.patterns[leg1.patternId];
    const p2 = net.patterns[leg2.patternId];
    const throughService = p1.stops[p1.stops.length - 1] === leg1.to && p2.stops[0] === leg2.from;

    out.push({
      transfers: 1,
      depMin: dep1,
      arrMin: best.arr2,
      totalMin: best.arr2 - dep1,
      legs: [
        { line: leg1.line, headsign: leg1.headsign, patternId: leg1.patternId, from: leg1.from, to: leg1.to, depMin: dep1, arrMin: arr1, hops: leg1.hops },
        { line: leg2.line, headsign: leg2.headsign, patternId: leg2.patternId, from: leg2.from, to: leg2.to, depMin: best.dep2, arrMin: best.arr2, hops: leg2.hops },
      ],
      transferStop: leg1.to,
      waitMin: best.dep2 - arr1,
      // Vsechny prestupy v teto predavce jsou "same-place" — bud doslova stejna
      // zastavka, nebo H1d co-located sourozenec (<=30 m). Pesi presun mezi
      // ruznymi oznacniky (30-200 m) je az epic J9, do te doby vzdy 0.
      walkMin: 0,
      throughService,
    });
  }

  const activeYesterday = previousDayServices(net, dateStr, nowMin);
  for (const trip1 of trips1) {
    const [dep1Raw, arr1Raw] = tripTimes(net, leg1.patternId, trip1, idxFrom1, idxT1);
    const ride = arr1Raw - dep1Raw; // >= 0: offsets along a pattern never decrease

    // Monotonni osa (FIX-A): dep1 = prvni odjezd >= nowMin (posun o cele dny,
    // dokud neplati). arr1 dopocitan z rozdilu offsetu, takze arr1 >= dep1 vzdy.
    let dep1 = dep1Raw;
    let days1 = 0;
    while (dep1 < nowMin) { dep1 += DAY_MIN; days1++; }
    // Perf (J7-P1 STEP 1a): kdyz uz leg1 odjizdi po hranici okna, cely vnitrni
    // trip2 cyklus (nejdrazsi cast — az O(trips2) na kazdy trip1) je zbytecny,
    // vysledek by stejne spadl mimo aktualni pokus zebriku.
    if ((maxDep == null || dep1 <= maxDep) && activeAfter(days1).has(trip1[1])) connect(dep1, dep1 + ride);

    // Yesterday's trip still running after midnight.
    const late = dep1Raw - DAY_MIN;
    if (activeYesterday && late >= 0 && late >= nowMin && (maxDep == null || late <= maxDep) && activeYesterday.has(trip1[1])) {
      connect(late, late + ride);
    }
  }
  return out;
}

// J4-sort: klic NESMI obsahovat casy jednotlivych nohou — kdyz se prestoupi na
// jine zastavce, nastupuje se do 2. autobusu o jinou minutu, takze per-leg klic
// by tri identicke jizdy (stejna linka, jen jiny presedaci bod) nesloucil.
function itineraryKey(it) {
  return `${it.depMin}|${it.arrMin}|${it.legs.map((l) => l.line).join(">")}`;
}

// Slouceni identickych jizd (J4-sort 1c) — linky jedouci kus trasy spolecne
// generuji N vysledku lisicich se jen presedaci zastavkou (stejny autobus,
// stejny autobus, jen jina volba, kde presednout). Prvni vyskyt = reprezentant,
// z dalsich se sbiraji jen presedaci zastavky do it.viaStops. transferStop
// zustava (= viaStops[0]) kvuli zpetne kompatibilite. U primych spoju a u
// prestupovych bez duplicity viaStops nenastavuje (fallback na transferStop).
function mergeDuplicates(itineraries) {
  const seen = new Map();
  const out = [];
  for (const it of itineraries) {
    const key = itineraryKey(it);
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, it);
      out.push(it);
    } else if (it.transfers === 1) {
      if (!existing.viaStops) existing.viaStops = [existing.transferStop];
      if (!existing.viaStops.includes(it.transferStop)) existing.viaStops.push(it.transferStop);
    }
  }
  return out;
}

// Tvrde stropy (J4-sort 1d) — "pravidla maleho mesta": nic realneho v KV
// nepresahne ~55 min jizdy, strop 75 je rezerva. U primych je waitMin null ->
// strop cekani se neaplikuje.
function applyCaps(itineraries, maxTotal, maxWait) {
  return itineraries.filter((it) => it.totalMin <= maxTotal && (it.waitMin == null || it.waitMin <= maxWait));
}

// Odjezdove okno se zebrikem rozsireni (J4-sort 1e) — kdyz je zaklad prazdny
// (hluche obdobi / noc), zkusi se sirsi okno, az uplne bez omezeni. Kroky
// zebriku (90 / +240 / bez omezeni) — hodnota `null` = maxDep bez omezeni.
const WINDOW_LADDER_STEP = 240;

// Perf (J7-P1 STEP 1a): stavi itinerare pro jeden pokus zebriku — `maxDep`
// se poda az do direct/transferItineraries, aby se nestavely spoje, ktere
// stejne spadnou mimo okno (predtim se stavel cely den a zahazoval az
// applyWindowLadder na hotovem seznamu — zmereno 2509 -> 681 ms na 6 karet).
function buildItineraries(net, variants, dateStr, nowMin, minTransfer, maxDep) {
  let itineraries = [];
  for (const variant of variants) {
    if (variant.transfers === 0) {
      itineraries = itineraries.concat(directItineraries(net, variant.legs[0], dateStr, nowMin, maxDep));
    } else if (variant.transfers === 1) {
      itineraries = itineraries.concat(transferItineraries(net, variant, dateStr, nowMin, minTransfer, maxDep));
    }
    // transfers === 2 (H1b): casova vrstva pro retezec o 2 prestupech zatim
    // neni implementovana (mimo rozsah teto predavky) — search() s maxTransfers:2
    // je pripraveny pro budouci UI "dalsi moznosti", journey.js ho zatim
    // preskakuje, aby nevracel nekompletni/spatny itinerar (jen 2 ze 3 nohou).
  }
  // FIX-B: pojistka proti chybnym itinerarum (nikdy by nemely projit, ale
  // levna zachranna sit, kdyby neco proklouzlo).
  return itineraries.filter((it) => it.arrMin > it.depMin && (it.waitMin == null || it.waitMin >= 0));
}

// Pareto filtr (J4-sort-2, 1c) — zahodi kazdy itinerar, ke kteremu existuje jiny,
// co odjizdi stejne/pozdeji A prijizdi stejne/driv (horsi v obou rozmerech).
// Jeden pruchod misto O(n^2): serad sestupne podle depMin (vzestupne podle arrMin
// pri shode), pak projizdi skupiny stejneho depMin a sleduje nejlepsi arrMin
// zprava (od nejpozdejsiho odjezdu). Skupina se stejnym depMin i arrMin (ruzne
// linky) je legitimni alternativa a zustava cela.
//
// FIX-DIRECT (2026-10-10, Joe): a transfer must NEVER remove a direct ride.
// Real case (Fri 2026-10-09 18:11, Okruzni -> Trznice): direct 15 18:11->18:23 and
// direct 13 19:10->19:23 were wiped by "15->22" arriving 1 min earlier with a 0-min
// change. Same day, direct 13 19:10->19:23 was then wiped by direct 15 19:11->19:23
// (direct vs direct). Joe: every direct line between A and B must be visible.
// So directs are NEVER filtered here (window + caps still apply upstream);
// transfers are still filtered against everything (direct or transfer).
// Dominance is transitive, so running the plain filter over ALL rows and keeping
// only its transfers is exact.
function paretoFilter(itineraries) {
  const directs = itineraries.filter((it) => it.transfers === 0);
  const keptTransfers = paretoCore(itineraries).filter((it) => it.transfers > 0);
  return directs.concat(keptTransfers);
}

function paretoCore(itineraries) {
  const sorted = itineraries.slice().sort((a, b) => (b.depMin !== a.depMin ? b.depMin - a.depMin : a.arrMin - b.arrMin));
  const out = [];
  let minArr = Infinity;
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j < sorted.length && sorted[j].depMin === sorted[i].depMin) j++;
    const gMin = sorted[i].arrMin; // skupina je uz serazena vzestupne podle arrMin
    if (gMin < minArr) {
      for (let k = i; k < j && sorted[k].arrMin === gMin; k++) out.push(sorted[k]);
      minArr = gMin;
    }
    i = j;
  }
  return out;
}

// Prepinatelne razeni (H2) — pripravene pro UI filtry (prijezd / delka / prestupy),
// aniz by se muselo sahat do jadra. Kazdy klic ma sekundarni tie-break, aby razeni
// bylo stabilni i pri shode hlavniho kriteria. Vychozi je 'smart' (J4-sort, Joe
// 4.8.: v malem meste uvnitr odjezdoveho okna nejdriv prime spoje, pak prestupy,
// obojí chronologicky podle odjezdu).
const SORTERS = {
  departure: (a, b) => (a.depMin !== b.depMin ? a.depMin - b.depMin : a.totalMin !== b.totalMin ? a.totalMin - b.totalMin : a.transfers - b.transfers),
  arrival: (a, b) => (a.arrMin !== b.arrMin ? a.arrMin - b.arrMin : a.totalMin !== b.totalMin ? a.totalMin - b.totalMin : a.transfers - b.transfers),
  duration: (a, b) => (a.totalMin !== b.totalMin ? a.totalMin - b.totalMin : a.depMin - b.depMin),
  transfers: (a, b) => (a.transfers !== b.transfers ? a.transfers - b.transfers : a.depMin - b.depMin),
  // J4-sort-2: cas rozhoduje, kategorie je jen rozstrel pri shode (Joeuv nalez
  // 4.8. — "prime napred" jako hlavni pravidlo skryvalo prestup, co odjizdel
  // i prijizdel drive nez kazdy primy spoj).
  smart: (a, b) =>
    a.depMin !== b.depMin
      ? a.depMin - b.depMin // drivejsi odjezd
      : a.arrMin !== b.arrMin
      ? a.arrMin - b.arrMin // pak drivejsi prijezd
      : a.transfers !== b.transfers
      ? a.transfers - b.transfers // pak prime vyhrava
      : a.totalMin - b.totalMin,
};

function planJourney(net, A, B, opts = {}) {
  const { date, nowMin } = opts;
  // J4-sort-2: 0 = zadny ochranny okraj na prestupu (Joeovo rozhodnuti 4.8. — viz
  // handoff.md). Terminus->origin heuristika (throughService) je jen popisek v
  // karte, nikdy filtr.
  const minTransfer = opts.minTransfer != null ? opts.minTransfer : 0;
  const limit = opts.limit != null ? opts.limit : 8;
  const maxTransfers = opts.maxTransfers != null ? opts.maxTransfers : 1;
  const sortKey = opts.sort && SORTERS[opts.sort] ? opts.sort : "smart";
  const windowMin = opts.windowMin != null ? opts.windowMin : 90;
  const maxTotal = opts.maxTotal != null ? opts.maxTotal : 75;
  const maxWait = opts.maxWait != null ? opts.maxWait : 40;

  const stopA = resolveStopId(net, A);
  const stopB = resolveStopId(net, B);
  if (!stopA || !stopB) return [];

  const variants = search(net, stopA, stopB, { maxTransfers });

  // Poradi 1e (J4-sort-2, zavazne): [stavba pro pokus zebriku] -> slouceni ->
  // stropy -> [dalsi pokus, pokud prazdno] -> Pareto -> razeni -> limit.
  // Perf (STEP 1a): zebrik ted rika stavbe, kam az stavet (maxDep), misto aby
  // filtroval hotovy seznam — kazdy pokus je tak levny jako jeho okno, ne
  // jako cely den. Pareto az PO oknu — varianta mimo okno nesmi smazat
  // viditelnou (a limit az uplne na konci, jinak se filtruje uz useknuty seznam).
  let itineraries = [];
  for (const w of [windowMin, WINDOW_LADDER_STEP, null]) {
    const maxDep = w == null ? null : nowMin + w;
    itineraries = buildItineraries(net, variants, date, nowMin, minTransfer, maxDep);
    itineraries = mergeDuplicates(itineraries);
    itineraries = applyCaps(itineraries, maxTotal, maxWait);
    if (itineraries.length > 0) break;
  }
  itineraries = paretoFilter(itineraries);

  itineraries.sort(SORTERS[sortKey]);

  return itineraries.slice(0, limit);
}

// Board rules (J7-P1 STEP 1b) — favourites cards for "Moje trasy": planJourney
// widened to `limit: 40` first, then narrowed by rules that make sense for a
// board (not a one-off search): identical-time rows collapse to the fewest-
// transfer one, transfer rows that are a pointless detour around an existing
// direct get dropped, sorted purely by departure.
//
// SETTINGS (2026-10-10, Joe): opts.transfers picks how transfers are treated per
// favourite route — 'gain' (default, rules 3+4), 'direct' (only direct rides; if
// there is no direct at all in the window, transfers are shown so the card is
// not empty), 'all' (rules 3+4 off — edge cases: late evening, city outskirts).
// opts.minTransfer is passed through to planJourney (default 0).
function planBoard(net, A, B, opts = {}) {
  const { date, nowMin } = opts;
  const maxDetour = opts.maxDetour != null ? opts.maxDetour : 10;
  const limit = opts.limit != null ? opts.limit : 6;
  const mode = opts.transfers === "direct" || opts.transfers === "all" ? opts.transfers : "gain";
  const minTransfer = opts.minTransfer != null ? opts.minTransfer : 0;

  let rows = planJourney(net, A, B, { date, nowMin, limit: 40, maxTransfers: 1, minTransfer });

  // Rule 2: rows sharing (depMin, arrMin) — e.g. "15" and "15→12 @Pivovar" both
  // 10:14 → 10:26 — are the same ride with a pointless option to change buses.
  // Keep the fewest-transfer one.
  const byTime = new Map();
  for (const row of rows) {
    const key = `${row.depMin}|${row.arrMin}`;
    const existing = byTime.get(key);
    if (!existing || row.transfers < existing.transfers) byTime.set(key, row);
  }
  rows = Array.from(byTime.values());

  // Rule 3: a transfer is only worth showing if it does not detour far past the
  // best direct ride. When there is no direct at all (e.g. Krátká → Horní
  // nádraží), keep every transfer row — otherwise the card would render empty.
  const directRows = rows.filter((r) => r.transfers === 0);
  if (mode === "direct") {
    if (directRows.length > 0) rows = directRows;
    rows.sort((a, b) => a.depMin - b.depMin);
    return rows.slice(0, limit);
  }
  if (mode === "all") {
    rows.sort((a, b) => a.depMin - b.depMin);
    return rows.slice(0, limit);
  }
  if (directRows.length > 0) {
    const bestDirect = Math.min(...directRows.map((r) => r.totalMin));
    rows = rows.filter((r) => r.transfers === 0 || r.totalMin <= bestDirect + maxDetour);
  }

  // Rule 4 (FIX-DIRECT, 2026-10-10, Joe: "Moje trasy = mainly direct rides"):
  // a transfer row stays only if it gets you there at least `minGain` minutes
  // before the best direct you could still catch (any direct departing at the
  // same time or later). "15->22" 18:11->18:22 next to direct "15" 18:11->18:23
  // saves 1 min with a 0-min change -> dropped. No later direct -> keep.
  const minGain = opts.minGain != null ? opts.minGain : 3;
  const directsNow = rows.filter((r) => r.transfers === 0);
  rows = rows.filter((r) => {
    if (r.transfers === 0) return true;
    let bestArr = Infinity;
    for (const d of directsNow) if (d.depMin >= r.depMin && d.arrMin < bestArr) bestArr = d.arrMin;
    return bestArr === Infinity || r.arrMin <= bestArr - minGain;
  });

  rows.sort((a, b) => a.depMin - b.depMin);

  return rows.slice(0, limit);
}

// buildItineraries/mergeDuplicates/applyCaps/paretoFilter/SORTERS exposed for
// journey.test.js only (same convention as routing.js's internals export) —
// lets the perf test reconstruct the pre-1a (unpruned) pipeline for an
// apples-to-apples comparison, without duplicating this module's logic.
const MHDJourney = { planJourney, planBoard, buildItineraries, mergeDuplicates, applyCaps, paretoFilter, SORTERS };

if (typeof module !== "undefined" && module.exports) module.exports = MHDJourney;
if (typeof window !== "undefined") window.MHDJourney = MHDJourney;

})();
