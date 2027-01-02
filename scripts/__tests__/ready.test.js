const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawn, spawnSync } = require("child_process");
const ready = require("../ready");
const { FOUND } = require("../ready-record");

// CI-13 (docs/ci-setup.md): `npm run ready` picks what a change reaches, reruns only what a fix
// can affect, and records a pass only when everything passed.

const ROOT = path.join(__dirname, "..", "..");

const repo = (files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ready-test-"));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
};

const LWC = "force-app/main/default/lwc";
const made = [];
const made_ = (files) => {
  made.push(repo(files));
  return made.at(-1);
};
afterAll(() =>
  made.forEach((d) => fs.rmSync(d, { recursive: true, force: true }))
);

describe("CI-13: the Jest files a change reaches", () => {
  const tests = [
    `${LWC}/a/__tests__/a.test.js`,
    `${LWC}/b/__tests__/b.test.js`,
    "scripts/__tests__/s.test.js",
    "jest/__tests__/j.test.js",
    "connect/__tests__/c.test.js",
    "rulebook/__tests__/r.test.js"
  ];
  const root = made_({
    [`${LWC}/a/a.js`]: "",
    [`${LWC}/a/a.css`]: "",
    [`${LWC}/b/__tests__/b.test.js`]: 'read("Roster.json")',
    "screens/s.ts": ""
  });
  const asked = [];
  const units = (...changed) =>
    ready.jestUnits(changed, {
      root,
      tests,
      related: (files) => {
        asked.push(files);
        return [tests[0]];
      }
    });
  const always = [
    "scripts/__tests__/s.test.js",
    "jest/__tests__/j.test.js",
    "connect/__tests__/c.test.js"
  ];

  it("asks Jest about a component's scripts, its sheet or template counting as it", () => {
    asked.length = 0;
    const found = units(`${LWC}/a/a.css`);
    expect(asked).toEqual([[`${LWC}/a/a.js`]]);
    expect([...found]).toEqual(
      expect.arrayContaining([
        tests[0],
        ...always,
        "connect/__tests__/c.test.js"
      ])
    );
    expect(found.has(tests[1])).toBe(false);
  });

  it("finds tests that name a file Jest can't follow", () => {
    expect(
      units("force-app/main/default/staticresources/Roster.json").has(tests[1])
    ).toBe(true);
  });

  it("looks for a file that isn't code by its whole name", () => {
    expect(units("settings/Roster.yml").has(tests[1])).toBe(false);
  });

  it("for a file moved or deleted, runs its whole part and whatever names it", () => {
    expect(
      units("connect/old/place.js").has("connect/__tests__/c.test.js")
    ).toBe(true);
    expect(
      units("force-app/main/default/Roster.json/x.cls").has(tests[1])
    ).toBe(true);
  });

  it("runs the tests that read the repository for words alone, and no more", () => {
    expect([...units("docs/x.md")].sort()).toEqual([...always].sort());
  });

  it("runs the rulebook's for the core, and everything for what reaches everything", () => {
    expect(
      units("core/engine/src/lib.rs").has("rulebook/__tests__/r.test.js")
    ).toBe(true);
    for (const f of [
      "package-lock.json",
      "jest.config.js",
      "jest/sa11y-setup.js"
    ]) {
      expect(units(f).size).toBe(tests.length);
    }
    // A script nobody can place.
    fs.writeFileSync(path.join(root, "new-tool.js"), "");
    expect(units("new-tool.js").size).toBe(tests.length);
  });
});

describe("CI-13: the Worker's tests run all or none", () => {
  const tests = ["cloudflare/test/a.test.ts", "cloudflare/test/b.test.ts"];
  const size = (...changed) =>
    ready.workerUnits(changed, {
      tests,
      filter: /^(cloudflare|screens|core)\//
    }).size;

  it("all for what CI's own filter matches, a page or a moved file included", () => {
    expect(size("cloudflare/src/gone.ts")).toBe(2);
    expect(size("screens/week/a.ts")).toBe(2);
    expect(size("cloudflare/app/README.md")).toBe(2);
    expect(size("docs/x.md", "scripts/a.js")).toBe(0);
  });
});

describe("CI-13: a piece's quick pick of Worker tests", () => {
  const tests = ["cloudflare/test/a.test.ts", "cloudflare/test/b.test.ts"];
  const pick = (...changed) => [
    ...ready.pieceWorkerUnits(changed, {
      root: made_({
        [tests[0]]: 'read("../../NOTICE"); import "../src/door.ts";',
        [tests[1]]: ""
      }),
      tests,
      filter: /^(cloudflare|core|NOTICE|package)/
    })
  ];

  it("is the changed tests and those that name a changed file", () => {
    expect(pick("cloudflare/src/door.ts")).toEqual([tests[0]]);
    expect(pick("NOTICE")).toEqual([tests[0]]);
    expect(pick(tests[1])).toEqual([tests[1]]);
    expect(pick("docs/door.md")).toEqual([]);
  });

  it("is all of them when core/ or a lockfile changed", () => {
    for (const f of [
      "core/engine/src/a.rs",
      "package-lock.json",
      "cloudflare/package-lock.json"
    ]) {
      expect(pick(f)).toEqual(tests);
    }
  });
});

describe("CI-13: packages that aren't the lockfile's", () => {
  const lock = (packages) => JSON.stringify({ packages });
  const a = { version: "1.0.0", integrity: "x" };
  const made = (want, have) =>
    made_({
      "package-lock.json": lock({ "": {}, ...want }),
      ...(have ? { "node_modules/.package-lock.json": lock(have) } : {})
    });

  it("are said to be, and optional ones may be left out", () => {
    const want = { "node_modules/a": a };
    expect(ready.staleInstall(made(want, want))).toBe("");
    expect(
      ready.staleInstall(
        made({ ...want, "node_modules/b": { ...a, optional: true } }, want)
      )
    ).toBe("");
    for (const have of [
      null,
      {},
      { "node_modules/a": { ...a, version: "0.9.0" } },
      { ...want, "node_modules/gone": a }
    ]) {
      expect(ready.staleInstall(made(want, have))).toMatch(/npm ci/);
    }
  });
});

describe("CI-13: what can't alter a test's answer", () => {
  it("is a package.json whose scripts alone changed", () => {
    const text = (scripts, x) =>
      JSON.stringify({ scripts, devDependencies: { x } });
    const before = text({ a: "1" }, "1");
    expect(ready.onlyScripts(before, text({}, "1"))).toBe(true);
    expect(ready.onlyScripts(before, text({ a: "1" }, "2"))).toBe(false);
    expect(ready.onlyScripts(before, "{")).toBe(false);
  });
});

describe("CI-13: what runs again after a fix", () => {
  const select = (files) => new Set(files);
  const ask = (passes, diff) =>
    ready.unproved(["a", "b"], {
      kind: "k",
      tree: "now",
      passes,
      select,
      diff
    });

  it("what never passed, and what the files changed since its pass reach", () => {
    expect(ask({}, () => [])).toEqual(["a", "b"]);
    expect(ask({ "k:a": "now", "k:b": "then" }, () => ["a"])).toEqual([]);
    expect(ask({ "k:a": "then", "k:b": "then" }, () => ["b"])).toEqual(["b"]);
  });

  it("everything whose pass can't be compared any more", () => {
    expect(
      ask({ "k:a": "gone", "k:b": "now" }, () => {
        throw new Error("no such tree");
      })
    ).toEqual(["a"]);
  });
});

describe("CI-13: which files of a failed Jest run passed", () => {
  it("only those its report says passed, and none without a report", () => {
    const ran = 'it("ran", () => {});';
    const skipped = 'it.skip("left out", () => {});';
    const root = made_({
      "package.json": "{}",
      "a.test.js": ran,
      "b.test.js": `${ran} it("fails", () => { throw new Error("no"); });`,
      "c.test.js": skipped,
      "d.test.js": `${ran} ${skipped}`,
      "e.test.js": 'throw new Error("never loads");'
    });
    const report = path.join(root, "report.json");
    // Jest's own report: one made up here once hid what it calls a file with a skipped test.
    spawnSync(
      process.execPath,
      [
        require.resolve("jest/bin/jest"),
        ...["--rootDir", root, "--maxWorkers=1"],
        ...["--json", `--outputFile=${report}`]
      ],
      { cwd: root, stdio: "ignore" }
    );
    const units = ["a", "b", "c", "d", "e"].map((name) => `${name}.test.js`);
    expect(ready.jestPassed(report, units, root)).toEqual([
      "a.test.js",
      "d.test.js"
    ]);
    expect(ready.jestPassed(path.join(root, "no"), units, root)).toEqual([]);
  });
});

