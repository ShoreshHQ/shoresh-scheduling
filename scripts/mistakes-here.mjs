#!/usr/bin/env node
/**
 * Machine-made mistakes on this Mac, before anyone reviews a piece: edits one changed line at a time
 * in a copy of the last commit and asks the quick tests that reach it. `npm run ready -- --piece`
 * runs it. Every review of 2026-12-31 found mistakes the tests let through (17 of them).
 *
 *   node scripts/mistakes-here.mjs <base commit> [--most 20] [--minutes 12]
 *
 *   CAUGHT     a test failed twice with the mistake in, having passed without it
 *   SURVIVED   every test that reaches the line passed: add a test, or say in your report why no
 *              camp could tell the difference
 *   TIMED OUT, NO VERDICT (failed only once)  nobody knows
 *
 * It ends well whatever survived, since some mistakes change nothing; it fails only when it couldn't
 * do its work. What it didn't try it names: that proves nothing. The Worker's other tests and Rust are
 * tried on GitHub (skills/engine-proof/SKILL.md).
 *
 * A mistake in a script could delete or send anything, so the tests run under macOS's own sandbox:
 * they write only in temporary folders, reach only this computer, and signal only each other.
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
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  changedLines,
  loadedByEach,
  mistakesIn,
  share
} from "./machine-mistakes.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CODE = /\.(ts|[cm]?js)$/;
const NOT_TRIED =
  /\.d\.ts$|(^|\/)(test|tests|__tests__|data|fixtures|node_modules)\/|^jest\/|\.config\.[cm]?js$/;

/** What the sandbox lets the tests do. */
export const SANDBOX = `(version 1)
(allow default)
(deny file-write*)
(allow file-write* (subpath "/private/tmp") (subpath "/private/var/folders") (subpath "/dev"))
(deny file-write* (regex #"^/private/tmp/[^/]*-heavy"))
(deny network-outbound)
(allow network-outbound (remote ip "localhost:*") (remote unix-socket (subpath "/private/var/folders")) (remote unix-socket (subpath "/private/tmp")))
(deny mach-lookup (global-name "com.apple.SecurityServer") (global-name "com.apple.securityd.xpc"))
(deny signal)
(allow signal (target same-sandbox))
(allow process-exec (literal "/bin/ps") (with no-sandbox))
`;

/** The arguments; throws with what is wrong. */
export function readArgs(argv) {
  const got = { most: 20, minutes: 12 };
  for (let i = 0; i < argv.length; i += 1) {
    const option = /^--(most|minutes)$/.exec(argv[i])?.[1];
    if (option) {
      i += 1;
      if (!/^[1-9]\d{0,3}$/.test(argv[i] ?? ""))
        throw new Error(`--${option} needs a whole number, 1 or more`);
      got[option] = Number(argv[i]);
    } else if (argv[i].startsWith("-") || got.base) {
      throw new Error(`Not an option this knows: ${argv[i]}`);
    } else got.base = argv[i];
  }
  if (!got.base) throw new Error("Name the commit the change starts from");
  return got;
}

const git = (root, ...args) => {
  const ran = spawnSync("git", ["-c", "core.quotePath=false", ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28
  });
  if (ran.status !== 0) throw new Error(ran.stderr || `git ${args[0]} failed`);
  return ran.stdout;
};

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
      const files = [...worker]
        .filter(([test, loads]) => loads.has(file) && !/strict/.test(test))
        .map(([test]) => test);
      return { runner: "node", files };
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

