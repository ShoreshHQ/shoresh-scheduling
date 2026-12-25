#!/usr/bin/env node
/**
 * The refusals of a setup save, counted from force-app, against docs/conversion/setup-refusals.json
 * (what became of each: moved to screens/setup, or left under a register row of
 * docs/conversion/register.md). A hand count missed one three times, because nobody could check a
 * total; this one can be checked, and fails when a refusal is added anywhere it looks and the
 * list was not told.
 *
 * A refusal site: in an Apex class or trigger that is not a test, each `addError(` and each
 * `throw` (comments and strings never count), and each validation rule file (one message each).
 *
 * Where it looks, "the family": every trigger, every `*TriggerHandler` class, every validation
 * rule, plus every class the list names (the classes a setup save goes through, found by reading;
 * the list holds them with the reason). A class outside the family that nobody listed is NOT
 * found: a new refusal in a new helper class is the one thing this cannot see, so a PR that adds a
 * class a setup save goes through adds it to the list.
 *
 * Fails when: a family file has sites and is not on the list; a listed file has another number of
 * sites; a listed file is gone; a list entry has no mark.
 *
 * Usage: node scripts/setup-refusals.js         (exit 1, listing each problem)
 *        node scripts/setup-refusals.js --total (prints the totals and the files by family)
 */
const fs = require("node:fs");
const path = require("node:path");
const { lexApex } = require("./namespace-safety");

const ROOT = path.resolve(__dirname, "..");
const SOURCE = "force-app";
const LIST = "docs/conversion/setup-refusals.json";
const isTestClass = (code) => /@IsTest\b/i.test(code.split(/\bclass\b/i)[0]);

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : [full];
    });
}

/** The refusal sites of one Apex source (0 for a test class). */
function sitesOfApex(source) {
  const { code } = lexApex(source);
  if (isTestClass(code)) return 0;
  return (
    (code.match(/\.addError\s*\(/gi) ?? []).length +
    (code.match(/\bthrow\b/gi) ?? []).length
  );
}

/** Each file under root with sites: { "<path from root>": { sites, family } }. */
function scan(root, listed) {
  const found = {};
  for (const file of walk(path.join(root, SOURCE))) {
    const rel = path.relative(root, file).split(path.sep).join("/");
    const base = path.basename(file);
    let sites = 0;
    let family = "";
    if (/\.validationRule-meta\.xml$/.test(base)) {
      sites = 1;
      family = "validation rule";
    } else if (/\.trigger$/.test(base)) {
      sites = sitesOfApex(fs.readFileSync(file, "utf8"));
      family = "trigger";
    } else if (/\.cls$/.test(base)) {
      sites = sitesOfApex(fs.readFileSync(file, "utf8"));
      family = /TriggerHandler\.cls$/.test(base)
        ? "trigger handler"
        : "listed class";
    }
    if (sites > 0 && (family !== "listed class" || listed.has(rel))) {
      found[rel] = { sites, family };
    }
  }
  return found;
}

/** The problems between what is found and what the list says, each a sentence. */
function problems(found, list) {
  const out = [];
  for (const [file, { sites, family }] of Object.entries(found)) {
    const entry = list[file];
    if (entry === undefined) {
      out.push(
        `${file} (${family}) has ${String(sites)} refusal site(s) and is not on the list`
      );
    } else if (entry.sites !== sites) {
      out.push(
        `${file} has ${String(sites)} refusal site(s); the list says ${String(entry.sites)}`
      );
    }
  }
  for (const [file, entry] of Object.entries(list)) {
    if (found[file] === undefined) {
      out.push(
        `${file} is on the list and has no refusal site any more (or is gone)`
      );
    }
    if (typeof entry.mark !== "string" || entry.mark.trim() === "") {
      out.push(
        `${file} is on the list with no mark (moved, or left with a register row)`
      );
    }
  }
  return out;
}

function main() {
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, LIST), "utf8")).files;
  const found = scan(ROOT, new Set(Object.keys(list)));
  if (process.argv.includes("--total")) {
    const by = {};
    for (const { sites, family } of Object.values(found)) {
      by[family] ??= { files: 0, sites: 0 };
      by[family].files += 1;
      by[family].sites += sites;
    }
    console.log(JSON.stringify(by, null, 2));
    return;
  }
  const bad = problems(found, list);
  if (bad.length > 0) {
    console.error(
      `The setup refusals list (${LIST}) is out of date:\n- ${bad.join("\n- ")}`
    );
    process.exit(1);
  }
  console.log(
    `Setup refusals: ${String(Object.keys(found).length)} files, all on the list.`
  );
}

if (require.main === module) main();
module.exports = { sitesOfApex, scan, problems };
