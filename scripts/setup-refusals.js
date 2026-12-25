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
 * Closing that gap: a class that can refuse, is named directly (in code, not a comment or string)
 * by a listed class, and is not listed, fails too. Each is either listed with its mark, or put in
 * `notASetupSave` with the reason it is not part of a setup save. Only direct naming is followed,
 * one step from the list; an entry marked `"follow": false` is counted but not followed (its
 * neighbours belong to another piece), so the search stops there.
 *
 * Fails when: a family file has sites and is not on the list; a listed file has another number of
 * sites; a listed file is gone; a list entry has no mark; a class a listed one names can refuse and
 * is in neither place.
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

/** Every non-test Apex class under root that has a refusal site: { "<Name>": "<path>" }. */
function refusingClasses(root) {
  const by = {};
  for (const file of walk(path.join(root, SOURCE))) {
    if (!/\.cls$/.test(file)) continue;
    if (sitesOfApex(fs.readFileSync(file, "utf8")) > 0) {
      by[path.basename(file, ".cls")] = path
        .relative(root, file)
        .split(path.sep)
        .join("/");
    }
  }
  return by;
}

/**
 * The classes a listed class names in its code that can refuse and are neither listed nor in
 * `notASetupSave`: { "<path>": ["<listed class that names it>", ...] }.
 */
function namedButUnlisted(root, list, notASetupSave) {
  const refusing = refusingClasses(root);
  const lowered = new Map(
    Object.entries(refusing).map(([n, f]) => [n.toLowerCase(), f])
  );
  const found = {};
  for (const file of Object.keys(list)) {
    const full = path.join(root, file);
    if (
      !/\.cls$/.test(file) ||
      !fs.existsSync(full) ||
      list[file].follow === false
    )
      continue;
    const { code } = lexApex(fs.readFileSync(full, "utf8"));
    // Apex ignores case in names.
    for (const word of new Set(code.match(/\b[A-Za-z_]\w*\b/g) ?? [])) {
      const target = lowered.get(word.toLowerCase());
      if (
        target !== undefined &&
        target !== file &&
        list[target] === undefined &&
        notASetupSave[target] === undefined
      ) {
        (found[target] ??= []).push(path.basename(file, ".cls"));
      }
    }
  }
  return found;
}

function main() {
  const whole = JSON.parse(fs.readFileSync(path.join(ROOT, LIST), "utf8"));
  const list = whole.files;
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
  for (const [file, by] of Object.entries(
    namedButUnlisted(ROOT, list, whole.notASetupSave ?? {})
  )) {
    bad.push(
      `${file} can refuse and is named by ${by.sort().join(", ")}: list it with its mark, or give the reason it is not a setup save under "notASetupSave"`
    );
  }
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
module.exports = { sitesOfApex, scan, problems, namedButUnlisted };
