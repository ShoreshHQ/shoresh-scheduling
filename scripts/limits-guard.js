#!/usr/bin/env node
/**
 * A limit is never loosened quietly (project rule, Greg 2026-11-27). A pull request may tighten
 * any of the limits below, never loosen one, unless its description says so in a line of its own:
 * "Limit loosened: <file> <name> (why)", which is how it says Greg agreed, as with the old-name
 * list. Tightening always passes. Coverage floors and the old-name list have guards of
 * their own (apex-coverage-floors-guard.js, old-name-allowlist-guard.js).
 *
 * Usage: node scripts/limits-guard.js <folder holding the base branch's copies> [<root>]
 * The copies sit at their own paths under the folder (--list prints the paths). A file the base
 * doesn't have holds nothing to loosen. The pull request's text comes in PR_BODY.
 *
 * CI runs the base branch's copy, as it does the other guards, so it stays self-contained (no
 * require of repository files or packages).
 */
const fs = require("fs");
const path = require("path");

const json = (text) => JSON.parse(text);
/** { name: 1 } for each name, or how many times it appears. */
const tally = (names) =>
  names.reduce((all, n) => ({ ...all, [n]: (all[n] || 0) + 1 }), {});

function jestCoverage(text) {
  const out = {};
  for (const [, folder, body] of text.matchAll(
    /"(\.\/[^"]+\/)":\s*\{([^}]*)\}/g
  )) {
    for (const [, key, value] of body.matchAll(/(\w+):\s*([\d.]+)/g))
      out[`${folder} ${key}`] = Number(value);
  }
  return out;
}

function bench(text) {
  const { margin, sizeMargin, wasmBytes, camps = {} } = json(text);
  const out = { margin, sizeMargin, wasmBytes };
  for (const [camp, times] of Object.entries(camps))
    for (const [key, value] of Object.entries(times))
      out[`${camp} ${key}`] = value;
  return out;
}

function fileSize(text) {
  const found = /^const LIMIT = (\d+);/m.exec(text);
  return found ? { LIMIT: Number(found[1]) } : {};
}

function styleLists(text) {
  const { exceptions = [], stillToRestyle = {} } = json(text);
  const out = tally(
    Object.entries(stillToRestyle).flatMap(([file, values]) =>
      values.map((v) => `${file} ${v}`)
    )
  );
  for (const e of exceptions)
    out[`${e.file} ${e.kind} ${e.property}: ${e.value}`] = e.count;
  return out;
}

/**
 * Counts, not entries, so a swap of one suppression for another passes: how many there are, how
 * many violations they allow, how many set no limit, and how many paths are ignored.
 */
function analyzer(text) {
  const lines = text.split(/\r?\n/).filter((l) => !/^\s*#/.test(l));
  const count = (re) => lines.filter((l) => re.test(l)).length;
  const limits = lines.flatMap((l) => {
    const found = /max_suppressed_violations:\s*(\d+)/.exec(l);
    return found ? [Number(found[1])] : [];
  });
  const entries = count(/rule_selector:/);
  return {
    suppressions: entries,
    "violations suppressed": limits.reduce((a, b) => a + b, 0),
    "suppressions with no limit": entries - limits.length,
    "ignored paths": count(/^\s*- (?!rule_selector|reason|max_)/)
  };
}

// floor: may not go down or go away. ceiling: may not go up or go away. allow: an exception list,
// which may not gain an entry or a count.
const LIMITS = {
  "jest.config.js": ["floor", jestCoverage],
  "rulebook/differential/baseline.json": ["ceiling", bench],
  "scripts/lwc-file-size.js": ["ceiling", fileSize],
  "scripts/style-drift-lists.json": ["allow", styleLists],
  "scripts/wording-exceptions.json": [
    "allow",
    (t) => tally(json(t).map((e) => `${e.file} ${e.text}`))
  ],
  "scripts/wording-spoken.json": [
    "allow",
    (t) => tally(json(t).map((e) => `${e.source} ${e.part}`))
  ],
  "scripts/system-mode-sites.json": ["allow", json],
  "code-analyzer.yml": ["allow", analyzer]
};

/** The names loosened from one file's base values to the pull request's. */
function loosened(kind, base, head) {
  const names = Object.keys(kind === "allow" ? head : base);
  return names.filter((name) => {
    const was = base[name];
    const now = head[name];
    if (kind === "floor") return !(now >= was);
    if (kind === "ceiling") return !(now <= was);
    return was === undefined || now > was;
  });
}

/** Every loosening the description doesn't name: [{ file, name, was, now }]. */
function unsaid(baseDir, root, body = "") {
  const said = body
    .split(/\r?\n/)
    .filter((l) => /^\s*Limit loosened:/i.test(l));
  const read = (file) =>
    fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  return Object.entries(LIMITS).flatMap(([file, [kind, values]]) => {
    const before = read(path.join(baseDir, file));
    if (before === null) return [];
    const after = read(path.join(root, file));
    const base = values(before);
    const head = after === null ? {} : values(after);
    return loosened(kind, base, head)
      .filter((n) => !said.some((l) => l.includes(file) && l.includes(n)))
      .map((name) => ({ file, name, was: base[name], now: head[name] }));
  });
}

function main(argv = process.argv.slice(2), env = process.env) {
  if (argv[0] === "--list") {
    console.log(Object.keys(LIMITS).join("\n"));
    return 0;
  }
  const [baseDir, root = "."] = argv;
  if (!baseDir) {
    console.error("Usage: node scripts/limits-guard.js <base folder> [<root>]");
    return 2;
  }
  let found;
  try {
    found = unsaid(baseDir, root, env.PR_BODY || "");
  } catch (e) {
    console.error(`Limits guard failed: ${e.message}`);
    return 1;
  }
  if (!found.length) {
    console.log("Limits guard passed: nothing loosened unsaid.");
    return 0;
  }
  console.error(
    `Limits guard failed: ${found.length} limit(s) loosened. Fix the cause. If it must be loosened, tell Greg in plain words and put these lines, with why, in the pull request's description:`
  );
  for (const { file, name, was, now } of found)
    console.error(
      `  Limit loosened: ${file} ${name} (why)    [${was ?? "not there"} -> ${now ?? "gone"}]`
    );
  return 1;
}

if (require.main === module) process.exitCode = main();

module.exports = { LIMITS, unsaid, main };
