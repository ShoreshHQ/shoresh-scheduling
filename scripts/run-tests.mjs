#!/usr/bin/env node
/**
 * Runs the named test files and says, in the runner's own words, how many ran and passed, and on
 * which commit. Fails when no summary came, when no test ran (a name pattern that matched nothing,
 * output filtered away), or when one failed: "passed" means the line this prints, nothing less.
 *
 *   node scripts/run-tests.mjs <test files...> [--name "<pattern>"]
 *
 * Screens' tests (force-app/**\/__tests__/*.test.js, scripts/__tests__, connect/__tests__) run in
 * Jest with one worker; online tests (cloudflare/test) in node's test runner from cloudflare/; the
 * online app's walks (cloudflare/app/test) the same, after the app is built from the code as it is.
 * One file at a time, each with its own line: every file named must exist and run a test.
 * Screens' tests also run namespaced in CI (npm run test:unit:namespaced): this doesn't.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import counts from "./run-tests-counts.js";

const { readArgs, runnerOf, countsIn, verdictOf } = counts;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function commitLine() {
  const sha = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: ROOT,
    encoding: "utf8"
  }).stdout.trim();
  const dirty = spawnSync("git", ["status", "--porcelain"], {
    cwd: ROOT,
    encoding: "utf8"
  }).stdout.trim();
  return `${sha}${dirty ? " plus uncommitted changes" : ""}`;
}

const BIG = 256 * 1024 * 1024;

/**
 * For scripts/plant.mjs (RUN_TESTS_FAILURES): Jest's failed tests, one JSON line each, as the
 * node reporter writes them. A file that failed to load has no tests, only its message.
 */
function failedTests(jsonFile, into) {
  if (!existsSync(jsonFile)) return;
  const { testResults = [] } = JSON.parse(readFileSync(jsonFile, "utf8"));
  rmSync(jsonFile);
  for (const one of testResults) {
    const failed = one.assertionResults.filter((a) => a.status === "failed");
    if (one.status === "failed" && failed.length === 0) {
      appendFileSync(
        into,
        `${JSON.stringify({ file: one.name, name: "", message: one.message, loadFailed: true })}\n`
      );
    }
    for (const a of failed) {
      appendFileSync(
        into,
        `${JSON.stringify({ file: one.name, name: a.fullName, message: a.failureMessages.join("\n"), loadFailed: false })}\n`
      );
    }
  }
}

/** One test file, in its runner; Jest finds it by its path only, never as a pattern. */
function run(runner, file, name) {
  if (runner === "jest") {
    const args = [
      "sfdx-lwc-jest",
      "--",
      "--maxWorkers=1",
      "--runTestsByPath",
      file
    ];
    if (name) args.push("-t", name);
    const failures = process.env.RUN_TESTS_FAILURES;
    if (failures) args.push("--json", `--outputFile=${failures}.jest.json`);
    const result = spawnSync("npx", args, {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: BIG
    });
    if (failures) failedTests(`${failures}.jest.json`, failures);
    return result;
  }
  const cf = path.join(ROOT, "cloudflare");
  const args = [
    "--test",
    "--import",
    "./test/limit.ts",
    "--test-concurrency=1",
    "--test-reporter=spec",
    "--test-reporter-destination=stdout",
    `--test-reporter=${path.join(ROOT, "scripts/run-tests-reporter.mjs")}`,
    "--test-reporter-destination=stdout"
  ];
  if (name) args.push(`--test-name-pattern=${name}`);
  args.push(path.relative(cf, file));
  return spawnSync("node", args, { cwd: cf, encoding: "utf8", maxBuffer: BIG });
}

/** The online app, built from the code as it is now, as `npm run app:test` does before its walks. */
function buildApp() {
  return spawnSync("node", ["app/build.ts"], {
    cwd: path.join(ROOT, "cloudflare"),
    encoding: "utf8",
    maxBuffer: BIG
  });
}

/** Prints one line for a run, and the runner's last words when it isn't a pass. Whether it passed. */
function report(label, runner, result) {
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  const counts = countsIn(runner === "walk" ? "node" : runner, output);
  const wrong =
    verdictOf(counts) ??
    (result.status === 0 ? null : `the runner exited ${result.status}`);
  if (wrong) {
    // The runner's own words, so the reason is seen, not guessed.
    console.log(output);
  }
  console.log(
    `${label}: ${counts ? counts.line : "no summary"}${wrong ? `  NOT PASSED: ${wrong}` : ""}`
  );
  return !wrong;
}

function main() {
  let args;
  try {
    args = readArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  const { name } = args;
  // Named from wherever this is run; every runner gets them whole.
  const files = args.files.map((file) => path.resolve(file));
  if (files.length === 0) {
    console.error(
      "Name the test files to run: node scripts/run-tests.mjs <files...> [--name <pattern>]"
    );
    process.exit(2);
  }
  const missing = files.filter((file) => !existsSync(file));
  if (missing.length) {
    console.error(
      `No such test file: ${missing.map((f) => path.relative(ROOT, f)).join(", ")}`
    );
    process.exit(2);
  }
  let runners;
  try {
    runners = new Map(files.map((file) => [file, runnerOf(file)]));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  console.log(`On ${commitLine()}`);
  if ([...runners.values()].includes("walk")) {
    const built = buildApp();
    if (built.status !== 0) {
      console.log(
        `${built.stdout ?? ""}\n${built.stderr ?? ""}`
          .split("\n")
          .slice(-40)
          .join("\n")
      );
      console.log(
        "app build: NOT PASSED: the online app didn't build, so no walk ran"
      );
      process.exit(1);
    }
  }
  // One file at a time: each must run a test of its own, so one that ran nothing can't hide
  // behind another's count.
  let passed = true;
  for (const file of files) {
    const runner = runners.get(file);
    passed =
      report(path.relative(ROOT, file), runner, run(runner, file, name)) &&
      passed;
  }
  process.exit(passed ? 0 : 1);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
