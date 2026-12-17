/**
 * Makes the rulebook's week cases (rulebook/README.md, "Making the cases"). Run by
 * `npm run rulebook:make` after `npm run rulebook:harvest`; never by CI.
 *
 * 1. Every week the engine's own tests built first in each test (the harvest's JSON lines), and
 *    the seeded camps named below, are turned into the neutral shape (js/adapter.js).
 * 2. Each is built again from the neutral shape alone, and kept only if that gives exactly the
 *    week the test got: the adapter is proved on every case.
 * 3. Each case cites the protocol statements it pins: the GEN rules whose Test column in
 *    docs/engine/protocol.md names its test, and any statement ID in the test's own name.
 * 4. cases/week/<test file>.json is written, one case per line.
 */
import { generateWeek } from "c/engine";
import { camp } from "../../force-app/main/default/lwc/engine/__tests__/data/camp";
import { randomCamp } from "../../force-app/main/default/lwc/engine/__tests__/data/randomCamp";
import { sharedCamp } from "../../force-app/main/default/lwc/engine/__tests__/data/sharedCamp";
import { engineInput, neutralCamp } from "../js/adapter";
import { canonical, comparedWeek } from "../js/canonical";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
const OUT = path.join(__dirname, "..", "cases", "week");
const PROTOCOL = path.join(ROOT, "docs", "engine", "protocol.md");
const ID =
  /\b(?:GEN|WEEK|LOCK|SPECIAL|CORE|DIV|PROG|ELECT|CLOSE|MEMO|PUB|API)-\d+\.\d+\b/g;

// The desktop comparison's camps CI builds (seeds 1-100) and the two it knows fall short (234,
// 343); the property test's first 20 random camps and 775, which the minimum repair is pinned on.
const SEEDED = [
  ...Array.from({ length: 100 }, (_, i) => ({
    file: "desktopDifferential.test.js",
    name: `desktop comparison: shared camp ${i + 1}`,
    spec: () => sharedCamp(i + 1)
  })),
  ...[234, 343].map((seed) => ({
    file: "desktopDifferential.test.js",
    name: `desktop comparison: shared camp ${seed} (known to fall short of the desktop)`,
    spec: () => sharedCamp(seed)
  })),
  ...[...Array.from({ length: 20 }, (_, i) => i + 1), 775].map((seed) => ({
    file: "properties.test.js",
    name: `random camp ${seed}`,
    spec: () => randomCamp(seed)
  }))
];

/** [{ id: "GEN-n.m", file, quotes: [...] | null (the whole file) }] from the Test column. */
// Weeks a test built while steering the engine through a test hook (protocolChoice's search and
// across hooks, across.test.js's mocked moves): not reproducible from a camp alone, so not cases.
const STEERED = [
  "across.test.js › a last-resort chain's Open cells camp 40: each says it is Open for a minimum only if the chain added it",
  "protocolChoice.test.js › the search keeps the arrangement with fewer weekly-max bends, then fewest cells changed fills h's Open cell by changing one cell, bending nothing",
  "protocolChoice.test.js › of the chains between days that work, the one kept has fewer same-activity sessions on back-to-back days (spread)",
  "protocolChoice.test.js › of the chains between days that work, the one kept still a tie, is the first found, in the days' order"
];

// Tests the Test column names without a quoted title, by what protocol.md says of them:
// [file, words in the test's name ("" for every test in the file), rules].
const NAMED_UNQUOTED = [
  // "The odd-camp library and the settled rules": hard limits held, same input same output.
  // 8.15 names its "gap is a bug".
  ["oddCamps.test.js", "", ["GEN-3.1", "GEN-3.11", "GEN-8.11", "GEN-8.15"]],
  ["swap.test.js", "", ["GEN-9.10"]],
  // 7.1 and 9.6 name rules.test.js's never-blank and hover-reason tests; 3.6 its other programs.
  ["rules.test.js", "never blank (", ["GEN-7.1", "GEN-9.6"]],
  ["rules.test.js", "the hover reasons", ["GEN-9.6"]],
  ["rules.test.js", "other programs count against capacity", ["GEN-3.6"]],
  ["rules.test.js", "a blank setup field counts as 1", ["GEN-1.5", "GEN-1.6"]],
  ["rules.test.js", "soft goals and what is still to place", ["GEN-9.4"]]
];

