#!/usr/bin/env node
/**
 * `npm run ready`: runs here what this change can affect and this computer can run. A batch runs its
 * quick part (--quick) before its push, and GitHub the whole (docs/ci-setup.md, "Run once").
 *
 * The change is what differs between origin/main and this commit; main must be merged in and the
 * tree clean. Each piece of work (a "unit": a test file, or a check) that passes is remembered
 * with the tree it passed on, so it runs again only when something that can affect it has changed
 * since. When a change can't be placed, a whole suite runs.
 *
 * Only a run where everything passed leaves the record the pre-push hook asks for
 * (scripts/pre-push-ready.js). Exit 0: recorded; 1: something failed or could not be run here;
 * 2: refused before running.
 *
 *   npm run ready                      run what is not yet proved
 *   npm run ready -- --piece           a piece's quick run on this Mac: no weekly cost, only the
 *                                      Worker tests that name what changed, then machine-made
 *                                      mistakes (scripts/mistakes-here.mjs); records no pass
 *   npm run ready -- --plan            only list it
 *   npm run ready -- --keep-going      runs the long groups after a failure too (without it, a
 *                                      failed group is finished and no long one starts after it)
 *   npm run ready -- --pr-body <file>  the pull request's text, for the checks that read it
 *   npm run ready -- --push            pushes this branch with its record, so GitHub runs only what
 *                                      this computer didn't (--publish: the record alone)
 *   npm run ready -- --quick           a batch's run before its push: types, lints, the checks of
 *                                      seconds and a changed page file's own walk; GitHub then runs everything
 */
const { execFileSync, spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { FOUND, PARTS, checksFor } = require("./ready-record");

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
  /^(package(-lock)?\.json|jest\.[\w.]*config\.js|jest\/(?!__tests__\/|fixtures\/)[^/]+|docs\/.*(?<!\.md))$/;
/** Only words and records: no program is built from them. */
const WORDS_ONLY = /^(docs\/|(\.claude|skills)\/.*\.md$|[^/]+\.md$)/;

/** The quoted path filter of a workflow step's `grep -qE '...'`, as a RegExp; null if not found. */
function workflowFilter(root, job) {
  const yaml = require("js-yaml");
  const ci = yaml.load(read(path.join(root, ".github/workflows/ci.yml")));
  const script = (ci.jobs[job]?.steps || []).map((s) => s.run || "").join("\n");
  const found = /grep -qE '([^']+)'/.exec(script);
  return found ? new RegExp(found[1]) : null;
}

