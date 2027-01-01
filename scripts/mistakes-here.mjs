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
(deny file-write* (regex #"^/private/tmp/shoresh-heavy"))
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

/** Runs one test file in the sandbox: "passed", "failed" or "timed out". */
function runTest(copy, home, { runner, file }, limit) {
  const [cwd, command] =
    runner === "jest"
      ? [
          copy,
          ["node_modules/.bin/jest", "--maxWorkers=1", "--runTestsByPath", file]
        ]
      : [
          path.join(copy, "cloudflare"),
          ["--test", "--test-concurrency=1", file]
        ];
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
          HOME: home,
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
    lastSaid = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on(
        "data",
        (text) => (lastSaid = (lastSaid + text).slice(-20_000))
      );
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      stop();
    }, limit);
    child.once("error", reject);
    child.once("exit", (code) => {
      clearTimeout(timer);
      stop();
      resolve(late ? "timed out" : code === 0 ? "passed" : "failed");
    });
  });
}
let running = () => {};
/** What the last test run said, for one that should have passed. */
let lastSaid = "";

/** What a failure said, as either runner writes it, on one line. */
const whyIn = (said) =>
  (
    said.match(
      /^.*(Error\b|expect\(|Expected|Received|EPERM|not permitted).*$/gm
    ) ?? []
  )
    .slice(0, 3)
    .map((line) => line.trim())
    .join("; ");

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
    tests.set(
      file,
      files.map((f) => ({ runner, file: f }))
    );
    all.push(...found.map((mistake) => ({ file, ...mistake })));
  }
  const mine = share(all, 0, 1).slice(0, most);
  const counts = {};
  const count = (verdict) => (counts[verdict] = (counts[verdict] ?? 0) + 1);
  const survived = [];
  const broken = new Map();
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
    const home = path.join(folder, "home");
    mkdirSync(home);
    const copy = mine.length ? copyOf(root, folder) : "";
    const stopAt = Date.now() + minutes * 60_000;
    const ask = (test) =>
      runTest(
        copy,
        home,
        test,
        Math.max(1, Math.min(stopAt - Date.now(), 180_000))
      );
    /** How long each test took without a mistake; one that doesn't pass then is never asked. */
    const took = new Map();
    const ready = async (test) => {
      if (took.has(test.file)) return true;
      if (broken.has(test.file)) return false;
      const began = Date.now();
      if ((await ask(test)) === "passed") {
        took.set(test.file, Date.now() - began);
        return true;
      }
      if (Date.now() < stopAt) broken.set(test.file, whyIn(lastSaid));
      return false;
    };
    for (const mistake of mine) {
      const asked = [];
      for (const test of tests.get(mistake.file))
        if (await ready(test)) asked.push(test);
      if (Date.now() >= stopAt) break;
      if (!asked.length) {
        tried += 1;
        count("NO VERDICT");
        continue;
      }
      asked.sort((a, b) => took.get(a.file) - took.get(b.file));
      const where = path.join(copy, mistake.file);
      const text = readFileSync(where, "utf8");
      let verdict = "SURVIVED";
      let by = "";
      writeFileSync(
        where,
        text.slice(0, mistake.start) + mistake.to + text.slice(mistake.end)
      );
      try {
        for (const test of asked) {
          const now = await ask(test);
          if (now === "passed") continue;
          const again = now === "failed" ? await ask(test) : now;
          verdict =
            again === "failed"
              ? "CAUGHT"
              : again === "timed out"
                ? "TIMED OUT"
                : "NO VERDICT";
          by = test.file;
          break;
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
