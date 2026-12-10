// Runs every scripts/*.test.js suite over the frozen fixture (env NET_PATH overrides it).
// Run: node scripts/run_tests.js  (exit code 1 on any failure; output of failed suites only)

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const suites = fs.readdirSync(__dirname).filter((f) => f.endsWith(".test.js")).sort();
const seconds = (since) => ((Date.now() - since) / 1000).toFixed(1);

const started = Date.now();
const summary = [];
let failed = 0;
for (const file of suites) {
  const t0 = Date.now();
  const run = spawnSync(process.execPath, [path.join(__dirname, file)], {
    encoding: "utf8", timeout: 60000, maxBuffer: 32 * 1024 * 1024,
  });
  const output = (run.stdout || "") + (run.stderr || "");
  // A FAIL line also counts, in case a suite forgets to set its exit code.
  const failLines = output.split("\n").filter((l) => /^\s*FAIL/.test(l)).length;
  const ok = run.status === 0 && failLines === 0;
  if (!ok) {
    failed++;
    console.log(`----- ${file} -----\n${output}`);
  }
  summary.push(`${ok ? "PASS" : "FAIL"}  ${file}  (${seconds(t0)} s${ok ? "" : `, exit ${run.status}, ${failLines} FAIL line(s)`})`);
}

console.log(summary.join("\n"));
console.log(`\n${suites.length - failed}/${suites.length} suites passed in ${seconds(started)} s`);
process.exitCode = failed ? 1 : 0;
