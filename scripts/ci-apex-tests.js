#!/usr/bin/env node
/**
 * Picks the Apex test classes a pull request's change can affect (docs/ci-setup.md), so a pull
 * request in the `full` category (scripts/ci-pr-category.js) need not run all of them. Nightly
 * and by-hand runs still run every class.
 *
 * A changed class counts, and so does every class that names it, and every class that names
 * those, and so on (Apex ignores case, so names are compared in lower case). The test classes
 * among them are the ones to run. A screen Apex repeats (MIRRORED_SCREENS) counts as a change to
 * its Apex class, and shared examples an Apex test reads (EXAMPLES_READ_BY) count as a change to
 * that test. Files that cannot affect Apex (docs, other screens, other static resources) are
 * ignored.
 * It says `all` whenever in doubt: a test data builder (*TestData), a trigger, a class a trigger
 * calls or one such a class reaches (CI-1: tests reach a trigger through saves, which names can't
 * follow), an object or field, a permission set, project or CI files, any other path, an empty
 * file list, or more than MAX_SELECTED test classes.
 *
 * Usage: node scripts/ci-apex-tests.js <base-ref>
 * Prints `apex_tests=<all|none|Class1,Class2,...>` and `apex_reason=<...>` lines (for $GITHUB_OUTPUT).
 * The workflow runs the base branch's copy, as it does ci-pr-category.js, so it must stay
 * self-contained (no require of other repository files).
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const CLASSES_DIR = "force-app/main/default/classes";
const TRIGGERS_DIR = "force-app/main/default/triggers";
const MAX_SELECTED = 40;

// Paths that cannot change what an Apex test does: their own checks cover them.
const NO_APEX_EFFECT = [
  /^docs\//,
  /^\.claude\//,
  /^prototypes\//,
  /^jest\//,
  /^skills\//,
  // The connector's version and manifest: only the Connector static resource, which no Apex test reads.
  /^connect\/extension\//,
  /^\.vscode\//,
  /^(?!force-app\/|\.github\/)[^/].*\.md$/,
  /^(NOTICE|\.gitignore|\.gitleaksignore|\.prettierrc|\.prettierignore|eslint\.config\.js|code-analyzer\.yml|jest\.config\.js|jest\.namespaced\.config\.js)$/,
  /^force-app\/main\/default\/lwc\//,
  /^force-app\/main\/default\/staticresources\//
];

// The Apex class that repeats each screen's rules (ci-pr-category.js lists the same screens; a test keeps them so).
const MIRRORED_SCREENS = {
  weekEditor: "AgentCell",
  campSetup: "AgentSetupNewRow",
  program: "AgentSetupNewRow",
  newRows: "AgentSetupNewRow",
  errors: "AgentVersions",
  sameLocation: "AgentSameLocations",
  setupKinds: "SetupKinds"
};

// The Apex tests that read each shared-examples static resource: a change to the examples runs
// them (ci-pr-category.js lists the same resources; a test keeps them so, and keeps this list to
// every class that queries a static resource by name).
const EXAMPLES_READ_BY = {
  CellExamples: ["CellExamplesTest"],
  FixedOverExamples: ["FixedOverExamplesTest"],
  JoinExamples: ["ScheduleGridJoinsTest"],
  NewRowExamples: ["NewRowExamplesTest"],
  RuleExamples: [
    "RuleExamplesTest",
    "SameLocationExamplesTest",
    "SetTimeClashExamplesTest"
  ],
  SameNameExamples: ["SameNameExamplesTest"],
  SeatExamples: ["ElectiveSeatExamplesTest"],
  UndoRecordExamples: ["AgentUndoRecordTest"],
  SetupKinds: ["SetupKindsTest"]
};

/** Apex source without comments or strings, so a name in either does not count as a use. */
function code(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/.*$/gm, " ")
    .replace(/'(?:\\.|[^'\\])*'/g, "''");
}

/**
 * Whether a class has test methods: an @IsTest annotation (with or without arguments, before or
 * after other annotations) after the class is declared, or a testMethod. A class marked @IsTest
 * with no test methods (test data helpers) has nothing to run. scripts/run-apex-tests.mjs uses this.
 */
function hasTestMethods(source) {
  const c = code(source);
  const declared = c.search(/\bclass\b/i);
  return (
    declared >= 0 &&
    (/@IsTest\b/i.test(c.slice(declared)) || /\btestMethod\b/i.test(c))
  );
}

/**
 * Who names whom, read once: { byLower: lower-case name -> class, usedBy: class -> the classes
 * whose code names it }.
 */
function usageOf(classes) {
  const names = Object.keys(classes);
  const byLower = new Map(names.map((n) => [n.toLowerCase(), n]));
  const usedBy = new Map(names.map((n) => [n, []]));
  for (const name of names) {
    const words = new Set(code(classes[name]).toLowerCase().match(/\w+/g));
    for (const word of words) {
      const used = byLower.get(word);
      if (used && used !== name) usedBy.get(used).push(name);
    }
  }
  return { byLower, usedBy };
}

/**
 * classes: { Name: source }. Returns { tests, why, chain }: the test classes that reach a changed
 * class, for each the chain that reached it ("AgentElectivesTest <- AgentElectives"), and chain:
 * every class reached (test or not) -> its chain.
 */