/** Runs one command in the sandbox, and stops all it started: { code, late, said }. */
function sealedRun(cwd, folder, command, limit) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "/usr/bin/sandbox-exec",
      ["-p", SANDBOX, process.execPath, ...command],
      {
        cwd,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
        // Nothing of this person's: no sign-in, no token, no settings.
        env: {
          PATH: process.env.PATH,
          TMPDIR: process.env.TMPDIR ?? "/tmp",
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

/**
 * Asks these test files, Jest's all in one run: { late, failed: Map of file to what it said }.
 * `first` stops at the first failure.
 */
async function askAll(folder, { runner, files }, limit, first) {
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
      if (first && failed.size) break;
    }
    return { late: false, failed };
  }
  const report = path.join(folder, "jest.json");
  rmSync(report, { force: true });
  const ran = await sealedRun(
    copy,
    folder,
    [
      "node_modules/.bin/jest",
      "--maxWorkers=2",
      ...(first ? ["--bail"] : []),
      ...["--json", `--outputFile=${report}`, "--runTestsByPath", ...files]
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
  const broken = new Map();
  const unasked = new Set();
  let tried = 0;

  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), "mistakes-")));
  const end = () => rmSync(folder, { recursive: true, force: true });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => {
      running();
      end();
      process.exit(130);
    });
  }
  try {
    mkdirSync(path.join(folder, "home"));
    const copy = mine.length ? copyOf(root, folder) : "";
    const stopAt = Date.now() + minutes * 60_000;
    const limit = () => Math.max(1, Math.min(stopAt - Date.now(), 180_000));
    const clean = new Set();
    for (const mistake of mine) {
      if (tried === most) break;
      const { runner, files } = tests.get(mistake.file);
      // Asked once without any mistake: a test that fails then is never asked with one.
      const fresh = files.filter((f) => !clean.has(f) && !broken.has(f));
      if (fresh.length) {
        const { late, failed } = await askAll(
          folder,
          { runner, files: fresh },
          limit(),
          false
        );
        if (late && Date.now() >= stopAt) break;
        for (const f of fresh)
          if (late) broken.set(f, "its tests together take over 3 minutes");
          else if (failed.has(f)) broken.set(f, failed.get(f));
          else clean.add(f);
      }
      const asked = files.filter((f) => clean.has(f));
      // Passed over, and not one of the `most`: the next mistake may have a test to ask.
      if (!asked.length) {
        unasked.add(mistake.file);
        continue;
      }
      const where = path.join(copy, mistake.file);
      const text = readFileSync(where, "utf8");
      let verdict = "SURVIVED";
      let by = "";
      writeFileSync(
        where,
        text.slice(0, mistake.start) + mistake.to + text.slice(mistake.end)
      );
      try {
        const now = await askAll(
          folder,
          { runner, files: asked },
          limit(),
          true
        );
        const failed = [...now.failed.keys()];
        [by = ""] = failed;
        if (now.late) verdict = "TIMED OUT";
        else if (by) {
          // Asked again: one chance failure must not count. All of them, since Jest also calls
          // failed a file it cut short when another failed.
          const same = { runner, files: failed };
          const again = await askAll(folder, same, limit(), false);
          [by = by] = again.failed.keys();
          verdict = again.late
            ? "TIMED OUT"
            : again.failed.size
              ? "CAUGHT"
              : "NO VERDICT";
        }
      } finally {
        writeFileSync(where, text);
      }
      if (Date.now() >= stopAt) break;
      tried += 1;
      count(verdict);
      const line = `${verdict}  ${mistake.file}:${mistake.line}  ${mistake.what}`;
      console.log(by ? `${line}  (${by})` : line);
      if (verdict === "SURVIVED") survived.push(line);
    }
  } finally {
    end();
  }

  if (survived.length)
    console.log(
      `\nYour tests let these through. Each needs a test, or a reason in your report why no camp could tell:\n${survived.map((l) => `  - ${l}`).join("\n")}`
    );
  for (const file of unasked)
    untried.push([file, "none of its tests can be asked here (NOT ASKED)"]);
  for (const [file, why] of untried) console.log(`NOT TRIED  ${file}: ${why}`);
  for (const [file, why] of broken)
    console.log(
      `NOT ASKED  ${file}: it doesn't pass sealed off, without a mistake${why && `: ${why}`}`
    );
  const said = Object.entries(counts).map(([name, n]) => `${name} ${n}`);
  console.log(
    `\nMachine-made mistakes: tried ${tried} of the ${all.length} possible: ${said.join(", ") || "none"}.`
  );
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
