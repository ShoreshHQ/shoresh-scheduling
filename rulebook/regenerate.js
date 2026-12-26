#!/usr/bin/env node
/**
 * `npm run rulebook:regenerate`: makes every file derived from the engines again, in the right
 * order, in a temporary copy of the repository, and says which recorded cases would change.
 *
 *   npm run rulebook:regenerate                      look: writes nothing, prints what would change
 *   npm run rulebook:regenerate -- --write GEN-8.35  write: only if the rule's areas cover every change
 *
 * Which files: every file under rulebook/cases, the core's headings.rs and letters.rs, and the
 * Apex tests that hold a rules area's cases. Cases nobody makes by script (campWords, locks,
 * seatRules, atCamp, cells) are copied unchanged. The recipe is skills/change-a-scheduling-rule.
 *
 * "Outside the rule's areas" is decided in one place: AREA_OF_FILE gives each changed file one
 * area, RULE_AREAS gives each rule family (the letters before its number) the areas it may change,
 * and a changed file whose area is not listed for the named rule's family makes --write refuse.
 * A rule that really reaches another area is allowed by adding that area to its family below, in
 * the same pull request, where the review sees it.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");

const WEEKS = "weeks";
const SEATS = "seats";
const LEARNED = "learned";
const SET_TIMES = "setTimes";

/** The areas each rule family (docs/protocol/<family>.md, GEN in docs/engine) may change. */
const RULE_AREAS = {
  GEN: [WEEKS],
  WEEK: [WEEKS, SET_TIMES],
  DIV: [WEEKS],
  PROG: [WEEKS],
  PUB: [WEEKS],
  SPECIAL: [WEEKS, SET_TIMES],
  CLOSE: [WEEKS, SEATS, SET_TIMES],
  ELECT: [WEEKS, SEATS],
  LOCK: [WEEKS, "locks"],
  MEMO: [LEARNED],
  INGEST: [LEARNED, SET_TIMES],
  API: [SEATS],
  // The layer under every other: it may reach anything a rule reaches, but never the Node-made
  // letters table, which no rule changes.
  CORE: [WEEKS, SEATS, LEARNED, SET_TIMES, "locks", "campWords"]
};

