/**
 * Splits a long test run into parts that run side by side on GitHub, and proves that together the
 * parts ran every test file once (docs/ci-setup.md, "Long checks in parts").
 *
 * Three suites: `jest` (every file `sfdx-lwc-jest --listTests` names, the files the one-job run used
 * to run), `cloudflare` and `walk` (every file the quoted patterns in cloudflare/package.json's "test"
 * and "app:test" scripts match). Nobody lists a test file: a new one is found by the same pattern the
 * tests are run by, and goes to the lightest part.
 *
 *   node scripts/ci-split.js list <suite>                   every file, one per line
 *   node scripts/ci-split.js part <suite> <index> <count>   this part's files, relative to the folder
 *                                                           it is run in (index counts from 1)
 *   node scripts/ci-split.js ran <suite> <results> <index> <count> <out>
 *                       what the part ran, from Jest's --json file or the node:test reporter's file
 *                       (scripts/ci-node-test-reporter.mjs), written as the part's proof
 *   node scripts/ci-split.js prove <suite> <folder> [<list>]  every proof under <folder>: every file ran
 *                       in exactly one part, none missing, none twice, none that doesn't exist. <list> is
 *                       a file of the test files as a separate read of the folder (ls, git ls-files)
 *                       made them, one per line; this code's own listing must equal it, so a
 *                       splitter that loses files cannot agree with itself
 *   node scripts/ci-split.js agree <suite> <list>           only that: this code's listing equals <list>
 *   node scripts/ci-split.js homeless       every test file git keeps that no check runs: a name or a
 *                       folder no suite looks in (run by lint)
 *   node scripts/ci-split.js recent [<out>]   asks GitHub what each file took in the last nightly run on
 *                       main, and writes it to <out>, or over scripts/ci-test-times.json
 *
 * GitHub splits by last night's own times (TEST_TIMES, one file made once per run for every part), so
 * nobody keeps them up: on 2027-01-01 the kept file lacked 133 of 552 test files. Where last night's
 * can't be had it says so and uses the kept file.
 *
 * The split is the same in every part (same files, same times, same rule), so the parts agree
 * without talking to each other. A file with no time yet is estimated from its size.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const TIMES_FILE = path.join(__dirname, "ci-test-times.json");

/** Repo-relative, with forward slashes. */
const toId = (file, root = ROOT) =>
  path.relative(root, path.resolve(root, file)).split(path.sep).join("/");

/** The files the Jest job runs: what Jest itself lists, with the repo's own config. */
function jestFiles(root = ROOT) {
  const bin = path.join(root, "node_modules", ".bin", "sfdx-lwc-jest");
  const out = execFileSync(bin, ["--", "--listTests"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024
  });
  return out
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => path.isAbsolute(line))
    .map((line) => toId(line, root));
}

/** The quoted patterns in a package.json test script, as `npm test` hands them to node --test. */
function testPatterns(script) {
  return [...script.matchAll(/"([^"]*\*[^"]*)"/g)].map((m) => m[1]);
}

/** The files a cloudflare/ npm script runs: the script's own patterns, expanded the same way. */
function scriptFiles(script, root = ROOT) {
  const dir = path.join(root, "cloudflare");
  const pkg = JSON.parse(
    fs.readFileSync(path.join(dir, "package.json"), "utf8")
  );
  const patterns = testPatterns(pkg.scripts[script]);
  if (patterns.length === 0) {
    throw new Error(
      `cloudflare/package.json's "${script}" script has no quoted pattern to split by: ${pkg.scripts[script]}`
    );
  }
  return patterns
    .flatMap((pattern) => fs.globSync(pattern, { cwd: dir }))
    .map((file) => toId(path.join(dir, file), root));
}

const SUITES = {
  jest: jestFiles,
  cloudflare: (root) => scriptFiles("test", root),
  walk: (root) => scriptFiles("app:test", root)
};

// Run by a job of its own, which builds the Rust engine first (jest.differential.config.js).
const DIFFERENTIAL = /^rulebook\/differential\/__tests__\/[^/]+\.test\.js$/;

