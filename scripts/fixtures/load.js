// Network used by the test suites: the frozen build network-2026-12.json
// (window 20261203-20261231), or the file named in env NET_PATH.
// The fixture is NEVER regenerated automatically - tests use dates inside its window.

const fs = require("fs");
const path = require("path");

const NET_PATH = path.resolve(process.env.NET_PATH || path.join(__dirname, "network-2026-12.json"));
const net = JSON.parse(fs.readFileSync(NET_PATH, "utf8"));

// True only for the default fixture; checks pinned to exact times run only then.
const isFixture = !process.env.NET_PATH;

module.exports = { net, NET_PATH, isFixture };