/** Matches what either matches; null (so everything runs) if one of them wasn't found. */
const eitherFilter = (a, b) =>
  a && b ? { test: (file) => a.test(file) || b.test(file) } : null;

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
 * `tests` every test file Jest finds. All of them for a change that reaches everything.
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
  const readers = [/^(scripts|jest|connect)\/__tests__\//];
  if (
    changed.some(
      (f) =>
        /^(core|rulebook|screens)\//.test(f) ||
        /lwc\/(engine|importEngine|electiveEngine)\//.test(f)
    )
  ) {
    readers.push(/^rulebook\/__tests__\//);
  }
  for (const t of tests) if (readers.some((r) => r.test(t))) picked.add(t);
  return picked;
}

/** An edited test file: never what tests share (data, fixtures, helpers, anything in jest/). */
const TEST_FILE =
  /^(?!jest\/)(?!(.*\/)?(data|fixtures|helpers)\/)(.*\/)?__tests__\/.*\.test\.js$/;
/** These read other tests as text without naming them, so an edit to any test reaches them. */
const READS_TESTS = /^(scripts|jest)\/__tests__\//;

/** The files changed from one tree to another when all that did was edit test files, else null. */
function editedTests(root, from, to) {
  // Added, deleted or renamed is not an edit: its line doesn't start with M.
  const files = git(root, "diff", "--name-status", "--no-renames", from, to)
    .split("\n")
    .filter(Boolean)
    .map((line) => (line.startsWith("M\t") ? line.slice(2) : ""));
  return files.length && files.every((f) => TEST_FILE.test(f)) ? files : null;
}

/** Whether a test is one of the edited files, or names one. */
function naming(edited, root) {
  const names = edited.map((f) => path.basename(f, ".js"));
  return (test) => {
    if (edited.includes(test)) return true;
    const text = read(path.join(root, test));
    return names.some((n) => text.includes(n));
  };
}

/**
 * The Worker's tests a change needs: all of them or none. Choosing files by what they import saved
 * little and missed moved files and files read as text. `filter` is CI's own: what the Worker's jobs
 * run for.
 */
function workerUnits(changed, { tests, filter }) {
  return new Set(changed.some((f) => !filter || filter.test(f)) ? tests : []);
}

/**
 * A piece's quick pick (`--piece`): the changed Worker tests and those that name a changed file
 * the Worker reads; all of them when core/ or a lockfile changed. Never proof for a push.
 */
function pieceWorkerUnits(changed, { root, tests, filter }) {
  const read_ = changed.filter((f) => !filter || filter.test(f));
  if (read_.some((f) => /^core\/|(^|\/)package-lock\.json$/.test(f)))
    return new Set(tests);
  const names = read_.map((f) => {
    const name = path.basename(f);
    return /\.[cm]?[jt]sx?$/.test(name) ? name.split(".")[0] : name;
  });
  return new Set(
    tests.filter((t) => {
      if (changed.includes(t)) return true;
      const text = read(path.join(root, t));
      return names.some((n) => text.includes(n));
    })
  );
}

/**
 * Why the installed packages in `dir` aren't the lockfile's, or "": a pass on old packages
 * proves nothing. An optional package may be left out (another system's build of one).
 */
function staleInstall(root, dir = "") {
  const lockfile = path.join(root, dir, "package-lock.json");
  if (!fs.existsSync(lockfile)) return "";
  const want = readJson(lockfile).packages || {};
  const have = readJson(
    path.join(root, dir, "node_modules/.package-lock.json")
  ).packages;
  const same = (a, b) => a.version === b.version && a.integrity === b.integrity;
  const wrong =
    !have ||
    Object.entries(want).some(([name, entry]) =>
      !name.startsWith("node_modules/")
        ? false
        : have[name]
          ? !same(entry, have[name])
          : !(entry.optional || entry.devOptional || entry.peer || entry.link)
    ) ||
    Object.keys(have).some((name) => !want[name]);
  return wrong
    ? `the installed packages aren't package-lock.json's: ${dir ? `cd ${dir} && ` : ""}npm ci`
    : "";
}

/** Holds every screen, so a part's change isn't one to it (its own is). */
const FRAME = "campSetup";

/** The changed components and every one built from them, by a tag or an import, up to the frame. */
function builtFrom(changed, root) {
  const reached = new Set(changed);
  const dir = path.join(root, LWC);
  if (!reached.size || !fs.existsSync(dir)) return reached;
  const uses = new Map();
  for (const name of fs.readdirSync(dir)) {
    const folder = path.join(dir, name);
    if (!fs.statSync(folder).isDirectory()) continue;
    const text = fs
      .readdirSync(folder)
      .filter((f) => /\.(html|js|css)$/.test(f))
      .map((f) => read(path.join(folder, f)))
      .join("\n");
    const parts = [
      ...[...text.matchAll(/<c-([a-z0-9-]+)/g)].map((m) =>
        m[1].replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())
      ),
      ...[...text.matchAll(/["']c\/(\w+)["']/g)].map((m) => m[1])
    ];
    uses.set(name, new Set(parts));
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const [name, parts] of uses) {
      if (
        name === FRAME ||
        reached.has(name) ||
        ![...parts].some((p) => reached.has(p))
      )
        continue;
      reached.add(name);
      grew = true;
    }
  }
  return reached;
}

/**
 * Walk test files that name a changed screen, or one built from a changed part, themselves or in a
 * helper they import: run by hand, or all of them on GitHub.
 */
function walksFor(changed, root) {
  const dir = "cloudflare/app/test";
  if (!fs.existsSync(path.join(root, dir))) return [];
  const names = new Set();
  const parts = new Set();
  for (const file of changed) {
    if (file.includes("__tests__") || file.startsWith(dir)) continue;
    const lwc = file.startsWith(LWC) && file.slice(LWC.length).split("/")[0];
    if (lwc) parts.add(lwc);
    else if (/^(cloudflare\/app|screens)\//.test(file)) {
      names.add(path.basename(file).split(".")[0]);
    }
  }
  for (const lwc of builtFrom(parts, root)) {
    // As written in a tag or a path, and as a heading says it ("Camp Setup").
    names.add(lwc);
    names.add(lwc.replace(/[A-Z]/g, (c) => `[ -]?${c}`));
  }
  const whole = (f) => {
    const text = read(path.join(root, dir, f));
    const helpers = [...text.matchAll(/from "\.\/([\w-]+\.ts)"/g)];
    return [text, ...helpers.map((m) => read(path.join(root, dir, m[1])))].join(
      "\n"
    );
  };
  return fs
    .readdirSync(path.join(root, dir))
    .filter((f) => f.endsWith(".test.ts"))
    .filter((f) => {
      const text = whole(f);
      return [...names].some((n) => new RegExp(`\\b${n}\\b`, "i").test(text));
    })
    .map((f) => `app/test/${f}`);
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

const WALKS = "cloudflare/app/test/";

/** Whether GitHub walks the real screens for these files, by its own filters. */
const walksScreens = (files, { core, screens }) =>
  files.some((f) => [core, screens].some((r) => !r || r.test(f)));

/** The heading over the walks to run: each here, in a turn of one's own. */
function walkAdvice(root) {
  const lock = path.join(root, "skills/helper-brief/heavy-lock.sh");
  return `Walks that name a screen you changed. Run each here: ${lock} run ${path.basename(root)} "walk" -- sh -c 'cd cloudflare && node app/build.ts && node --test --import ./test/limit.ts <file>'`;
}

// ---------------------------------------------------------------------------- the record

/** Which `ready` made a pass: one made by another copy of it, of what it runs by, or of Node, is dropped. */
const versionOf = ({ node, platform, arch }) =>
  crypto
    .createHash("sha256")
    .update(
      [
        __filename,
        path.join(__dirname, "ci-split.js"),
        path.join(__dirname, "ready-record.js"),
        path.join(__dirname, "../skills/helper-brief/heavy-lock.sh")
      ]
        .map(read)
        .concat(node, platform, arch)
        .join("\0")
    )
    .digest("hex")
    .slice(0, 16);
const SYSTEM = {
  node: process.version,
  platform: process.platform,
  arch: process.arch
};
const VERSION = versionOf(SYSTEM);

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
 * `kind` is the piece's `proof`: for one that compares with main, main's commit is in it.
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

/** The files of `units` a Jest JSON report says passed, with a test that ran: none when it can't be read. */
function jestPassed(report, units, root) {
  const results = readJson(report).testResults || [];
  const real = fs.realpathSync(root);
  const good = new Set(
    results
      .filter(
        (r) =>
          // "focused": some of its tests were skipped (on this system, say), and none failed.
          ["passed", "focused"].includes(r.status) &&
          r.assertionResults.some((a) => a.status === "passed")
      )
      .map((r) => posix(path.relative(real, r.name)))
  );
  return units.filter((u) => good.has(u));
}

/** Whether cargo's own output shows every test it lists passed (or marked to be left out). */
function cargoPassed(list, ran) {
  const listed = (list.match(/^.+: (test|benchmark)$/gm) || []).length;
  const results = ran.matchAll(
    /^test result: ok\. (\d+) passed; 0 failed; (\d+) ignored; (\d+) measured;/gm
  );
  let ended = 0;
  for (const [, ...counts] of results)
    ended += counts.reduce((sum, n) => sum + Number(n), 0);
  return listed > 0 && ended === listed;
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
  if (
    record.tree !== tree ||
    !record.finished ||
    record.version !== VERSION ||
    record.quick
  ) {
    return {
      why: `the piece below, ${name}, has no full passing run on its tip: run npm run ready there first`
    };
  }
  if (flag) git(root, "config", key, name);
  return { commit: tip, name };
}

// ---------------------------------------------------------------------------- the pieces of work

/**
 * Runs one piece's commands, one at a time, stopping at the first that fails. Pieces only list
 * commands (`[cmd, args, options]`) and never start one, so none can be left un-awaited.
 * `steps(units)` must all pass; `each(unit)` then runs per file, keeping the ones that passed;
 * `passed(units, ended)` says which units the runner's own report shows passed; `ended` is whether
 * the run ended well, which alone proves no test: something loaded round them can end it early.
 */
async function runPiece(piece, units, sh) {
  for (const step of piece.steps?.(units) || []) {
    if ((await sh(...step)) !== true) {
      return { ok: false, passed: piece.passed?.(units, false) || [] };
    }
  }
  let passed = [];
  if (piece.each) {
    for (const unit of units) {
      if ((await sh(...piece.each(unit))) === true) passed.push(unit);
    }
  } else passed = units;
  const ended = passed.length === units.length;
  if (piece.passed) passed = piece.passed(passed, true);
  const ok = passed.length === units.length;
  if (ended && !ok)
    console.log(
      "It ended well, but its own report doesn't show every test passed."
    );
  return { ok, passed };
}

/**
 * Every piece of work: what `runPiece` reads, and `{ kind, heavy, select, here, cannot, unable }`.
 * `select(files)` is the set of units those files reach; `here` says why this computer can't run
 * it yet (no record until it can), `cannot` why it never will (listed, and recorded past), `unable(unit)` the same of one unit; `all()`
 * is every unit there is, all of which must stand for the piece to have passed whole.
 * `quick` marks a heavy one that `--quick` keeps: types and lints, which would stop a whole GitHub run.
 * A piece reaches main's files and commit only through `against`, so its proof holds that commit.
 */
function pieces(ctx) {
  const { root } = ctx;
  const list = [];
  const add = ({ against, ...piece }) =>
    list.push({
      here: () => "",
      proof: against ? `${piece.kind}@${ctx.main}` : piece.kind,
      ...(against && { steps: () => against(mains()) }),
      ...piece
    });
  const check = (kind, when, more) =>
    add({
      kind,
      select: (files) => new Set(files.some(when) ? [kind] : []),
      all: () => new Set([kind]),
      ...more
    });
  // `since(edited)`: what an edit to test files alone can change, of what has already passed.
  const reached = (all) => (edited) => {
    const named = naming(edited, root);
    return new Set([...all()].filter((t) => READS_TESTS.test(t) || named(t)));
  };
  const any = () => true;
  const npm = (name, more = []) => ["npm", ["run", "--silent", name, ...more]];

  for (const name of ctx.seconds)
    check(name, any, { steps: () => [npm(name)] });
  /** What a check against main reads: its commit, a file of its own, a guard by its own copy (ci.yml). */
  function mains() {
    const { main } = ctx;
    const show = (file, to) => {
      try {
        fs.writeFileSync(to, git(root, "show", `${main}:${file}`) + "\n");
      } catch {
        fs.rmSync(to, { force: true });
      }
      return to;
    };
    const theirs = (file) =>
      show(file, path.join(ctx.tmp, path.basename(file)));
    const guard = (script, args, env) => {
      const copy = theirs(script);
      return ["node", [fs.existsSync(copy) ? copy : script, ...args], { env }];
    };
    return { main, show, theirs, guard };
  }
  // Passed on the pull request's text, it is another check: GitHub must read the real text itself.
  const onText = (kind) => (ctx.prBody ? `${kind}, but for its text` : kind);
  check(onText("no limit loosened unsaid"), any, {
    against: ({ show, guard }) => {
      const base = path.join(ctx.tmp, "base-limits");
      for (const file of Object.keys(require("./limits-guard").LIMITS)) {
        fs.mkdirSync(path.join(base, path.dirname(file)), { recursive: true });
        show(file, path.join(base, file));
      }
      return [
        guard("scripts/limits-guard.js", [base], { PR_BODY: ctx.prBody })
      ];
    }
  });
  check("coverage floors only go up", any, {
    against: ({ main, theirs, guard }) => [
      guard(
        "scripts/apex-coverage-floors-guard.js",
        [
          theirs("scripts/apex-coverage-floors.json"),
          "scripts/apex-coverage-floors.json",
          theirs("scripts/run-apex-tests.mjs"),
          "scripts/run-apex-tests.mjs"
        ],
        { FLOORS_BASE_COMMIT: main }
      )
    ]
  });
  check(onText("old-name allowlist only shrinks"), any, {
    against: ({ theirs, guard }) => [
      guard(
        "scripts/old-name-allowlist-guard.js",
        [
          theirs("scripts/old-name-allowlist.json"),
          "scripts/old-name-allowlist.json"
        ],
        { PR_BODY: ctx.prBody }
      )
    ]
  });
  // The batch's run, not a piece's: only the batch has a description to say it in.
  if (!ctx.piece)
    check(onText("stops recurrence said"), any, {
      against: ({ main }) => [
        [
          "node",
          ["scripts/stops-recurrence.js", main],
          { env: { PR_BODY: ctx.prBody } }
        ]
      ]
    });
  check("connector version", any, {
    against: ({ theirs, guard }) => [
      guard("scripts/connector-version-guard.js", [
        theirs("connect/extension/version.json"),
        "connect/extension/version.json"
      ]),
      ["node", ["scripts/build-connect.js"]]
    ]
  });
  check("check:old-words", any, {
    against: ({ main }) => [npm("check:old-words", ["--", main])]
  });
  // Each suite's own list against git's, which shares no code with it, as GitHub's gathering jobs do.
  check(FOUND, any, {
    steps: () =>
      ["jest", "cloudflare", "walk"].map((suite) => [
        "bash",
        [
          "-c",
          `bash scripts/ci-test-files.sh ${suite} > "$LIST" && node scripts/ci-split.js agree ${suite} "$LIST"`
        ],
        { env: { LIST: path.join(ctx.tmp, `${suite}.txt`) } }
      ])
  });
  // As helpers are asked: the files you changed.
  add({
    kind: "prettier",
    select: (files) =>
      new Set(files.filter((f) => fs.existsSync(path.join(root, f)))),
    steps: (units) => [
      ["npx", ["prettier", "--check", "--ignore-unknown", ...units]]
    ]
  });
  for (const [name, dir] of [
    ["", ""],
    [" (cloudflare)", "cloudflare/"]
  ]) {
    check(
      `npm ci would install${name}`,
      (f) => new RegExp(`^${dir}package(-lock)?\\.json$`).test(f),
      {
        steps: () => [
          ["npm", ["ci", "--dry-run", "--ignore-scripts"], { cwd: dir || "." }]
        ]
      }
    );
  }

  // Jest. An engine that changed runs its tests with coverage, held to jest.config.js's line.
  const report = path.join(ctx.tmp, "jest.json");
  const jest = (args) => {
    fs.rmSync(report, { force: true });
    return [
      "npx",
      [
        "sfdx-lwc-jest",
        "--",
        "--maxWorkers=2",
        "--json",
        `--outputFile=${report}`,
        ...args
      ]
    ];
  };
  // Before a push nothing is picked: whole suites run, as on GitHub, unless only words changed. A
  // pick can miss a test, and GitHub then finds it first (2026-12-31). A piece picks.
  const whole = (files) =>
    !ctx.piece &&
    !files.every((f) => WORDS_ONLY.test(f) && !EVERY_JEST_TEST.test(f));
  for (const engine of ["engine", "electiveEngine", "importEngine"]) {
    const folder = `${LWC}${engine}/`;
    const tests = () =>
      ctx.related(
        fs
          .readdirSync(path.join(root, folder))
          .filter((f) => f.endsWith(".js"))
          .map((f) => folder + f)
      );
    check(`coverage:${engine}`, (f) => whole([f]) || f.startsWith(folder), {
      heavy: true,
      // What it runs is proved for "jest" too, once it has passed.
      covers: tests,
      passed: (units, ended) =>
        ended && jestPassed(report, tests(), root).length === tests().length
          ? units
          : [],
      steps: () => {
        const limit = require(path.join(root, "jest.config.js"))
          .coverageThreshold[`./${folder}`];
        return [
          jest([
            "--coverage",
            `--collectCoverageFrom=${folder}*.js`,
            `--coverageThreshold=${JSON.stringify({ [`./${folder}`]: limit })}`,
            "--runTestsByPath",
            ...tests()
          ])
        ];
      }
    });
  }
  // A run that failed still keeps the files that passed, so a fix doesn't run them again.
  const jestFiles = (kind, all, select, more = []) =>
    add({
      kind,
      heavy: true,
      all,
      select,
      since: reached(all),
      steps: (units) => [jest([...more, "--runTestsByPath", ...units])],
      passed: (units) => jestPassed(report, units, root)
    });
  jestFiles(
    "jest",
    () => ctx.allJest(),
    (files) => (whole(files) ? ctx.allJest() : ctx.jestUnits(files))
  );
  jestFiles(
    "jest as if namespaced",
    () => ctx.allNamespaced(),
    (files) =>
      whole(files)
        ? ctx.allNamespaced()
        : ctx
              .relevant(files)
              .some((f) =>
                /^(force-app\/main\/default\/lwc\/|jest\/|jest\.namespaced|package)/.test(
                  f
                )
              )
          ? ctx.namespacedUnits(files)
          : new Set(),
    ["--config", "jest.namespaced.config.js", "--passWithNoTests"]
  );

  // The Rust core.
  const core = (f) => /^(core|rulebook|\.cargo)\//.test(f);
  const inCore = (f) => f.startsWith("core/");
  const cargo = (...args) => ["cargo", args, { cwd: "core" }];
  const clippy = (...more) =>
    cargo("clippy", "-j", "2", "--locked", ...more, "--", "-D", "warnings");
  check("cargo fmt", inCore, {
    steps: () => [cargo("fmt", "--all", "--check")]
  });
  check("cargo clippy", inCore, {
    heavy: true,
    quick: true,
    steps: () => [clippy("--all-targets")]
  });
  const said = (name) => path.join(ctx.tmp, `cargo-${name}.txt`);
  const cargoTest = (name, ...args) => [
    "bash",
    [
      ...["-c", 'set -o pipefail; "$@" | tee "$OUT"', "cargo test"],
      ...["cargo", "test", "-j", "2", "--locked", "--", ...args]
    ],
    { cwd: "core", env: { OUT: said(name) } }
  ];
  check("cargo test", core, {
    heavy: true,
    steps: () => [
      cargoTest("list", "--list"),
      cargoTest("ran", "--test-threads=2")
    ],
    passed: (units, ended) =>
      ended && cargoPassed(read(said("list")), read(said("ran"))) ? units : []
  });
  check("WebAssembly clippy", inCore, {
    heavy: true,
    steps: () =>
      [[], ["--features", "live"]].map((more) =>
        clippy(
          "--lib",
          "-p",
          "engine",
          "--target",
          "wasm32-unknown-unknown",
          ...more
        )
      )
  });

  // The online app (cloudflare/).
  const cloud = (f) =>
    ctx.relevant([f]).length > 0 &&
    (!ctx.filters.worker || ctx.filters.worker.test(f));
  const installed = () =>
    fs.existsSync(path.join(root, "cloudflare/node_modules"))
      ? staleInstall(root, "cloudflare")
      : "install it first: cd cloudflare && npm ci";
  const wasm = [
    ["./build-wasm.sh", [], { cwd: "core" }],
    [
      "./build-wasm.sh",
      ["--features", "live", "--target-dir", "target/live"],
      { cwd: "core" }
    ]
  ];
  // As on GitHub, nothing built before is there: a test that only passes on what another run left
  // fails here too. (trial/built-app, which an online update is made from, stays.)
  const fresh = [
    [
      "git",
      [
        "clean",
        "-fdXq",
        "--",
        ...[
          "app/built",
          "app/built-for-walks",
          "page/built",
          "trial/built"
        ].map((dir) => `cloudflare/${dir}`)
      ]
    ],
    ...wasm
  ];
  const inApp = (cmd, args) => [cmd, args, { cwd: "cloudflare" }];
  // Each file with the report GitHub's parts write, which counts the tests that ran in it.
  const nodeReport = (unit) =>
    path.join(ctx.tmp, `${path.basename(unit)}.json`);
  const testFile = (unit) =>
    inApp("node", [
      "--test",
      "--import",
      "./test/limit.ts",
      "--test-concurrency=1",
      "--test-reporter=spec",
      "--test-reporter-destination=stdout",
      "--test-reporter=../scripts/ci-node-test-reporter.mjs",
      `--test-reporter-destination=${nodeReport(unit)}`,
      path.relative("cloudflare", unit)
    ]);
  // Node files a group under the file that wrote it, so a shared helper may be named there too.
  const nodePassed = (units) =>
    units.filter((unit) => {
      const files = readJson(nodeReport(unit)).files || {};
      const own = files[path.join(fs.realpathSync(root), unit)];
      return own?.tests > 0 && Object.values(files).every((f) => !f.failed);
    });
  // The Worker's own are held to GitHub's proof of its parts, by the same code: there, tests filed under
  // a helper fail the run (2027-01-01: a failure only GitHub had seen).
  const workerPassed = (units) => {
    const split = require("./ci-split");
    const real = fs.realpathSync(root);
    return nodePassed(units).filter((unit) => {
      const report = readJson(nodeReport(unit));
      const part = split.makeProof("cloudflare", 1, 1, [unit], report, real);
      const found = split.problems("cloudflare", [unit], [part]);
      for (const line of found) console.log(`GitHub would refuse it: ${line}`);
      return found.length === 0;
    });
  };
  check("WebAssembly loads and answers", core, {
    heavy: true,
    steps: () => [
      ...wasm,
      [
        "node",
        [
          "scripts/engine-wasm-check.mjs",
          "core/target/wasm32-unknown-unknown/release/engine.wasm"
        ]
      ]
    ]
  });
  for (const [kind, script] of [
    ["cloudflare types", "types"],
    ["cloudflare lint", "lint"]
  ]) {
    check(kind, cloud, {
      heavy: true,
      quick: true,
      here: installed,
      steps: () => [...fresh, inApp("npm", ["run", script])]
    });
  }
  add({
    kind: "worker",
    heavy: true,
    here: installed,
    all: () => ctx.allWorker(),
    since: reached(() => ctx.allWorker()),
    select: (files) =>
      ctx.piece ? ctx.pieceWorkerUnits(files) : ctx.workerUnits(files),
    steps: () => fresh,
    each: testFile,
    passed: workerPassed
  });
  // --quick walks the walk named after a changed page or door file; the rest stay on GitHub.
  const namedWalks = (files) =>
    new Set(
      files
        .filter((f) => /^cloudflare\/app\/(page|door)\/.*\.ts$/.test(f))
        .map((f) => `${WALKS}${path.basename(f, ".ts")}-walk.test.ts`)
        .filter((walk) => fs.existsSync(path.join(root, walk)))
    );
  add({
    kind: "walk",
    heavy: true,
    quick: ctx.quick,
    here: installed,
    all: () => ctx.everyWalk(),
    since: reached(() => ctx.everyWalk()),
    // Picked by name for --quick, but an earlier pass is judged by all that reaches a walk: people.css
    // names none, and changes what people-walk sees.
    ...(ctx.quick && { judged: (files) => ctx.allWalks(files) }),
    // Before a push, all that GitHub would walk; for a piece, the walk tests it changed.
    select: (files) =>
      ctx.quick
        ? namedWalks(files)
        : ctx.piece
          ? new Set(
              files.filter(
                (f) =>
                  f.startsWith(WALKS) &&
                  f.endsWith(".test.ts") &&
                  fs.existsSync(path.join(root, f))
              )
            )
          : ctx.allWalks(files),
    // Chrome wakes no sleeping tab on a Linux machine run as root; it does on the Mac and on
    // GitHub's Linux, with the same Chrome (2027-01-01). Left out there, the walk runs whole on GitHub.
    unable: (unit) =>
      ctx.rootOnLinux && unit === `${WALKS}tab-walk.test.ts`
        ? "a sleeping tab never wakes on this machine"
        : "",
    steps: () => [...fresh, inApp("node", ["app/build.ts"])],
    // With pictures, as GitHub takes them: that is more code to fail.
    each: (unit) => {
      const [cmd, args, options] = testFile(unit);
      const env = { PICTURES: path.join(ctx.tmp, "pictures") };
      return [cmd, args, { ...options, env }];
    },
    passed: nodePassed
  });

  // Salesforce Code Analyzer. Without GitHub's own version it is listed and recorded past, and GitHub
  // runs it; "couldn't ask" is not.
  const analyzer = {
    heavy: true,
    cannot: () =>
      ctx.hasAnalyzer() === false
        ? `GitHub's version of Code Analyzer (${analyzerPin(root)}) is not installed here`
        : "",
    here: () =>
      ctx.hasAnalyzer() === null
        ? "`sf plugins` failed or timed out, so it isn't known whether Code Analyzer is here: run it again"
        : ""
  };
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
    ...analyzer,
    all: () => new Set(["force-app"]),
    // Before a push, or when its own settings change: all of force-app, as GitHub scans it.
    select: (files) => {
      if (!ctx.piece) return new Set(whole(files) ? ["force-app"] : []);
      const own = files.filter((f) =>
        /^(force-app\/|code-analyzer\.yml$)/.test(f)
      );
      if (ctx.changed?.includes("code-analyzer.yml")) {
        return new Set(own.length ? ["force-app"] : []);
      }
      return new Set(own.filter((f) => fs.existsSync(path.join(root, f))));
    },
    steps: (units) => [
      [
        "sf",
        [
          "code-analyzer",
          "run",
          "--workspace",
          "force-app",
          ...units.flatMap((u) => ["--target", u]),
          ...rules
        ]
      ]
    ]
  });
  const connector = (f) =>
    whole([f]) || f.startsWith("connect/") || f === "code-analyzer.yml";
  check("Code Analyzer on the connector", connector, {
    ...analyzer,
    steps: () => [npm("scan:connect")]
  });
  check("the connector starts sf", connector, {
    cannot: analyzer.cannot,
    here: analyzer.here,
    steps: () => [
      [
        "node",
        [
          "-e",
          "require('./connect/client').sfInstalled().then((ok) => { console.log(ok ? 'sf found and started' : 'sf not found'); process.exit(ok ? 0 : 1); })"
        ]
      ]
    ]
  });
  // Before a review: what the piece's own tests let through is named, not refused (some mistakes change
  // nothing). GitHub has its own run for the Worker and Rust (machine-mistakes.yml).
  if (ctx.piece)
    check("machine-made mistakes", (f) => /\.(ts|[cm]?js)$/.test(f), {
      heavy: true,
      cannot: () =>
        process.platform === "darwin" ? "" : "only a Mac seals them off",
      steps: () => [["node", ["scripts/mistakes-here.mjs", ctx.base]]]
    });
  // Quick ones first: a failure ends the long ones, and every quick slip is said before any wait.
  return list.sort((a, b) => Boolean(a.heavy) - Boolean(b.heavy));
}

/** What only GitHub (or the test org) can say about these files: never counted as passed. */
function onlyGitHub(changed, filters) {
  const walked = walksScreens(changed, filters);
  if (!walked && changed.every((f) => WORDS_ONLY.test(f))) {
    return ["Windows and Linux"];
  }
  const lines = [
    "Windows and Linux (the connector's tests, on other Node versions too, and the core there)",
    "a clean download: npm ci and each build from nothing, and GitHub's time limits on slower machines"
  ];
  if (changed.some((f) => f.startsWith("force-app/"))) {
    lines.push(
      "Apex: whether it compiles, and its tests (the test org, in the batch)"
    );
  }
  if (walked) {
    lines.push(
      "the real screens' walk in GitHub's own Linux Chrome (nightly, when a full run's record stands in for it)"
    );
  }
  if (!filters.core || changed.some((f) => filters.core.test(f))) {
    lines.push(
      "the long random-camp comparison and the speed guard of the core"
    );
  }
  return lines;
}

// ---------------------------------------------------------------------------- running it

/**
 * Starts one command at a time, each in a process group of its own, so `stop` ends everything it
 * started. After `stop`, no command starts and none is reported: the caller never goes on.
 */
function runner(root, env = process.env) {
  let child = null;
  let stopping = false;
  const sh = (cmd, args, options = {}) => {
    if (stopping) return new Promise(() => {});
    console.log(
      `\n$ ${cmd} ${args.slice(0, 12).join(" ")}${args.length > 12 ? ` ... (${args.length - 12} more)` : ""}`
    );
    return new Promise((done) => {
      child = spawn(cmd, args, {
        cwd: path.resolve(root, options.cwd || "."),
        env: { ...env, ...options.env },
        stdio: ["ignore", "inherit", "inherit"],
        detached: true
      });
      child.on("error", (e) => {
        console.log(e.message);
        done(false);
      });
      child.on("exit", (code) => {
        if (!stopping) done(code === 0);
      });
    });
  };
  const stop = async () => {
    stopping = true;
    const pid = child?.pid;
    if (!pid) return;
    const signal = (name) => {
      try {
        process.kill(-pid, name);
        return true;
      } catch {
        return false;
      }
    };
    signal("SIGTERM");
    for (let i = 0; i < 100 && signal(0); i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    signal("SIGKILL");
  };
  return { sh, stop };
}

/** The version of Code Analyzer GitHub scans with (ci.yml). */
const analyzerPin = (root) =>
  /code-analyzer@([\d.]+)/.exec(
    read(path.join(root, ".github/workflows/ci.yml"))
  )?.[1];

/** true or false: whether Code Analyzer (this version of it) is installed; null when `sf` couldn't say. */
function analyzerInstalled(run = execFileSync, version = "") {
  try {
    const plugins = run("sf", ["plugins"], {
      encoding: "utf8",
      stdio: "pipe",
      timeout: 120000
    });
    const has = /^code-analyzer (\S+)/m.exec(plugins)?.[1];
    return Boolean(has) && (!version || has === version);
  } catch (e) {
    return e.code === "ENOENT" ? false : null;
  }
}

function context(root, main, prBody) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ready-"));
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
    worker: eitherFilter(
      workflowFilter(root, "core-changes"),
      workflowFilter(root, "worker-changes")
    ),
    screens: workflowFilter(root, "screens-changes")
  };
  let onlyNewScripts;
  // A package.json whose "scripts" alone differ from main's changes no test's answer. Before a push
  // it counts all the same, as on GitHub.
  const relevant = (files) => {
    if (!ctx.piece || !files.includes("package.json")) return files;
    try {
      onlyNewScripts ??= onlyScripts(
        git(root, "show", `${main}:package.json`),
        read(path.join(root, "package.json"))
      );
    } catch {
      onlyNewScripts = false;
    }
    return files.filter((f) => !(onlyNewScripts && f === "package.json"));
  };
  let tests;
  let workerTests;
  const allWorker = () => (workerTests ??= split.universe("cloudflare", root));
  const walks = () =>
    fs
      .readdirSync(path.join(root, WALKS))
      .filter((f) => f.endsWith(".test.ts"))
      .map((f) => WALKS + f);
  let namespacedTests;
  let analyzer;
  const related = (files, config = []) =>
    files.length ? jestList([...config, "--findRelatedTests", ...files]) : [];
  const ctx = {
    root,
    main,
    tmp,
    prBody,
    filters,
    seconds: seconds(root),
    ...runner(root, {
      ...process.env,
      TZ: "UTC", // GitHub's clock
      CARGO_BUILD_JOBS: "2",
      RUSTFLAGS: "-D warnings",
      DENY_WARNINGS: "1"
    }),
    related: (files) => related(files),
    relevant,
    jestUnits: (files) =>
      jestUnits(relevant(files), {
        root,
        tests: (tests ??= split.universe("jest", root)),
        related
      }),
    namespacedUnits: (files) =>
      jestUnits(relevant(files), {
        root,
        tests: (namespacedTests ??= jestList([
          "--config",
          "jest.namespaced.config.js"
        ])),
        related: (sources) =>
          related(sources, ["--config", "jest.namespaced.config.js"])
      }),
    workerUnits: (files) =>
      workerUnits(relevant(files), {
        root,
        tests: allWorker(),
        filter: filters.worker
      }),
    pieceWorkerUnits: (files) =>
      pieceWorkerUnits(relevant(files), {
        root,
        tests: allWorker(),
        filter: filters.worker
      }),
    allJest: () => new Set((tests ??= split.universe("jest", root))),
    allNamespaced: () =>
      new Set(
        (namespacedTests ??= jestList([
          "--config",
          "jest.namespaced.config.js"
        ]))
      ),
    allWorker: () => new Set(allWorker()),
    everyWalk: () => new Set(walks()),
    rootOnLinux: process.platform === "linux" && process.getuid() === 0,
    allWalks: (files) => new Set(walksScreens(files, filters) ? walks() : []),
    hasAnalyzer: () => {
      if (analyzer === undefined)
        analyzer = analyzerInstalled(execFileSync, analyzerPin(root));
      return analyzer;
    }
  };
  return ctx;
}