/** The test files among `files` that no suite runs. */
const homeless = (files, run) =>
  files.filter(
    (f) =>
      /\.(test|spec)\.[cm]?[jt]sx?$/.test(f) &&
      !run.has(f) &&
      !DIFFERENTIAL.test(f)
  );

/** Every file of a suite, sorted, once each; throws when there are none. */
function universe(suite, root = ROOT) {
  if (!SUITES[suite])
    throw new Error(
      `Unknown suite "${suite}" (${Object.keys(SUITES).join(", ")}).`
    );
  const files = [...new Set(SUITES[suite](root))].sort();
  if (files.length === 0) throw new Error(`No test file found for ${suite}.`);
  return files;
}

/**
 * The parts: longest first, each file to the part with the least time so far. Same inputs, same
 * parts. `times` is seconds by file; a file without one is estimated from its size at the rate of
 * the files that have one (its size alone when none has).
 * @param {string[]} files
 * @param {Record<string, number>} times
 * @param {Record<string, number>} sizes bytes by file
 * @param {number} count
 * @returns {string[][]} count lists, each sorted
 */
function assign(files, times, sizes, count) {
  const known = files.filter((f) => typeof times[f] === "number");
  const seconds = known.reduce((sum, f) => sum + times[f], 0);
  const bytes = known.reduce((sum, f) => sum + (sizes[f] || 0), 0);
  const rate = bytes > 0 ? seconds / bytes : 1;
  const cost = (f) =>
    typeof times[f] === "number" ? times[f] : (sizes[f] || 0) * rate;
  const order = [...files].sort(
    (a, b) => cost(b) - cost(a) || (a < b ? -1 : 1)
  );
  const parts = Array.from({ length: count }, () => ({ load: 0, files: [] }));
  for (const file of order) {
    const lightest = parts.reduce((best, p) => (p.load < best.load ? p : best));
    lightest.files.push(file);
    lightest.load += cost(file);
  }
  return parts.map((p) => p.files.sort());
}

/** Last night's times where GitHub's run has them (TEST_TIMES), else the kept ones. */
function readTimes(recent = process.env.TEST_TIMES) {
  const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
  if (recent) {
    try {
      return read(recent);
    } catch (error) {
      console.error(
        `::warning::Last night's test times can't be read (${error.message}), so the parts are split by scripts/ci-test-times.json, which may be old.`
      );
    }
  }
  return fs.existsSync(TIMES_FILE) ? read(TIMES_FILE) : {};
}

/** `kept` with each suite the proofs hold put in its place; only files that exist, so none outlives its test. */
function timesOf(proofs, kept, root = ROOT) {
  const times = { ...kept };
  for (const suite of new Set(proofs.map((p) => p.suite))) {
    const files = proofs
      .filter((p) => p.suite === suite)
      .flatMap((p) => Object.entries(p.files))
      .filter(([file]) => fs.existsSync(path.join(root, file)))
      .sort(([a], [b]) => (a < b ? -1 : 1));
    times[suite] = Object.fromEntries(
      files.map(([file, r]) => [file, Math.round(r.seconds * 10) / 10])
    );
  }
  return times;
}

