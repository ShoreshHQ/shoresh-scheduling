#!/usr/bin/env node
/**
 * System-mode register check (CI-4, docs/ci-setup.md). Salesforce's security reviewer checks
 * Shoresh against docs/security-review/reviewer-notes.md, whose "Register of system-mode use"
 * names every class that reads or saves in system mode, with the reason. The 2026-11-29 audit
 * found seven classes using system mode that the register didn't name. This fails on any class or
 * trigger outside the tests that uses system mode and isn't named in the register's Where column.
 *
 * A registered class's count of system-mode sites is pinned in scripts/system-mode-sites.json, so a
 * new site in a class the register already names fails too, until its reason is in the register
 * (or at the code) and the pin goes up.
 *
 * System mode, in the code with comments blanked:
 * - `SYSTEM_MODE` anywhere (`WITH SYSTEM_MODE`, `AccessLevel.SYSTEM_MODE`, in a dynamic query too);
 * - a `Database.*` read or save (cursors and the Immediate and Async saves too), or
 *   `Search.query`, `find` or `suggest`, whose call doesn't say `USER_MODE`;
 * - `Database.emptyRecycleBin` (takes no access level);
 * - a save statement (`insert rows;`, `update(rows);`, not `insert as user rows;`) or an inline
 *   query (`[SELECT ...]`, `[FIND ...]`) without `WITH USER_MODE`;
 * - `Database.getDeleted`/`getUpdated`, `Approval.process`/`lock`/`unlock`, and `Flow.Interview`
 *   (a flow run from Apex), which take no access level;
 * - `without sharing`, and `inherited sharing` other than the four inner classes the notes name,
 *   whatever order the class's modifiers come in.
 * Apart from the register: every top-level class, and every inner class Salesforce starts on its
 * own (Queueable, Batchable, Schedulable, Finalizer), must say its sharing.
 * The register's Where column names a class by the first name of each item; a name in parentheses
 * or in prose after it doesn't count.
 * Regular expressions, not a parser (scripts/apex-name-clash.js reads Apex the same way).
 *
 * Usage: node scripts/system-mode-register.js   (exit 1, listing each one, if any is found)
 */
const fs = require("node:fs");
const path = require("node:path");
const { lexApex } = require("./namespace-safety");
const { walk } = require("./apex-name-clash");

const ROOT = path.resolve(__dirname, "..");
const SOURCE = "force-app";
const NOTES = "docs/security-review/reviewer-notes.md";
const HEADING = "## Register of system-mode use";
// Each registered class's count of system-mode sites (see check()).
const PINS_FILE = "scripts/system-mode-sites.json";

