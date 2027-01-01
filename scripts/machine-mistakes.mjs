#!/usr/bin/env node
/**
 * Machine-made mistakes in the TypeScript that runs on Cloudflare (skills/engine-proof/SKILL.md).
 * Each one is a real edit to one changed line; then the Cloudflare tests run, and the edit is taken
 * back. The verdicts:
 *   CAUGHT          a test file failed twice, and passes again without the mistake
 *   SURVIVED        every test passed: a gap in the tests, or a harmless mistake
 *   TYPES ONLY      every test passed, but the types don't allow it: no test covers the line
 *   TIMED OUT       a test file didn't finish; nobody knows whether it would have failed
 *   NO VERDICT      the test failed only once, or fails without the mistake too
 * Only CAUGHT counts as caught.
 *
 * The test files that load the changed file are asked first, the quickest first; the others only when
 * the mistake survives those. MISTAKES_STOP_AT (seconds since 1970) is when to stop: a mistake there is
 * no time to finish is NOT TRIED, listed by name, and the job then fails, so it never reads as done.
 *
 * Edits the files in <root>, so run it only on a throwaway checkout (.github/workflows/machine-mistakes.yml).
 * Not a mutation tool from npm: those switch a mistake on through an environment variable, which
 * the Worker's own runtime can't see, so every mistake would seem to survive.
 *
 * Usage: node scripts/machine-mistakes.mjs <root> <base> <shard> <shards> <most per shard>
 *        node scripts/machine-mistakes.mjs --rust-tried <possible> <parts>
 *        node scripts/machine-mistakes.mjs --rust-ended <possible> <parts> <part> <tried> <exit code>
 *   says how many of the changed Rust's mistakes the workflow's 4 Rust jobs try.
 *   <shards> 0 only lists the mistakes. Needs `npm ci` in <root> and <root>/cloudflare, and the
 *   built core. Changed TypeScript that no mistake was tried in is always named, with why (a deleted file aside).
 */
import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SWAPS = {
  "===": "!==",
  "!==": "===",
  "<": "<=",
  "<=": "<",
  ">": ">=",
  ">=": ">",
  "&&": "||",
  "||": "&&",
  "??": "&&",
  "+": "-",
  "-": "+"
};

/** The changed lines of each file, from `git diff --unified=0`. */
export function changedLines(diff) {
  const files = new Map();
  let lines;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) {
      lines = new Set();
      // Git ends a name that has a space with a tab.
      files.set(line.replace("+++ b/", "").replace(/\t$/, ""), lines);
    }
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk) {
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      for (let i = 0; i < count; i += 1) lines.add(Number(hunk[1]) + i);
    }
  }
  return files;
}