describe("CI-13: a piece's commands", () => {
  // The real pieces, with a stand-in for running a command that answers later, as the real one does.
  const stand = (fails, more = {}) => {
    const ran = [];
    let running = 0;
    let most = 0;
    const sh = async (cmd, args, options) => {
      const line = `${options?.cwd || "."}: ${cmd} ${args.join(" ")}`;
      ran.push(line);
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      more.after?.(args);
      return !fails.test(line);
    };
    const tmp = made_({});
    const all = ready.pieces({
      root: ROOT,
      tmp,
      seconds: [],
      filters: { core: ready.workflowFilter(ROOT, "core-changes") },
      relevant: (files) => files,
      hasAnalyzer: () => ("analyzer" in more ? more.analyzer : true)
    });
    const piece = (kind) => all.find((p) => p.kind === kind);
    const run = (kind, units = [kind]) =>
      ready.runPiece(piece(kind), units, sh);
    return { piece, run, ran, most: () => most };
  };

  it("says in the first seconds that the connector's version is behind what ships", async () => {
    const { run, ran, piece } = stand(/build-connect/);
    expect(piece("connector version").heavy).toBeFalsy();
    await run("connector version");
    expect(ran.join("\n")).toMatch(/node scripts\/build-connect\.js$/m);
  });

  it("picks a piece's Worker tests", () => {
    const pick = (piece) => {
      const all = ready.pieces({
        root: ROOT,
        tmp: made_({}),
        seconds: [],
        filters: {},
        piece,
        workerUnits: () => new Set(["all"]),
        pieceWorkerUnits: () => new Set(["some"])
      });
      return [...all.find((p) => p.kind === "worker").select([])];
    };
    expect(pick(false)).toEqual(["all"]);
    expect(pick(true)).toEqual(["some"]);
  });

  it("asks a batch's run, not a piece's, what stops a fix coming back", () => {
    const has = (piece) =>
      ready
        .pieces({
          root: ROOT,
          tmp: made_({}),
          seconds: [],
          filters: {},
          piece
        })
        .some((p) => p.kind === "stops recurrence said");
    expect([has(false), has(true)]).toEqual([true, false]);
  });

  it("removes an old Jest report before a run, so it can't be read as this one's", async () => {
    const test = "scripts/__tests__/ready.test.js";
    const tmp = made_({
      "jest.json": JSON.stringify({
        testResults: [
          {
            status: "passed",
            name: path.join(ROOT, test),
            assertionResults: [{ status: "passed" }]
          }
        ]
      })
    });
    const jest = ready
      .pieces({ root: ROOT, tmp, seconds: [], filters: {} })
      .find((p) => p.kind === "jest");
    const out = await ready.runPiece(jest, [test], async () => false);
    expect(out).toEqual({ ok: false, passed: [] });
  });

  it("fail when any command does, run one at a time, and stop at the first that fails", async () => {
    for (const [kind, fails] of [
      ["cargo clippy", /cargo clippy/],
      ["cargo test", /cargo test/],
      ["WebAssembly clippy", /clippy.*wasm32/],
      ["WebAssembly clippy", /clippy.*--features live/],
      ["WebAssembly loads and answers", /build-wasm/],
      ["WebAssembly loads and answers", /engine-wasm-check/],
      ["cloudflare types", /build-wasm/],
      ["cloudflare types", /npm run types/],
      ["cloudflare lint", /npm run lint/]
    ]) {
      const { run, ran, most } = stand(fails);
      const answer = await run(kind);
      expect([kind, answer.ok, answer.passed]).toEqual([kind, false, []]);
      expect(most()).toBe(1);
      expect(ran.at(-1)).toMatch(fails);
      expect(ran.filter((line) => fails.test(line))).toHaveLength(1);
    }
  });

  it("run the Rust tests when only cargo's settings changed", () => {
    const { piece } = stand(/never/);
    const changed = [".cargo/config.toml"];
    expect(piece("cargo test").select(changed).size).toBe(1);
  });

  it("run the whole types and lint commands for screens/ and cloudflare/", async () => {
    const { piece, run, ran } = stand(/never/);
    for (const kind of ["cloudflare types", "cloudflare lint"]) {
      expect(piece(kind).select(["screens/week/a.ts"]).size).toBe(1);
      expect((await run(kind)).ok).toBe(true);
    }
    expect(ran).toEqual(
      expect.arrayContaining([
        "cloudflare: npm run types",
        "cloudflare: npm run lint"
      ])
    );
  });

  it("keep, of a failed Jest run, only the files it says passed", async () => {
    const units = ["scripts/__tests__/a.test.js", "jest/__tests__/b.test.js"];
    const report = (args) => {
      const out = args.find((a) => a.startsWith("--outputFile="));
      fs.writeFileSync(
        out.slice("--outputFile=".length),
        JSON.stringify({
          testResults: units.map((u, i) => ({
            name: path.join(fs.realpathSync(ROOT), u),
            status: i ? "failed" : "passed",
            assertionResults: [{ status: "passed" }]
          }))
        })
      );
    };
    const { run } = stand(/jest/, { after: report });
    expect(await run("jest", units)).toEqual({
      ok: false,
      passed: [units[0]]
    });
    expect(await stand(/jest/).run("jest", units)).toEqual({
      ok: false,
      passed: []
    });
  });

  it("don't take a Code Analyzer that couldn't be asked about for one that isn't installed", () => {
    const answer = (code) =>
      ready.analyzerInstalled(() => {
        throw Object.assign(new Error("x"), { code });
      });
    expect(answer("ENOENT")).toBe(false);
    expect(answer("ETIMEDOUT")).toBe(null);
    expect(answer(1)).toBe(null);
    expect(ready.analyzerInstalled(() => "sfdx 1\ncode-analyzer 5\n")).toBe(
      true
    );
    for (const kind of ["Code Analyzer", "Code Analyzer on the connector"]) {
      const unknown = stand(/never/, { analyzer: null }).piece(kind);
      expect(unknown.cannot()).toBe("");
      expect(unknown.here()).toMatch(/isn't known/);
      const absent = stand(/never/, { analyzer: false }).piece(kind);
      expect(absent.cannot()).toMatch(/not installed/);
    }
  });
});

describe("CI-13: what it takes from CI's own files", () => {
  it("runs every seconds-long check CI's two jobs run", () => {
    expect(ready.seconds(ROOT)).toEqual(
      expect.arrayContaining([
        "lint",
        "check:old-name",
        "check:meta",
        "check:namespace",
        "check:terms-gate"
      ])
    );
    expect(ready.seconds(ROOT).filter((n) => n.startsWith("test:"))).toEqual(
      []
    );
  });

  it("finds both path filters, and never calls the Apex run or other systems passed", () => {
    const filters = {
      core: ready.workflowFilter(ROOT, "core-changes"),
      screens: ready.workflowFilter(ROOT, "screens-changes")
    };
    expect(filters.core.test("core/x")).toBe(true);
    expect(filters.screens.test(`${LWC}/a/a.js`)).toBe(true);
    const said = ready
      .onlyGitHub([`${LWC}/terms/terms.js`], filters)
      .join("\n");
    expect(said).toContain("Windows and Linux");
    expect(said).toContain("Apex");
    expect(said).toContain("real screens' walk");
    const names = (f) => ready.onlyGitHub([f], filters).join("\n");
    expect(names("core/engine/src/a.rs")).toContain("real screens' walk");
    expect(names(`${LWC}/engine/build.js`)).toContain("random-camp");
    expect(names("docs/licenses/x.txt")).toContain("real screens' walk");
  });
});

describe("how ready says to run a walk", () => {
  it("is in a turn of one's own, and offers no pushed branch", () => {
    const said = ready.walkAdvice(ROOT);
    expect(said).toContain(
      `${path.join(ROOT, "skills/helper-brief/heavy-lock.sh")} run ${path.basename(ROOT)} `
    );
    expect(said).not.toContain("wip/");
  });
});

describe("CI-13: what only test files changed can reach", () => {
  it("is asked only when every change edits a test file that nothing shares", () => {
    const root = made_({});
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" };
    const git = (...args) =>
      execFileSync(
        "git",
        ["-c", "user.name=t", "-c", "user.email=t@e", ...args],
        { cwd: root, env, encoding: "utf8" }
      ).trim();
    git("init", "-q");
    const commit = (...files) => {
      for (const file of files) {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        fs.appendFileSync(path.join(root, file), "x\n");
      }
      git("add", "-A");
      git("commit", "-qm", "c", "--allow-empty");
      return git("rev-parse", "HEAD^{tree}");
    };
    const tests = ["a/__tests__/a.test.js", "scripts/__tests__/s.test.js"];
    const not = [
      "a/__tests__/data/d.test.js",
      "a/__tests__/fixtures/f.test.js",
      "a/__tests__/helpers/h.test.js",
      "a/__tests__/helper.js",
      "jest/__tests__/j.test.js",
      "jest/flush.js",
      "a/a.test.js",
      "a/a.js",
      "docs/x.md"
    ];
    let before = commit(...tests, ...not);
    const ask = (...files) => {
      const after = commit(...files);
      const answer = ready.editedTests(root, before, after);
      before = after;
      return answer;
    };
    expect(ask(...tests)).toEqual(tests);
    for (const file of not)
      expect([file, ask(tests[0], file)]).toEqual([file, null]);
    expect(ask()).toBeNull();
    expect(ask("a/__tests__/new.test.js")).toBeNull();
    fs.rmSync(path.join(root, "a/__tests__/new.test.js"));
    expect(ask(tests[0])).toBeNull();
  });

  it("is, of the real suites: those files, what names them, and what reads tests as text", () => {
    const ctx = ready.context(ROOT, "HEAD", "");
    made.push(ctx.tmp);
    const all = ready.pieces(ctx);
    const since = (kind, file) => [
      ...all.find((p) => p.kind === kind).since([file])
    ];
    const screen = `${LWC}/barNote/__tests__/barNote.test.js`;
    const jest = since("jest", screen);
    expect(jest).toEqual(
      expect.arrayContaining([
        screen,
        "scripts/__tests__/ready.test.js",
        "jest/__tests__/apexStandIns.test.js"
      ])
    );
    expect(jest.length).toBeLessThan(ctx.allJest().size / 2);
    expect(since("jest as if namespaced", screen)).toContain(screen);
    const script = "scripts/__tests__/heavy-lock-holder.test.js";
    for (const kind of ["jest as if namespaced", "walk"]) {
      expect([kind, since(kind, script)]).toEqual([kind, []]);
    }
    const named = `${LWC}/setupRules/__tests__/setupCases.test.js`;
    expect(since("worker", named)).toContain(
      "cloudflare/test/setup-rules.test.ts"
    );
  });

  // A test that no longer imports an engine isn't "related" to it any more, yet it ran it before.
  it("is never the engines' coverage: a test that dropped its engine import reruns it", () => {
    const all = ready.pieces({
      root: ROOT,
      tmp: made_({}),
      seconds: [],
      filters: {},
      related: () => [],
      relevant: (files) => files
    });
    const dropped = [`${LWC}/setupRules/__tests__/setupCases.test.js`];
    for (const engine of ["engine", "electiveEngine", "importEngine"]) {
      const piece = all.find((p) => p.kind === `coverage:${engine}`);
      const again = (piece.since || piece.select)(dropped);
      expect([engine, again.size]).toEqual([engine, 1]);
    }
  });

  it("is, of the walks, those that name an edited test", () => {
    const W = "cloudflare/app/test/w.test.ts";
    const walks = [W, "cloudflare/app/test/other.test.ts"];
    const walk = ready
      .pieces({
        root: made_({ [W]: "// as a.test does", [walks[1]]: "" }),
        tmp: made_({}),
        seconds: [],
        filters: {},
        everyWalk: () => new Set(walks)
      })
      .find((p) => p.kind === "walk");
    expect([...walk.since(["x/__tests__/a.test.js"])]).toEqual([W]);
  });
});

describe("CI-13: the order of the groups", () => {
  it("has no quick one after the first long one, so a slip is said before any wait", () => {
    const ctx = ready.context(ROOT, "HEAD", "");
    made.push(ctx.tmp);
    const heavy = ready.pieces(ctx).map((p) => Boolean(p.heavy));
    expect(heavy.slice(heavy.indexOf(true))).not.toContain(false);
  });
});

describe("CI-13: before a push, whole suites, as GitHub runs them (2026-12-31)", () => {
  const T = "cloudflare/app/test";
  // The real context and pieces, on this repository: what each check runs for a change.
  let kinds;
  const runs = (piece, kind, ...files) => {
    kinds ??= [false, true].map((asPiece) => {
      const ctx = ready.context(ROOT, "HEAD", "");
      made.push(ctx.tmp);
      ctx.piece = asPiece;
      return ready.pieces(ctx);
    });
    const one = kinds[Number(piece)].find((p) => p.kind === kind);
    return [...one.select(files)];
  };
  const walks = fs
    .readdirSync(path.join(ROOT, T))
    .filter((f) => f.endsWith(".test.ts")).length;

  it("every walk, whenever GitHub would walk the screens", () => {
    for (const f of [
      `${LWC}/barNote/barNote.js`,
      `${T}/walk.test.ts`,
      `${T}/stand-ins-page.ts`,
      "core/engine/src/a.rs",
      "package.json",
      "NOTICE"
    ]) {
      expect([f, runs(false, "walk", f).length]).toEqual([f, walks]);
    }
    expect(runs(false, "walk", "docs/x.md")).toEqual([]);
    expect(runs(true, "walk", `${T}/walk.test.ts`)).toEqual([
      `${T}/walk.test.ts`
    ]);
  });

  it("--quick keeps the types and lints, and no long suite", () => {
    runs(false, "jest", "docs/x.md");
    const kept = kinds[0].filter((p) => p.heavy && p.quick).map((p) => p.kind);
    expect(kept).toEqual([
      "cargo clippy",
      "cloudflare types",
      "cloudflare lint"
    ]);
  });

  // PR 961 changed these two; --quick named no walk, and GitHub failed on people's.
  it("--quick runs the walk named after a changed page or door file, and no other", () => {
    const ctx = ready.context(ROOT, "HEAD", "");
    made.push(ctx.tmp);
    ctx.quick = true;
    const walk = ready.pieces(ctx).find((p) => p.kind === "walk");
    const changed = [
      "cloudflare/app/page/people.ts",
      "cloudflare/app/page/camp-file.ts",
      "cloudflare/app/page/nothing-walks-this.ts",
      "cloudflare/app/core/people.ts"
    ];
    const run = [...walk.select(changed)].sort();
    expect(walk.quick).toBe(true);
    expect(run).toContain(`${T}/people-walk.test.ts`);
    expect(run).toEqual(
      ["camp-file", "people"]
        .map((name) => `${T}/${name}-walk.test.ts`)
        .filter((file) => fs.existsSync(path.join(ROOT, file)))
    );
  });

  it("leaves out the walk of sleeping tabs only on Linux as root, and no other walk", () => {
    const left = (rootOnLinux) => {
      const ctx = ready.context(ROOT, "HEAD", "");
      made.push(ctx.tmp);
      const walk = ready
        .pieces({ ...ctx, rootOnLinux })
        .find((p) => p.kind === "walk");
      return [...walk.all()].filter((unit) => walk.unable(unit));
    };
    expect(left(true)).toEqual([`${T}/tab-walk.test.ts`]);
    expect(left(false)).toEqual([]);
  });

  it("both Jest suites and the engines' coverage, unless only words changed", () => {
    const f = "scripts/ready.js";
    const all = runs(false, "jest", f);
    expect(all).toContain(`${LWC}/barNote/__tests__/barNote.test.js`);
    expect(all).toContain("scripts/__tests__/ready.test.js");
    expect(runs(false, "jest as if namespaced", f)).toContain(
      `${LWC}/barNote/__tests__/barNote.test.js`
    );
    expect(runs(false, "coverage:engine", f)).toHaveLength(1);
    expect(runs(true, "coverage:engine", f)).toEqual([]);
    expect(runs(true, "jest as if namespaced", f)).toEqual([]);
    expect(runs(false, "jest as if namespaced", "docs/x.md")).toEqual([]);
    expect(runs(false, "jest", "docs/x.md").length).toBeLessThan(all.length);
  });

  it("all of force-app through Code Analyzer; a piece's own files only", () => {
    const f = `${LWC}/barNote/barNote.js`;
    expect(runs(false, "Code Analyzer", f)).toEqual(["force-app"]);
    expect(runs(true, "Code Analyzer", f)).toEqual([f]);
    expect(runs(false, "Code Analyzer", "docs/x.md")).toEqual([]);
  });
});

describe("CI-13: the walks a change to a shared part reaches", () => {
  const TEST = "cloudflare/app/test";
  const root = made_({
    [`${LWC}/barNote/barNote.html`]: "<template></template>",
    [`${LWC}/scheduleBar/scheduleBar.html`]: "<c-bar-note></c-bar-note>",
    [`${LWC}/specialSchedule/specialSchedule.html`]:
      "<c-schedule-bar></c-schedule-bar>",
    [`${LWC}/words/words.js`]: "",
    [`${LWC}/versions/versions.js`]: 'import { say } from "c/words";',
    [`${LWC}/versions/__tests__/v.test.js`]: 'import "c/barNote";',
    [`${LWC}/campSetup/campSetup.html`]:
      "<c-special-schedule></c-special-schedule><c-versions></c-versions>",
    [`${TEST}/frame.test.ts`]: 'open("Camp Setup")',
    [`${TEST}/special.test.ts`]: 'open("Special Schedule")',
    [`${TEST}/fit.test.ts`]: 'import { shot } from "./fit.ts";',
    [`${TEST}/fit.ts`]: 'page.locator("c-special-schedule")',
    [`${TEST}/versions.test.ts`]: 'open("versions")'
  });
  const walks = (...changed) => ready.walksFor(changed, root).sort();

  it("the screens built from it, and what a walk's own helper names (2026-12-31)", () => {
    expect(walks(`${LWC}/barNote/barNote.js`)).toEqual([
      "app/test/fit.test.ts",
      "app/test/special.test.ts"
    ]);
  });

  it("the frame round every screen only when the frame itself changed", () => {
    expect(walks(`${LWC}/campSetup/campSetup.js`)).toEqual([
      "app/test/frame.test.ts"
    ]);
  });

  it("a screen that imports it, and never one only its tests name", () => {
    expect(walks(`${LWC}/words/words.js`)).toEqual([
      "app/test/versions.test.ts"
    ]);
  });
});

describe("CI-13: an option it doesn't know", () => {
  it("is named, never taken for the whole run (`--help` started one, 2026-12-31)", () => {
    expect(ready.unknownOption(["--help"])).toBe("--help");
    expect(ready.unknownOption(["--plan", "--peice"])).toBe("--peice");
    expect(ready.unknownOption(["main"])).toBe("main");
  });

  it("leaves the known ones and their values alone", () => {
    for (const args of [
      [],
      ["--plan"],
      ["--piece"],
      ["--quick"],
      ["--keep-going"],
      ["--only", "jest"],
      ["--base", "ci/once-only"],
      ["--pr-body", "/tmp/body.md", "--plan"]
    ]) {
      expect(ready.unknownOption(args)).toBeNull();
    }
  });
});

describe("CI-13: when a pass is recorded", () => {
  // ready.main in a throwaway clone, with made-up pieces of work in place of the real ones, run by
  // the real runner and heavy lock.
  const DRIVER = `
    const fs = require("fs");
    const ready = require(process.argv[2]);
    const mode = process.argv[3];
    let ctx;
    const make = (root, main, prBody) => (ctx = {
      main, prBody,
      tmp: fs.mkdtempSync(require("os").tmpdir() + "/d-"),
      // Read once the steps are over: an edit that lands after the last of them.
      get filters() {
        if (mode === "late") fs.writeFileSync("late", "");
        return {};
      },
      // A stand-in for the lock script, which writes down what it is asked.
      lock: process.env.LOCKSTUB || undefined,
      turnMs: process.env.TURN_MS ? Number(process.env.TURN_MS) : undefined,
      ...ready.runner(process.cwd())
    });
    // Every command seems to have taken this many minutes.
    const realNow = Date.now, realSh = (...a) => ctx.realSh(...a);
    let passedBy = 0;
    Date.now = () => realNow() + passedBy;
    const timed = (root, main, prBody) => {
      make(root, main, prBody);
      ctx.realSh = ctx.sh;
      ctx.sh = async (...a) => {
        const ok = await realSh(...a);
        passedBy += Number(process.env.STEP_MINUTES || 0) * 60000;
        return ok;
      };
      return ctx;
    };
    const node = (code) => ["node", ["-e", code]];
    // Marks are split in two, so the command's own echo can't stand in for its output.
    const say = (what, code = "") => node("console.log('R' + 'AN " + what + "');" +
      "if (process.env.LOCKLOG) require('fs').appendFileSync(process.env.LOCKLOG, '" + what + "' + String.fromCharCode(10));" + code);
    const heavy = (process.env.HEAVY || "").split(",");
    // A command with a child of its own, both waiting: the child's process id is left behind.
    const hang = "const c = require('child_process').spawn('sleep', ['60']);" +
      "require('fs').writeFileSync(process.env.PIDFILE, String(c.pid));console.log('HAN' + 'GING')";
    const piece = (kind, more) => ({ kind, select: () => new Set([kind]), here: () => "",
      ...more, heavy: more.heavy || heavy.includes(kind) });
    const second = {
      fail: say("second", "process.exit(1)"),
      stop: say("second", hang),
      edit: say("second", "require('fs').writeFileSync('new', '')"),
      commit: say("second", "const g = (...a) => require('child_process').execFileSync('git'," +
        "['-c','user.name=t','-c','user.email=t@e', ...a]);" +
        "require('fs').writeFileSync('new', '');g('add','-A');g('commit','-qm','mid')")
    }[mode] || say("second");
    // The checks that stand in for GitHub's walk and Mac core, with the files chosen by the test.
    const chosen = (name) => (process.env[name] || "").split(",").filter(Boolean);
    const standIns = () => [
      piece("walk", { all: () => new Set(["w1", "w2"]), select: () => new Set(chosen("PICKED")),
        unable: (u) => mode === "parts-unable" && u === "w2" ? "no such tab" : "",
        each: (u) => say("walk-" + u, mode === "parts-fail" && u === "w2" ? "process.exit(1)" : "") }),
      piece("${FOUND}", { quick: true, all: () => new Set(["${FOUND}"]) }),
      piece("cargo fmt", { all: () => new Set(["cargo fmt"]) }),
      piece("cargo clippy", { quick: true, all: () => new Set(["cargo clippy"]) }),
      ...(chosen("CARGO").length ? [piece("cargo test", { all: () => new Set(["cargo test"]) })] : [])
    ];
    // The real check of the coverage floors, in a small repository that holds what it reads.
    const real = (kind) => ready.pieces({ ...ctx, root: process.cwd(), seconds: [], filters: {} })
      .filter((p) => p.kind === kind);
    // The real pick of walks, with the Chrome runs stood in for.
    const walks = () => {
      const all = () => new Set(["people", "saving"].map((n) => "cloudflare/app/test/" + n + "-walk.test.ts"));
      return ready.pieces({ ...ctx, root: process.cwd(), seconds: [], filters: {}, everyWalk: all,
        allWalks: (changed) => changed.length ? all() : new Set() })
        .filter((p) => p.kind === "walk")
        .map((p) => ({ ...p, here: () => "", steps: () => [], passed: (units) => units,
          each: (u) => say("unit-" + require("path").basename(u, "-walk.test.ts"),
            process.env.FAILS ? "process.exit(1)" : "") }));
    };
    const files = () => require("child_process").execFileSync("git", ["ls-files", "*.test.js"], { encoding: "utf8" }).split("\\n").filter(Boolean);
    const tests = () => [piece("tests", {
      select: () => new Set(files()),
      since: (edited) => new Set(edited),
      each: (u) => say("unit-" + u, u === process.env.FAILS ? "process.exit(1)" : "")
    })];
    const nonePassed = () => [
      piece("first", { steps: () => [say("first", "process.exit(1)")] }),
      piece("files", { steps: () => [say("files")] })
    ];
    const work = () => mode === "none-passed" ? nonePassed() : mode === "tests" ? tests() : mode === "floors" ? real("coverage floors only go up")
      : mode === "mistakes" ? real("machine-made mistakes")
      : mode.startsWith("parts") ? standIns() : mode === "walks" ? walks() : [
      piece("first", { steps: () => [say("first")] }),
      piece("second", {
        steps: () => {
          if (mode === "throw") throw new Error("broke");
          return [second];
        },
        heavy: mode === "stop" || mode === "queue",
        ...(mode === "cannot" ? { cannot: () => "no tool" } : {}),
        ...(mode === "missing" ? { here: () => "install it" } : {})
      }),
      piece("coverage", { steps: () => [say("coverage")], covers: () => ["one"] }),
      piece("jest", {
        select: () => new Set(["one", "two"]),
        steps: (units) => [say("jest", "console.log('UN' + 'ITS " + units + " CHANGED " + ctx.changed + "')")]
      }),
      piece("files", {
        select: () => new Set(["x", "y"]),
        each: (u) => say("file-" + u, mode === "part" && u === "y" ? "process.exit(1)" : "")
      })
    ];
    ready.main(process.argv.slice(4), process.cwd(), timed, work).then((c) => process.exit(c));
  `;
  let root;
  let work;
  const env = {
    ...process.env,
    GIT_ALLOW_PROTOCOL: "file",
    GIT_CONFIG_GLOBAL: "/dev/null",
    HEAVY_POLL: "0.1"
  };
  const git = (...args) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
      {
        cwd: work,
        env,
        encoding: "utf8",
        stdio: "pipe"
      }
    ).trim();
  const own = () => ({
    ...env,
    HEAVY_LOCK: path.join(root, "heavy"),
    PIDFILE: path.join(root, "pid")
  });
  const drive = (mode, ...argv) => {
    const more = typeof argv.at(-1) === "object" ? argv.pop().env : {};
    return spawnSync(
      process.execPath,
      [
        path.join(root, "driver.js"),
        path.join(ROOT, "scripts/ready.js"),
        mode,
        ...argv
      ],
      {
        cwd: work,
        env: { ...own(), ...more },
        encoding: "utf8",
        timeout: 60000
      }
    );
  };
  /** Starts ready, sends SIGTERM once `seen` appears, and gives its exit code. */
  const stopAt = async (mode, seen, more = {}) => {
    const child = spawn(
      process.execPath,
      [path.join(root, "driver.js"), path.join(ROOT, "scripts/ready.js"), mode],
      { cwd: work, env: { ...own(), ...more }, timeout: 30000 }
    );
    let out = "";
    let sent = false;
    return new Promise((resolve) => {
      const look = (d) => {
        out += d;
        if (!sent && out.includes(seen)) sent = child.kill("SIGTERM");
      };
      child.stdout.on("data", look);
      child.stderr.on("data", look);
      child.on("exit", (code) => resolve(code));
    });
  };
  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  const record = () => {
    const file = path.join(
      work,
      ".git/ready/pass",
      `${git("rev-parse", "HEAD^{tree}")}.json`
    );
    return fs.existsSync(file);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "ready-main-"));
    work = path.join(root, "work");
    fs.writeFileSync(path.join(root, "driver.js"), DRIVER);
    execFileSync(
      "git",
      ["init", "-q", "--bare", "-b", "main", path.join(root, "remote.git")],
      { env }
    );
    execFileSync("git", ["init", "-q", "-b", "main", work], { env });
    git("remote", "add", "origin", path.join(root, "remote.git"));
    fs.writeFileSync(path.join(work, "a"), "a");
    git("add", "-A");
    git("commit", "-qm", "a");
    git("push", "-q", "--no-verify", "origin", "main");
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const change = (file) => {
    fs.writeFileSync(path.join(work, file), file);
    git("add", "-A");
    git("commit", "-qm", file);
  };

  it("on Linux claims no Mac part, and says in the record what it ran on", () => {
    const linux = path.join(root, "linux.js");
    fs.writeFileSync(
      linux,
      'Object.defineProperty(process, "platform", { value: "linux" });'
    );
    const more = { PICKED: "w1,w2", CARGO: "yes" };
    const env = { ...more, NODE_OPTIONS: `--require ${linux}` };
    expect(drive("parts", { env }).status).toBe(0);
    const file = path.join(
      work,
      ".git/ready/pass",
      `${git("rev-parse", "HEAD^{tree}")}.json`
    );
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(saved.parts).toEqual(["walk"]);
    expect(saved.system).toEqual({
      node: process.version,
      platform: "linux",
      arch: process.arch
    });
    expect(saved.version).toBe(ready.versionOf(saved.system));
  });

  it("--quick leaves the long groups to GitHub, and its record claims none of them", () => {
    const more = {
      PICKED: "w1,w2",
      CARGO: "yes",
      HEAVY: "walk,cargo clippy,cargo test"
    };
    const out = drive("parts", "--quick", { env: more });
    expect(out.status).toBe(0);
    expect(out.stdout).not.toContain("RAN walk");
    const file = path.join(
      work,
      ".git/ready/pass",
      `${git("rev-parse", "HEAD^{tree}")}.json`
    );
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    expect([saved.passed, saved.parts, saved.notChecked]).toEqual([
      [FOUND, "cargo fmt", "cargo clippy"],
      [],
      ["walk", "cargo test"]
    ]);
  });

  it("--quick judges an earlier walk pass by all that reaches a walk, not by the file's name", () => {
    const put = (...names) => {
      for (const name of names) {
        fs.mkdirSync(path.dirname(path.join(work, name)), { recursive: true });
        fs.appendFileSync(path.join(work, name), "x\n");
      }
      git("add", "-A");
      git("commit", "-qm", "put");
    };
    const ran = (env) => {
      const out = drive("walks", "--quick", { env });
      return [...out.stdout.matchAll(/^RAN unit-(\S+)/gm)]
        .map((m) => m[1])
        .sort();
    };
    put(
      "cloudflare/app/test/people-walk.test.ts",
      "cloudflare/app/test/saving-walk.test.ts",
      "cloudflare/app/page/people.ts"
    );
    expect(ran()).toEqual(["people"]);
    put("cloudflare/app/page/people.css", "cloudflare/app/page/saving.ts");
    expect(ran()).toEqual(["people", "saving"]);
    put("cloudflare/app/page/people.css");
    const failed = drive("walks", "--quick", { env: { FAILS: "yes" } });
    expect(failed.stdout).toContain('npm run ready -- --quick --only "walk"');
  });

  it("--quick isn't taken for a piece's run", () => {
    expect(drive("parts", "--quick", "--piece").status).toBe(2);
    expect(record()).toBe(false);
  });

  it("lists one walk this machine can't do, and leaves the whole walk to GitHub", () => {
    const out = drive("parts-unable", { env: { PICKED: "w1,w2" } });
    expect(out.status).toBe(0);
    expect(out.stdout).toContain("RAN walk-w1");
    expect(out.stdout).not.toContain("RAN walk-w2");
    expect(out.stdout).toMatch(/Not checked here:\n\s+- w2: no such tab/);
    const saved = JSON.parse(
      fs.readFileSync(
        path.join(
          work,
          ".git/ready/pass",
          `${git("rev-parse", "HEAD^{tree}")}.json`
        ),
        "utf8"
      )
    );
    expect([saved.parts, saved.notChecked]).toEqual([[], ["w2"]]);
  });

  const onMac = process.platform === "darwin" ? it : it.skip;
  onMac(
    "tries machine-made mistakes on all a piece changed, and not on a batch",
    () => {
      const base = git("rev-parse", "HEAD");
      fs.mkdirSync(path.join(work, "scripts"));
      fs.writeFileSync(
        path.join(work, "scripts/mistakes-here.mjs"),
        'console.log("SINCE " + process.argv[2]);'
      );
      change("one.js");
      change("two");
      expect(drive("mistakes", "--piece").stdout).toContain(`SINCE ${base}`);
      expect(drive("mistakes").stdout).not.toContain("SINCE");
    }
  );

  it("says which parts passed whole here, and no part that only partly did", () => {
    const parts = (mode, more, ...argv) => {
      const out = drive(mode, ...argv, { env: more });
      const file = path.join(
        work,
        ".git/ready/pass",
        `${git("rev-parse", "HEAD^{tree}")}.json`
      );
      return [
        out.status,
        fs.existsSync(file) && JSON.parse(fs.readFileSync(file, "utf8")).parts
      ];
    };
    expect(parts("parts", { PICKED: "w1" })).toEqual([0, []]);
    // The other walk passed earlier, on files from which nothing that reaches it has changed.
    change("more");
    expect(parts("parts", { PICKED: "w2" }, "--piece")[0]).toBe(0);
    expect(parts("parts", { PICKED: "w2" })).toEqual([0, ["walk"]]);
    expect(parts("parts", { PICKED: "w1,w2", CARGO: "yes" })).toEqual([
      0,
      // GitHub's Mac jobs stand only on a Mac.
      process.platform === "darwin" ? ["walk", "core-mac"] : ["walk"]
    ]);
    change("again");
    expect(parts("parts-fail", { PICKED: "w1,w2" })).toEqual([1, false]);
  });

  it("asks a check that compares with main again once main has moved, the files the same", () => {
    const at = (file) => path.join(work, "scripts", file);
    const floors = (percent) => {
      fs.writeFileSync(
        at("apex-coverage-floors.json"),
        JSON.stringify({ AddedActivityController: percent }, null, 2)
      );
      git("add", "-A");
      git("commit", "-qm", `floor ${percent}`);
    };
    fs.mkdirSync(path.join(work, "scripts"));
    for (const file of ["apex-coverage-floors-guard.js", "run-apex-tests.mjs"])
      fs.copyFileSync(path.join(ROOT, "scripts", file), at(file));
    floors(87);
    git("push", "-q", "--no-verify", "origin", "main");
    git("switch", "-qc", "raises");
    floors(88);
    git("switch", "-qc", "lowers");
    fs.writeFileSync(path.join(work, "other"), "");
    floors(87);
    expect(drive("floors").status).toBe(0);
    const tree = git("rev-parse", "HEAD^{tree}");
    // The raise is merged, and main goes into the branch that takes it back: not a file changes.
    git("switch", "-q", "main");
    git("merge", "-q", "--no-ff", "--no-edit", "raises");
    git("push", "-q", "--no-verify", "origin", "main");
    git("switch", "-q", "lowers");
    git("merge", "-q", "--no-edit", "main");
    expect(git("rev-parse", "HEAD^{tree}")).toBe(tree);
    const out = drive("floors");
    expect(out.stdout + out.stderr).toContain(
      "AddedActivityController: 88% -> 87%"
    );
    expect(out.status).toBe(1);
  });

  it("lists every failure with its command, and keeps what passed", () => {
    const out = drive("part");
    expect(out.status).toBe(1);
    expect(out.stdout).toContain("RAN file-x");
    expect(out.stdout).toContain('npm run ready -- --only "files"');
    expect(record()).toBe(false);
    const again = drive("pass");
    expect(again.stdout).toContain("RAN file-y");
    expect(again.stdout).not.toMatch(/RAN (first|second|file-x)/);
    expect(record()).toBe(true);
  });

  it("leaves out of Jest what coverage proved, and reruns it after a fix that reaches it", () => {
    const out = drive("pass");
    expect(out.stdout).toContain("UNITS two CHANGED");
    change("fix");
    expect(drive("pass", "--only", "jest").stdout).toContain("UNITS one,two ");
  });

  it("drops the passes of another copy of ready", () => {
    expect(drive("pass").status).toBe(0);
    const file = path.join(work, ".git/ready/units.json");
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(saved.version).toBe(ready.VERSION);
    fs.writeFileSync(file, JSON.stringify({ ...saved, version: "older" }));
    expect(drive("pass").stdout).toContain("RAN first");
  });

  it("records nothing when a commit is made while it runs", () => {
    const tree = () => git("rev-parse", "HEAD^{tree}");
    const before = tree();
    const out = drive("commit");
    expect([out.status, tree() === before]).toEqual([1, false]);
    expect(fs.existsSync(path.join(work, ".git/ready/pass"))).toBe(false);
  });

  it("sees a renamed file under both its names", () => {
    git("switch", "-qc", "moved");
    git("mv", "a", "b");
    git("commit", "-qm", "moved");
    expect(drive("pass").stdout).toContain("CHANGED a,b\n");
  });

  it("under --piece runs the checks and records nothing a push would accept", () => {
    const out = drive("pass", "--piece");
    expect(out.status).toBe(0);
    expect(out.stdout).toContain("RAN second");
    expect(out.stdout.match(/NOT a proof for pushing/g)).toHaveLength(2);
    expect(out.stdout).not.toContain("Ready:");
    expect(fs.existsSync(path.join(work, ".git/ready/pass"))).toBe(false);
  });

  it("records nothing when a file is edited while it runs", () => {
    for (const mode of ["edit", "late"]) {
      const out = drive(mode);
      expect([mode, out.status, record()]).toEqual([mode, 1, false]);
      if (mode === "edit") {
        expect(out.stdout).toContain("- coverage: the tree had changed");
        expect(out.stdout).toContain("- files (2 files): the tree had changed");
      }
      // Nor is the piece that ran while the file changed kept as proved.
      const units = path.join(work, ".git/ready/units.json");
      expect(
        "second:second" in JSON.parse(fs.readFileSync(units, "utf8")).units
      ).toBe(mode === "late");
      fs.rmSync(path.join(work, mode === "edit" ? "new" : "late"));
      fs.rmSync(path.join(work, ".git/ready"), {
        recursive: true,
        force: true
      });
    }
  });

  it("a stop ends all it started, then lets the lock go, and records nothing", async () => {
    expect(await stopAt("stop", "HANGING")).toBe(130);
    const pid = Number(fs.readFileSync(path.join(root, "pid"), "utf8"));
    expect(alive(pid)).toBe(false);
    expect(fs.existsSync(path.join(root, "heavy.lock"))).toBe(false);
    expect(record()).toBe(false);
  });

  it("lets go through the lock script on a stop, during a step and during the wait", async () => {
    const stub = path.join(root, "lock.sh");
    const log = path.join(root, "log");
    fs.writeFileSync(
      stub,
      'echo "$1" >>"$LOCKLOG"\n[ "$1" != wait ] || [ -z "$LINE" ] || { echo IN LINE; sleep 60; }\n'
    );
    const env = { LOCKSTUB: stub, LOCKLOG: log };
    for (const [mode, seen, more, asked] of [
      ["stop", "HANGING", {}, ["first", "wait", "second", "release"]],
      ["queue", "IN LINE", { LINE: "1" }, ["first", "wait", "release"]]
    ]) {
      fs.rmSync(log, { force: true });
      expect(await stopAt(mode, seen, { ...env, ...more })).toBe(130);
      expect(fs.readFileSync(log, "utf8").trim().split("\n")).toEqual(asked);
      fs.rmSync(path.join(work, ".git/ready"), {
        recursive: true,
        force: true
      });
    }
  });

  it("stops while waiting in line, leaving the lock to its holder", async () => {
    const lock = path.join(ROOT, "skills/helper-brief/heavy-lock.sh");
    execFileSync("bash", [lock, "take", "other", "x"], { env: own() });
    expect(await stopAt("queue", "In line")).toBe(130);
    expect(fs.readFileSync(path.join(root, "heavy.owner"), "utf8")).toMatch(
      /^other /
    );
    expect(fs.existsSync(path.join(root, "heavy.queue"))).toBe(false);
    expect(record()).toBe(false);
  });

  describe("one turn on the Mac for all the heavy steps", () => {
    // The lock script stood in for: it writes down what it was asked, among the steps' own marks.
    const turn = (mode, heavy, more = {}, ...argv) => {
      const stub = path.join(root, "lock.sh");
      const log = path.join(root, "log");
      fs.writeFileSync(
        stub,
        'echo "$1" >>"$LOCKLOG"\n[ "$1" != waiting ] || exit "${NOBODY:-0}"\n[ "$1" != wait ] || exit "${REFUSE:-0}"\n'
      );
      fs.rmSync(log, { force: true });
      const env = { LOCKSTUB: stub, LOCKLOG: log, HEAVY: heavy, ...more };
      const out = drive(mode, ...argv, { env });
      const said = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
      return { ...out, log: said.split("\n").filter(Boolean) };
    };

    it("waits once, before the first, and lets go after the last", () => {
      expect(turn("pass", "second,files").log).toEqual([
        "first",
        "wait",
        "second",
        "coverage",
        "jest",
        "file-x",
        "file-y",
        "release"
      ]);
      expect(turn("pass", "first").log).toEqual([]);
    });

    it("lets go as soon as the last heavy step is done", () => {
      const { log } = turn("pass", "second");
      expect(log.slice(0, 5)).toEqual([
        "first",
        "wait",
        "second",
        "release",
        "coverage"
      ]);
    });

    it("keeps the one turn past a failed step, and lets go at the end", () => {
      const out = turn("fail", "second,files");
      expect(out.status).toBe(1);
      expect(out.log.filter((l) => l === "wait" || l === "release")).toEqual([
        "wait",
        "release"
      ]);
      expect(out.log.at(-1)).toBe("release");
    });

    it("runs no heavy step, and asks no second time, when the turn is refused", () => {
      const out = turn("pass", "second,files", { REFUSE: "3" });
      expect(out.status).toBe(1);
      expect(out.log).toEqual(["first", "wait", "release", "coverage", "jest"]);
      expect(out.stdout).toContain(
        "- files (2 files): the heavy lock wasn't got"
      );
      expect(record()).toBe(false);
    });

    it("past its time, joins the line again between two steps when others wait", () => {
      const { log } = turn("pass", "second,files", { TURN_MS: "0" });
      expect(log.filter((l) => !["coverage", "jest"].includes(l))).toEqual([
        "first",
        "wait",
        "waiting",
        "release",
        "wait",
        "second",
        "waiting",
        "release",
        "wait",
        "waiting",
        "release",
        "wait",
        "file-x",
        "waiting",
        "release",
        "wait",
        "file-y",
        "release"
      ]);
    });

    it("a piece's run lets a waiting job in after 4 minutes, a batch's doesn't yet", () => {
      const joinedAgain = (...argv) => {
        const { log } = turn(
          "pass",
          "second,files",
          { STEP_MINUTES: "4" },
          ...argv
        );
        fs.rmSync(path.join(work, ".git/ready"), {
          recursive: true,
          force: true
        });
        return log
          .slice(log.indexOf("second"), log.indexOf("file-x"))
          .includes("wait");
      };
      expect(joinedAgain("--piece")).toBe(true);
      expect(joinedAgain()).toBe(false);
    });

    it("past its time, keeps the turn while nobody waits", () => {
      const { log } = turn("pass", "second,files", {
        TURN_MS: "0",
        NOBODY: "1"
      });
      expect(log.filter((l) => l === "wait" || l === "release")).toEqual([
        "wait",
        "release"
      ]);
    });

    it("lets go when its reader goes away, as the lock is being taken", () => {
      const lockDir = path.join(root, "heavy.lock");
      const shell = `"${process.execPath}" "${path.join(root, "driver.js")}" "${path.join(ROOT, "scripts/ready.js")}" pass | head -c 1 >/dev/null`;
      for (let i = 0; i < 3; i++) {
        spawnSync("bash", ["-c", shell], {
          cwd: work,
          env: { ...own(), HEAVY: "first,second" },
          timeout: 60000
        });
        expect(fs.existsSync(lockDir)).toBe(false);
        fs.rmSync(path.join(work, ".git/ready"), {
          recursive: true,
          force: true
        });
      }
    });

    it("lets go if the lock script fails after taking it", () => {
      const stub = path.join(root, "lock.sh");
      const log = path.join(root, "log");
      fs.writeFileSync(
        stub,
        'echo "$1" >>"$LOCKLOG"\n[ "$1" != wait ] || exit 1\n'
      );
      drive("pass", {
        env: { LOCKSTUB: stub, LOCKLOG: log, HEAVY: "second" }
      });
      expect(fs.readFileSync(log, "utf8")).toContain("wait\nrelease\n");
    });

    it("lets go when a step throws", () => {
      const out = turn("throw", "second,files");
      expect(out.status).toBe(1);
      expect(out.log.slice(-1)).toEqual(["release"]);
    });

    it("says first what will run and what each took, and asks for nothing already proved", () => {
      const before = turn("part", "second,files");
      expect(before.stdout).toContain("- second, heavy: not timed yet");
      expect(before.stdout.indexOf("Will run:")).toBeLessThan(
        before.stdout.indexOf("RAN first")
      );
      const again = turn("pass", "second,files");
      expect(again.stdout).toContain("- files (1 files), heavy: not timed yet");
      expect(again.stdout).not.toContain("- second, heavy");
      expect(again.log).toEqual(["wait", "file-y", "release"]);
      change("fix");
      const after = turn("pass", "second,files");
      expect(after.stdout).toMatch(/- second, heavy: last time \d+ s\n/);
      expect(turn("pass", "second,files").log).toEqual([]);
    });
  });

  describe("the first group that fails ends the long ones (four failures waited three hours)", () => {
    const stub = () => {
      const lock = path.join(root, "lock.sh");
      const log = path.join(root, "log");
      fs.writeFileSync(
        lock,
        'echo "$1" >>"$LOCKLOG"\n[ "$1" != waiting ] || exit 1\n'
      );
      fs.rmSync(log, { force: true });
      return {
        env: { LOCKSTUB: lock, LOCKLOG: log, HEAVY: "second,files" },
        log: () => fs.readFileSync(log, "utf8").split("\n").filter(Boolean)
      };
    };
    const proved = () =>
      Object.keys(
        JSON.parse(
          fs.readFileSync(path.join(work, ".git/ready/units.json"), "utf8")
        ).units
      ).sort();

    it("skips them, says what was not run, lets go and records nothing", () => {
      const lock = stub();
      const out = drive("fail", { env: lock.env });
      expect(out.status).toBe(1);
      expect(out.stdout).not.toMatch(/RAN file-/);
      expect(out.stdout).toMatch(
        /Not run, as something above failed \(--keep-going runs them all\):\n\s+- files \(2 files\)/
      );
      expect(out.stdout).toContain('npm run ready -- --only "second"');
      // The quick groups still run, so one slip doesn't hide another.
      expect(out.stdout).toContain("RAN coverage");
      expect(out.stdout).toContain("RAN jest");
      expect(lock.log().filter((l) => /wait|release/.test(l))).toEqual([
        "wait",
        "release"
      ]);
      expect(record()).toBe(false);
      // What passed is kept, and nothing that was not run is.
      expect(proved()).toEqual([
        "coverage:coverage",
        "first:first",
        "jest:one",
        "jest:two"
      ]);
      const again = drive("pass", { env: stub().env });
      expect(again.stdout).toContain("RAN file-x");
      expect(again.stdout).not.toContain("RAN first");
      expect(record()).toBe(true);
    });

    it("takes no turn at all when a quick group failed before the first long one", () => {
      const lock = stub();
      // Neither of the two long ones after it, not only the first.
      const out = drive("fail", { env: { ...lock.env, HEAVY: "jest,files" } });
      expect(out.status).toBe(1);
      expect(out.stdout).not.toMatch(/RAN (jest|file-)/);
      expect(out.stdout).toMatch(/- jest \(1 files\)\n\s+- files \(2 files\)/);
      expect(lock.log()).not.toContain("wait");
    });

    it("stops when nothing had passed yet", () => {
      const out = drive("none-passed", { env: stub().env });
      expect(out.status).toBe(1);
      expect(out.stdout).not.toContain("RAN files");
      expect(out.stdout).toContain("- files");
    });

    it("stops a piece's run too", () => {
      const out = drive("fail", "--piece", { env: stub().env });
      expect(out.status).toBe(1);
      expect(out.stdout).not.toMatch(/RAN file-/);
    });

    it("runs them all with --keep-going, and still records nothing", () => {
      const out = drive("fail", "--keep-going", { env: stub().env });
      expect(out.status).toBe(1);
      expect(out.stdout).toContain("RAN file-y");
      expect(out.stdout).not.toContain("Not run, as");
      expect(record()).toBe(false);
    });
  });

  describe("after a fix to test files alone, what already passed stands", () => {
    const A = "x/__tests__/a.test.js";
    const B = "x/__tests__/b.test.js";
    const edit = (...changes) => {
      for (const file of changes) {
        fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
        fs.appendFileSync(path.join(work, file), "x\n");
      }
      git("add", "-A");
      git("commit", "-qm", "edit");
    };
    /** Which of the test files ran, and the exit code. */
    const ran = (...argv) => {
      const out = drive("tests", ...argv);
      return [
        [...out.stdout.matchAll(/^RAN unit-(\S+)/gm)].map((m) => m[1]),
        out.status
      ];
    };

    it("only the edited test runs, and the commit is recorded", () => {
      edit(A, B);
      expect(ran()).toEqual([[A, B], 0]);
      edit(A);
      expect(ran()).toEqual([[A], 0]);
      expect(record()).toBe(true);
    });

    it("everything, when anything else changed with it", () => {
      edit(A, B, "x/__tests__/data/d.js");
      ran();
      for (const other of ["x/__tests__/data/d.js", "x/a.js", "docs/x.md"]) {
        edit(A, other);
        expect([other, ran()]).toEqual([other, [[A, B], 0]]);
      }
    });

    it("everything, when a test is renamed, added or deleted", () => {
      edit(A, B);
      ran();
      const C = "x/__tests__/c.test.js";
      git("mv", B, C);
      git("commit", "-qm", "renamed");
      expect(ran()).toEqual([[A, C], 0]);
      edit(B);
      expect(ran()).toEqual([[A, B, C], 0]);
      git("rm", "-q", C);
      git("commit", "-qm", "deleted");
      expect(ran()).toEqual([[A, B], 0]);
    });

    it("a test that never passed always runs", () => {
      edit(A, B);
      expect(ran({ env: { FAILS: A } })).toEqual([[A, B], 1]);
      edit(B);
      expect(ran()).toEqual([[A, B], 0]);
    });

    it("the change as a whole still needs every test, though it only edits tests", () => {
      edit(A, B);
      git("push", "-q", "--no-verify", "origin", "main");
      edit(A);
      // Nothing has passed yet: B runs too.
      expect(ran()).toEqual([[A, B], 0]);
    });

    it("compares with the tree that passed, not with the commit before", () => {
      edit(A, B);
      ran();
      edit("x/a.js");
      edit(A);
      expect(ran()).toEqual([[A, B], 0]);
    });

    it("a --piece run picks as before", () => {
      edit(A, B);
      ran();
      edit(A);
      expect(ran("--piece")).toEqual([[A, B], 0]);
    });
  });

  it("reruns one check alone, which records no commit", () => {
    const out = drive("pass", "--only", "second");
    expect(out.status).toBe(0);
    expect(out.stdout).toContain("RAN second");
    expect(out.stdout).not.toContain("RAN first");
    expect(record()).toBe(false);
    expect(drive("pass", "--only", "nothing").status).toBe(2);
  });

  it("in a stack, checks only what is new above a piece that has passed", () => {
    git("switch", "-qc", "lower");
    change("low");
    git("switch", "-qc", "upper");
    change("high");
    const before = drive("pass", "--base", "lower");
    expect(before.status).toBe(2);
    expect(before.stdout).toContain("run npm run ready there first");
    // A quick run below leaves its long suites to GitHub, so nothing may stand on it.
    git("switch", "-q", "lower");
    expect(drive("pass", "--quick").status).toBe(0);
    git("switch", "-q", "upper");
    expect(drive("pass", "--base", "lower").status).toBe(2);
    git("switch", "-q", "lower");
    expect(drive("pass").status).toBe(0);
    git("switch", "-q", "upper");
    const out = drive("pass", "--base", "lower");
    expect(out.stdout).toContain("CHANGED high\n");
    expect(record()).toBe(true);

    // A fix low down is merged upward before anything runs above it, and is proved below first.
    git("switch", "-q", "lower");
    change("fix");
    git("switch", "-q", "upper");
    expect(drive("pass").stdout).toContain("git merge lower");
    git("merge", "-q", "--no-edit", "lower");
    expect(drive("pass").stdout).toContain("run npm run ready there first");

    // The coordinator's run on the top measures from main.
    const top = drive("fail", "--base", "main");
    expect(top.stdout).not.toContain("Stacked on");
  });

  it("records when everything passed, and doesn't run it twice", () => {
    expect(drive("pass").status).toBe(0);
    expect(record()).toBe(true);
    const again = drive("pass");
    expect(again.stdout).not.toContain("RAN");
    expect(again.stdout).toContain("Ready:");
  });

  it("records nothing after a failure, and reruns only what failed", () => {
    expect(drive("fail").status).toBe(1);
    expect(record()).toBe(false);
    const again = drive("pass");
    expect(again.stdout).toContain("RAN second");
    expect(again.stdout).not.toContain("RAN first");
  });

  it("records nothing for something this computer could run and didn't", () => {
    expect(drive("missing").status).toBe(1);
    expect(record()).toBe(false);
  });

  it("lists, and records past, a tool this computer doesn't have", () => {
    const out = drive("cannot");
    expect(out.stdout).toMatch(/Not checked here:\n\s+- second: no tool/);
    expect(record()).toBe(true);
  });

  it("refuses to run on packages that aren't the lockfile's", () => {
    change("package-lock.json");
    fs.writeFileSync(
      path.join(work, "package-lock.json"),
      JSON.stringify({ packages: { "node_modules/a": { version: "1.0.0" } } })
    );
    git("commit", "-qam", "lock");
    const out = drive("pass");
    expect(out.status).toBe(2);
    expect(out.stdout).toContain("npm ci");
    expect(out.stdout).not.toContain("RAN");
  });

  it("refuses a tree with changes of its own, or without main", () => {
    fs.writeFileSync(path.join(work, "b"), "b");
    expect(drive("pass").status).toBe(2);
    expect(record()).toBe(false);
    git("add", "-A");
    git("commit", "-qm", "b");
    git("push", "-q", "--no-verify", "origin", "main");
    git("reset", "-q", "--hard", "HEAD~1");
    expect(drive("pass").stdout).toContain("main isn't merged in");
  });
});

describe("CI-13: one clock, GitHub's, however the tests are run (2026-12-31)", () => {
  // Another zone, as the Mac's own is: the run itself has to put it right.
  const env = { ...process.env, TZ: "America/New_York", CI: "1" };
  const node = (...args) =>
    execFileSync(process.execPath, args, {
      cwd: ROOT,
      env,
      encoding: "utf8",
      timeout: 30000
    }).trim();

  it.each(
    fs.readdirSync(ROOT).filter((f) => /^jest\.[\w.]*config\.js$/.test(f))
  )("%s sets it for Jest and all it starts", (config) => {
    const code = `require("./${config}"); process.stdout.write(process.env.TZ)`;
    expect(node("-e", code)).toBe("UTC");
  });

  it("the online app's time limit sets it too, for the test and all it starts", () => {
    const offset =
      "process.stdout.write(`${new Date(0).getTimezoneOffset()} `)";
    const code = `${offset}; require("child_process").execFileSync(process.execPath, ["-e", ${JSON.stringify(offset)}], { stdio: "inherit" })`;
    expect(node("--import", "./cloudflare/test/limit.ts", "-e", code)).toBe(
      "0 0"
    );
  });
});
