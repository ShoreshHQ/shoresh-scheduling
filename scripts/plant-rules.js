/**
 * What a planted mistake proves (scripts/plant.mjs): its arguments, the file with it in, and the
 * verdict. Kept apart so its tests can read it.
 */

const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

/** The arguments; throws with what is wrong. */
function readPlant(argv) {
  const take = {
    "--in": "file",
    "--old": "old",
    "--new": "new",
    "--expect": "expect",
    "--name": "name"
  };
  const got = { tests: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const key = take[argv[i]];
    if (key) {
      if (i + 1 >= argv.length)
        throw new Error(`${argv[i]} needs a value after it`);
      got[key] = argv[i + 1];
      i += 1;
    } else if (argv[i].startsWith("--")) {
      throw new Error(`Not an option this knows: ${argv[i]}`);
    } else {
      got.tests.push(argv[i]);
    }
  }
  for (const need of ["file", "old", "new", "expect"]) {
    if (got[need] === undefined || got[need] === "") {
      throw new Error(`--${need === "file" ? "in" : need} is needed`);
    }
  }
  if (got.old === got.new)
    throw new Error("--old and --new are the same: that plants nothing");
  if (got.tests.length === 0)
    throw new Error("Name the test files that should catch it");
  return got;
}

/** The plants of a list file's text, each as the arguments of one; throws with what is wrong. */
function readList(text) {
  const list = JSON.parse(text);
  if (!Array.isArray(list) || list.length === 0)
    throw new Error("The list holds no mistake to plant");
  return list.map(({ tests, ...rest }) => {
    const argv = Object.entries(rest).flatMap(([k, v]) => [
      `--${k}`,
      String(v)
    ]);
    if (Array.isArray(tests)) argv.push(...tests);
    readPlant(argv);
    return argv;
  });
}

/** The verdict a plant's run ended with, whose last line may be the rest of a long --expect. */
const lastVerdict = (output) =>
  output
    .split("\n")
    .filter((line) => /^(CAUGHT|SURVIVED|PROVED NOTHING)\b/.test(line))
    .at(-1) ?? "";

/** How many plants ended how, from each one's own last line. */
function tally(verdicts) {
  const kinds = ["CAUGHT", "SURVIVED", "PROVED NOTHING"];
  const of = (v) => kinds.find((k) => v.startsWith(k)) ?? "PROVED NOTHING";
  const said = kinds.map(
    (k) => `${k} ${verdicts.filter((v) => of(v) === k).length}`
  );
  return `Planted ${verdicts.length}: ${said.join(", ")}.`;
}

/** The file with the mistake in, or why it can't be put in. */
function planted(content, old, replacement) {
  const at = content.indexOf(old);
  if (at < 0) throw new Error("--old isn't in the file");
  if (content.indexOf(old, at + 1) >= 0)
    throw new Error("--old is in the file more than once: give more of it");
  return content.slice(0, at) + replacement + content.slice(at + old.length);
}

/**
 * The verdict, from the clean run and the run with the mistake: null for CAUGHT, otherwise what it
 * was and why. A run is { status, output }; built tells whether a walk's app changed (null: no walk).
 */
/**
 * A file that didn't build or load, read only from lines the runners write themselves: Jest's own
 * header, and run-tests' line for a file (never a test's source, which Jest quotes when it fails).
 */
const LOAD_FAILED =
  /^ {2}● Test suite failed to run|^[^\s|][^|]*: [^|]*NOT PASSED: (no summary|no test ran)|^app build: NOT PASSED/m;

/**
 * What a failed test said, without what Jest and node quote around it: no code frame (the test's
 * own source, which may hold any words) and no stack.
 */
function said(failure) {
  // node's assert with no message of its own quotes the test's source after this line.
  const message = String(failure.message || "")
    .split("The expression evaluated to a falsy value:")[0]
    .split("\n")
    .filter((line) => !/^\s*(>\s*)?\d+\s*\||^\s*\||^\s+at /.test(line))
    .join("\n");
  return `${failure.name || ""}\n${message}`;
}

/**
 * The verdict, from the clean run and the run with the mistake: null for CAUGHT, otherwise what it
 * was and why. A run is { status, error, output, failures }: failures are the failed tests the
 * runners reported ({ name, message, loadFailed }). built tells whether a walk's app changed (null:
 * no walk). The words named are looked for only in what a failed test itself said.
 */