/** Every mistake to try in one file: what to put in place of [start, end), and in words. */
export function mistakesIn(ts, text, lines) {
  const source = ts.createSourceFile(
    "x.ts",
    text,
    ts.ScriptTarget.Latest,
    true
  );
  const found = [];
  const lineOf = (at) => source.getLineAndCharacterOfPosition(at).line + 1;
  const parses = (code) =>
    ts.createSourceFile("x.ts", code, ts.ScriptTarget.Latest).parseDiagnostics
      .length === 0;
  const add = (node, to) => {
    const start = node.getStart(source);
    const end = node.end;
    // Any changed line of it counts: a call may start above the argument that changed.
    let line = lineOf(start);
    while (line <= lineOf(end) && !lines.has(line)) line += 1;
    if (line > lineOf(end)) return;
    if (!parses(text.slice(0, start) + to + text.slice(end))) return;
    const from = text.slice(start, end).replace(/\s+/g, " ");
    const said = from.length > 70 ? `${from.slice(0, 70)}...` : from;
    found.push({
      start,
      end,
      to,
      line,
      what: `${said}  ->  ${to === ";" ? "(gone)" : to}`
    });
  };
  const visit = (node) => {
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node)) return;
    if (ts.isImportDeclaration(node)) return;
    if (ts.isBinaryExpression(node)) {
      const sign = node.operatorToken;
      const to = SWAPS[sign.getText(source)];
      if (to) add(sign, to);
    } else if (ts.isPrefixUnaryExpression(node)) {
      if (node.operator === ts.SyntaxKind.ExclamationToken) {
        add(node, node.operand.getText(source));
      }
    } else if (node.kind === ts.SyntaxKind.TrueKeyword) {
      add(node, "false");
    } else if (node.kind === ts.SyntaxKind.FalseKeyword) {
      add(node, "true");
    } else if (ts.isNumericLiteral(node)) {
      add(node, `(${node.getText(source)} + 1)`);
    } else if (ts.isExpressionStatement(node)) {
      add(node, ";");
    } else if (ts.isIfStatement(node)) {
      const asked = node.expression;
      add(asked, "false");
      add(asked, "true");
    } else if (ts.isConditionalExpression(node)) {
      add(node.condition, "true");
      add(node.condition, "false");
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * One job's mistakes, every <shards>th of them, in an order whose first few are already spread
 * over the whole change; the same every time.
 */
export function share(all, shard, shards) {
  const spread = (i) => (i * 0.6180339887498949) % 1;
  return all
    .filter((_, i) => i % shards === shard)
    .map((mistake, i) => [spread(i), mistake])
    .sort(([a], [b]) => a - b)
    .map(([, mistake]) => mistake);
}

/** Runs a command, then stops anything it left running. "passed", "failed" or "timed out". */
function run(command, args, cwd, limit) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      detached: true, // a group of its own, so the Workers it starts stop with it
      stdio: "ignore"
    });
    const stopAll = () => {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        // Nothing left running.
      }
    };
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      stopAll();
    }, limit);
    child.once("error", reject);
    child.once("exit", (code) => {
      clearTimeout(timer);
      stopAll();
      resolve(late ? "timed out" : code === 0 ? "passed" : "failed");
    });
  });
}

