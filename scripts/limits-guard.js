#!/usr/bin/env node
/**
 * A limit is never loosened quietly (project rule, Greg 2026-11-27). A pull request may tighten
 * any of the limits below, never loosen one, unless its description says so in a line of its own:
 * "Limit loosened: <file> <name> (why)", which is how it says Greg agreed, as with the old-name
 * list. Tightening always passes. A watched file that disappears is a loosening, and so is any new
 * exception: a suppression or ignored path (a swap of one for another too), an entry or field in a
 * list, a key in a JSON file. Coverage floors and the old-name list have guards of their own
 * (apex-coverage-floors-guard.js, old-name-allowlist-guard.js).
 *
 * Usage: node scripts/limits-guard.js <folder holding the base branch's copies> [<root>]
 * The copies sit at their own paths under the folder (--list prints the paths). A file the base
 * doesn't have holds nothing to loosen. The pull request's text comes in PR_BODY.
 *
 * CI runs the base branch's copy, as it does the other guards, so it requires no repository file,
 * and takes its one package, js-yaml, from the checkout it judges.
 */
const fs = require("fs");
const path = require("path");

/** The description without HTML comments, which GitHub doesn't show (an open one hides the rest). */
const shown = (body) => (body || "").replace(/<!--[\s\S]*?(-->|$)/g, "");

const json = (text) => JSON.parse(text);
const yaml = (text) =>
  require(require.resolve("js-yaml", { paths: [process.cwd()] })).load(text) ||
  {};

/** An exception's name: what it lets through, without the words that say why or how often. */
const named = (entry) =>
  Object.entries(entry)
    .filter(([key]) => !["why", "reason", "count"].includes(key))
    .map(([, value]) => value)
    .join(" ");
/** { name: 1 } for each name, or how many times it appears. */
const tally = (names) =>
  names.reduce((all, n) => ({ ...all, [n]: (all[n] || 0) + 1 }), {});
const entries = (text) => tally(json(text).map(named));
const keys = (text) =>
  tally(Object.keys(json(text)).map((key) => `new key ${key}`));

/** The items of each `key: [...]` of jest.config.js, or the line itself if it isn't a list. */
function items(text, key) {
  const list = new RegExp(
    `\\b${key}:\\s*\\[([\\s\\S]*?)\\](?=,?[ \\t]*\\n(?: {2}\\S|\\}))`
  ).exec(text);
  if (!list) {
    const line = new RegExp(`^.*\\b${key}\\b.*$`, "m").exec(text);
    return line ? [line[0].trim()] : [];
  }
  return list[1]
    .replace(/^\s*\/\/.*$/gm, "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function jestFloors(text) {
  const out = {};
  for (const [, folder, body] of text.matchAll(
    /"(\.\/[^"]+\/)":\s*\{([^}]*)\}/g
  )) {
    for (const [, key, value] of body.matchAll(/(\w+):\s*([\d.]+)/g))
      out[`${folder} ${key}`] = Number(value);
  }
  for (const item of items(text, "collectCoverageFrom"))
    if (!item.startsWith('"!')) out[`collectCoverageFrom ${item}`] = 1;
  return out;
}

/** What jest.config.js leaves out, of the coverage or of the run. */
const jestExceptions = (text) =>
  tally([
    ...items(text, "collectCoverageFrom").filter((i) => i.startsWith('"!')),
    ...[
      "coveragePathIgnorePatterns",
      "testPathIgnorePatterns",
      "modulePathIgnorePatterns"
    ].flatMap((key) => items(text, key).map((item) => `${key} ${item}`))
  ]);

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
  for (const e of exceptions) out[named(e)] = (out[named(e)] || 0) + e.count;
  return out;
}

/** Each ignored path, and each file-and-rule pair with the most violations it lets through. */
function analyzerExceptions(text) {
  const { ignores, suppressions = {} } = yaml(text);
  const out = {};
  for (const file of [ignores?.files ?? []].flat()) out[`ignores ${file}`] = 1;
  for (const [file, list] of Object.entries(suppressions)) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const max = entry?.max_suppressed_violations ?? Infinity;
      const rest = { ...entry };
      delete rest.max_suppressed_violations;
      const name = `${file} ${named(rest)}`;
      out[name] = (out[name] || 0) + max;
    }
  }
  return out;
}