/** The area of a changed file, by its path from the repository's root; "node" is no rule's. */
function areaOfFile(file) {
  const rules = [
    [/^rulebook\/cases\/(week|steps|why)\//, WEEKS],
    [/^rulebook\/cases\/(progress|work|runs)\.json$/, WEEKS],
    [/^rulebook\/cases\/(seats|seatRules)\//, SEATS],
    [/^rulebook\/cases\/(learned|patterns|learnedScreen)\//, LEARNED],
    [/^core\/engine\/src\/headings\.rs$/, LEARNED],
    [/^rulebook\/cases\/setTimes\//, SET_TIMES],
    [/^rulebook\/cases\/locks\//, "locks"],
    [/^rulebook\/cases\/campWords\//, "campWords"],
    [/^core\/engine\/src\/letters\.rs$/, "node"]
  ];
  const hit = rules.find(([re]) => re.test(file));
  return hit ? hit[1] : "other";
}

/** An Apex test holds the cases of one area; it belongs to that area. */
function areaOfApexTest(entry) {
  return areaOfFile(`rulebook/cases/${entry.area}/cases.json`);
}

/**
 * The commands, in the order that works: the week cases are made first and the files made from
 * them after; make.js empties cases/week, so synthetic comes after it. Each harvest needs its own
 * empty folder (the week's `make` reads every file in its folder).
 */
const STEPS = [
  ["harvest", "rulebook:harvest", "weekHarvest"],
  ["make", "rulebook:make", "weekHarvest"],
  ["synthetic", "rulebook:synthetic"],
  ["steps", "rulebook:steps"],
  ["why", "rulebook:why"],
  ["progress", "rulebook:progress"],
  ["work", "rulebook:work"],
  ["runs", "rulebook:runs"],
  ["patterns", "rulebook:patterns"],
  ["learnedScreen", "rulebook:learnedScreen"],
  ["learned", "rulebook:learned"],
  ["letters", "rulebook:letters"],
  ["setTimes", "rulebook:setTimes"],
  ["seats harvest", "rulebook:seats:harvest", "seatHarvest"],
  ["seats", "rulebook:seats", "seatHarvest"],
  ["apex", "rulebook:apex"]
];

const SHOWN_CASES = 3;
const SHOWN_NAMES = 12;
const SHOWN_VALUE = 90;

/* ---------- the temporary copy ---------- */

/** Every file git knows of or would add, as paths from the root that exist now. */
function filesOfTree() {
  const out = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: ROOT, maxBuffer: 1 << 28 }
  );
  return [...new Set(out.toString("utf8").split("\0").filter(Boolean))].filter(
    (f) => fs.lstatSync(path.join(ROOT, f), { throwIfNoEntry: false })?.isFile()
  );
}

function copyTree(into) {
  for (const f of filesOfTree()) {
    const to = path.join(into, f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), to);
  }
  fs.symlinkSync(
    fs.realpathSync(path.join(ROOT, "node_modules")),
    path.join(into, "node_modules")
  );
}

/* ---------- running the scripts ---------- */

function runSteps(work, log) {
  const folders = {
    weekHarvest: fs.mkdtempSync(path.join(work, "harvest-week-")),
    seatHarvest: fs.mkdtempSync(path.join(work, "harvest-seats-"))
  };
  for (const [name, script, harvest] of STEPS) {
    const started = Date.now();
    process.stdout.write(`  ${name} ... `);
    const env = { ...process.env };
    delete env.RULEBOOK_HARVEST_OUT;
    if (harvest) {
      env.RULEBOOK_HARVEST_OUT = folders[harvest];
    }
    const run = spawnSync("npm", ["run", script], {
      cwd: path.join(work, "tree"),
      env,
      encoding: "utf8",
      maxBuffer: 1 << 28
    });
    fs.appendFileSync(log, `== ${script}\n${run.stdout}${run.stderr}\n`);
    const seconds = Math.round((Date.now() - started) / 1000);
    if (run.status !== 0) {
      console.log(`FAILED after ${seconds}s`);
      const tail = `${run.stdout}${run.stderr}`.trim().split("\n").slice(-40);
      throw new Error(
        `npm run ${script} failed (full log: ${log}):\n${tail.join("\n")}`
      );
    }
    console.log(`${seconds}s`);
  }
}

/* ---------- comparing ---------- */

/** The generated files, as paths from the root, in either tree. */
function generatedFiles(tree) {
  const found = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(tree, dir), {
      withFileTypes: true
    })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) {
        walk(rel);
      } else {
        found.push(rel);
      }
    }
  };
  walk("rulebook/cases");
  found.push("core/engine/src/headings.rs", "core/engine/src/letters.rs");
  return found;
}

function apexFiles() {
  const { AREAS, testFile } = require("./js/apexCases");
  return AREAS.map((entry) => ({
    file: path.relative(ROOT, testFile(entry.test)),
    area: areaOfApexTest(entry)
  }));
}

function readIfThere(file) {
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}

/** [{ file, area, before, after }] for each file that differs between the repo and the copy. */
function changedFiles(tree) {
  const apex = new Map(apexFiles().map((a) => [a.file, a.area]));
  const names = new Set([
    ...generatedFiles(ROOT),
    ...generatedFiles(tree),
    ...apex.keys()
  ]);
  const changed = [];
  for (const file of [...names].sort()) {
    const before = readIfThere(path.join(ROOT, file));
    const after = readIfThere(path.join(tree, file));
    const same = before && after && before.equals(after);
    if (!same && (before || after)) {
      changed.push({
        file,
        area: apex.get(file) || areaOfFile(file),
        before: before && before.toString("utf8"),
        after: after && after.toString("utf8")
      });
    }
  }
  return changed;
}

/** The list of cases a JSON case file holds, or null for any other file. */
function caseList(text) {
  if (text === null) {
    return [];
  }
  try {
    const value = JSON.parse(text);
    if (Array.isArray(value.cases)) {
      return value.cases;
    }
    return Object.values(value).find(Array.isArray) || null;
  } catch {
    return null;
  }
}