/** Folders whose files a check could read, and what may lie there that git ignores. */
const SOURCES =
  "cloudflare connect core docs force-app jest rulebook screens scripts skills";
const BUILT =
  /(^|\/)(node_modules|\.DS_Store|\.wrangler)\/?$|^core\/target\/?$|^cloudflare\/(app\/built(-for-walks)?|page\/built|trial\/built(-app)?)\/$|^cloudflare\/trial\/built-app\.commit$|^force-app\/main\/default\/staticresources\/Connector/;

/** Files among the sources that git ignores and no build makes: GitHub wouldn't have them. */
const unseenByGit = (root) =>
  git(
    root,
    "ls-files",
    "--others",
    "--ignored",
    "--exclude-standard",
    "--directory",
    "--",
    ...SOURCES.split(" ")
  )
    .split("\n")
    .filter((file) => file && !BUILT.test(file));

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
  const unseen = unseenByGit(root);
  if (unseen.length) {
    return `git ignores files a check here could read and GitHub wouldn't have; move them away or commit them: ${unseen.join(", ")}`;
  }
  return staleInstall(root);
}

const NO_LOCK = "the heavy lock wasn't got";
const NOT_PROOF =
  "NOT a proof for pushing (--piece): nothing is recorded; run npm run ready -- --quick on the batch.";

