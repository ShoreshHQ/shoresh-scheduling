#!/usr/bin/env node
/**
 * Machine-made mistakes on this Mac, before anyone reviews a piece: edits one changed line at a time
 * in a copy of the last commit and asks the quick tests that reach it. `npm run ready -- --piece`
 * runs it. Every review of 2026-12-31 found mistakes the tests let through (17 of them).
 *
 *   node scripts/mistakes-here.mjs <base commit> [--most 20] [--minutes 12]
 *
 *   CAUGHT     a test failed twice with the mistake in, and passes without it
 *   SURVIVED   every quick test that loads or names the file passed: add a test, or say in your report why no
 *              camp could tell the difference
 *   TIMED OUT, NO VERDICT (failed only once)  nobody knows
 *
 * It ends well whatever survived, since some mistakes change nothing; it fails when it couldn't do its
 * work, or its minutes ended before any mistake had an answer. A file it tried nothing in it names:
 * that proves nothing. The Worker's other tests and Rust are
 * tried on GitHub (skills/engine-proof/SKILL.md).
 *
 * A mistake in a script could delete or send anything, so the tests run under macOS's own sandbox:
 * they write only in a folder of this run's own, reach only this computer, open no app and signal only
 * each other.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  changedLines,
  loadedByEach,
  mistakesIn,
  share
} from "./machine-mistakes.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ready = createRequire(import.meta.url)("./ready.js");
const CODE = /\.(ts|[cm]?js)$/;
const NOT_TRIED =
  /\.d\.ts$|(^|\/)(test|tests|__tests__|data|fixtures|node_modules)\/|^jest\/|\.config\.[cm]?js$/;

/** What the sandbox lets the tests do. Git's own folder is kept from them: git runs outside it. */
export const sandbox = (folder) => `(version 1)
(allow default)
(deny file-write*)
(allow file-write* (subpath "${folder}") (subpath "/dev"))
(deny file-write* (subpath "${folder}/copy/.git"))
(deny network-outbound)
(allow network-outbound (remote ip "localhost:*") (remote unix-socket (subpath "${folder}")))
(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc"))
(deny lsopen)
(deny appleevent-send)
(deny signal)
(allow signal (target same-sandbox))
(allow process-exec (literal "/bin/ps") (with no-sandbox))
`;

/** Seconds each test file took on GitHub: one it doesn't know is taken to be slow. */
const TIMES = Object.assign(
  {},
  ...Object.values(
    JSON.parse(readFileSync(path.join(HERE, "ci-test-times.json"), "utf8"))
  )
);
const secondsOf = (file, times) => times[file] ?? times[whole(file)] ?? 20;

/** Test files in two groups, a minute's worth of the quickest first: most mistakes end there. */
export function inTwo(files, times = TIMES) {
  const sorted = [...files].sort(
    (a, b) => secondsOf(a, times) - secondsOf(b, times) || (a < b ? -1 : 1)
  );
  let sum = 0;
  const quick = sorted.filter(
    (f, i) => (sum += secondsOf(f, times)) <= 60 || i === 0
  );
  return [quick, sorted.slice(quick.length)].filter((group) => group.length);
}

/** How long these may take, in ms: a mistake can make a test never end. `left` is the run's own. */
export const limitFor = (files, left, times = TIMES) =>
  Math.max(
    1,
    Math.min(
      left,
      60_000 + 3000 * files.reduce((sum, f) => sum + secondsOf(f, times), 0)
    )
  );

/** The arguments; throws with what is wrong. */
export function readArgs(argv) {
  const got = { most: 20, minutes: 12 };
  for (let i = 0; i < argv.length; i += 1) {
    const option = /^--(most|minutes)$/.exec(argv[i])?.[1];
    if (option) {
      i += 1;
      const fits = option === "most" ? /^[1-9]\d{0,3}$/ : /^\d{1,4}(\.\d+)?$/;
      if (!fits.test(argv[i] ?? "") || !Number(argv[i]))
        throw new Error(`--${option} needs a number above 0`);
      got[option] = Number(argv[i]);
    } else if (argv[i].startsWith("-") || got.base) {
      throw new Error(`Not an option this knows: ${argv[i]}`);
    } else got.base = argv[i];
  }
  if (!got.base) throw new Error("Name the commit the change starts from");
  return got;
}

/** Without git's own settings: started from a hook, GIT_DIR would send a copy's commands to the real repository. */
const plainEnv = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))
  );
