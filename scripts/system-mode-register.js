#!/usr/bin/env node
/**
 * System-mode register check (CI-4, docs/ci-setup.md). Salesforce's security reviewer checks
 * Shoresh against docs/security-review/reviewer-notes.md, whose "Register of system-mode use"
 * names every class that reads or saves in system mode, with the reason. The 2026-11-29 audit
 * found seven classes using system mode that the register didn't name. This fails on any class or
 * trigger outside the tests that uses system mode and isn't named in the register's Where column.
 *
 * System mode, in the code with comments blanked:
 * - `SYSTEM_MODE` anywhere (`WITH SYSTEM_MODE`, `AccessLevel.SYSTEM_MODE`, in a dynamic query too);
 * - a `Database.*` save or query whose call doesn't say `USER_MODE` (it runs in system mode);
 * - `Database.emptyRecycleBin` (takes no access level);
 * - a bare save statement (`insert rows;`) or an inline query (`[SELECT ...]`, `[FIND ...]`)
 *   without `WITH USER_MODE`: both run in system mode.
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

const DATABASE_CALL =
  /\bDatabase\s*\.\s*(insert|update|upsert|delete|undelete|merge|query|queryWithBinds|countQuery|countQueryWithBinds|getQueryLocator|getQueryLocatorWithBinds|convertLead)\s*\(/gi;
const BARE_DML =
  /(?:^|[;{})]|\belse\b)\s*(insert|update|upsert|delete|undelete|merge)\s+[^;=(]/gi;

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

/** Each place one class or trigger uses system mode: [{ line, what }]. */
function systemModeUses(source) {
  const uses = [];
  const code = codeOf(source);
  for (const m of code.matchAll(/\bSYSTEM_MODE\b/g)) {
    uses.push({ line: lineAt(code, m.index), what: "SYSTEM_MODE" });
  }
  for (const m of code.matchAll(DATABASE_CALL)) {
    const open = m.index + m[0].length - 1;
    const call = code.slice(open, closing(code, open) + 1);
    if (!/\bUSER_MODE\b/i.test(call) && !/\bSYSTEM_MODE\b/i.test(call)) {
      uses.push({
        line: lineAt(code, m.index),
        what: `Database.${m[1]} without an access level`
      });
    }
  }
  for (const m of code.matchAll(/\bDatabase\s*\.\s*emptyRecycleBin\b/gi)) {
    uses.push({
      line: lineAt(code, m.index),
      what: "Database.emptyRecycleBin"
    });
  }
  for (const m of code.matchAll(BARE_DML)) {
    const at = m.index + m[0].indexOf(m[1]);
    uses.push({ line: lineAt(code, at), what: `${m[1]} statement` });
  }
  for (const m of code.matchAll(/\[\s*(select|find)\b/gi)) {
    const query = code.slice(m.index, closing(code, m.index) + 1);
    if (!/\bWITH\s+(USER_MODE|SYSTEM_MODE)\b/i.test(query)) {
      uses.push({
        line: lineAt(code, m.index),
        what: "a query without WITH USER_MODE"
      });
    }
  }
  return uses.sort((a, b) => a.line - b.line);
}

/** The names in the register table's Where column (each word, so `Class.method` names Class). */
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
    for (const word of cells[3].match(/\w+/g) || []) names.add(word);
  }
  return names;
}

/** [{ rel, name, uses }] for each class or trigger using system mode that the register doesn't name. */
function check(files, notes) {
  const names = registered(notes);
  const out = [];
  for (const { rel, source } of files) {
    const name = path.basename(rel).replace(/\.(cls|trigger)$/, "");
    if (rel.endsWith(".cls") && isTest(source)) continue;
    const uses = systemModeUses(source);
    if (uses.length && !names.has(name)) out.push({ rel, name, uses });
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
  return check(files, fs.readFileSync(path.join(root, NOTES), "utf8"));
}

function main() {
  const missing = scan();
  if (missing.length) {
    console.error(
      `System-mode register check failed (CI-4): these use system mode but ${NOTES}'s register doesn't name them. Add each to the register's row for its reason (and the reason at the code), or use user mode:`
    );
    for (const m of missing) {
      console.error(`  ${m.rel}`);
      for (const u of m.uses) console.error(`    line ${u.line}: ${u.what}`);
    }
    return 1;
  }
  console.log(
    `System-mode register check passed: every class that uses system mode is in ${NOTES}'s register.`
  );
  return 0;
}

module.exports = { systemModeUses, registered, check, scan };

if (require.main === module) {
  process.exitCode = main();
}
