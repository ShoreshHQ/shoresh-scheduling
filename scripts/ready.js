#!/usr/bin/env node
/**
 * `npm run ready`: before a push, runs here, once, everything this change can affect and this
 * computer can run, so GitHub confirms a change instead of finding out it is broken
 * (docs/ci-setup.md, "Ready before a push").
 *
 * The change is what differs between origin/main and this commit; main must be merged in and the
 * tree clean. Each piece of work (a "unit": a test file, or a check) that passes is remembered
 * with the tree it passed on, so it runs again only when something that can affect it has changed
 * since. When a change can't be placed, that part's whole suite runs.
 *
 * Only a run where everything passed leaves the record the pre-push hook asks for
 * (scripts/pre-push-ready.js). Exit 0: recorded; 1: something failed or could not be run here;
 * 2: refused before running.
 *
 *   npm run ready                      run what is not yet proved
 *   npm run ready -- --plan            only list it
 *   npm run ready -- --pr-body <file>  the pull request's text, for the old-name allowlist guard
 */
const { execFileSync, spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const posix = (p) => p.split(path.sep).join("/");
const read = (file) => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

// ---------------------------------------------------------------------------- what a change reaches

const JS = /\.(js|mjs|cjs|ts)$/;
const LWC = "force-app/main/default/lwc/";
/** Files whose change can reach any Jest test, with no import to follow. */
const EVERY_JEST_TEST =
  /^(package(-lock)?\.json|jest\.[\w.]*config\.js|jest\/(?!__tests__\/|fixtures\/)[^/]+)$/;
/** The same for the Worker's tests (and the core they run). */
const EVERY_WORKER_TEST =
  /^(core\/|rulebook\/|cloudflare\/(package(-lock)?\.json|tsconfig[\w.]*\.json|wrangler\.jsonc|build\/|test\/[\w-]+\.ts$)|scripts\/(ci-split|ci-node-test-reporter))/;
/** Only words and records: no program is built from them. */
const WORDS_ONLY = /^(docs\/|\.claude\/|skills\/|[^/]+\.md$)/;

/** The quoted path filter of a workflow step's `grep -qE '...'`, as a RegExp; null if not found. */
function workflowFilter(root, job) {
  const yaml = require("js-yaml");
  const ci = yaml.load(read(path.join(root, ".github/workflows/ci.yml")));
  const script = (ci.jobs[job]?.steps || []).map((s) => s.run || "").join("\n");
  const found = /grep -qE '([^']+)'/.exec(script);
  return found ? new RegExp(found[1]) : null;
}

/** The `npm run x` checks CI's two seconds-long jobs run, so a new one is picked up by itself. */
function seconds(root) {
  const yaml = require("js-yaml");
  const ci = yaml.load(read(path.join(root, ".github/workflows/ci.yml")));
  return ["code-analyzer", "jest-namespaced"]
    .flatMap((job) => ci.jobs[job].steps)
    .filter((step) => !step.if)
    .map((step) => /^npm run ([\w:-]+)\s*$/.exec(step.run || "")?.[1])
    .filter((name) => name && !name.startsWith("test:"));
}

/**
 * The Jest test files a change can reach. `related(files)` is Jest's own lookup by imports;
 * `tests` every test file Jest finds. Returns "all" for a change that reaches everything.
 */
