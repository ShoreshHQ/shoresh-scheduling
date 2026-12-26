#!/usr/bin/env node
/**
 * What the connector ships may only change with a higher version (API-1.156): a copy a camp
 * downloaded refuses every action once its version differs from the camp's, and a hash edited by
 * hand would let new contents go out under the old version.
 *
 * Usage: node scripts/connector-version-guard.js <base version.json> [<pull request's version.json>]
 * A missing base file means the file is new (nothing to compare); the pull request's file defaults
 * to connect/extension/version.json. Exits 1 if the hash differs from the base's and the version
 * is not higher, or if the version moved with the same hash.
 *
 * CI runs the base branch's copy, so a pull request can't loosen the rule it is judged by; so it
 * stays self-contained (no require of repository files).
 */
const fs = require("fs");

const FILE = "connect/extension/version.json";

const read = (file) =>
  file && fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : null;
const parts = (v) => String(v).split(".").map(Number);

/** -1, 0 or 1: how version a compares with version b, number by number (1.0.10 is above 1.0.9). */
function compare(a, b) {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** What is wrong, as sentences; empty when the change is fine. */
function problems(base, head) {
  if (!base) return [];
  if (!head) return [`${FILE} was removed`];
  const higher = compare(head.version, base.version) > 0;
  if (head.contents !== base.contents && !higher) {
    return [
      `what the connector ships changed (hash ${head.contents.slice(0, 8)}, was ${base.contents.slice(0, 8)}) but its version is ${head.version}, not above ${base.version}. Run \`node scripts/build-connect.js --bump\`, never edit the hash by hand.`
    ];
  }
  if (
    head.contents === base.contents &&
    compare(head.version, base.version) !== 0
  ) {
    return [
      `the version moved from ${base.version} to ${head.version} but what the connector ships did not change. Take the base branch's ${FILE}.`
    ];
  }
  return [];
}

if (require.main === module) {
  const found = problems(read(process.argv[2]), read(process.argv[3] || FILE));
  for (const line of found) console.error(line);
  process.exitCode = found.length ? 1 : 0;
}

module.exports = { problems, compare };