function protocolTests() {
  const rows = [];
  for (const line of fs.readFileSync(PROTOCOL, "utf8").split("\n")) {
    const m = /^\| (\d+\.\d+) +\|(?:[^|]*\|){2}([^|]*)\|/.exec(line);
    if (!m) {
      continue;
    }
    for (const segment of m[2].split(/;|, (?=[a-zA-Z]+:)/)) {
      const text = segment.trim();
      const file = /^`?(?:engine\/__tests__\/)?([a-zA-Z]+)/.exec(text);
      if (!file || /^Apex|^Jest|^the shared/.test(text)) {
        continue;
      }
      const stem = file[1] === "differential" ? "desktopDifferential" : file[1];
      const quotes = [...text.matchAll(/"([^"]+)"/g)].map((q) =>
        q[1].replace(/^…|…$/g, "").trim()
      );
      const wholeFile = !text.includes(":") || /\.test\.js/.test(text);
      if (quotes.length || wholeFile) {
        rows.push({
          id: `GEN-${m[1]}`,
          file: `${stem}.test.js`,
          quotes: quotes.length ? quotes : null
        });
      }
    }
  }
  for (const [file, words, ids] of NAMED_UNQUOTED) {
    for (const id of ids) {
      rows.push({ id, file, quotes: [words] });
    }
  }
  return rows;
}

function citedBy(rows, file, name) {
  const ids = new Set(name.match(ID) || []);
  // A file named whole for some rules (core.test.js) whose tests each name their own: only those.
  const named = ids.size > 0;
  for (const row of rows) {
    const whole = !row.quotes && !named;
    if (
      row.file === file &&
      (whole ||
        (row.quotes || []).some((q) =>
          q.split("…").every((part) => name.includes(part.trim()))
        ))
    ) {
      ids.add(row.id);
    }
  }
  return sortIds([...ids]);
}

function sortIds(ids) {
  const order = (id) => id.split(/[-.]/).map((p, i) => (i ? Number(p) : p));
  return ids.sort((a, b) => {
    const [x, y] = [order(a), order(b)];
    return x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] - y[1] || x[2] - y[2];
  });
}

function harvested() {
  const dir = process.env.RULEBOOK_HARVEST_OUT;
  if (!dir) {
    throw new Error("Set RULEBOOK_HARVEST_OUT to the harvest's folder");
  }
  // The builds below are this file's own, not the harvest's.
  delete process.env.RULEBOOK_HARVEST_OUT;
  const calls = [];
  for (const f of fs.readdirSync(dir).sort()) {
    for (const line of fs.readFileSync(path.join(dir, f), "utf8").split("\n")) {
      if (line) {
        calls.push(JSON.parse(line));
      }
    }
  }
  return calls;
}

it("makes the rulebook's week cases", () => {
  const rows = protocolTests();
  const calls = harvested();
  for (const s of SEEDED) {
    const input = camp(s.spec());
    calls.push({
      file: s.file,
      name: s.name,
      input,
      result: generateWeek(input)
    });
  }
  const byFile = new Map();
  const seen = new Map();
  const dropped = [];
  for (const call of calls) {
    const neutral = neutralCamp(call.input);
    const key = canonical(neutral);
    const from = `${call.file} › ${call.name}`;
    const cites = citedBy(rows, call.file, call.name);
    if (seen.has(key)) {
      // The same camp built by another test: one case, citing what both tests pin.
      const earlier = seen.get(key);
      earlier.from.push(from);
      earlier.protocol = sortIds([...new Set([...earlier.protocol, ...cites])]);
      continue;
    }
    const week = comparedWeek(call.result);
    const again = comparedWeek(generateWeek(engineInput(neutral)));
    if (canonical(again) !== canonical(week)) {
      dropped.push(from);
      continue;
    }
    const made = { from: [from], protocol: cites, camp: neutral, week };
    seen.set(key, made);
    const list = byFile.get(call.file) || [];
    list.push(made);
    byFile.set(call.file, list);
  }
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  for (const [file, list] of [...byFile].sort()) {
    const stem = file.replace(/\.test\.js$/, "");
    const lines = list.map((c, i) =>
      JSON.stringify({ id: `${stem}-${String(i + 1).padStart(3, "0")}`, ...c })
    );
    fs.writeFileSync(
      path.join(OUT, `${stem}.json`),
      `{"from":"force-app/main/default/lwc/engine/__tests__/${file}","cases":[\n${lines.join(",\n")}\n]}\n`
    );
  }
  // Every other week rebuilt from its neutral camp must match; one that doesn't is the adapter's
  // fault.
  expect(dropped).toEqual(STEERED);
});