function caseName(c, index) {
  if (c && typeof c.id === "string") {
    return c.id;
  }
  if (Array.isArray(c) && typeof c[0] === "string") {
    return c[0];
  }
  return `#${index + 1}`;
}

function shortValue(v) {
  const text = JSON.stringify(v);
  const s = text === undefined ? "(none)" : text;
  return s.length > SHOWN_VALUE ? `${s.slice(0, SHOWN_VALUE)}...` : s;
}

/** The first few places two JSON values differ: { at, was, now }. */
function differences(a, b, at = "", found = [], most = 3) {
  if (found.length >= most) {
    return found;
  }
  const both = (v) => v !== null && typeof v === "object";
  if (both(a) && both(b) && Array.isArray(a) === Array.isArray(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    for (const k of keys) {
      differences(
        a[k],
        b[k],
        `${at}${Array.isArray(a) ? `[${k}]` : `.${k}`}`,
        found,
        most
      );
    }
  } else if (JSON.stringify(a) !== JSON.stringify(b)) {
    found.push({ at: at || "(whole)", was: shortValue(a), now: shortValue(b) });
  }
  return found;
}

/** What changed in one file: counts and names of cases, and a few before-and-after places. */
function describeFile({ before, after }) {
  const was = caseList(before);
  const now = caseList(after);
  if (!was || !now) {
    return { text: true };
  }
  const keyed = (list) => new Map(list.map((c, i) => [caseName(c, i), c]));
  const a = keyed(was);
  const b = keyed(now);
  const changed = [];
  for (const [name, c] of b) {
    if (a.has(name) && JSON.stringify(a.get(name)) !== JSON.stringify(c)) {
      changed.push(name);
    }
  }
  return {
    changed,
    added: [...b.keys()].filter((n) => !a.has(n)),
    removed: [...a.keys()].filter((n) => !b.has(n)),
    shown: changed
      .slice(0, SHOWN_CASES)
      .map((name) => ({ name, at: differences(a.get(name), b.get(name)) }))
  };
}

function names(list) {
  const first = list.slice(0, SHOWN_NAMES).join(", ");
  return list.length > SHOWN_NAMES
    ? `${first} and ${list.length - SHOWN_NAMES} more`
    : first;
}

function lineCount(text) {
  return text === null ? 0 : text.split("\n").length;
}

function report(changed, total) {
  if (!changed.length) {
    console.log(`\nNo generated file would change (${total} checked).`);
    return;
  }
  console.log(`\n${changed.length} of ${total} generated files would change:`);
  for (const f of changed) {
    const d = describeFile(f);
    if (d.text) {
      console.log(
        `\n  ${f.file} [${f.area}]: ${lineCount(f.before)} lines became ${lineCount(f.after)}`
      );
      continue;
    }
    console.log(
      `\n  ${f.file} [${f.area}]: ${d.changed.length} cases changed, ${d.added.length} added, ${d.removed.length} removed`
    );
    for (const [label, list] of [
      ["changed", d.changed],
      ["added", d.added],
      ["removed", d.removed]
    ]) {
      if (list.length) {
        console.log(`    ${label}: ${names(list)}`);
      }
    }
    for (const s of d.shown) {
      console.log(`    ${s.name}:`);
      for (const x of s.at) {
        console.log(`      ${x.at}: ${x.was}  ->  ${x.now}`);
      }
    }
  }
}

/* ---------- the rule that allows a write ---------- */

/** The family of a rule id such as GEN-8.35 or ELECT-4.13, or throws the reason it is no rule. */
function ruleFamily(id) {
  const m = /^([A-Z]+)-(\d+\.\d+)$/.exec(id);
  if (!m) {
    throw new Error(
      `"${id}" is not a rule's name: write it as GEN-8.35 or ELECT-4.13`
    );
  }
  if (!RULE_AREAS[m[1]]) {
    throw new Error(
      `No rule family ${m[1]}: its areas are not listed in RULE_AREAS (rulebook/regenerate.js). Add it there, in this pull request.`
    );
  }
  const docs =
    m[1] === "GEN"
      ? [
          [
            "docs/engine/protocol.md",
            new RegExp(`^\\| ${m[2].replace(".", "\\.")} `, "m")
          ]
        ]
      : [
          [
            `docs/protocol/${m[1].toLowerCase()}.md`,
            new RegExp(`^\\| ${id.replace(".", "\\.")} `, "m")
          ]
        ];
  const found = docs.some(
    ([file, re]) =>
      fs.existsSync(path.join(ROOT, file)) &&
      re.test(fs.readFileSync(path.join(ROOT, file), "utf8"))
  );
  if (!found) {
    throw new Error(
      `${id} is in no protocol file. Write the rule down first (${docs[0][0]}), then run this again.`
    );
  }
  return m[1];
}

function refuse(changed, rules, allowed) {
  const outside = changed.filter((f) => !allowed.includes(f.area));
  console.log(
    `\nREFUSED, nothing written. ${rules.join(" and ")} may change the areas: ${allowed.join(", ")}.`
  );
  console.log("These files are outside them:");
  for (const f of outside) {
    const d = describeFile(f);
    const what = d.text
      ? ""
      : `: ${d.changed.length} changed, ${d.added.length} added, ${d.removed.length} removed`;
    console.log(`  ${f.file} [${f.area}]${what}`);
  }
  console.log(
    "\nA case outside the rule's areas changing is how a mistake looks: find which change reached it.\n" +
      "If the rule really does reach that area, add the area to its family in RULE_AREAS\n" +
      "(rulebook/regenerate.js) in this pull request, and say why in the description."
  );
}

function write(changed) {
  for (const f of changed) {
    const to = path.join(ROOT, f.file);
    if (f.after === null) {
      fs.rmSync(to);
    } else {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, f.after);
    }
  }
  console.log(
    `\nWrote ${changed.length} files. Read the changed cases above before you commit them.`
  );
}