/** The files a file runs when it is loaded: never one only its types come from. */
function runsWith(ts, file, app) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true
  );
  const said = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const typesOnly = node.isTypeOnly || node.importClause?.isTypeOnly;
      if (!typesOnly && node.moduleSpecifier) {
        said.push(node.moduleSpecifier.text);
      }
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      said.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  // What a test bundles from source as it runs (test/app-modules.ts), written out with ${APP}, or by
  // its path in the repository (test/todays.ts).
  const bundled = [...source.text.matchAll(/"\$\{APP\}\/([^"]+\.ts)"/g)];
  const named = [
    ...source.text.matchAll(/["}]\/?((?:cloudflare|screens)\/[\w./-]+\.ts)\b/g)
  ];
  return [
    ...said
      .filter((id) => id.startsWith("."))
      .map((id) => path.resolve(path.dirname(file), id)),
    ...bundled.map(([, id]) => path.join(app, id)),
    ...named.map(([, id]) => path.join(app, "../..", id))
  ].filter((found) => found.endsWith(".ts") && existsSync(found));
}

/** What each Cloudflare test file loads from source, by its path in the repository: test -> files. */
export function loadedByEach(ts, root) {
  const folder = path.resolve(root, "cloudflare/test");
  const app = path.resolve(root, "cloudflare/app");
  const inRepo = (file) => path.relative(path.resolve(root), file);
  const known = new Map();
  const runs = (file) => {
    if (!known.has(file)) known.set(file, runsWith(ts, file, app));
    return known.get(file);
  };
  return new Map(
    (existsSync(folder) ? readdirSync(folder) : [])
      .filter((file) => file.endsWith(".test.ts"))
      .map((file) => {
        const loaded = new Set([path.join(folder, file)]);
        // A set gives what is added to it while it is walked.
        for (const one of loaded) runs(one).forEach((id) => loaded.add(id));
        return [`test/${file}`, new Set([...loaded].map(inRepo))];
      })
  );
}

/** Every file the Cloudflare tests load from source, by its path in the repository. */
export const loadedByTests = (ts, root) =>
  new Set([...loadedByEach(ts, root).values()].flatMap((files) => [...files]));

/** The tests to ask about a mistake in `file`: those that load it, the quickest first, then the rest. */
export function inOrder(tests, file, loads, took) {
  const quickest = (some) =>
    some.toSorted((a, b) => (took.get(a) ?? 0) - (took.get(b) ?? 0));
  const has = (test) => loads.get(test)?.has(file) ?? false;
  return {
    first: quickest(tests.filter(has)),
    rest: quickest(tests.filter((test) => !has(test)))
  };
}

/**
 * The mistakes to try in the changed TypeScript; how many more there are in changed code this never
 * tries (`beyond`); and each changed file that has none to try, with why.
 */
function changedMistakes(root, base) {
  const ts = createRequire(path.resolve(root, "cloudflare/package.json"))(
    "typescript"
  );
  const diff = spawnSync(
    "git",
    [
      ...[
        "-c",
        "core.quotePath=false",
        "diff",
        "--unified=0",
        "--no-renames",
        "--diff-filter=d"
      ],
      ...[`${base}...HEAD`, "--", "*.ts"]
    ],
    { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }
  );
  if (diff.status !== 0) throw new Error(diff.stderr);
  const loads = loadedByEach(ts, root);
  const loaded = new Set([...loads.values()].flatMap((files) => [...files]));
  const all = [];
  const untried = [];
  let beyond = 0;
  for (const [file, lines] of changedLines(diff.stdout)) {
    if (/\.d\.ts$|\/(?:test|__tests__)\//.test(file)) {
      untried.push([file, "a test's own code, or only types: never tried"]);
      continue;
    }
    const text = readFileSync(path.join(root, file), "utf8");
    const found = mistakesIn(ts, text, lines);
    const inApp = file.startsWith("cloudflare/app/");
    if (!inApp && !/^(?:cloudflare\/src|screens)\//.test(file)) {
      beyond += found.length;
      untried.push([file, "not in the code this tries"]);
      continue;
    }
    if (found.length === 0) {
      untried.push([
        file,
        "none of the mistakes this knows fits its changed lines, or lines were only removed; read it yourself"
      ]);
    } else if (inApp && !loaded.has(file)) {
      // A mistake here would seem to survive: no test asked below runs it.
      beyond += found.length;
      untried.push([
        file,
        "no test this runs loads it (cloudflare/test); only the app's own tests might (app/test)"
      ]);
    } else {
      all.push(...found.map((mistake) => ({ file, ...mistake })));
    }
  }
  return { all, untried, beyond, loads };
}

/** Changed files with mistakes to try that none of the jobs picked. */
export function notPicked(all, shards, most) {
  const picked = new Set(
    Array.from({ length: shards }, (_, shard) =>
      share(all, shard, shards).slice(0, most)
    )
      .flat()
      .map(({ file }) => file)
  );
  return [...new Set(all.map(({ file }) => file))].filter(
    (file) => !picked.has(file)
  );
}

/**
 * How much of the change a run is given to try, for its summary: only some of a large change's mistakes are,
 * and a run that left some out must not read as a whole one.
 */
export function howMany(possible, tried) {
  return tried === possible
    ? `This run's jobs together are given all ${possible} mistakes possible in the whole change.`
    : `**ONLY PART OF THE CHANGE: this run's jobs together are given ${tried} of the ${possible} possible mistakes. The other ${possible - tried} are NOT tried, and this run says nothing about them.**`;
}

/** The mistakes the workflow's 4 Rust jobs try, when cargo-mutants deals them out to so many parts. */
export const rustTried = (possible, parts) =>
  Array.from({ length: possible }, (_, i) => i % parts).filter((p) => p < 4)
    .length;

/**
 * What a Rust job says when it didn't try all of its own, or null when it did: `code` is how
 * cargo-mutants ended under `timeout`. 124 and 137 are timeout's own, for a job out of time; 2 (some
 * survived) and 3 (a test ran out of its time) are results to read, like 0.
 */
export function rustEnded(possible, parts, part, tried, code) {
  const mine = Math.ceil((possible - part) / parts);
  const isOutOfTime = code === 124 || code === 137;
  if (!isOutOfTime && [0, 2, 3].includes(code) && tried >= mine) return null;
  const why = isOutOfTime
    ? "OUT OF TIME"
    : `FAILED (cargo-mutants ended with ${code}; its own message is in the job's log)`;
  return `${why}: this job tried ${tried} of its ${mine} mistakes. The other ${mine - tried} are NOT TRIED, and this run says nothing about them.`;
}

const say = (text) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  }
};

