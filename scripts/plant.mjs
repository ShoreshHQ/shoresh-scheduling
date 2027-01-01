#!/usr/bin/env node
/**
 * Puts one mistake in by hand, runs the named tests, and puts the file back byte for byte. It says
 * CAUGHT only when the tests pass without the mistake, fail with it, and fail in the words the
 * caller says prove the point; anything else proves nothing, and it says why:
 *
 *   node scripts/plant.mjs --in <file> --old <text> --new <text> --expect <words> <test files...>
 *                          [--name <pattern>]
 *
 *   node scripts/plant.mjs --list <plants.json>   several, one after another, and how many were
 *                          caught: [{ "in", "old", "new", "expect", "name", "tests": [...] }, ...]
 *
 *   --old     the text to replace; it must be in the file exactly once
 *   --expect  words a failed test itself must say (its name or its assertion's message, without
 *             the quoted source): a build error, or a test that failed for another reason, isn't
 *             the proof
 *
 * Every run goes through scripts/run-tests.mjs, so each file must run a test, and a walk
 * (cloudflare/app/test) is run on the app built again with the mistake in. If that build comes
 * out the same, the mistake never reached what the walk loads, and nothing is proven.
 *
 * Verdicts: CAUGHT (exit 0); SURVIVED, the tests passed with the mistake in (exit 1); PROVED
 * NOTHING, with why (exit 1). The file is always put back, and it says "restored" once it is.
 *
 * While the mistake is in, it holds git's index lock in the file's worktree, so nothing can be
 * staged or committed there (2026-12-25, #839: a planted mistake was committed). A run killed
 * outright leaves a pre-commit block that names the planted file; `node scripts/plant.mjs
 * --restore`, run in that worktree, puts it back.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import counts from "./run-tests-counts.js";
import rules from "./plant-rules.js";

const {
  readPlant,
  readList,
  lastVerdict,
  tally,
  planted,
  verdict,
  holdIndex,
  restorePlant
} = rules;

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RUN_TESTS = path.join(ROOT, "scripts", "run-tests.mjs");
// What the walks load (cloudflare/app/build.ts: BUILT, BUILT_FOR_WALKS).
const BUILT = ["cloudflare/app/built", "cloudflare/app/built-for-walks"].map(
  (p) => path.join(ROOT, p)
);

/** A fingerprint of every file in these folders, or null when there are none. */
function fingerprint(folders) {
  const hash = createHash("sha256");
  let any = false;
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else {
        any = true;
        hash.update(path.relative(ROOT, full)).update(readFileSync(full));
      }
    }
  };
  folders.filter((f) => existsSync(f)).forEach(walk);
  return any ? hash.digest("hex") : null;
}

function runTests(tests, name) {
  const args = [RUN_TESTS, ...tests];
  if (name) args.push("--name", name);
  // The runners write each failed test here: what it said is what --expect is looked for in.
  const failuresFile = path.join(
    mkdtempSync(path.join(tmpdir(), "plant-")),
    "failures.jsonl"
  );
  const result = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, RUN_TESTS_FAILURES: failuresFile }
  });
  const failures = existsSync(failuresFile)
    ? readFileSync(failuresFile, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
  rmSync(path.dirname(failuresFile), { recursive: true, force: true });
  return {
    status: result.status,
    error: result.error,
    output: `${result.stdout ?? ""}\n${result.stderr ?? ""}`,
    failures
  };
}

/** The lines run-tests ends with: one per file. */
const lastLines = (output) =>
  output
    .split("\n")
    .filter(
      (line) =>
        / NOT PASSED|: Tests:|: ran \d/.test(line) ||
        line.startsWith("app build")
    )
    .join("\n");

/** Plants a whole list, each in a run of its own, and says the count: nobody adds it up by hand. */
function plantAll(file) {
  let list;
  try {
    list = readList(readFileSync(file ?? "", "utf8"));
  } catch (e) {
    console.error(`Not planted: ${e.message}`);
    process.exit(2);
  }
  const verdicts = list.map((argv, i) => {
    console.log(`\n${i + 1} of ${list.length}: ${argv[1]}`);
    const ran = spawnSync(process.execPath, [SELF, ...argv], {
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024
    });
    console.log(`${ran.stdout}${ran.stderr}`.trim());
    const last = lastVerdict(ran.stdout);
    // Its own word and its exit code must agree.
    return ran.status === 0 && !last.startsWith("CAUGHT") ? "" : last;
  });
  console.log(`\n${tally(verdicts)}`);
  process.exit(verdicts.every((v) => v.startsWith("CAUGHT")) ? 0 : 1);
}

function main() {
  if (process.argv[2] === "--list") plantAll(process.argv[3]);
  if (process.argv[2] === "--restore") {
    try {
      console.log(restorePlant(process.cwd()));
      process.exit(0);
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
  }
  let plan;
  try {
    plan = readPlant(process.argv.slice(2));
    plan.tests.forEach((t) => counts.runnerOf(path.resolve(t)));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  const target = path.resolve(plan.file);
  if (!existsSync(target)) {
    console.error(`No such file: ${plan.file}`);
    process.exit(2);
  }
  const original = readFileSync(target);
  let withMistakeText;
  try {
    withMistakeText = planted(original.toString("utf8"), plan.old, plan.new);
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  const walks = plan.tests.some(
    (t) => counts.runnerOf(path.resolve(t)) === "walk"
  );
  let release = () => {};
  const restore = () => {
    writeFileSync(target, original);
    if (!readFileSync(target).equals(original)) {
      console.error(
        `NOT RESTORED: ${plan.file} differs from before; put it back by hand`
      );
      process.exit(3);
    }
    release();
    console.log(`restored ${path.relative(ROOT, target)}`);
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => {
      restore();
      process.exit(130);
    });
  }

  console.log("Without the mistake:");
  const clean = runTests(plan.tests, plan.name);
  console.log(lastLines(clean.output));
  const builtBefore = walks ? fingerprint(BUILT) : null;
  let withMistake = { status: 1, output: "", failures: [] };
  let builtAfter = null;
  if (clean.status === 0) {
    try {
      release = holdIndex(target, withMistakeText);
    } catch (e) {
      console.error(e.message);
      process.exit(2);
    }
    try {
      writeFileSync(target, withMistakeText);
      console.log("With the mistake:");
      withMistake = runTests(plan.tests, plan.name);
      console.log(lastLines(withMistake.output));
      builtAfter = walks ? fingerprint(BUILT) : null;
    } finally {
      restore();
    }
  }
  const built = walks && clean.status === 0 ? builtAfter !== builtBefore : null;
  const wrong = verdict(clean, withMistake, plan.expect, built);
  if (wrong) {
    // The runner's own words, so the reason is seen.
    const shown = clean.status !== 0 ? clean.output : withMistake.output;
    console.log(shown.split("\n").slice(-30).join("\n"));
  }
  console.log(
    wrong ??
      `CAUGHT: the tests pass without it, and fail with "${plan.expect}" with it`
  );
  process.exit(wrong ? 1 : 0);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