const git = (root, ...args) => {
  const ran = spawnSync("git", ["-c", "core.quotePath=false", ...args], {
    cwd: root,
    env: plainEnv(),
    encoding: "utf8",
    maxBuffer: 1 << 28
  });
  if (ran.status !== 0) throw new Error(ran.stderr || `git ${args[0]} failed`);
  return ran.stdout;
};

const whole = (test) => `cloudflare/${test}`;

/** The quick tests that reach a file: { runner, files }. */
function reach(root, ts) {
  const worker = loadedByEach(ts, root);
  const all = git(root, "ls-files", "*.test.js")
    .split("\n")
    .filter((f) => f.includes("__tests__/") && !f.startsWith("rulebook/"));
  const texts = new Map(
    all.map((f) => [f, readFileSync(path.join(root, f), "utf8")])
  );
  return (file) => {
    if (file.endsWith(".ts")) {
      const loading = [...worker]
        .filter(([, loads]) => loads.has(file))
        .map(([test]) => test);
      // The Worker's own code runs in a Worker, which no import shows: ready's pick for a piece.
      const naming = ready
        .pieceWorkerUnits([file], {
          root,
          tests: [...worker.keys()].map(whole)
        })
        .values()
        .map((test) => path.posix.relative("cloudflare", test));
      const files = [...new Set([...loading, ...naming])];
      return {
        runner: "node",
        files: files.filter((test) => !/strict/.test(test))
      };
    }
    const listed = spawnSync(
      path.join(root, "node_modules/.bin/jest"),
      ["--listTests", "--findRelatedTests", file],
      { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }
    );
    if (listed.status !== 0) throw new Error(listed.stderr);
    const real = realpathSync(root);
    const related = listed.stdout
      .split("\n")
      .filter((l) => path.isAbsolute(l))
      .map((l) => path.relative(real, l));
    // A script is started by its name, which no import shows.
    const named = all.filter((t) => texts.get(t).includes(path.basename(file)));
    return { runner: "jest", files: [...new Set([...related, ...named])] };
  };
}

/** A copy of the last commit, with the installed packages and the built core beside it. */
function copyOf(root, folder) {
  const copy = path.join(folder, "copy");
  git(root, "clone", "--quiet", "--shared", "--no-checkout", root, copy);
  git(
    copy,
    "checkout",
    "--quiet",
    "--detach",
    git(root, "rev-parse", "HEAD").trim()
  );
  git(copy, "remote", "remove", "origin");
  for (const made of [
    "node_modules",
    "cloudflare/node_modules",
    "core/target"
  ]) {
    const from = path.join(root, made);
    const to = path.join(copy, made);
    if (existsSync(from) && existsSync(path.dirname(to)) && !existsSync(to))
      symlinkSync(realpathSync(from), to);
  }
  return copy;
}

/** Puts the run's folder back as it was: a mistaken script may have written anything in it. */
function reset(folder) {
  for (const made of ["home", "t"]) {
    rmSync(path.join(folder, made), { recursive: true, force: true });
    mkdirSync(path.join(folder, made));
  }
  // The Rust packages' licences are read from these; nothing can be written there.
  for (const rust of [".cargo", ".rustup"]) {
    const real = path.join(homedir(), rust);
    if (existsSync(real)) symlinkSync(real, path.join(folder, "home", rust));
  }
  const copy = path.join(folder, "copy");
  git(copy, "checkout", "--quiet", "--force", "HEAD", "--", ".");
  const kept = ["/node_modules", "/cloudflare/node_modules", "/core/target"];
  git(copy, "clean", "-ffdxq", ...kept.flatMap((k) => ["-e", k]));
}

/**
 * Stops whatever works inside the run's own folder, one that left its parent's group too. Only a
 * program that left the group and the folder both goes on, still sealed off.
 */
function stopAllIn(folder) {
  const args = ["-a", "-u", String(process.getuid()), "-d", "cwd", "-Fpn"];
  const { stdout } = spawnSync("/usr/sbin/lsof", args, { encoding: "utf8" });
  let pid = 0;
  for (const line of (stdout ?? "").split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith(`n${folder}/`) && pid > 1) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Gone already.
      }
    }
  }
}