/** { "a.b": value } for every value under an object. */
const leaves = (value, at) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.assign(
        {},
        ...Object.entries(value).map(([key, under]) =>
          leaves(under, at ? `${at}.${key}` : key)
        )
      )
    : { [at]: JSON.stringify(value) };

/** Every other setting (rules, engines, anything new): changing one at all needs the line. */
function analyzerSettings(text) {
  const { ignores, suppressions, ...rest } = yaml(text);
  const other = { ...ignores };
  delete other.files;
  const switches = Object.entries(suppressions ?? {}).filter(
    ([, v]) => !Array.isArray(v)
  );
  return leaves(
    {
      ...rest,
      ignores: other,
      suppressions: Object.fromEntries(switches)
    },
    ""
  );
}

// floor: may not go down or go away. ceiling: may not go up or go away. allow: an exception list,
// which may not gain an entry or a count. same: may not change.
const LIMITS = {
  "jest.config.js": [
    ["floor", jestFloors],
    ["allow", jestExceptions]
  ],
  "rulebook/differential/baseline.json": [
    ["ceiling", bench],
    ["allow", keys]
  ],
  "scripts/lwc-file-size.js": [["ceiling", fileSize]],
  "scripts/pace.json": [["ceiling", json]],
  "scripts/style-drift-lists.json": [
    ["allow", styleLists],
    ["allow", keys]
  ],
  "scripts/wording-exceptions.json": [["allow", entries]],
  "scripts/wording-spoken.json": [["allow", entries]],
  "scripts/system-mode-sites.json": [["allow", json]],
  "scripts/template-classes.json": [["allow", keys]],
  "code-analyzer.yml": [
    ["allow", analyzerExceptions],
    ["same", analyzerSettings]
  ]
};

/** The names loosened from one file's base values to the pull request's. */
function loosened(kind, base, head) {
  const names = {
    floor: Object.keys(base),
    ceiling: Object.keys(base),
    allow: Object.keys(head),
    same: Object.keys({ ...base, ...head })
  }[kind];
  return names.filter((name) => {
    const was = base[name];
    const now = head[name];
    if (kind === "floor") return !(now >= was);
    if (kind === "ceiling") return !(now <= was);
    if (kind === "same") return now !== was;
    return was === undefined || now > was;
  });
}

/** Every loosening the description doesn't name: [{ file, name, was, now }]. */
function unsaid(baseDir, root, body = "") {
  const said = shown(body)
    .split(/\r?\n/)
    .filter((l) => /^\s*Limit loosened:/i.test(l));
  const read = (file) =>
    fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  return Object.entries(LIMITS).flatMap(([file, kinds]) => {
    const before = read(path.join(baseDir, file));
    if (before === null) return [];
    const after = read(path.join(root, file));
    const found =
      after === null
        ? [{ file, name: "deleted", was: "there" }]
        : kinds.flatMap(([kind, values]) => {
            const base = values(before);
            const head = values(after);
            return loosened(kind, base, head).map((name) => ({
              file,
              name,
              was: base[name],
              now: head[name]
            }));
          });
    return found.filter(
      (f) => !said.some((l) => l.includes(file) && l.includes(f.name))
    );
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
    `Limits guard failed: ${found.length} limit(s) loosened. Fix the cause. If it must be loosened, tell Greg in plain words and put these lines, with why, in the pull request's description, outside any HTML comment. Before there is a pull request: put them in a file and run \`npm run ready -- --pr-body <file>\`. GitHub reads the description as it was when the run started: after editing it, push a commit; re-running the job is not enough.`
  );
  for (const { file, name, was, now } of found)
    console.error(
      `  Limit loosened: ${file} ${name} (why)    [${was ?? "not there"} -> ${now ?? "gone"}]`
    );
  return 1;
}

if (require.main === module) process.exitCode = main();

module.exports = { LIMITS, shown, unsaid, main };