function jestUnits(changed, { root, tests, related }) {
  if (changed.some((f) => EVERY_JEST_TEST.test(f))) return new Set(tests);
  const sources = new Set();
  const picked = new Set();
  const names = new Set();
  const has = (f) => fs.existsSync(path.join(root, f));
  for (const file of changed) {
    // Moved, renamed or deleted: a test may name the old place as text, or read its folder, which
    // no import shows. Its whole part runs, and every test that names that part; in force-app,
    // every test that names the folder.
    if (!has(file) && !WORDS_ONLY.test(file)) {
      const [part] = file.split("/");
      if (part === "force-app") {
        names.add(path.basename(path.dirname(file)));
      } else if (file.includes("/")) {
        names.add(part);
        for (const t of tests) if (t.startsWith(`${part}/`)) picked.add(t);
      }
    }
    if (file.startsWith("cloudflare/")) continue;
    if (tests.includes(file)) picked.add(file);
    if (file.startsWith(LWC)) {
      // Jest follows imports of JavaScript only: a component's sheet or template counts as it.
      const dir =
        file.slice(0, LWC.length) + file.slice(LWC.length).split("/")[0];
      const component = path.basename(dir);
      const gone = !has(file);
      if (JS.test(file) && !gone) sources.add(file);
      else if (has(dir)) {
        for (const f of fs.readdirSync(path.join(root, dir))) {
          if (JS.test(f)) sources.add(`${dir}/${f}`);
        }
      }
      if (gone || !has(dir)) names.add(`c/${component}`);
      if (!JS.test(file)) names.add(path.basename(file));
    } else if (JS.test(file) && has(file) && file !== "eslint.config.js") {
      sources.add(file);
      if (!/^(connect|scripts|jest|rulebook|screens)\//.test(file))
        return new Set(tests);
    } else if (!WORDS_ONLY.test(file)) {
      // Read as text or not at all: whatever names it. Code, Apex and static resources are named
      // without their ending; anything else by its whole name ("ci" would match nearly every test).
      const name = path.basename(file);
      const bare =
        file.startsWith("force-app/") || /\.[cm]?[jt]sx?$/.test(file);
      names.add(bare ? name.split(".")[0] : name);
    }
  }
  if (sources.size) for (const t of related([...sources])) picked.add(t);
  if (names.size) {
    for (const t of tests) {
      const text = read(path.join(root, t));
      if ([...names].some((n) => text.includes(n))) picked.add(t);
    }
  }
  // Tests that read the repository's files as text, which no import shows.
  const readers = [/^(scripts|jest)\/__tests__\//];
  if (
    changed.some(
      (f) =>
        /^(core|rulebook|screens)\//.test(f) ||
        /lwc\/(engine|importEngine|electiveEngine)\//.test(f)
    )
  ) {
    readers.push(/^rulebook\/__tests__\//);
  }
  if (
    changed.some((f) =>
      /^(connect\/|screens\/|force-app\/main\/default\/(lwc|staticresources)\/|scripts\/build-connect|NOTICE)/.test(
        f
      )
    )
  ) {
    readers.push(/^connect\/__tests__\//);
  }
  for (const t of tests) if (readers.some((r) => r.test(t))) picked.add(t);
  return picked;
}

/** Every file a Worker test loads or names: imports, `c/x` and paths in quotes, followed through. */
function closure(root, entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  if (!JS.test(entry)) return seen;
  const text = read(path.join(root, entry));
  const found = text.matchAll(
    /["'`]((?:\.{1,2}\/|c\/|cloudflare\/|screens\/|force-app\/|src\/|app\/|page\/|trial\/|local\/)[\w./-]*)["'`]/g
  );
  for (const [, spec] of found) {
    const bases = spec.startsWith("c/")
      ? [`${LWC}${spec.slice(2)}/${spec.slice(2)}`]
      : [
          posix(path.join(path.dirname(entry), spec)),
          spec,
          `cloudflare/${spec}`
        ];
    for (const base of bases) {
      const hit = ["", ".ts", ".js", ".mjs", "/index.ts"]
        .map((end) => base + end)
        .find((f) => {
          try {
            return fs.statSync(path.join(root, f)).isFile();
          } catch {
            return false;
          }
        });
      if (hit) {
        closure(root, posix(path.normalize(hit)), seen);
        break;
      }
    }
  }
  return seen;
}

/** The Worker test files a change can reach; all of them when one change can't be placed. */
function workerUnits(changed, { root, tests, filter }) {
  const reaching = changed.filter(
    (f) =>
      (!filter || filter.test(f)) &&
      !/__tests__\/|\.md$|^cloudflare\/app\/test\//.test(f)
  );
  if (reaching.length === 0) return new Set();
  if (reaching.some((f) => EVERY_WORKER_TEST.test(f) && !tests.includes(f))) {
    return new Set(tests);
  }
  const graph = tests.map((t) => [t, closure(root, t)]);
  // A test that lists folders reads files no import names: it runs for any change that reaches here.
  const picked = new Set(
    tests.filter((t) => /readdirSync|globSync/.test(read(path.join(root, t))))
  );
  for (const file of reaching) {
    const users = graph.filter(([, files]) => files.has(file)).map(([t]) => t);
    if (users.length === 0) return new Set(tests);
    for (const t of users) picked.add(t);
  }
  return picked;
}

/** Walk test files that name a changed screen: run by hand, or all of them on GitHub. */
function walksFor(changed, root) {
  const dir = "cloudflare/app/test";
  if (!fs.existsSync(path.join(root, dir))) return [];
  const names = new Set();
  for (const file of changed) {
    if (file.includes("__tests__") || file.startsWith(dir)) continue;
    const lwc = file.startsWith(LWC) && file.slice(LWC.length).split("/")[0];
    if (lwc) {
      // As written in a tag or a path, and as a heading says it ("Camp Setup").
      names.add(lwc);
      names.add(lwc.replace(/[A-Z]/g, (c) => `[ -]?${c}`));
    } else if (/^(cloudflare\/app|screens)\//.test(file)) {
      names.add(path.basename(file).split(".")[0]);
    }
  }
  return fs
    .readdirSync(path.join(root, dir))
    .filter((f) => f.endsWith(".test.ts"))
    .filter((f) => {
      const text = read(path.join(root, dir, f));
      return [...names].some((n) => new RegExp(`\\b${n}\\b`, "i").test(text));
    })
    .map((f) => `app/test/${f}`);
}

/**
 * The files whose change can alter what a check here answers: not a workflow (the checks that read
 * one are Jest's, which still see it), nor package.json when only its "scripts" differ from main's.
 */
function reaching(files, scriptsOnly) {
  return files.filter(
    (f) => !(scriptsOnly && f === "package.json") && !f.startsWith(".github/")
  );
}

/** Whether two package.json texts differ at most in their scripts. */
function onlyScripts(before, after) {
  try {
    const rest = (text) => JSON.stringify({ ...JSON.parse(text), scripts: 0 });
    return rest(before) === rest(after);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------- the record

/** Where passes are kept: shared by every worktree of this clone, never in git. */
const recordDir = (root) =>
  path.resolve(root, git(root, "rev-parse", "--git-common-dir"), "ready");

function readJson(file) {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 1));
  fs.renameSync(temp, file);
}

const git = (root, ...args) =>
  execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024
  }).trim();

const diffNames = (root, from, to) =>
  git(root, "diff", "--name-only", "--no-renames", from, to)
    .split("\n")
    .filter(Boolean);

/**
 * The units of `wanted` still to run: each is skipped only when it passed on a tree from which
 * nothing that selects it has changed. `select(files)` says which units a set of files reaches.
 */
function unproved(wanted, { kind, tree, passes, select, diff }) {
  const reached = new Map();
  return wanted.filter((unit) => {
    const at = passes[`${kind}:${unit}`];
    if (!at) return true;
    if (at === tree) return false;
    if (!reached.has(at)) {
      try {
        reached.set(at, select(diff(at, tree)));
      } catch {
        reached.set(at, null);
      }
    }
    const hit = reached.get(at);
    return hit === null || hit.has(unit);
  });
}

/** The files of `units` a Jest JSON report says passed: none when it can't be read. */
function jestPassed(report, units, root) {
  const results = readJson(report).testResults || [];
  const real = fs.realpathSync(root);
  const good = new Set(
    results
      .filter((r) => r.status === "passed")
      .map((r) => posix(path.relative(real, r.name)))
  );
  return units.filter((u) => good.has(u));
}

// ---------------------------------------------------------------------------- a stack of pieces

/**
 * The commit this branch's work is measured from: the finished piece below it in a stack, recorded
 * by `--base <branch>` in this clone's git config, or main. A piece below counts only when it is
 * merged in here and `ready` passed on its tip, so nothing under this branch goes untested.
 */
function stackBase(root, flag, main) {
  let branch = "";
  try {
    branch = git(root, "symbolic-ref", "--quiet", "--short", "HEAD");
  } catch {
    // a detached HEAD has no piece below
  }
  if (!branch) {
    return flag
      ? { why: "--base needs a branch checked out" }
      : { commit: main, name: "main" };
  }
  const key = `branch.${branch}.readybase`;
  let name = flag;
  if (!name) {
    try {
      name = git(root, "config", "--get", key);
    } catch {
      name = "main";
    }
  }
  if (name === "main") {
    if (flag) {
      try {
        git(root, "config", "--unset", key);
      } catch {
        // none recorded
      }
    }
    return { commit: main, name };
  }
  let tip;
  try {
    tip = git(root, "rev-parse", "--verify", `refs/heads/${name}^{commit}`);
  } catch {
    return {
      why: `the piece below, ${name}, isn't a branch here: name it again with --base <branch>, or --base main`
    };
  }
  const isIn = (commit, of) => {
    try {
      git(root, "merge-base", "--is-ancestor", commit, of);
      return true;
    } catch {
      return false;
    }
  };
  if (isIn(tip, main)) return { commit: main, name: "main" };
  if (!isIn(tip, "HEAD")) {
    return {
      why: `the piece below, ${name}, has commits this branch lacks: git merge ${name}, then run this again`
    };
  }
  const tree = git(root, "rev-parse", `${tip}^{tree}`);
  const record = readJson(path.join(recordDir(root), "pass", `${tree}.json`));
  if (record.tree !== tree || !record.finished) {
    return {
      why: `the piece below, ${name}, has no passing run on its tip: run npm run ready there first`
    };
  }
  if (flag) git(root, "config", key, name);
  return { commit: tip, name };
}

// ---------------------------------------------------------------------------- the pieces of work

/**
 * Every piece of work for these changed files: `{ kind, heavy, select, run(units), here }`.
 * `select(files)` is the set of units those files reach; `here` says whether this computer can run
 * it (a reason when not).
 */
function pieces(ctx) {
  const { root, main, sh, npm } = ctx;
  const list = [];
  const add = (piece) => list.push({ here: () => "", ...piece });
  const check = (kind, when, run, more = {}) =>
    add({
      kind,
      select: (files) => new Set(files.some(when) ? [kind] : []),
      run,
      ...more
    });
  const any = () => true;
  const core = (f) => /^(core|rulebook)\//.test(f);
  const cloud = (f) =>
    ctx.reaching([f]).length > 0 &&
    (!ctx.filters.core || ctx.filters.core.test(f));

  for (const name of ctx.seconds) check(name, any, () => npm(name));
  const show = (file, to) => {
    try {
      fs.writeFileSync(to, git(root, "show", `${main}:${file}`) + "\n");
    } catch {
      fs.rmSync(to, { force: true });
    }
    return to;
  };
  /** A guard judged by main's copy of itself, as CI does (ci.yml). */
  const guard = (script, args, env) => {
    const copy = show(script, path.join(ctx.tmp, path.basename(script)));
    return sh("node", [fs.existsSync(copy) ? copy : script, ...args], { env });
  };
  check("coverage floors only go up", any, () =>
    guard("scripts/apex-coverage-floors-guard.js", [
      show(
        "scripts/apex-coverage-floors.json",
        path.join(ctx.tmp, "floors.json")
      ),
      "scripts/apex-coverage-floors.json",
      show("scripts/run-apex-tests.mjs", path.join(ctx.tmp, "runner.mjs")),
      "scripts/run-apex-tests.mjs"
    ])
  );
  check("old-name allowlist only shrinks", any, () =>
    guard(
      "scripts/old-name-allowlist-guard.js",
      [
        show(
          "scripts/old-name-allowlist.json",
          path.join(ctx.tmp, "names.json")
        ),
        "scripts/old-name-allowlist.json"
      ],
      { PR_BODY: ctx.prBody }
    )
  );
  check("connector version", any, () =>
    guard("scripts/connector-version-guard.js", [
      show(
        "connect/extension/version.json",
        path.join(ctx.tmp, "version.json")
      ),
      "connect/extension/version.json"
    ])
  );
  check("check:old-words", any, () => npm("check:old-words", ["--", main]));
  // As helpers are asked: the files you changed. One already unformatted on main is left alone.
  check("prettier", any, () => {
    const prettier = path.join(root, "node_modules/.bin/prettier");
    const passes = (args, input) => {
      try {
        execFileSync(prettier, args, { cwd: root, input, stdio: "pipe" });
        return true;
      } catch {
        return false;
      }
    };
    const bad = ctx.changed
      .filter((f) => fs.existsSync(path.join(root, f)))
      .filter((f) => !passes(["--check", "--ignore-unknown", f]))
      .filter((f) => {
        let before;
        try {
          before = git(root, "show", `${main}:${f}`) + "\n";
        } catch {
          return true;
        }
        return passes(["--check", "--stdin-filepath", f], before);
      });
    if (bad.length) console.log(`Run prettier --write on: ${bad.join(" ")}`);
    return bad.length === 0;
  });
  for (const [name, dir] of [
    ["", "."],
    [" (cloudflare)", "cloudflare"]
  ]) {
    const lock =
      dir === "."
        ? /^package(-lock)?\.json$/
        : /^cloudflare\/package(-lock)?\.json$/;
    check(
      `npm ci would install${name}`,
      (f) => lock.test(f),
      () => sh("npm", ["ci", "--dry-run", "--ignore-scripts"], { cwd: dir })
    );
  }

  // Jest. An engine that changed runs its tests with coverage, held to jest.config.js's line.
  const engines = ["engine", "electiveEngine", "importEngine"];
  const engineOf = (files) =>
    engines.filter((e) => files.some((f) => f.startsWith(`${LWC}${e}/`)));
  const jest = (args) =>
    sh("npx", ["sfdx-lwc-jest", "--", "--maxWorkers=2", ...args]);
  for (const engine of engines) {
    const folder = `${LWC}${engine}/`;
    check(
      `coverage:${engine}`,
      (f) => f.startsWith(folder),
      () => {
        const limit = require(path.join(root, "jest.config.js"))
          .coverageThreshold[`./${folder}`];
        const sources = fs
          .readdirSync(path.join(root, folder))
          .filter((f) => f.endsWith(".js"))
          .map((f) => folder + f);
        return jest([
          "--coverage",
          `--collectCoverageFrom=${folder}*.js`,
          `--coverageThreshold=${JSON.stringify({ [`./${folder}`]: limit })}`,
          "--runTestsByPath",
          ...ctx.related(sources)
        ]);
      },
      { heavy: true }
    );
  }
  // A run that failed still keeps the files that passed, so a fix doesn't run them again.
  const jestFiles = async (units, more = []) => {
    const report = path.join(ctx.tmp, "jest.json");
    fs.rmSync(report, { force: true });
    const ok = await jest([
      ...more,
      "--json",
      `--outputFile=${report}`,
      "--runTestsByPath",
      ...units
    ]);
    return { ok, passed: ok ? units : jestPassed(report, units, root) };
  };
  const jestSelect = (files) => ctx.jestUnits(files);
  add({
    kind: "jest",
    heavy: true,
    select: jestSelect,
    skip: () => {
      const covered = new Set();
      for (const engine of engineOf(ctx.changed)) {
        const sources = fs
          .readdirSync(path.join(root, LWC + engine))
          .filter((f) => f.endsWith(".js"))
          .map((f) => `${LWC}${engine}/${f}`);
        for (const t of ctx.related(sources)) covered.add(t);
      }
      return covered;
    },
    run: (units) => jestFiles(units)
  });
  add({
    kind: "jest as if namespaced",
    heavy: true,
    select: (files) =>
      ctx
        .reaching(files)
        .some((f) =>
          /^(force-app\/main\/default\/lwc\/|jest\/|jest\.namespaced|package)/.test(
            f
          )
        )
        ? ctx.namespacedUnits(files)
        : new Set(),
    run: (units) =>
      jestFiles(units, [
        "--config",
        "jest.namespaced.config.js",
        "--passWithNoTests"
      ])
  });

  // The Rust core.
  const inCore = { cwd: "core" };
  check(
    "cargo fmt",
    (f) => f.startsWith("core/"),
    () => sh("cargo", ["fmt", "--all", "--check"], inCore)
  );
  check(
    "cargo clippy",
    (f) => f.startsWith("core/"),
    () =>
      sh(
        "cargo",
        [
          "clippy",
          "-j",
          "2",
          "--locked",
          "--all-targets",
          "--",
          "-D",
          "warnings"
        ],
        inCore
      ),
    { heavy: true }
  );
  check(
    "cargo test",
    core,
    () =>
      sh(
        "cargo",
        ["test", "-j", "2", "--locked", "--", "--test-threads=2"],
        inCore
      ),
    { heavy: true }
  );
  check(
    "WebAssembly clippy",
    (f) => f.startsWith("core/"),
    () =>
      [[], ["--features", "live"]].every((more) =>
        sh(
          "cargo",
          [
            "clippy",
            "-j",
            "2",
            "--locked",
            "--lib",
            "-p",
            "engine",
            "--target",
            "wasm32-unknown-unknown",
            ...more,
            "--",
            "-D",
            "warnings"
          ],
          inCore
        )
      ),
    { heavy: true }
  );

  // The online app (cloudflare/).
  const workerSelect = (files) => ctx.workerUnits(files);
  const installed = () =>
    fs.existsSync(path.join(root, "cloudflare/node_modules"))
      ? ""
      : "install it first: cd cloudflare && npm ci";
  const wasm = () =>
    sh("./build-wasm.sh", [], { cwd: "core" }) &&
    sh(
      "./build-wasm.sh",
      ["--features", "live", "--target-dir", "target/live"],
      { cwd: "core" }
    );
  check(
    "WebAssembly loads and answers",
    core,
    () =>
      wasm() &&
      sh("node", [
        "scripts/engine-wasm-check.mjs",
        "core/target/wasm32-unknown-unknown/release/engine.wasm"
      ]),
    { heavy: true }
  );
  for (const [kind, script] of [
    ["cloudflare types", "types"],
    ["cloudflare lint", "lint"],
    ["what a week costs", "measure"]
  ]) {
    check(
      kind,
      cloud,
      () => wasm() && sh("npm", ["run", script], { cwd: "cloudflare" }),
      { heavy: true, here: installed }
    );
  }
  const testFiles = async (units, before) => {
    if (!(await before())) return false;
    const passed = [];
    for (const unit of units) {
      const ok = await sh(
        "node",
        [
          "--test",
          "--import",
          "./test/limit.ts",
          "--test-concurrency=1",
          path.relative("cloudflare", unit)
        ],
        { cwd: "cloudflare" }
      );
      if (ok) passed.push(unit);
    }
    return { ok: passed.length === units.length, passed };
  };
  add({
    kind: "worker",
    heavy: true,
    here: installed,
    select: workerSelect,
    run: (units) => testFiles(units, wasm)
  });
  add({
    kind: "walk",
    heavy: true,
    here: installed,
    // A walk test that changed must pass here first (skills/walk-the-screens).
    select: (files) =>
      new Set(
        files.filter(
          (f) =>
            /^cloudflare\/app\/test\/[\w-]+\.test\.ts$/.test(f) &&
            fs.existsSync(path.join(root, f))
        )
      ),
    run: (units) =>
      testFiles(
        units,
        () => wasm() && sh("node", ["app/build.ts"], { cwd: "cloudflare" })
      )
  });

  // Salesforce Code Analyzer, where it is installed.
  const analyzer = () =>
    ctx.hasAnalyzer() ? "" : "Code Analyzer is not installed here";
  const rules = [
    "--rule-selector",
    "Recommended",
    "--rule-selector",
    "AppExchange",
    "--rule-selector",
    "Recommended:Security",
    "--severity-threshold",
    "3"
  ];
  add({
    kind: "Code Analyzer",
    heavy: true,
    cannot: analyzer,
    // Its own settings changed: all of force-app, as CI scans it.
    select: (files) =>
      new Set(
        files.includes("code-analyzer.yml")
          ? ["force-app"]
          : files.filter(
              (f) =>
                f.startsWith("force-app/") && fs.existsSync(path.join(root, f))
            )
      ),
    run: (units) =>
      sh("sf", [
        "code-analyzer",
        "run",
        "--workspace",
        "force-app",
        ...units.flatMap((u) => ["--target", u]),
        ...rules
      ])
  });
  check(
    "Code Analyzer on the connector",
    (f) => f.startsWith("connect/"),
    () => npm("scan:connect"),
    { heavy: true, cannot: analyzer }
  );
  return list;
}

/** What only GitHub (or the test org) can say about these files: never counted as passed. */
function onlyGitHub(changed, filters) {
  const lines = [];
  if (changed.every((f) => WORDS_ONLY.test(f))) return ["Windows and Linux"];
  lines.push("Windows and Linux (the connector's tests and the core there)");
  if (changed.some((f) => f.startsWith("force-app/"))) {
    lines.push(
      "Apex: whether it compiles, and its tests (the test org, in the batch)"
    );
  }
  if (!filters.screens || changed.some((f) => filters.screens.test(f))) {
    lines.push("the full browser walk of the real screens");
  }
  if (
    !filters.core ||
    changed.some((f) => /^(core|rulebook|cloudflare|screens)\//.test(f))
  ) {
    lines.push(
      "the long random-camp comparison and the speed guard of the core"
    );
  }
  return lines;
}

// ---------------------------------------------------------------------------- running it

function context(root, main, prBody) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ready-"));
  const env = {
    ...process.env,
    CARGO_BUILD_JOBS: "2",
    RUSTFLAGS: "-D warnings",
    DENY_WARNINGS: "1"
  };
  let child = null;
  const sh = (cmd, args, options = {}) => {
    console.log(
      `\n$ ${cmd} ${args.slice(0, 12).join(" ")}${args.length > 12 ? ` ... (${args.length - 12} more)` : ""}`
    );
    return new Promise((done) => {
      child = spawn(cmd, args, {
        cwd: path.join(root, options.cwd || "."),
        env: { ...env, ...options.env },
        stdio: "inherit"
      });
      child.on("error", (e) => {
        console.log(e.message);
        done(false);
      });
      child.on("exit", (code) => done(code === 0));
    });
  };
  const jestList = (args) => {
    const out = execFileSync(
      path.join(root, "node_modules/.bin/sfdx-lwc-jest"),
      ["--", "--listTests", ...args],
      {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024
      }
    );
    return out
      .split("\n")
      .filter((l) => path.isAbsolute(l.trim()))
      .map((l) => posix(path.relative(fs.realpathSync(root), l.trim())));
  };
  const split = require(path.join(root, "scripts/ci-split.js"));
  const filters = {
    core: workflowFilter(root, "core-changes"),
    screens: workflowFilter(root, "screens-changes")
  };
  const scriptsOnly = () => {
    try {
      return onlyScripts(
        git(root, "show", `${main}:package.json`),
        read(path.join(root, "package.json"))
      );
    } catch {
      return false;
    }
  };
  const reach = (files) => reaching(files, scriptsOnly());
  let tests;
  let workerTests;
  let namespacedTests;
  const related = (files, config = []) =>
    files.length ? jestList([...config, "--findRelatedTests", ...files]) : [];
  const ctx = {
    root,
    main,
    tmp,
    prBody,
    filters,
    seconds: seconds(root),
    sh,
    npm: (name, more = []) => sh("npm", ["run", "--silent", name, ...more]),
    related: (files) => related(files),
    reaching: reach,
    jestUnits: (files) =>
      jestUnits(
        files.filter((f) => f !== "package.json" || !scriptsOnly()),
        {
          root,
          tests: (tests ??= split.universe("jest", root)),
          related
        }
      ),
    namespacedUnits: (files) =>
      jestUnits(reach(files), {
        root,
        tests: (namespacedTests ??= jestList([
          "--config",
          "jest.namespaced.config.js"
        ])),
        related: (sources) =>
          related(sources, ["--config", "jest.namespaced.config.js"])
      }),
    workerUnits: (files) =>
      workerUnits(reach(files), {
        root,
        tests: (workerTests ??= split.universe("cloudflare", root)),
        filter: filters.core
      }),
    hasAnalyzer: () => {
      try {
        return /^code-analyzer /m.test(
          execFileSync("sf", ["plugins"], {
            encoding: "utf8",
            stdio: "pipe",
            timeout: 120000
          })
        );
      } catch {
        return false;
      }
    },
    kill: () => child?.kill("SIGTERM")
  };
  return ctx;
}

/** Why `ready` won't start: a tree with changes of its own, or main not merged in. */
function refusal(root, { fetch = true } = {}) {
  if (fetch) {
    try {
      git(root, "fetch", "--quiet", "origin", "main");
    } catch {
      return "could not fetch origin/main, so it can't be told whether main is merged in";
    }
  }
  if (git(root, "status", "--porcelain") !== "") {
    return "the tree isn't clean: commit (or remove) every change first, so what is tested is what is pushed";
  }
  try {
    git(root, "merge-base", "--is-ancestor", "origin/main", "HEAD");
  } catch {
    return "main isn't merged in: git merge origin/main, then run this again";
  }
  return "";
}

async function main(argv, root, make = context, work = pieces) {
  const planOnly = argv.includes("--plan");
  const value = (flag) => {
    const at = argv.indexOf(flag);
    return at >= 0 ? argv[at + 1] || "" : "";
  };
  const only = value("--only");
  const bodyAt = argv.indexOf("--pr-body");
  const prBody = bodyAt >= 0 ? fs.readFileSync(argv[bodyAt + 1], "utf8") : "";
  const why = refusal(root);
  if (why) {
    console.log(`Not run: ${why}.`);
    return 2;
  }
  const tree = git(root, "rev-parse", "HEAD^{tree}");
  const commit = git(root, "rev-parse", "HEAD");
  const mainSha = git(root, "rev-parse", "origin/main");
  const base = stackBase(root, value("--base"), mainSha);
  if (base.why) {
    console.log(`Not run: ${base.why}.`);
    return 2;
  }
  if (base.name !== "main") {
    console.log(`Stacked on ${base.name}: checking what is new since it.`);
  }
  const changed = diffNames(root, base.commit, "HEAD");
  const ctx = make(root, mainSha, prBody);
  ctx.changed = changed;
  const dir = recordDir(root);
  const passesFile = path.join(dir, "units.json");
  const unchanged = () =>
    git(root, "status", "--porcelain") === "" &&
    git(root, "rev-parse", "HEAD^{tree}") === tree;
  const lock = path.join(root, "skills/helper-brief/heavy-lock.sh");
  const name = `ready-${path.basename(root).replace(/[^A-Za-z0-9._-]/g, "-")}-${process.pid}`;
  let holding = false;
  const release = () => {
    if (holding) execFileSync("bash", [lock, "release", name]);
    holding = false;
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => {
      ctx.kill();
      release();
      process.exit(130);
    });
  }
  const passed = [];
  const already = [];
  const failed = [];
  const notHere = [];
  try {
    const all = work(ctx);
    const chosen = only ? all.filter((p) => p.kind === only) : all;
    if (only && !chosen.length) {
      console.log(`Not run: there is no check called "${only}".`);
      return 2;
    }
    for (const piece of chosen) {
      const wanted = [...piece.select(changed)];
      if (!wanted.length) continue;
      const covered = piece.skip ? piece.skip() : new Set();
      const passes = readJson(passesFile);
      const todo = unproved(
        wanted.filter((u) => !covered.has(u)),
        {
          kind: piece.kind,
          tree,
          passes,
          select: piece.select,
          diff: (a, b) => diffNames(root, a, b)
        }
      );
      const label =
        wanted.length === 1 && wanted[0] === piece.kind
          ? piece.kind
          : `${piece.kind} (${todo.length || wanted.length} files)`;
      if (!todo.length) {
        already.push(label);
        continue;
      }
      // A tool this computer lacks is listed; a part that only needs installing blocks the record.
      const cannot = piece.cannot?.();
      if (cannot) {
        notHere.push({ label, why: cannot, blocks: false });
        continue;
      }
      const missing = piece.here();
      if (missing) {
        notHere.push({ label, why: missing, blocks: true });
        continue;
      }
      if (planOnly) {
        console.log(`would run ${label}${piece.heavy ? " (heavy)" : ""}`);
        if (todo[0] !== piece.kind)
          for (const u of todo) console.log(`    ${u}`);
        continue;
      }
      console.log(`\n=== ${label}`);
      if (piece.heavy) {
        execFileSync("bash", [lock, "wait", name, `ready: ${piece.kind}`], {
          stdio: "inherit"
        });
        holding = true;
      }
      const result = await piece.run(todo);
      release();
      const ok = typeof result === "object" ? result.ok : result;
      const good = typeof result === "object" ? result.passed : ok ? todo : [];
      if (!unchanged()) {
        failed.push(`${label}: the tree changed while it ran`);
        break;
      }
      const now = readJson(passesFile);
      for (const unit of good) now[`${piece.kind}:${unit}`] = tree;
      writeJson(passesFile, now);
      if (ok) passed.push(label);
      else failed.push(`${label}: npm run ready -- --only "${piece.kind}"`);
    }
  } finally {
    release();
    fs.rmSync(ctx.tmp, { recursive: true, force: true });
  }

  const walks = walksFor(changed, root).filter(
    (w) => !changed.includes(`cloudflare/${w}`)
  );
  const list = (title, items) => {
    if (items.length)
      console.log(`\n${title}:\n${items.map((i) => `  - ${i}`).join("\n")}`);
  };
  list("Passed now", passed);
  list("Passed before, and nothing since can affect it", already);
  list(
    "FAILED (fix all of them, then rerun; each line's command reruns one)",
    failed
  );
  list(
    "Not checked here",
    notHere.map((n) => `${n.label}: ${n.why}`)
  );
  list(
    "Only GitHub can check (not passed until it does)",
    onlyGitHub(changed, ctx.filters)
  );
  list(
    "Walks that name a screen you changed. Run one by itself (cd cloudflare && node app/build.ts && node --test --import ./test/limit.ts <file>), or walk the pushed wip/ branch on GitHub",
    walks
  );
  if (planOnly) return 0;
  if (only && !failed.length && !notHere.some((n) => n.blocks)) {
    console.log(
      "\nThat one passed. Now npm run ready, which records the commit."
    );
    return 0;
  }
  if (failed.length || notHere.some((n) => n.blocks) || !unchanged()) {
    console.log("\nNot ready: no record written, so a push is refused.");
    return 1;
  }
  writeJson(path.join(dir, "pass", `${tree}.json`), {
    tree,
    commit,
    main: mainSha,
    base: base.name,
    finished: new Date().toISOString(),
    passed: [...passed, ...already],
    notChecked: notHere.map((n) => n.label)
  });
  console.log(`\nReady: ${commit} is recorded as passed.`);
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2), process.cwd()).then(
    (code) => process.exit(code),
    (e) => {
      console.log(`Not ready: ${e.message}`);
      process.exit(1);
    }
  );
}

module.exports = {
  jestUnits,
  workerUnits,
  walksFor,
  closure,
  unproved,
  onlyGitHub,
  jestPassed,
  stackBase,
  reaching,
  onlyScripts,
  refusal,
  main,
  seconds,
  workflowFilter,
  context,
  pieces
};
