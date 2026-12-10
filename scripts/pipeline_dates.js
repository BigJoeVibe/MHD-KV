// Date helpers shared by the data pipeline (update_data.js, build_network.js,
// verify_network.js). Node only. Dates are "YYYYMMDD" strings, "today" is always the
// calendar date in Europe/Prague. Calendar logic is the app's own (timetable.js).

const { addDays, isServiceActive } = require("./timetable.js");

const WINDOW_DAYS_BACK = 7;

function pragueDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(date)
    .replace(/-/g, "");
}

// env TODAY / WINDOW_START are test overrides.
function todayStr() {
  return process.env.TODAY || pragueDate();
}

function defaultWindowStart(today = todayStr()) {
  return process.env.WINDOW_START || addDays(today, -WINDOW_DAYS_BACK);
}

// Monday = 0 ... Sunday = 6 (same order as GTFS calendar.txt and service.d).
function weekdayIndex(d) {
  return (new Date(Number(d.slice(0, 4)), Number(d.slice(4, 6)) - 1, Number(d.slice(6, 8))).getDay() + 6) % 7;
}

function dateRange(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

// Latest date >= `from` on which the service runs, or null when it never does.
function lastActiveDate(service, from) {
  let last = null;
  for (const d of service.add) {
    if (d >= from && (!last || d > last) && isServiceActive(service, d)) last = d;
  }
  if (service.e && service.d && service.d.includes(1)) {
    const low = service.s > from ? service.s : from;
    for (let d = service.e; d >= low && (!last || d > last); d = addDays(d, -1)) {
      if (isServiceActive(service, d)) return d;
    }
  }
  return last;
}

module.exports = { addDays, isServiceActive, pragueDate, todayStr, defaultWindowStart, weekdayIndex, dateRange, lastActiveDate };