/** What each file took in main's last passing nightly run, which runs them all. */
function recentTimes() {
  const gh = (...args) =>
    execFileSync("gh", args, { cwd: ROOT, encoding: "utf8", timeout: 120000 });
  const [run] = JSON.parse(
    gh(
      "api",
      "repos/{owner}/{repo}/actions/workflows/ci.yml/runs?event=schedule&branch=main&status=success&per_page=1"
    )
  ).workflow_runs;
  if (!run) throw new Error("no nightly run has passed");
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "test-times-"));
  try {
    gh(
      ...["run", "download", String(run.id)],
      ...["--pattern", "*-part-*", "--dir", folder]
    );
    const proofs = readProofs(folder);
    if (!proofs.length) throw new Error(`run ${run.id} left no times`);
    return { run: run.id, times: timesOf(proofs, readTimes("")) };
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

/** This part's files (index from 1), by the committed times. */
function partFiles(suite, index, count, root = ROOT, times = readTimes()) {
  if (
    !Number.isInteger(index) ||
    !Number.isInteger(count) ||
    index < 1 ||
    index > count
  ) {
    throw new Error(`Part ${index} of ${count} does not exist.`);
  }
  const files = universe(suite, root);
  const sizes = Object.fromEntries(
    files.map((f) => [f, fs.statSync(path.join(root, f)).size])
  );
  return assign(files, times[suite] || {}, sizes, count)[index - 1];
}

/**
 * What a part ran, from Jest's --json file ({testResults: [{name, startTime, endTime,
 * assertionResults, status}]}) or the node:test reporter's file ({files: {absolute path: {seconds, tests, failed}}}).
 */
function parseResults(suite, results, root = ROOT) {
  const files = {};
  if (suite === "jest") {
    for (const r of results.testResults) {
      const id = toId(r.name, root);
      const tests = r.assertionResults.filter((a) =>
        ["passed", "failed"].includes(a.status)
      ).length;
      const failed =
        r.assertionResults.filter((a) => a.status === "failed").length +
        (r.status === "failed" && tests === 0 ? 1 : 0);
      const seconds = (r.endTime - r.startTime) / 1000;
      files[id] = { seconds, tests, failed };
    }
  } else {
    for (const [name, r] of Object.entries(results.files)) {
      files[toId(name, root)] = r;
    }
  }
  return files;
}

/** What `prove` looks for in each part's file. */
function makeProof(suite, index, count, assigned, results, root = ROOT) {
  const files = parseResults(suite, results, root);
  return { suite, part: index, of: count, assigned, files };
}

/**
 * Every way the parts can fail to be one run of every file. Each line is one problem.
 * @param {string[]} existing every file there is
 * @param {{suite: string, part: number, of: number, assigned: string[], files: object}[]} proofs
 */
function problems(suite, existing, proofs) {
  const found = [];
  if (proofs.length === 0)
    return ["No part left its proof, so nothing is known to have run."];
  const of = proofs[0].of;
  for (const p of proofs) {
    if (p.suite !== suite)
      found.push(`A proof for ${p.suite} is among the ${suite} parts.`);
    if (p.of !== of)
      found.push(
        `Part ${p.part} says there are ${p.of} parts, part ${proofs[0].part} says ${of}.`
      );
  }
  const seen = proofs.map((p) => p.part).sort((a, b) => a - b);
  for (let i = 1; i <= of; i += 1) {
    const times = seen.filter((n) => n === i).length;
    if (times === 0) found.push(`Part ${i} of ${of} left no proof.`);
    if (times > 1) found.push(`Part ${i} of ${of} left ${times} proofs.`);
  }
  const ranIn = new Map();
  for (const p of proofs) {
    for (const file of Object.keys(p.files)) {
      ranIn.set(file, [...(ranIn.get(file) || []), p.part]);
    }
    const ran = new Set(Object.keys(p.files));
    for (const file of p.assigned) {
      if (!ran.has(file))
        found.push(
          `${file} was given to part ${p.part} and did not run there.`
        );
    }
    for (const file of ran) {
      if (!p.assigned.includes(file))
        found.push(`${file} ran in part ${p.part}, which was not given it.`);
      if (!p.files[file].tests && !p.files[file].failed)
        found.push(
          `${file} ran no test: every one is skipped, or none is there.`
        );
    }
  }
  const there = new Set(existing);
  for (const file of existing) {
    if (!ranIn.has(file)) found.push(`${file} exists and ran in no part.`);
  }
  for (const [file, parts] of ranIn) {
    if (parts.length > 1)
      found.push(`${file} ran in ${parts.length} parts (${parts.join(", ")}).`);
    if (!there.has(file))
      found.push(`${file} ran but is not a test file of this suite.`);
  }
  return found;
}

/** Where this code's listing and a separate read of the folder (a shell's) differ. */
function disagreements(existing, apart) {
  const mine = new Set(existing);
  const theirs = new Set(apart);
  if (theirs.size === 0)
    return ["The separate listing of the test files is empty."];
  return [
    ...[...theirs]
      .filter((f) => !mine.has(f))
      .map((f) => `${f} is in the folder but ci-split.js does not list it.`),
    ...[...mine]
      .filter((f) => !theirs.has(f))
      .map((f) => `${f} is listed by ci-split.js but is not in the folder.`)
  ];
}

/** A separate read of the folder, one file per line, against this code's listing. */
const listed = (file, existing) =>
  disagreements(
    existing,
    fs
      .readFileSync(file, "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => toId(line))
  );

/** Every proof file under a folder (an artifact download holds one folder per part). */
function readProofs(folder) {
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "ran.json")
        found.push(JSON.parse(fs.readFileSync(full, "utf8")));
    }
  };
  walk(folder);
  return found.sort((a, b) => a.part - b.part);
}