function verdict(clean, withMistake, expect, built = null) {
  if (clean.status !== 0 || clean.error) {
    return "PROVED NOTHING: the tests don't pass without the mistake";
  }
  if (built === false) {
    return "PROVED NOTHING: the app built the same with the mistake in, so no walk ever loaded it";
  }
  if (withMistake.error || withMistake.status === null) {
    return "PROVED NOTHING: the run with the mistake in was stopped before it finished";
  }
  if (withMistake.status === 0)
    return "SURVIVED: every test passed with the mistake in";
  const failures = withMistake.failures || [];
  if (
    LOAD_FAILED.test(withMistake.output) ||
    failures.some((f) => f.loadFailed)
  ) {
    return "PROVED NOTHING: with the mistake in, a test file didn't build or load, so no test caught it";
  }
  if (!failures.some((f) => said(f).includes(expect))) {
    return `PROVED NOTHING: the tests failed, but no failed test said "${expect}": something else broke`;
  }
  return null;
}

const RECORD = "planted-mistake.json";
const HOOK_MARK = "# planted-mistake-block";

/** git's own answer about the repository a folder is in, or null outside one. */
function gitSays(cwd, ...args) {
  const out = spawnSync("git", args, { cwd, encoding: "utf8" });
  return out.status === 0 ? out.stdout.trim() : null;
}

const alivePid = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Where this worktree's lock, record and pre-commit block sit. */
function held(cwd) {
  const dir = gitSays(cwd, "rev-parse", "--absolute-git-dir");
  return (
    dir && {
      lock: path.resolve(
        cwd,
        gitSays(cwd, "rev-parse", "--git-path", "index.lock")
      ),
      record: path.join(dir, RECORD),
      hook: path.join(dir, "hooks", "pre-commit")
    }
  );
}

/**
 * Keeps the mistake out of a commit while it is in. git's index lock stops staging and committing
 * during the run. A run killed outright leaves a record and a pre-commit block in the worktree's
 * git folder, so a commit still refuses after the lock is removed, naming the file. Returns what
 * lets it all go. A file in no repository needs none.
 */
function holdIndex(file, plantedText = "") {
  const at = held(path.dirname(file));
  if (!at) return () => {};
  const { lock, record, hook } = at;
  try {
    fs.writeFileSync(lock, `scripts/plant.mjs: ${file} is planted\n`, {
      flag: "wx"
    });
  } catch {
    throw new Error(`Not planted: ${lock} is there (git is busy).`);
  }
  const theirs =
    fs.existsSync(hook) && !fs.readFileSync(hook, "utf8").includes(HOOK_MARK);
  if (fs.existsSync(record) || theirs) {
    fs.rmSync(lock, { force: true });
    throw new Error(
      theirs
        ? `Not planted: ${hook} is not this script's.`
        : "Not planted: an earlier mistake is still recorded here. node scripts/plant.mjs --restore"
    );
  }
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(
    hook,
    `#!/bin/sh
${HOOK_MARK}
cat >&2 <<'END'
Not committed: ${file} holds a planted mistake (scripts/plant.mjs).
Put it back with: node scripts/plant.mjs --restore
END
exit 1
`,
    { mode: 0o755 }
  );
  fs.writeFileSync(
    record,
    JSON.stringify({
      file,
      pid: process.pid,
      original: fs.readFileSync(file).toString("base64"),
      planted: Buffer.from(plantedText).toString("base64")
    })
  );
  return () => {
    for (const made of [lock, record, hook]) fs.rmSync(made, { force: true });
  };
}

/** Puts back what a killed run left planted in this worktree; says what it did. */
function restorePlant(cwd, alive = alivePid) {
  const at = held(cwd);
  if (!at || !fs.existsSync(at.record)) return "Nothing is planted here.";
  const { lock, record, hook } = at;
  const saved = JSON.parse(fs.readFileSync(record, "utf8"));
  if (alive(saved.pid))
    throw new Error(`The run that planted it (${saved.pid}) is still going.`);
  const { file } = saved;
  const original = Buffer.from(saved.original, "base64");
  const plantedBytes = Buffer.from(saved.planted, "base64");
  const now = fs.readFileSync(file);
  if (now.equals(plantedBytes)) fs.writeFileSync(file, original);
  else if (!now.equals(original))
    throw new Error(
      `${file} changed since it was planted: put it back by hand, then delete ${record} and ${hook}.`
    );
  if (
    fs.existsSync(lock) &&
    fs.readFileSync(lock, "utf8").startsWith("scripts/plant.mjs:")
  )
    fs.rmSync(lock);
  // A mistake staged after the lock was removed is taken out of the index too.
  const folder = path.dirname(file);
  const name = path.basename(file);
  const blob = spawnSync("git", ["hash-object", "--stdin"], {
    cwd: folder,
    input: plantedBytes,
    encoding: "utf8"
  }).stdout.trim();
  if (gitSays(folder, "rev-parse", `:./${name}`) === blob)
    gitSays(folder, "reset", "-q", "--", name);
  fs.rmSync(record, { force: true });
  fs.rmSync(hook, { force: true });
  return `restored ${file}`;
}

module.exports = {
  holdIndex,
  restorePlant,
  readPlant,
  readList,
  lastVerdict,
  tally,
  planted,
  verdict,
  said
};