// Database methods that read or save, in system mode unless the call says USER_MODE.
const DATABASE_CALL =
  /\bDatabase\s*\.\s*(insert|update|upsert|delete|undelete|merge|query|queryWithBinds|countQuery|countQueryWithBinds|getQueryLocator|getQueryLocatorWithBinds|getCursor|getCursorWithBinds|getPaginationCursor|getPaginationCursorWithBinds|convertLead|insertImmediate|insertAsync|updateImmediate|updateAsync|deleteImmediate|deleteAsync)\s*\(/gi;
// SOSL and suggestions by text, in system mode unless the call says USER_MODE.
const SEARCH_CALL = /\bSearch\s*\.\s*(query|find|suggest)\s*\(/gi;
// A save statement (`insert rows;`, `update(rows);`); `insert as user rows;` is user mode.
const BARE_DML =
  /(?:^|[;{})]|\belse\b|\bdo\b)\s*(insert|update|upsert|delete|undelete|merge)(?:\s+(?!as\s+user\b)[^\s;=(]|\s*\()/gi;
// Platform calls that always run in system mode (they take no access level).
const ALWAYS_SYSTEM = [
  [
    /\bDatabase\s*\.\s*(getDeleted|getUpdated)\s*\(/gi,
    (m) => `Database.${m[1]}`
  ],
  [/\bApproval\s*\.\s*(process|lock|unlock)\s*\(/gi, (m) => `Approval.${m[1]}`],
  [/\bFlow\s*\.\s*Interview\b/gi, () => "Flow.Interview (a flow run from Apex)"]
];
// A class declaration with its modifiers, in any order (`public inherited sharing virtual class X`).
const CLASS_DECL =
  /((?:\b(?:public|private|protected|global|virtual|abstract|static|with\s+sharing|without\s+sharing|inherited\s+sharing)\s+)*)class\s+([A-Za-z_]\w*)([^{;]*)\{/gi;
// Interfaces whose class Salesforce starts on its own (not called from a with-sharing class).
const RUNS_ON_ITS_OWN = /\b(Queueable|Batchable|Schedulable|Finalizer)\b/i;
// The inner classes that inherit their outer class's sharing, each called only from its
// `with sharing` outer class (reviewer-notes.md, "How access works"). Any other
// `inherited sharing` counts as system mode to register.
const INHERITED_SHARING = new Set([
  "ImportUndo.Reversal",
  "LocationMerge.Merging",
  "SeasonTriggerHandler.SeasonRows",
  "WeekExceptions.OwnRows"
]);

/**
 * The code with comments blanked and each string literal reduced to the access level it names, if
 * any (`'... WITH SYSTEM_MODE'` -> `' SYSTEM_MODE '`): a dynamic query's mode is in its string, and
 * nothing else in a string is code. Lines are kept (an Apex string is on one line).
 */
function codeOf(source) {
  return source.replace(/'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\/\/.*$/gm, (m) => {
    if (m[0] !== "'") return m.replace(/[^\n]/g, " ");
    const mode = /\b(SYSTEM_MODE|USER_MODE)\b/i.exec(m);
    return mode ? `' ${mode[1]} '` : "''";
  });
}

/** The index of the bracket that closes the one at `open`. */
function closing(code, open) {
  const pairs = { "(": ")", "[": "]" };
  const want = pairs[code[open]];
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === code[open]) depth++;
    else if (code[i] === want && --depth === 0) return i;
  }
  return code.length;
}

const lineAt = (code, at) => code.slice(0, at).split("\n").length;

/** Whether a class is a test class (its code, comments blanked, has @IsTest). */
function isTest(source) {
  return /@IsTest\b/i.test(lexApex(source).code);
}

/** Every class declared in the code: [{ at, mods, name, rest, outer }] (outer: the first one). */
function declarations(code) {
  return [...code.matchAll(CLASS_DECL)].map((m, i) => ({
    at: m.index,
    mods: m[1],
    name: m[2],
    rest: m[3],
    outer: i === 0
  }));
}

/**
 * Sharing a class must state, whatever it reads: every top-level class says its sharing, and so
 * does an inner class Salesforce starts on its own (Queueable, Batchable, Schedulable, Finalizer),
 * since nothing with sharing calls it. [{ line, what }].
 */
function sharingNotStated(source) {
  const code = codeOf(source);
  return declarations(code)
    .filter(
      (d) =>
        !/sharing/i.test(d.mods) && (d.outer || RUNS_ON_ITS_OWN.test(d.rest))
    )
    .map((d) => ({
      line: lineAt(code, d.at),
      what: d.outer
        ? `class ${d.name} doesn't say its sharing`
        : `inner class ${d.name} runs on its own and doesn't say its sharing`
    }));
}

/** Each place one class or trigger uses system mode: [{ line, what }]. name: the file's class. */
function systemModeUses(source, name = "") {
  const uses = [];
  const code = codeOf(source);
  const add = (at, what) => uses.push({ line: lineAt(code, at), what });
  for (const m of code.matchAll(/\bSYSTEM_MODE\b/g))
    add(m.index, "SYSTEM_MODE");
  for (const [pattern, label] of [
    [DATABASE_CALL, "Database"],
    [SEARCH_CALL, "Search"]
  ]) {
    for (const m of code.matchAll(pattern)) {
      const open = m.index + m[0].length - 1;
      const call = code.slice(open, closing(code, open) + 1);
      if (!/\b(USER_MODE|SYSTEM_MODE)\b/i.test(call)) {
        add(m.index, `${label}.${m[1]} without an access level`);
      }
    }
  }
  for (const m of code.matchAll(/\bDatabase\s*\.\s*emptyRecycleBin\b/gi)) {
    add(m.index, "Database.emptyRecycleBin");
  }
  for (const m of code.matchAll(BARE_DML)) {
    add(m.index + m[0].indexOf(m[1]), `${m[1]} statement`);
  }
  for (const m of code.matchAll(/\[\s*(select|find)\b/gi)) {
    const query = code.slice(m.index, closing(code, m.index) + 1);
    if (!/\bWITH\s+(USER_MODE|SYSTEM_MODE)\b/i.test(query)) {
      add(m.index, "a query without WITH USER_MODE");
    }
  }
  for (const [pattern, label] of ALWAYS_SYSTEM) {
    for (const m of code.matchAll(pattern)) add(m.index, label(m));
  }
  for (const d of declarations(code)) {
    if (/without\s+sharing/i.test(d.mods)) add(d.at, "without sharing");
    if (
      /inherited\s+sharing/i.test(d.mods) &&
      !INHERITED_SHARING.has(`${name}.${d.name}`)
    ) {
      add(d.at, "inherited sharing");
    }
  }
  return uses.sort((a, b) => a.line - b.line);
}

/** Text with every parenthesized part (nested too) taken out: a note, never a name. */
function withoutParentheses(text) {
  let out = "";
  let depth = 0;
  for (const c of text) {
    if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0) out += c;
  }
  return out;
}

/**
 * The classes the register table's Where column names: the first name of each item (items are
 * separated by commas or semicolons; `Class.method` names Class). A name in parentheses or in the
 * prose after an item's first name (`OutgoingRows.seasonsSeen and seasonsSaid`) doesn't count.
 */
function registered(notes) {
  const start = notes.indexOf(HEADING);
  if (start < 0) throw new Error(`${NOTES} has no "${HEADING}" section`);
  const rest = notes.slice(start + HEADING.length);
  const end = rest.search(/\n## /);
  const section = end < 0 ? rest : rest.slice(0, end);
  const names = new Set();
  for (const line of section.split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    // | # | What | Where | Why |: cells[0] is before the first bar.
    if (cells.length < 5 || !/^\d+$/.test(cells[1])) continue;
    for (const item of withoutParentheses(cells[3]).split(/[,;]/)) {
      const name = /^\s*`?([A-Za-z_]\w*)/.exec(item);
      if (name) names.add(name[1]);
    }
  }
  return names;
}

/**
 * Each problem: [{ rel, name, uses, why }]. A class that uses system mode must be in the register,
 * and its count of system-mode sites must equal its pin in PINS_FILE, so a new site in a class the
 * register already names fails too: its reason goes in the register (or at the code), then the pin
 * goes up. A pin above the count goes down; a pin for a class with none goes.
 */
function check(files, notes, pins) {
  const names = registered(notes);
  const out = [];
  const seen = new Set();
  for (const { rel, source } of files) {
    const name = path.basename(rel).replace(/\.(cls|trigger)$/, "");
    if (rel.endsWith(".cls") && isTest(source)) continue;
    const unstated = rel.endsWith(".cls") ? sharingNotStated(source) : [];
    if (unstated.length) {
      out.push({
        rel,
        name,
        uses: unstated,
        why: "must say its sharing (with sharing)"
      });
    }
    const uses = systemModeUses(source, name);
    if (!uses.length) continue;
    seen.add(name);
    if (!names.has(name)) {
      out.push({ rel, name, uses, why: "not in the register" });
    } else if (pins[name] !== uses.length) {
      out.push({
        rel,
        name,
        uses,
        why:
          pins[name] === undefined
            ? `${uses.length} system-mode sites and no pin in ${PINS_FILE}`
            : `${uses.length} system-mode sites, pinned at ${pins[name]} in ${PINS_FILE}`
      });
    }
  }
  for (const name of Object.keys(pins).sort()) {
    if (!seen.has(name)) {
      out.push({
        rel: PINS_FILE,
        name,
        uses: [],
        why: `pinned, but uses no system mode: take it out of ${PINS_FILE}`
      });
    }
  }
  return out;
}

function scan(root = ROOT) {
  const files = walk(path.join(root, SOURCE))
    .filter((f) => /\.(cls|trigger)$/.test(f))
    .sort()
    .map((full) => ({
      rel: path.relative(root, full).split(path.sep).join("/"),
      source: fs.readFileSync(full, "utf8")
    }));
  return check(
    files,
    fs.readFileSync(path.join(root, NOTES), "utf8"),
    JSON.parse(fs.readFileSync(path.join(root, PINS_FILE), "utf8"))
  );
}

/** { Class: its count of system-mode sites } for every registered class that has any. */
function counts(root = ROOT) {
  const out = {};
  for (const full of walk(path.join(root, SOURCE)).filter((f) =>
    /\.(cls|trigger)$/.test(f)
  )) {
    const source = fs.readFileSync(full, "utf8");
    const name = path.basename(full).replace(/\.(cls|trigger)$/, "");
    if (full.endsWith(".cls") && isTest(source)) continue;
    const n = systemModeUses(source, name).length;
    if (n) out[name] = n;
  }
  return Object.fromEntries(
    Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1))
  );
}

function main() {
  const problems = scan();
  if (problems.length) {
    console.error(
      `System-mode register check failed (CI-4). A class that uses system mode must be in ${NOTES}'s register, with its reason, and its count of sites pinned in ${PINS_FILE}; or use user mode:`
    );
    for (const p of problems) {
      console.error(`  ${p.rel} (${p.name}): ${p.why}`);
      for (const u of p.uses) console.error(`    line ${u.line}: ${u.what}`);
    }
    return 1;
  }
  console.log(
    `System-mode register check passed: every class that uses system mode is in ${NOTES}'s register, at its pinned count of sites.`
  );
  return 0;
}

module.exports = {
  systemModeUses,
  registered,
  check,
  scan,
  counts,
  INHERITED_SHARING,
  sharingNotStated
};

if (require.main === module) {
  process.exitCode = main();
}