function affectedTests(changed, classes, usage = usageOf(classes)) {
  const { byLower, usedBy } = usage;
  const chain = new Map();
  const queue = [];
  for (const c of changed) {
    const name = byLower.get(c.toLowerCase());
    if (name && !chain.has(name)) {
      chain.set(name, name);
      queue.push(name);
    }
  }
  while (queue.length) {
    const name = queue.shift();
    for (const user of usedBy.get(name)) {
      if (!chain.has(user)) {
        chain.set(user, `${user} <- ${chain.get(name)}`);
        queue.push(user);
      }
    }
  }
  const tests = [...chain.keys()]
    .filter((n) => hasTestMethods(classes[n]))
    .sort();
  return { tests, why: tests.map((t) => chain.get(t)), chain };
}

/**
 * CI-1. The classes the triggers name: Map class -> the trigger that names it. A test reaches a
 * trigger by saving a record, never by naming it, so a change that reaches one of these classes
 * can affect any test that saves that object.
 */
function triggerCalls(classes, triggers) {
  const byLower = new Map(
    Object.keys(classes).map((n) => [n.toLowerCase(), n])
  );
  const called = new Map();
  for (const [trigger, source] of Object.entries(triggers)) {
    for (const word of new Set(code(source).toLowerCase().match(/\w+/g))) {
      const name = byLower.get(word);
      if (name && !called.has(name)) called.set(name, trigger);
    }
  }
  return called;
}

/**
 * The decision for a list of changed files. classes and triggers: { Name: source } of the pull
 * request.
 */
function select(files, classes, triggers = {}) {
  const all = (reason) => ({ tests: "all", reason, why: [] });
  if (files.length === 0) return all("no changed files found");
  const changed = [];
  for (const file of files) {
    const screen = /^force-app\/main\/default\/lwc\/(\w+)\//.exec(file);
    if (screen && MIRRORED_SCREENS[screen[1]]) {
      changed.push(MIRRORED_SCREENS[screen[1]]);
      continue;
    }
    const resource =
      /^force-app\/main\/default\/staticresources\/(\w+)[./]/.exec(file);
    if (resource && EXAMPLES_READ_BY[resource[1]]) {
      changed.push(...EXAMPLES_READ_BY[resource[1]]);
      continue;
    }
    if (NO_APEX_EFFECT.some((r) => r.test(file))) continue;
    const apex = new RegExp(`^${CLASSES_DIR}/(\\w+)\\.cls(-meta\\.xml)?$`).exec(
      file
    );
    if (!apex) return all(`${file} can affect many tests`);
    if (/TestData$/.test(apex[1])) {
      return all(`${apex[1]} is a test data builder many tests use`);
    }
    changed.push(apex[1]);
  }
  if (changed.length === 0) {
    return { tests: [], reason: "no Apex change", why: [] };
  }
  const usage = usageOf(classes);
  const { tests, why, chain } = affectedTests(changed, classes, usage);
  const called = triggerCalls(classes, triggers);
  const inTrigger = [...chain.keys()].sort().find((name) => called.has(name));
  if (inTrigger) {
    return all(
      `${chain.get(inTrigger)} runs inside ${called.get(inTrigger)}, and tests reach a trigger by saving records, not by name`
    );
  }
  // CI-6: a changed class no test class reaches would run no test at all; run them all instead.
  const unreached = [...new Set(changed)]
    .filter((name) => classes[name] !== undefined)
    .find((name) => affectedTests([name], classes, usage).tests.length === 0);
  if (unreached) {
    return all(
      `no test class reaches ${unreached}, so it would be tested nowhere`
    );
  }
  if (tests.length > MAX_SELECTED) {
    return all(
      `${tests.length} test classes reach the change (more than ${MAX_SELECTED})`
    );
  }
  return {
    tests,
    reason: `${tests.length} test class${tests.length === 1 ? "" : "es"} reach ${[...new Set(changed)].join(", ")}`,
    why
  };
}

/** { Name: source } of every file in dir with the extension (none if dir doesn't exist). */
function readSources(dir, extension) {
  const sources = {};
  if (!fs.existsSync(dir)) return sources;
  for (const file of fs.readdirSync(dir)) {
    if (file.endsWith(extension)) {
      sources[file.slice(0, -extension.length)] = fs.readFileSync(
        path.join(dir, file),
        "utf8"
      );
    }
  }
  return sources;
}

function changedFiles(baseRef) {
  // --no-renames: a moved file shows as a deletion and an addition, so both paths count.
  const out = execFileSync(
    "git",
    ["diff", "--name-only", "--no-renames", `origin/${baseRef}...HEAD`],
    { encoding: "utf8" }
  );
  return out.split("\n").filter(Boolean);
}

if (require.main === module) {
  let result;
  try {
    result = select(
      changedFiles(process.argv[2]),
      readSources(CLASSES_DIR, ".cls"),
      readSources(TRIGGERS_DIR, ".trigger")
    );
  } catch (e) {
    result = {
      tests: "all",
      reason: `could not work out the tests (${e.message.split("\n")[0]})`,
      why: []
    };
  }
  // The chains go to the log (stderr), the answer to $GITHUB_OUTPUT (stdout).
  result.why.forEach((w) => console.error(`  ${w}`));
  const tests =
    result.tests === "all" ? "all" : result.tests.join(",") || "none";
  console.log(`apex_tests=${tests}`);
  console.log(`apex_reason=${result.reason.replace(/[\r\n]/g, " ")}`);
}

module.exports = {
  select,
  affectedTests,
  triggerCalls,
  hasTestMethods,
  MIRRORED_SCREENS,
  EXAMPLES_READ_BY
};