/* ---------- the command ---------- */

function parse(argv) {
  if (!argv.length) {
    return { rules: [] };
  }
  if (argv[0] !== "--write" || argv.length < 2) {
    throw new Error(
      "Usage: npm run rulebook:regenerate [-- --write RULE-ID...]\n" +
        "  No arguments: show what would change, write nothing.\n" +
        "  --write GEN-8.35: write it, if every change is in the areas that rule may change."
    );
  }
  return { rules: argv.slice(1) };
}

function main() {
  const { rules } = parse(process.argv.slice(2));
  const allowed = [...new Set(rules.flatMap((r) => RULE_AREAS[ruleFamily(r)]))];
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "rulebook-regenerate-"));
  const log = path.join(work, "log.txt");
  // A signal is heard once the step running ends (a Ctrl-C also stops that step): remove the copy.
  for (const [signal, code] of [
    ["SIGINT", 130],
    ["SIGTERM", 143]
  ]) {
    process.on(signal, () => {
      fs.rmSync(work, { recursive: true, force: true });
      process.exit(code);
    });
  }
  const started = Date.now();
  try {
    console.log(
      `Making every derived file again in ${work} (Jest runs with 1 to 2 workers; on the shared Mac hold the heavy lock):`
    );
    copyTree(path.join(work, "tree"));
    runSteps(work, log);
    const tree = path.join(work, "tree");
    const changed = changedFiles(tree);
    const total = new Set([...generatedFiles(ROOT), ...generatedFiles(tree)])
      .size;
    report(changed, total);
    console.log(`\nTook ${Math.round((Date.now() - started) / 1000)}s.`);
    if (!rules.length) {
      console.log(
        changed.length
          ? "Nothing was written. To write these: npm run rulebook:regenerate -- --write RULE-ID (the rule you changed)."
          : "Nothing to write."
      );
      return 0;
    }
    if (changed.some((f) => !allowed.includes(f.area))) {
      refuse(changed, rules, allowed);
      return 2;
    }
    write(changed);
    return 0;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

if (require.main === module) {
  try {
    process.exitCode = main();
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}

module.exports = { RULE_AREAS, areaOfFile, caseList, differences, ruleFamily };