/** What a piece took the last time it passed here. */
function lastTime(last) {
  if (!last) return "not timed yet";
  const { seconds: all, files } = last;
  const spent = all < 60 ? `${all} s` : `${Math.round(all / 60)} min`;
  return `last time ${spent}${files > 1 ? ` for ${files} files` : ""}`;
}

const PUBLISHING = ["--push", "--publish"];
const FLAGS = ["--plan", "--piece", "--quick", "--keep-going", ...PUBLISHING];
const WITH_VALUE = ["--only", "--base", "--pr-body"];

/** The first option it doesn't know, or null: a slip must not start the whole run. */
function unknownOption(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (WITH_VALUE.includes(argv[i])) i++;
    else if (!FLAGS.includes(argv[i])) return argv[i];
  }
  return null;
}

async function main(argv, root, make = context, work = pieces) {
  const unknown = unknownOption(argv);
  if (unknown !== null) {
    console.log(
      `Not run: it doesn't know "${unknown}". It takes ${[...FLAGS, ...WITH_VALUE].join(", ")}.`
    );
    return 2;
  }
  if (argv.some((arg) => PUBLISHING.includes(arg))) {
    const at = argv.indexOf("--pr-body");
    const bodyFile = at >= 0 ? argv[at + 1] : "";
    const rest = at >= 0 ? argv.toSpliced(at, 2) : argv;
    if (rest.length > 1 || bodyFile === undefined) {
      console.log(
        `Not done: ${PUBLISHING.join(", ")} each go alone, but for --pr-body <file>.`
      );
      return 2;
    }
    return require("./ready-publish").main(rest[0], root, {
      bodyFile,
      pieces,
      version: VERSION,
      recordDir: recordDir(root)
    });
  }
  const quick = argv.includes("--quick");
  if (quick && argv.includes("--piece")) {
    console.log("Not run: --piece is for a piece, --quick for a batch.");
    return 2;
  }
  const planOnly = argv.includes("--plan");
  const keepGoing = argv.includes("--keep-going");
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
  ctx.base = base.commit;
  ctx.piece = argv.includes("--piece");
  ctx.quick = quick;
  if (ctx.piece) console.log(NOT_PROOF);
  const dir = recordDir(root);
  const passesFile = path.join(dir, "units.json");
  const timesFile = path.join(dir, "times.json");
  const readPasses = () => {
    const saved = readJson(passesFile);
    return saved.version === VERSION ? saved.units : {};
  };
  const unchanged = () =>
    git(root, "status", "--porcelain") === "" &&
    git(root, "rev-parse", "HEAD^{tree}") === tree;
  const lock =
    ctx.lock || path.join(__dirname, "../skills/helper-brief/heavy-lock.sh");
  const name = `ready-${path.basename(root).replace(/[^A-Za-z0-9._-]/g, "-")}-${process.pid}`;
  // Taken with `wait`, the turn records this process, so the tests run under it are let through.
  let holding = false;
  let since = 0;
  // A piece's run lets others in sooner: two-minute walks waited 20 minutes behind one (2027-01-01).
  const turnMs = ctx.turnMs ?? (ctx.piece ? 3 : 15) * 60 * 1000;
  const othersWait = () => {
    try {
      execFileSync("bash", [lock, "waiting"], { stdio: "pipe" });
      return true;
    } catch {
      return false;
    }
  };
  const release = () => {
    if (!holding) return;
    holding = false;
    try {
      execFileSync("bash", [lock, "release", name], { stdio: "pipe" });
    } catch {
      // never got it: there is nothing of ours to let go
    }
  };
  // A reader that went away (`npm run ready | head`) must not end this with the lock held.
  for (const stream of [process.stdout, process.stderr]) {
    stream.on("error", () => {});
  }
  process.on("exit", release);
  let stopped = false;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, async () => {
      if (stopped) return;
      stopped = true;
      // The lock is let go only once everything started under it has ended.
      await ctx.stop();
      release();
      fs.rmSync(ctx.tmp, { recursive: true, force: true });
      process.exit(130);
    });
  }
  const passed = [];
  const already = [];
  const failed = [];
  const notHere = [];
  const skipped = [];
  const every = work(ctx);
  const all = every.filter((p) => !quick || !p.heavy || p.quick);
  for (const { kind } of every.filter((p) => !all.includes(p)))
    notHere.push({
      label: kind,
      why: "left to GitHub, if this change needs it",
      blocks: false
    });
  const proof = (piece) => piece.proof || piece.kind;
  const standing = (piece, units) =>
    unproved(units, {
      kind: proof(piece),
      tree,
      passes: readPasses(),
      // Since a pass only: what the change needs is worked out from main, above, in full.
      select: ({ files, tests }) =>
        tests && piece.since && !ctx.piece
          ? piece.since(tests)
          : (piece.judged || piece.select)(files),
      diff: (a, b) => ({
        files: diffNames(root, a, b),
        tests: editedTests(root, a, b)
      })
    });
  try {
    const chosen = only ? all.filter((p) => p.kind === only) : all;
    if (only && !chosen.length) {
      console.log(`Not run: there is no check called "${only}".`);
      return 2;
    }
    // What will run is worked out and said before anything does.
    const times = readJson(timesFile);
    const rows = [];
    for (const piece of chosen) {
      const picked = [...piece.select(changed)];
      const wanted = picked.filter((unit) => !piece.unable?.(unit));
      for (const unit of picked)
        if (!wanted.includes(unit))
          notHere.push({ label: unit, why: piece.unable(unit), blocks: false });
      if (!wanted.length) continue;
      const left = () => standing(piece, wanted);
      const name = (todo) =>
        wanted.length === 1 && wanted[0] === piece.kind
          ? piece.kind
          : `${piece.kind} (${todo.length || wanted.length} files)`;
      const todo = left();
      if (!todo.length) {
        already.push(name(todo));
        continue;
      }
      // A tool this computer lacks is listed; a part that only needs installing blocks the record.
      const cannot = piece.cannot?.();
      if (cannot) {
        notHere.push({ label: name(todo), why: cannot, blocks: false });
        continue;
      }
      const missing = piece.here();
      if (missing) {
        notHere.push({ label: name(todo), why: missing, blocks: true });
        continue;
      }
      rows.push({ piece, left, name, todo });
    }
    if (rows.length) console.log(planOnly ? "Would run:" : "Will run:");
    for (const { piece, name, todo } of rows) {
      const heavy = piece.heavy ? ", heavy" : "";
      console.log(`  - ${name(todo)}${heavy}: ${lastTime(times[piece.kind])}`);
      if (planOnly && todo[0] !== piece.kind) {
        for (const unit of todo) console.log(`      ${unit}`);
      }
    }
    // One turn on the Mac covers every heavy step, from the first to the last of them. Past its
    // time (turnMs) with others waiting, it is let go between two steps and asked for again.
    const lastHeavy = rows.findLastIndex((row) => row.piece.heavy);
    let refused = false;
    const turn = async () => {
      if (refused) return false;
      if (holding && Date.now() - since >= turnMs && othersWait()) {
        console.log(
          "\nOthers are waiting and this turn is long: joining again."
        );
        release();
      }
      if (holding) return true;
      // Waited for like any command, so a stop signal ends the wait too.
      holding = true;
      const what = "ready: its heavy steps";
      if ((await ctx.sh("bash", [lock, "wait", name, what])) !== true) {
        release();
        refused = true;
        return false;
      }
      since = Date.now();
      return true;
    };
    const inTurn = async (...step) =>
      (await turn()) ? await ctx.sh(...step) : false;
    const doing = planOnly ? [] : rows;
    for (const [at, { piece, left, name: label }] of doing.entries()) {
      const todo = left();
      if (!todo.length) {
        already.push(label(todo));
      } else if (piece.heavy && failed.length && !keepGoing) {
        // Someone is waiting to hear: no long group starts, and the turn is let go.
        skipped.push(label(todo));
        release();
      } else if (piece.heavy && refused) {
        notHere.push({ label: label(todo), why: NO_LOCK, blocks: true });
      } else {
        if (piece.heavy && !(await turn())) {
          notHere.push({ label: label(todo), why: NO_LOCK, blocks: true });
          continue;
        }
        console.log(`\n=== ${label(todo)}`);
        const began = Date.now();
        const sh = piece.heavy ? inTurn : ctx.sh;
        const { ok, passed: good } = await runPiece(piece, todo, sh);
        if (!unchanged()) {
          failed.push(`${label(todo)}: the tree changed while it ran`);
          for (const rest of doing.slice(at + 1))
            notHere.push({
              label: rest.name(rest.left()),
              why: "the tree had changed",
              blocks: true
            });
          break;
        }
        const units = readPasses();
        for (const unit of good) units[`${proof(piece)}:${unit}`] = tree;
        for (const test of (ok && piece.covers?.()) || []) {
          units[`jest:${test}`] = tree;
        }
        writeJson(passesFile, { version: VERSION, units });
        if (ok) {
          const took = Math.round((Date.now() - began) / 1000);
          times[piece.kind] = { seconds: took, files: todo.length };
          writeJson(timesFile, times);
          passed.push(label(todo));
        } else if (piece.heavy && refused) {
          notHere.push({ label: label(todo), why: NO_LOCK, blocks: true });
        } else {
          failed.push(
            `${label(todo)}: npm run ready -- ${quick ? "--quick " : ""}--only "${piece.kind}"`
          );
        }
      }
      if (at === lastHeavy) release();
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
    "Not run, as something above failed (--keep-going runs them all)",
    skipped
  );
  list(
    "Not checked here",
    notHere.map((n) => `${n.label}: ${n.why}`)
  );
  list(
    "Only GitHub can check (not passed until it does)",
    onlyGitHub(changed, ctx.filters)
  );
  if (ctx.piece) list(walkAdvice(root), walks);
  if (planOnly) return 0;
  if (only && !failed.length && !notHere.some((n) => n.blocks)) {
    console.log(
      "\nThat one passed. Now the run that records the commit: npm run ready -- --quick."
    );
    return 0;
  }
  if (failed.length || notHere.some((n) => n.blocks) || !unchanged()) {
    console.log("\nNot ready: no record written, so a push is refused.");
    return 1;
  }
  if (ctx.piece) {
    console.log(`\nThe piece's checks passed. ${NOT_PROOF}`);
    return 0;
  }
  // What GitHub may leave out: the parts whose every check stands, whole, on these files.
  const passedWhole = (kind) => {
    const piece = all.find((p) => p.kind === kind);
    const units = [...(piece?.all?.() || [])];
    return units.length > 0 && standing(piece, units).length === 0;
  };
  // GitHub's Mac jobs only when this is a Mac.
  const parts = Object.keys(PARTS).filter(
    (part) =>
      (process.platform === "darwin" || !part.endsWith("-mac")) &&
      checksFor(part).every(passedWhole)
  );
  writeJson(path.join(dir, "pass", `${tree}.json`), {
    tree,
    commit,
    version: VERSION,
    main: mainSha,
    base: base.name,
    finished: new Date().toISOString(),
    passed: [...passed, ...already],
    parts,
    ...(quick && { quick }),
    notChecked: notHere.map((n) => n.label),
    system: SYSTEM
  });
  console.log(
    `\nReady: ${commit} is recorded as passed. Push it with: npm run ready -- --push`
  );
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
  VERSION,
  versionOf,
  jestUnits,
  editedTests,
  workerUnits,
  pieceWorkerUnits,
  staleInstall,
  walksFor,
  walkAdvice,
  unproved,
  onlyGitHub,
  jestPassed,
  cargoPassed,
  stackBase,
  onlyScripts,
  refusal,
  unknownOption,
  main,
  seconds,
  workflowFilter,
  context,
  pieces,
  runPiece,
  runner,
  analyzerInstalled,
  analyzerPin,
  unseenByGit
};