/** Says it in the job's summary and, when some are left out, at the top of the run's own page. */
function sayHowMany(kind, possible, tried) {
  const said = howMany(possible, tried);
  say(`${said}\n`);
  if (tried < possible) {
    console.log(`::warning title=${kind}::${said.replaceAll("*", "")}`);
  }
}

/** The job's time is up: whatever was being asked has no answer. */
class OutOfTime extends Error {}

/** Names the mistakes there was no time for, and fails the job: a run cut short is no pass. */
function sayNotTried(mine, done) {
  const left = mine.slice(done);
  const said = `OUT OF TIME: this job tried ${done} of its ${mine.length} mistakes. The other ${left.length} are NOT TRIED, and this run says nothing about them. Run it again with a smaller \`most\`, or on fewer lines.`;
  say(`\n**${said}**\n`);
  for (const { file, line, what } of left) {
    say(`- NOT TRIED: ${file}:${line} \`${what}\``);
  }
  console.log(`::error title=TypeScript::${said}`);
  process.exitCode = 1;
}

async function main([root, base, ...numbers]) {
  if (root === "--rust-ended") {
    const given = [base, ...numbers].map(Number);
    if (given.length !== 5 || !given.every((n) => n >= 0)) {
      throw new Error(
        "Usage: --rust-ended <possible> <parts> <part> <tried> <exit code>"
      );
    }
    const said = rustEnded(...given);
    if (said === null) return;
    say(`\n**${said}**\n`);
    console.log(`::error title=Rust::${said}`);
    process.exitCode = 1;
    return;
  }
  if (root === "--rust-tried") {
    const [possible, parts] = [base, ...numbers].map(Number);
    if (!(possible >= 0 && parts >= 4)) {
      throw new Error("Usage: --rust-tried <possible> <parts, 4 or more>");
    }
    sayHowMany("Rust", possible, rustTried(possible, parts));
    return;
  }
  const [shard, shards, most] = numbers.map(Number);
  if (
    base.startsWith("-") ||
    numbers.length !== 3 ||
    !numbers.every((n) => /^\d+$/.test(n)) ||
    (shards > 0 && (most < 1 || shard >= shards))
  ) {
    throw new Error("Usage: <root> <base> <shard> <shards> <most, 1 or more>");
  }
  const { all, untried, beyond, loads } = changedMistakes(root, base);
  const possible = all.length + beyond;
  /** So a run that tried nothing in a changed file can't read as a pass. */
  const sayUntried = (files) => {
    if (files.length === 0) return;
    say(
      `\n**Changed TypeScript with NO mistake tried in it: ${files.length}**\n`
    );
    for (const [file, why] of files) say(`- \`${file}\`: ${why}`);
    say("");
  };
  if (shards === 0) {
    for (const m of all) console.log(`${m.file}:${m.line}  ${m.what}`);
    console.log(`${all.length} mistakes`);
    sayUntried(untried);
    return;
  }
  sayUntried([
    ...untried,
    ...notPicked(all, shards, most).map((file) => [
      file,
      "its mistakes weren't among those picked: raise `most`"
    ])
  ]);
  const tried = Array.from(
    { length: shards },
    (_, s) => share(all, s, shards).slice(0, most).length
  ).reduce((a, b) => a + b, 0);
  sayHowMany("TypeScript", possible, tried);
  const mine = share(all, shard, shards).slice(0, most);
  if (mine.length === 0) {
    say(`${possible} mistakes possible in the whole change; 0 for this job.`);
    return;
  }

  const cloudflare = path.resolve(root, "cloudflare");
  const limit = Number(process.env.MISTAKES_TEST_LIMIT_MS ?? 6 * 60_000);
  const stopAt = Number(process.env.MISTAKES_STOP_AT ?? Infinity) * 1000;
  if (Number.isNaN(stopAt)) throw new Error("MISTAKES_STOP_AT is no number");
  /** Runs it for as long as there is; stopped at the end of the job's time, it says nothing. */
  const inTime = async (command, args) => {
    const left = stopAt - Date.now();
    const now =
      left <= 0
        ? "timed out"
        : await run(command, args, cloudflare, Math.min(limit, left));
    if (now === "timed out" && Date.now() >= stopAt) throw new OutOfTime();
    return now;
  };
  // strict.test.ts proves the lint rules on code of its own, never the Worker.
  const tests = readdirSync(path.join(cloudflare, "test"))
    .filter((file) => file.endsWith(".test.ts") && file !== "strict.test.ts")
    .sort()
    .map((file) => `test/${file}`);
  const testArgs = (file) => ["--test", "--test-concurrency=1", file];
  const ask = (file) => {
    // The local Worker's records: what one mistake wrote must not fail the next one's tests.
    rmSync(path.join(cloudflare, ".wrangler/state"), {
      recursive: true,
      force: true
    });
    return inTime("node", testArgs(file));
  };
  const typesAllow = async () => {
    for (const name of readdirSync(cloudflare)) {
      if (!/^tsconfig(?!\.base).*\.json$/.test(name)) continue;
      const args = ["node_modules/typescript/bin/tsc", "--noEmit", "-p", name];
      if ((await inTime("node", args)) !== "passed") {
        return false;
      }
    }
    return true;
  };
  const took = new Map();
  const began = Date.now();
  /** With none tried yet: every one of this job's is named, and the job fails. */
  const noneTried = (error) => {
    if (!(error instanceof OutOfTime)) throw error;
    sayNotTried(mine, 0);
  };
  const clean = async () => {
    for (const file of tests) {
      const from = Date.now();
      const now = await ask(file);
      took.set(file, Date.now() - from);
      if (now === "passed") continue;
      // Once more in sight, or nobody could tell why.
      spawnSync("node", testArgs(file), {
        cwd: cloudflare,
        stdio: "inherit",
        timeout: limit
      });
      throw new Error(`${file} ${now} with no mistake in it: nothing to learn`);
    }
    if (!(await typesAllow())) {
      throw new Error("the types fail with no mistake");
    }
    return true;
  };
  if (!(await clean().catch(noneTried))) return;
  if (stopAt !== Infinity) {
    const whole = Date.now() - began;
    const fit = Math.floor(Math.max(0, stopAt - Date.now()) / whole);
    say(
      `Every test takes ${Math.ceil(whole / 60_000)} minutes here, which is what one that survives costs. There is time for ${fit} of those; one that is caught takes far less. This job has ${mine.length} to try.\n`
    );
  }

  /** The verdict, given how to put the file back; it is always put back. */
  const judge = async (changed, restore) => {
    const { first, rest } = inOrder(tests, changed, loads, took);
    for (const file of [...first, ...rest]) {
      const now = await ask(file);
      if (now === "passed") continue;
      if (now === "timed out") return ["TIMED OUT", file];
      // Asked again with the mistake, then without it: one chance failure must not count.
      const again = await ask(file);
      restore();
      return again === "failed" && (await ask(file)) === "passed"
        ? ["CAUGHT", file]
        : ["NO VERDICT", file];
    }
    return [(await typesAllow()) ? "SURVIVED" : "TYPES ONLY", ""];
  };
  say(`${possible} mistakes possible in the whole change.\n`);
  say("| Verdict | Test | Where | Mistake |\n| --- | --- | --- | --- |");
  const counts = {};
  let done = 0;
  for (const mistake of mine) {
    const where = path.join(root, mistake.file);
    const text = readFileSync(where, "utf8");
    const restore = () => writeFileSync(where, text);
    let verdict;
    let by;
    try {
      writeFileSync(
        where,
        text.slice(0, mistake.start) + mistake.to + text.slice(mistake.end)
      );
      [verdict, by] = await judge(mistake.file, restore);
    } catch (error) {
      if (!(error instanceof OutOfTime)) throw error;
      break;
    } finally {
      restore();
    }
    done += 1;
    counts[verdict] = (counts[verdict] ?? 0) + 1;
    const what = mistake.what.replaceAll("|", "\\|");
    say(
      `| ${verdict} | ${by} | ${mistake.file}:${mistake.line} | \`${what}\` |`
    );
  }
  const said = Object.entries(counts).map(([name, n]) => `${name} ${n}`);
  say(`\nTried here: ${said.join(", ") || "none"}.`);
  if (done < mine.length) sayNotTried(mine, done);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main(process.argv.slice(2));
}