function summary(proofs) {
  const rows = proofs.map((p) => {
    const files = Object.values(p.files);
    return {
      part: p.part,
      files: files.length,
      tests: files.reduce((s, f) => s + f.tests, 0),
      failed: files.reduce((s, f) => s + f.failed, 0),
      seconds: files.reduce((s, f) => s + f.seconds, 0)
    };
  });
  return rows;
}

function main(argv, out = console) {
  const [command, suite, ...rest] = argv;
  if (command === "list") {
    out.log(universe(suite).join("\n"));
  } else if (command === "part") {
    const mine = partFiles(suite, Number(rest[0]), Number(rest[1]));
    out.log(
      mine
        .map((f) => path.relative(process.cwd(), path.join(ROOT, f)))
        .join("\n")
    );
  } else if (command === "ran") {
    const [results, index, count, file] = rest;
    const assigned = partFiles(suite, Number(index), Number(count));
    const proof = makeProof(
      suite,
      Number(index),
      Number(count),
      assigned,
      JSON.parse(fs.readFileSync(results, "utf8"))
    );
    fs.writeFileSync(file, JSON.stringify(proof));
    out.log(
      `Part ${index} of ${count}: ${Object.keys(proof.files).length} of ${assigned.length} files ran.`
    );
  } else if (command === "prove") {
    const existing = universe(suite);
    const proofs = readProofs(rest[0]);
    const found = [];
    if (rest[1]) found.push(...listed(rest[1], existing));
    out.log(`${suite}: ${existing.length} test files exist.`);
    for (const r of summary(proofs)) {
      out.log(
        `  part ${r.part}: ${r.files} files, ${r.tests} tests, ${r.failed} failed, ${r.seconds.toFixed(0)} s of test time`
      );
    }
    const rows = summary(proofs);
    out.log(
      `  all: ${rows.reduce((s, r) => s + r.files, 0)} files, ${rows.reduce((s, r) => s + r.tests, 0)} tests`
    );
    found.push(...problems(suite, existing, proofs));
    for (const line of found) out.log(`::error::${line}`);
    if (found.length > 0) return 1;
    out.log(
      `Every one of the ${existing.length} files ran in exactly one part.`
    );
  } else if (command === "agree") {
    const existing = universe(suite);
    const found = listed(rest[0], existing);
    for (const line of found) out.log(`::error::${line}`);
    if (found.length > 0) return 1;
    out.log(`${suite}: both listings have the same ${existing.length} files.`);
  } else if (command === "homeless") {
    const files = execFileSync("git", ["ls-files"], {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024
    });
    const run = new Set(Object.keys(SUITES).flatMap((name) => universe(name)));
    const found = homeless(files.split("\n"), run);
    for (const file of found)
      out.log(
        `${file}: no check runs this test. Move it where its suite looks.`
      );
    if (found.length > 0) return 1;
    out.log("Every test file is one some check runs.");
  } else if (command === "recent") {
    const { run, times } = recentTimes();
    fs.writeFileSync(
      suite || TIMES_FILE,
      `${JSON.stringify(times, null, 2)}\n`
    );
    for (const [name, files] of Object.entries(times))
      out.log(`${name}: ${Object.keys(files).length} times (run ${run}).`);
  } else {
    out.log(
      "Usage: ci-split.js list|part|ran|prove|agree|homeless|recent <suite> ... (see the top of this file)."
    );
    return 2;
  }
  return 0;
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = {
  assign,
  disagreements,
  homeless,
  problems,
  makeProof,
  parseResults,
  testPatterns,
  toId,
  universe,
  partFiles,
  readTimes,
  timesOf,
  main
};