/** Runs one command in the sandbox, then stops what it left: { code, late, said }. */
function sealedRun(cwd, folder, command, limit) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "/usr/bin/sandbox-exec",
      ["-p", sandbox(folder), process.execPath, ...command],
      {
        cwd,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        // Nothing of this person's: no sign-in, no token, no settings.
        env: {
          PATH: process.env.PATH,
          TMPDIR: path.join(folder, "t"),
          HOME: path.join(folder, "home"),
          // The turn was asked for above; from inside the sandbox its holder can't be seen.
          CI: "1",
          TZ: "UTC",
          LANG: "en_US.UTF-8"
        }
      }
    );
    const stop = () => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // Nothing left running.
      }
      stopAllIn(folder);
    };
    running = stop;
    let said = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (text) => (said = (said + text).slice(-20_000)));
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      stop();
    }, limit);
    child.once("error", reject);
    child.once("exit", (code) => {
      clearTimeout(timer);
      stop();
      resolve({ code, late, said });
    });
  });
}
let running = () => {};

/** Asks these test files, Jest's all in one run: { late, failed: Map of file to what it said }. */
async function askAll(folder, { runner, files }, limit) {
  const copy = path.join(folder, "copy");
  const failed = new Map();
  if (runner === "node") {
    const until = Date.now() + limit;
    for (const file of files) {
      const ran = await sealedRun(
        path.join(copy, "cloudflare"),
        folder,
        ["--test", "--test-concurrency=1", file],
        Math.max(1, until - Date.now())
      );
      if (ran.late) return { late: true, failed };
      if (ran.code !== 0) failed.set(file, whyIn(ran.said));
    }
    return { late: false, failed };
  }
  const report = path.join(folder, "t", "jest.json");
  rmSync(report, { force: true });
  // Never --bail: Jest then ends without its report.
  const ran = await sealedRun(
    copy,
    folder,
    [
      ...["node_modules/.bin/jest", "--maxWorkers=2", "--json"],
      // Kept from one run to the next, since building it is most of a small run's time.
      `--cacheDirectory=${path.join(folder, "cache")}`,
      ...[`--outputFile=${report}`, "--runTestsByPath", ...files]
    ],
    limit
  );
  if (ran.late) return { late: true, failed };
  const results = existsSync(report)
    ? JSON.parse(readFileSync(report, "utf8")).testResults
    : [];
  for (const one of results)
    if (one.status === "failed")
      failed.set(path.relative(copy, one.name), whyIn(one.message));
  // It ended badly with no file to blame: none of them answered.
  if (ran.code !== 0 && !failed.size)
    for (const file of files) failed.set(file, whyIn(ran.said));
  return { late: false, failed };
}

/**
 * One mistake's verdict: { verdict, by }; "" when no test could be asked. `clean` and `broken` keep
 * which tests pass without a mistake, asked only of one that failed with one.
 */
async function judge(
  folder,
  mistake,
  { runner, files },
  { clean, broken },
  left
) {
  const copy = path.join(folder, "copy");
  const where = path.join(copy, mistake.file);
  const text = readFileSync(where, "utf8");
  const ask = async (some, withIt) => {
    reset(folder);
    if (withIt)
      writeFileSync(
        where,
        text.slice(0, mistake.start) + mistake.to + text.slice(mistake.end)
      );
    return askAll(folder, { runner, files: some }, limitFor(some, left()));
  };
  try {
    for (const group of inTwo(files.filter((f) => !broken.has(f)))) {
      const first = await ask(group, true);
      if (first.late) return { verdict: "TIMED OUT", by: "" };
      const unsure = [...first.failed.keys()].filter((f) => !clean.has(f));
      if (unsure.length) {
        const without = await ask(unsure, false);
        if (without.late) return { verdict: "TIMED OUT", by: "" };
        for (const f of unsure)
          if (without.failed.has(f)) broken.set(f, without.failed.get(f));
          else clean.add(f);
      }
      const failed = [...first.failed.keys()].filter((f) => clean.has(f));
      if (!failed.length) continue;
      // Asked again: one chance failure must not count.
      const again = await ask(failed, true);
      if (again.late) return { verdict: "TIMED OUT", by: "" };
      const [by] = again.failed.keys();
      return { verdict: by ? "CAUGHT" : "NO VERDICT", by: by ?? failed[0] };
    }
  } finally {
    reset(folder);
  }
  const unasked = files.filter((f) => broken.has(f));
  if (unasked.length === files.length) return { verdict: "", by: "" };
  const by = unasked.length ? `not asked: ${unasked.join(", ")}` : "";
  return { verdict: "SURVIVED", by };
}

