#!/usr/bin/env node
/**
 * Runs the named test files and says, in the runner's own words, how many ran and passed, and on
 * which commit. Fails when no summary came, when no test ran (a name pattern that matched nothing,
 * output filtered away), or when one failed: "passed" means the line this prints, nothing less.
 *
 *   node scripts/run-tests.mjs <test files...> [--name "<pattern>"]
 *
 * Screens' tests (force-app/**\/__tests__/*.test.js, scripts/__tests__, connect/__tests__) run in
 * Jest with one worker; online tests (cloudflare/test, cloudflare/app/test) in node's test runner,
 * one file at a time, from cloudflare/. Each kind runs once, with all its files.
 */
import { spawnSync } from "node:child_process";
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

function run(runner, files, name) {
  if (runner === "jest") {
    const args = ["sfdx-lwc-jest", "--", "--maxWorkers=1", ...files];
    if (name) args.push("-t", name);
    return spawnSync("npx", args, { cwd: ROOT, encoding: "utf8" });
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
  args.push(...files.map((f) => path.relative(cf, path.resolve(f))));
  return spawnSync("node", args, { cwd: cf, encoding: "utf8" });
}

function main() {
  const args = readArgs(process.argv.slice(2));
  const { name } = args;
  // Named from wherever this is run; every runner gets them whole.
  const files = args.files.map((file) => path.resolve(file));
  if (files.length === 0) {
    console.error(
      "Name the test files to run: node scripts/run-tests.mjs <files...> [--name <pattern>]"
    );
    process.exit(2);
  }
  const byRunner = new Map();
  for (const file of files) {
    const runner = runnerOf(file);
    byRunner.set(runner, [...(byRunner.get(runner) ?? []), file]);
  }
  console.log(`On ${commitLine()}`);
  let failed = false;
  for (const [runner, group] of byRunner) {
    const result = run(runner, group, name);
    const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
    const counts = countsIn(runner, output);
    const wrong =
      verdictOf(counts) ??
      (result.status === 0 ? null : `the runner exited ${result.status}`);
    if (wrong) {
      failed = true;
      // The runner's own words, so the reason is seen, not guessed.
      console.log(output.split("\n").slice(-40).join("\n"));
    }
    console.log(
      `${runner}: ${counts ? counts.line : "no summary"}${wrong ? `  NOT PASSED: ${wrong}` : ""}`
    );
  }
  process.exit(failed ? 1 : 0);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