/** What a failure said, as either runner writes it, on one line. */
const whyIn = (said) => {
  const lines = said.split("\n").map((line) => line.trim());
  const telling = lines.filter((line) =>
    /Error\b|expect\(|Expected|Received|EPERM|not permitted/.test(line)
  );
  const last = lines.filter(Boolean).slice(-1);
  return (telling.length ? telling : last).slice(0, 3).join("; ");
};

async function main(argv, root = process.cwd()) {
  const { base, most, minutes } = readArgs(argv);
  if (!existsSync("/usr/bin/sandbox-exec"))
    throw new Error(
      "It runs only on a Mac: elsewhere nothing would hold a mistake in."
    );
  if (git(root, "status", "--porcelain") !== "")
    throw new Error("Commit first: it tries the last commit.");
  const turn = spawnSync(
    "bash",
    [path.join(HERE, "../skills/helper-brief/heavy-lock.sh"), "mine"],
    { stdio: "inherit" }
  );
  if (turn.status !== 0) return 1;

  const ts = createRequire(path.join(HERE, "package.json"))("typescript");
  const diff = git(
    root,
    "diff",
    "--unified=0",
    "--no-renames",
    "--diff-filter=d",
    `${base}...HEAD`
  );
  const testsOf = reach(root, ts);
  const all = [];
  const untried = [];
  const tests = new Map();
  for (const [file, lines] of changedLines(diff)) {
    if (!CODE.test(file) || NOT_TRIED.test(file)) continue;
    const text = readFileSync(path.join(root, file), "utf8");
    const found = mistakesIn(ts, text, lines);
    if (!found.length) {
      untried.push([file, "no mistake this knows fits its changed lines"]);
      continue;
    }
    const { runner, files } = testsOf(file);
    if (!files.length) {
      untried.push([file, "no quick test reaches it: only a walk might"]);
      continue;
    }
    tests.set(file, { runner, files });
    all.push(...found.map((mistake) => ({ file, ...mistake })));
  }
  const mine = share(all, 0, 1);
  const counts = {};
  const count = (verdict) => (counts[verdict] = (counts[verdict] ?? 0) + 1);
  const survived = [];
  const known = { clean: new Set(), broken: new Map() };
  const answered = new Set();
  const unasked = new Set();
  let tried = 0;

  // Not in this person's temporary folder, whose long name leaves no room for a socket's.
  const folder = mkdtempSync("/private/tmp/mistakes-");
  const end = () => {
    stopAllIn(folder);
    rmSync(folder, { recursive: true, force: true });
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => {
      running();
      end();
      process.exit(130);
    });
  }
  const stopAt = Date.now() + minutes * 60_000;
  const left = () => stopAt - Date.now();
  try {
    if (mine.length) copyOf(root, folder);
    for (const mistake of mine) {
      if (tried === most) break;
      const { file } = mistake;
      const { verdict, by } = await judge(
        folder,
        mistake,
        tests.get(file),
        known,
        left
      );
      if (left() <= 0) break;
      // Passed over, and not one of the `most`: the next mistake may have a test to ask.
      if (!verdict) {
        unasked.add(file);
        continue;
      }
      tried += 1;
      answered.add(file);
      count(verdict);
      const which = `${verdict}  ${file}:${mistake.line}  ${mistake.what}`;
      const line = by ? `${which}  (${by})` : which;
      console.log(line);
      if (verdict === "SURVIVED") survived.push(line);
    }
  } finally {
    end();
  }
  for (const file of tests.keys())
    if (answered.has(file)) continue;
    else if (unasked.has(file))
      untried.push([file, "none of its tests can be asked here (NOT ASKED)"]);
    else untried.push([file, "its turn never came (--most, --minutes)"]);

  if (survived.length)
    console.log(
      `\nYour tests let these through. Each needs a test, or a reason in your report why no camp could tell:\n${survived.map((l) => `  - ${l}`).join("\n")}`
    );
  for (const [file, why] of untried) console.log(`NOT TRIED  ${file}: ${why}`);
  for (const [file, why] of known.broken)
    console.log(
      `NOT ASKED  ${file}: it doesn't pass sealed off, without a mistake${why && `: ${why}`}`
    );
  const said = Object.entries(counts).map(([name, n]) => `${name} ${n}`);
  console.log(
    `\nMachine-made mistakes: tried ${tried} of the ${all.length} possible: ${said.join(", ") || "none"}.`
  );
  if (!counts.CAUGHT && !counts.SURVIVED && left() <= 0) {
    console.error(
      "Not tried: the minutes ended before any mistake was caught or survived."
    );
    return 1;
  }
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(`Not tried: ${error.message}`);
      process.exit(1);
    }
  );
}
