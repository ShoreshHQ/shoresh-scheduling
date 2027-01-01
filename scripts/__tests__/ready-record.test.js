const fs = require("fs");
const os = require("os");
const path = require("path");
const yaml = require("js-yaml");
const record = require("../ready-record");
const ready = require("../ready");

// CI-15 (docs/ci-setup.md): a full check recorded on a commit stands in for GitHub's jobs that do
// the same. The list of what stands in for what is held here to the workflows and to ready.js.

const ROOT = path.join(__dirname, "../..");
const FLOWS = path.join(ROOT, ".github/workflows");
const load = (file) =>
  yaml.load(fs.readFileSync(path.join(FLOWS, file), "utf8"));
const flows = Object.fromEntries(
  fs.readdirSync(FLOWS).map((file) => [file, load(file)])
);
const starts = (flow) => Object.keys(flow.on);
/** The workflows a pull request starts, and those they call. */
const onPullRequest = Object.keys(flows).filter((file) =>
  starts(flows[file]).includes("pull_request")
);
const called = onPullRequest.flatMap((file) =>
  Object.values(flows[file].jobs)
    .filter((job) => job.uses)
    .map((job) => path.basename(job.uses))
);
const watched = [...onPullRequest, ...called];

/** Every job the record may leave out: [part, workflow, id, its entry]. */
const covered = Object.entries(record.PARTS).flatMap(([part, files]) =>
  Object.entries(files).flatMap(([file, jobs]) =>
    Object.entries(jobs).map(([id, job]) => [part, file, id, job])
  )
);
const skips = (part) => `!contains(needs.once.outputs.parts, '${part}')`;

describe("CI-15: the one list of what covers each job", () => {
  it("has every job a pull request starts, on one side only", () => {
    expect(watched).toEqual(
      expect.arrayContaining(["ci.yml", "ci-mac.yml", "ci-org.yml"])
    );
    for (const file of watched) {
      const sides = [
        ...covered.filter(([, f]) => f === file).map(([, , id]) => id),
        ...Object.keys(record.STAYS[file] || {})
      ];
      expect([file, sides.sort()]).toEqual([
        file,
        Object.keys(flows[file].jobs).sort()
      ]);
    }
    for (const [, file] of covered) expect(watched).toContain(file);
  });

  it.each(covered)(
    "%s: %s %s has its name and every one of its steps",
    (part, file, id, listed) => {
      const job = flows[file].jobs[id];
      expect(listed.name).toBe(job.name);
      // These carry files and tools, whatever job they are in.
      const carries =
        /^(actions\/(checkout|setup-node|setup-java|cache|upload-artifact|download-artifact)@|npm ci$)/;
      const steps = (job.steps || [])
        .map((step) => step.name || step.uses || step.run)
        .filter((name) => !carries.test(name));
      expect(Object.keys(listed.steps).sort()).toEqual(steps.sort());
    }
  );

  it("leaves a job out only for its own part, and never one that stays", () => {
    for (const [part, file, id] of covered) {
      if (file === "walk-screens.yml") continue; // called by real-screens, which says it
      const { needs, if: when } = flows[file].jobs[id];
      expect([id, [needs].flat()]).toEqual([
        id,
        expect.arrayContaining(["once"])
      ]);
      expect([id, when]).toEqual([id, expect.stringContaining(skips(part))]);
      expect(when.match(/outputs\.parts/g)).toHaveLength(1);
      expect(when).not.toContain("||");
    }
    for (const [file, jobs] of Object.entries(record.STAYS)) {
      for (const id of Object.keys(jobs)) {
        expect(flows[file].jobs[id].if || "").not.toContain("outputs.parts");
      }
    }
  });

  it("names checks ready really has, each able to say it passed whole", () => {
    const ctx = ready.context(ROOT, "HEAD", "");
    try {
      const kinds = ready.pieces(ctx);
      for (const part of Object.keys(record.PARTS)) {
        expect(record.checksFor(part)).not.toEqual([]);
        for (const kind of record.checksFor(part)) {
          const piece = kinds.find((p) => p.kind === kind);
          expect([kind, [...(piece?.all() || [])].length > 0]).toEqual([
            kind,
            true
          ]);
        }
      }
    } finally {
      fs.rmSync(ctx.tmp, { recursive: true, force: true });
    }
  });

  it("measures here every engine jest.config.js holds to a line, and holds every one it measures", () => {
    const { coverageThreshold, collectCoverageFrom } = jest.requireActual(
      "../../jest.config.js"
    );
    const held = Object.keys(coverageThreshold);
    expect(
      collectCoverageFrom.map((glob) => `./${path.dirname(glob)}/`)
    ).toEqual(held);
    expect(
      record.checksFor("jest").filter((kind) => kind.startsWith("coverage:"))
    ).toEqual(held.map((folder) => `coverage:${path.basename(folder)}`));
  });

  it("no part's name is inside another's, so GitHub's `contains` can't confuse them", () => {
    const parts = Object.keys(record.PARTS);
    for (const a of parts)
      expect(parts.filter((b) => b.includes(a))).toEqual([a]);
  });
});

describe("every check there is is run", () => {
  // check:aura-inputs and check:refusal-advice were in neither (found 2027-01-01).
  it("by lint or by GitHub, in seconds, not only by a test that may look at made-up code", () => {
    const { scripts } = JSON.parse(
      fs.readFileSync(path.join(ROOT, "package.json"), "utf8")
    );
    const steps = flows["ci.yml"].jobs;
    const github = Object.values(steps)
      .flatMap((job) => (job.steps || []).map((step) => step.run || ""))
      .join("\n");
    const checks = Object.keys(scripts).filter((n) => n.startsWith("check:"));
    expect(checks.length).toBeGreaterThan(10);
    const unrun = checks.filter(
      (name) =>
        !scripts.lint.split(" && ").includes(scripts[name]) &&
        !new RegExp(`npm run ${name}(?![\\w:-])`).test(github)
    );
    expect(unrun).toEqual([]);
  });

  it("and lint reads every script, with no list of folders to fall off", () => {
    const { scripts } = require("../../package.json");
    expect(scripts.lint).toMatch(/^eslint --max-warnings 0 \. && /);
  });
});

describe("no job can hang for GitHub's own six hours", () => {
  it("each has a time limit of its own (11 had none, 2027-01-01)", () => {
    const without = Object.entries(flows).flatMap(([file, { jobs }]) =>
      Object.entries(jobs)
        .filter(([, job]) => !job.uses && !job["timeout-minutes"])
        .map(([id]) => `${file} ${id}`)
    );
    expect(without).toEqual([]);
  });
});

describe("CI-15: the workflows around it", () => {
  it("a branch pushed before its record starts nothing", () => {
    for (const [file, flow] of Object.entries(flows)) {
      for (const event of ["create", "status", "delete", "pull_request_target"])
        expect([file, starts(flow)]).not.toEqual([
          file,
          expect.arrayContaining([event])
        ]);
      if (starts(flow).includes("push"))
        expect([file, flow.on.push]).toEqual([file, { branches: ["main"] }]);
    }
  });

  it("nightly and by-hand runs never ask, so they run whole", () => {
    for (const file of ["ci.yml", "ci-mac.yml"]) {
      expect(starts(flows[file])).toEqual(
        expect.arrayContaining(["schedule", "workflow_dispatch"])
      );
      for (const step of flows[file].jobs.once.steps) {
        expect(step.if).toBe(
          "github.event_name == 'push' || github.base_ref == 'main'"
        );
      }
    }
  });
});

describe("CI-15: the status's words", () => {
  const all = {
    tree: "a".repeat(40),
    main: "b".repeat(40),
    parts: Object.keys(record.PARTS)
  };

  it("fit GitHub's limit and read back the same", () => {
    expect(record.describe(all).length).toBeLessThanOrEqual(140);
    expect(record.parse(record.describe(all))).toEqual(all);
  });

  it("mean nothing in any other form", () => {
    const good = record.describe({ ...all, parts: ["jest", "walk"] });
    for (const text of [
      undefined,
      "",
      "All good",
      good.replace("ready1", "ready2"),
      good.replace("walk", "wal"),
      good.replace("walk", "toString"),
      `${good}  `,
      `x${good}`,
      `${good}\nskip=yes`,
      good.replace(/: .*/, ": "),
      good.slice(1)
    ]) {
      expect([text, record.parse(text)]).toEqual([text, null]);
    }
  });

  it("trusts product code, its tests and words, and nothing it doesn't know", () => {
    const never = [
      ...["package.json", "package-lock.json", "cloudflare/package.json"],
      ...["cloudflare/package-lock.json", "screens/package.json"],
      ...["eslint.config.js", "cloudflare/eslint.config.mjs", ".prettierrc"],
      ...["cloudflare/tsconfig.json", "cloudflare/tsconfig.screens.json"],
      ...["code-analyzer.yml", "core/build-wasm.sh", "core/Cargo.toml"],
      ...["core/engine/Cargo.toml", "core/rust-toolchain.toml"],
      ...["core/clippy.toml", ".cargo/config.toml", ".github/workflows/ci.yml"],
      ...["skills/helper-brief/heavy-lock.sh", "scripts/wording.js"],
      ...["cloudflare/local/server.ts", "sfdx-project.json"],
      ...["scripts/old-name-allowlist.json", "scripts/ready.js"],
      ...[
        "scripts/ci-once.js",
        "scripts/ready-record.js",
        "scripts/ci-split.js"
      ],
      ...["scripts/ready-publish.js", "scripts/ci-test-files.sh"],
      ...["new-tool.js", "tools/x.ts", "force-app/.eslintrc", "docs/x.js"],
      ...["connect/jest.config.js", "cloudflare/new.ts", "MENU.mdx"]
    ];
    for (const file of never)
      expect([file, record.trusted(file)]).toEqual([file, false]);
    for (const file of [
      "force-app/main/default/classes/A.cls",
      "force-app/main/default/lwc/barNote/__tests__/barNote.test.js",
      "connect/week.js",
      "connect/extension/version.json",
      "screens/week/days.ts",
      "rulebook/cases/runs.json",
      "core/engine/src/steps.rs",
      "core/engine/tests/rulebook.rs",
      "cloudflare/src/page/page.ts",
      "cloudflare/app/test/walk.test.ts",
      "cloudflare/test/kept-camp.test.ts",
      "docs/samples/import/x.xlsx",
      "docs/ci-setup.md",
      "skills/helper-brief/helper-rules.md",
      "CHANGELOG.md",
      "NOTICE",
      "scripts/ci-test-times.json"
    ])
      expect([file, record.trusted(file)]).toEqual([file, true]);
  });

  it("trusts no file a test runner loads round the tests", () => {
    const files = new Set();
    const load = (file) => {
      if (files.has(file)) return;
      files.add(file);
      // What it takes in is the product it builds, not something round the tests.
      if (file === "scripts/build-connect.js") return;
      const text = fs.readFileSync(path.join(ROOT, file), "utf8");
      for (const [, next] of text.matchAll(
        /(?:require\(|import |from )\s*["'](\.[^"']+)["']/g
      )) {
        const found = path.posix.join(path.posix.dirname(file), next);
        load(fs.existsSync(path.join(ROOT, found)) ? found : `${found}.js`);
      }
    };
    const app = JSON.parse(
      fs.readFileSync(path.join(ROOT, "cloudflare/package.json"), "utf8")
    ).scripts;
    for (const script of [app.test, app["app:test"]]) {
      for (const [, file] of script.matchAll(/--(?:require|import) (\S+)/g))
        load(path.posix.join("cloudflare", file));
    }
    for (const name of ["jest.config.js", "jest.namespaced.config.js"]) {
      load(name);
      for (const value of Object.values(
        require(path.join(ROOT, name))
      ).flat()) {
        const found = /^<rootDir>\/([^*]+\.js)$/.exec(value);
        if (found) load(found[1]);
      }
    }
    expect([...files]).toEqual(
      expect.arrayContaining([
        "skills/helper-brief/in-turn.js",
        "cloudflare/test/limit.ts",
        "jest/build-connector.js",
        "jest/sa11y-setup.js"
      ])
    );
    expect([...files].filter(record.trusted)).toEqual([]);
  });
});

describe("CI-15: ready does here what the jobs it stands in for do", () => {
  const made = [];
  const kinds = (body = "") => {
    const ctx = ready.context(ROOT, "HEAD", body);
    made.push(ctx.tmp);
    return ready.pieces(ctx);
  };
  afterAll(() =>
    made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }))
  );
  const of = (all, kind) => all.find((p) => p.kind === kind);

  it("scans with GitHub's own version of Code Analyzer, or not at all", () => {
    const install = flows["ci.yml"].jobs["code-analyzer"].steps.find(
      (s) => s.id === "install-sf"
    ).run;
    const pin = ready.analyzerPin(ROOT);
    expect(install).toContain(`code-analyzer@${pin}`);
    const has = (version) =>
      ready.analyzerInstalled(() => `code-analyzer ${version} (x)\n`, pin);
    expect([has(pin), has("0.0.1"), has(`${pin}1`)]).toEqual([
      true,
      false,
      false
    ]);
  });

  it("a guard passed on the pull request's text is not the record's", () => {
    const guard = "old-name allowlist only shrinks";
    expect(of(kinds(), guard)).toBeDefined();
    const all = kinds("Old-name allowlist widened: a b (c)");
    expect(of(all, guard)).toBeUndefined();
    expect(all.some((p) => p.kind.startsWith("old-name allowlist"))).toBe(true);
  });

  it("everything runs in GitHub's time zone", async () => {
    const ctx = ready.context(ROOT, "HEAD", "");
    made.push(ctx.tmp);
    const code = "process.exit(process.env.TZ === 'UTC' ? 0 : 1)";
    expect(await ctx.sh("node", ["-e", code])).toBe(true);
  });

  const suites = [
    ["jest", "scripts/__tests__/ready.test.js"],
    ["jest as if namespaced", "scripts/__tests__/ready.test.js"],
    ["coverage:engine"],
    ["worker", "cloudflare/test/a.test.ts"],
    ["walk", "cloudflare/app/test/a.test.ts"],
    ["cargo test"]
  ];
  it.each(suites)(
    "%s: a run that ends well with no report of its own proves nothing",
    async (kind, unit = kind) => {
      const answer = await ready.runPiece(
        of(kinds(), kind),
        [unit],
        async () => true
      );
      expect(answer).toEqual({ ok: false, passed: [] });
    }
  );

  it("a Jest run that ends well but reports one file of two proves one", async () => {
    const units = [
      "connect/__tests__/a.test.js",
      "connect/__tests__/b.test.js"
    ];
    const sh = async (cmd, args) => {
      const out = args.find((a) => a.startsWith("--outputFile="));
      fs.writeFileSync(
        out.slice("--outputFile=".length),
        JSON.stringify({
          testResults: [
            {
              name: path.join(ROOT, units[0]),
              status: "passed",
              assertionResults: [{ status: "passed" }]
            }
          ]
        })
      );
      return true;
    };
    expect(await ready.runPiece(of(kinds(), "jest"), units, sh)).toEqual({
      ok: false,
      passed: [units[0]]
    });
  });

  // The real runner, on a small app. Node files a group under the file that wrote it, here a helper.
  const alone = 'import test from "node:test"; test("x", () => {});';
  const grouped = (body, mine = 'it("mine", () => {});') =>
    `import { it } from "node:test"; import { group } from "./group.ts"; group(() => { ${mine} }, () => { ${body} });`;
  it.each([
    ["its test passes", "", alone, true],
    ["the file round it ends every process", "process.exit(0);", alone, false],
    [
      "the file round it ends only the test's own process",
      "if (process.env.NODE_TEST_CONTEXT) process.exit(0);",
      alone,
      false
    ],
    // GitHub's proof names a helper's tests as a file it doesn't know; the walks have no such proof.
    ["a helper groups its tests", "", grouped(""), false],
    ["a helper groups a walk's tests", "", grouped(""), true, "walk"],
    ["the helper's own test fails", "", grouped("throw 1;"), false, "walk"],
    ["only the helper has a test", "", grouped("", ""), false, "walk"],
    [
      "its only test is skipped",
      "",
      alone.replace('"x",', '"x", { skip: "why" },'),
      false
    ],
    [
      "its only test is still to do",
      "",
      alone.replace('"x",', '"x", { todo: true },'),
      false
    ],
    [
      "one of its tests is skipped",
      "",
      `${alone} test.skip("y", () => {});`,
      true
    ]
  ])(
    "a test of the online app, when %s",
    async (_, code, test, ok, kind = "worker") => {
      const root = fs.realpathSync(
        fs.mkdtempSync(path.join(os.tmpdir(), "round-"))
      );
      made.push(root);
      const reporter = "scripts/ci-node-test-reporter.mjs";
      for (const dir of ["scripts", "cloudflare/test"])
        fs.mkdirSync(path.join(root, dir), { recursive: true });
      fs.copyFileSync(path.join(ROOT, reporter), path.join(root, reporter));
      fs.writeFileSync(path.join(root, "cloudflare/test/limit.ts"), code);
      fs.writeFileSync(
        path.join(root, "cloudflare/test/group.ts"),
        'import { describe, it } from "node:test"; export const group = (define, own) => describe("g", () => { define(); it("own", own); });'
      );
      fs.writeFileSync(path.join(root, "cloudflare/test/a.test.ts"), test);
      const tmp = path.join(root, "tmp");
      fs.mkdirSync(tmp);
      const piece = of(
        ready.pieces({ root, tmp, seconds: [], filters: {} }),
        kind
      );
      const unit = "cloudflare/test/a.test.ts";
      const { sh } = ready.runner(root);
      const answer = await ready.runPiece(
        { ...piece, steps: () => [] },
        [unit],
        sh
      );
      expect(answer).toEqual({ ok, passed: ok ? [unit] : [] });
    }
  );

  it("cargo's tests count when as many passed as it lists, and some are", () => {
    const list = "a::b: test\nc: test\n\n2 tests, 0 benchmarks\n";
    const ran = (passed, ignored) =>
      `test result: ok. ${passed} passed; 0 failed; ${ignored} ignored; 0 measured; 0 filtered out; finished in 0.01s\n`;
    expect(ready.cargoPassed(list, ran(1, 0) + ran(1, 0))).toBe(true);
    expect(ready.cargoPassed(list, ran(1, 1))).toBe(true);
    expect(ready.cargoPassed(list, ran(1, 0))).toBe(false);
    expect(ready.cargoPassed("", "")).toBe(false);
    expect(ready.cargoPassed(list, "")).toBe(false);
  });

  it("each check GitHub makes only against main is proved for that main alone", () => {
    const job = flows["ci.yml"].jobs["code-analyzer"];
    const against = job.steps
      .filter((s) => /pull_request/.test(s.if || ""))
      .map((s) => record.PARTS.files["ci.yml"]["code-analyzer"].steps[s.name]);
    expect(against.length).toBeGreaterThan(3);
    const all = kinds();
    expect(all.filter((p) => p.proof !== p.kind).map((p) => p.kind)).toEqual(
      expect.arrayContaining(against)
    );
    for (const kind of against)
      expect(of(all, kind).proof).toBe(`${kind}@HEAD`);
  });

  it("only words count as words: a script beside them doesn't", () => {
    const all = kinds();
    for (const kind of ["jest as if namespaced", "coverage:engine"]) {
      const pick = (f) => of(all, kind).select([f]).size > 0;
      expect([kind, pick("skills/helper-brief/in-turn.js")]).toEqual([
        kind,
        true
      ]);
      expect([kind, pick("skills/helper-brief/helper-rules.md")]).toEqual([
        kind,
        false
      ]);
    }
  });

  it("the online app's checks start with nothing built before, as on GitHub", () => {
    const all = kinds();
    for (const kind of [
      "worker",
      "walk",
      "cloudflare types",
      "cloudflare lint"
    ]) {
      const [cmd, args] = of(all, kind).steps(["x"])[0];
      expect([kind, cmd, args.slice(0, 2)]).toEqual([
        kind,
        "git",
        ["clean", "-fdXq"]
      ]);
      // Never the build an online update is made from.
      expect(args.join(" ")).not.toContain("built-app");
    }
  });

  it("a sample the tests read counts as more than words", () => {
    const all = kinds();
    for (const kind of ["jest as if namespaced", "coverage:importEngine"]) {
      const pick = (f) => of(all, kind).select([f]).size;
      expect([kind, pick("docs/samples/import/x.xlsx") > 0]).toEqual([
        kind,
        true
      ]);
      expect([kind, pick("docs/x.md")]).toEqual([kind, 0]);
    }
  });

  it("a root script changed alone still runs the Worker's tests, as on GitHub", () => {
    expect(of(kinds(), "worker").select(["package.json"]).size).toBeGreaterThan(
      50
    );
  });

  // The comparison as ready runs it, on a small repository. Like the real one, its Jest takes
  // every .js file in a __tests__ folder, and *.test.js anywhere.
  it("a file Jest takes for a test and git's listing doesn't fails here, as on GitHub, through the same script", () => {
    const { execFileSync, spawnSync } = require("child_process");
    const root = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "found-"))
    );
    made.push(root);
    const write = (file, text = "") => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), text);
    };
    for (const file of ["ci-split.js", "ci-test-files.sh"]) {
      const from = path.join(ROOT, "scripts", file);
      if (fs.existsSync(from)) write(`scripts/${file}`, fs.readFileSync(from));
    }
    write(
      "cloudflare/package.json",
      JSON.stringify({
        scripts: {
          test: 'node --test "test/*.test.ts"',
          "app:test": 'node --test "app/test/*.test.ts"'
        }
      })
    );
    write("cloudflare/test/a.test.ts");
    write("cloudflare/app/test/a.test.ts");
    write("scripts/__tests__/a.test.js");
    write(
      "node_modules/.bin/sfdx-lwc-jest",
      `#!/bin/sh\nfind "${root}/scripts" -path "*/__tests__/*.js" -o -name "*.test.js"\n`
    );
    fs.chmodSync(path.join(root, "node_modules/.bin/sfdx-lwc-jest"), 0o755);
    write(".gitignore", "node_modules\n");
    const git = (...args) => execFileSync("git", args, { cwd: root });
    git("init", "-q");
    git("add", "-A");
    const compare = () =>
      of(kinds(), "every test file is found")
        .steps(["x"])
        .map(([cmd, args, { env }]) => {
          const out = spawnSync(cmd, args, {
            cwd: root,
            env: { ...process.env, ...env },
            encoding: "utf8",
            timeout: 30000
          });
          return [out.status, out.stdout + out.stderr];
        });
    expect(compare()).toEqual([
      [0, expect.stringContaining("jest: both listings")],
      [0, expect.stringContaining("cloudflare: both listings")],
      [0, expect.stringContaining("walk: both listings")]
    ]);
    // Outside __tests__ a test still runs, and both lists have it.
    write("scripts/foo.test.js");
    git("add", "-A");
    expect(compare()[0][0]).toBe(0);
    write("scripts/__tests__/helper.js");
    git("add", "-A");
    expect(compare()[0]).toEqual([
      1,
      expect.stringContaining("scripts/__tests__/helper.js is listed by")
    ]);
    // GitHub's gathering jobs list the files by that script too, and by nothing else.
    for (const [file, job, suite] of [
      ["ci.yml", "jest", "jest"],
      ["ci.yml", "cloudflare", "cloudflare"],
      ["walk-screens.yml", "walked", "walk"]
    ]) {
      const step = flows[file].jobs[job].steps.find(
        (s) => s.name === "Every test file ran in exactly one part"
      );
      expect(step.run).toContain(`bash scripts/ci-test-files.sh ${suite} >`);
      expect(step.run).not.toMatch(/git ls-files|\bls /);
    }
  });

  it("scans the connector when Code Analyzer's own settings change, in a piece too", () => {
    const ctx = ready.context(ROOT, "HEAD", "");
    made.push(ctx.tmp);
    ctx.piece = true;
    const scan = of(ready.pieces(ctx), "Code Analyzer on the connector");
    const picks = (file) => scan.select([file]).size;
    expect(
      ["code-analyzer.yml", "connect/week.js", "docs/x.md"].map(picks)
    ).toEqual([1, 1, 0]);
  });

  it("starts sf the way GitHub's connector job does, in a piece too", async () => {
    const ctx = ready.context(ROOT, "HEAD", "");
    made.push(ctx.tmp);
    ctx.piece = true;
    const start = of(ready.pieces(ctx), "the connector starts sf");
    expect(start.select(["connect/client.js"]).size).toBe(1);
    const [[cmd, [flag, code]]] = start.steps(["x"]);
    const theirs = flows["ci-mac.yml"].jobs.connector.steps.at(-1).run;
    const plain = (text) => text.replace(/\s+/g, "");
    expect([cmd, flag]).toEqual(["node", "-e"]);
    expect(plain(theirs)).toBe(plain(`node -e "${code}"`));
  });

  it("finds a code file git ignores, and not what a build leaves", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ignored-"));
    made.push(root);
    const git = (...args) =>
      require("child_process").execFileSync("git", args, { cwd: root });
    git("init", "-q");
    const write = (file, text = "") => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), text);
    };
    write(
      ".gitignore",
      "coverage/\nbuilt/\nnode_modules\ntarget/\n.DS_Store\n"
    );
    for (const file of [
      "cloudflare/node_modules/a/x.js",
      "cloudflare/app/built/x.js",
      "core/target/x",
      "connect/.DS_Store",
      "coverage/x"
    ])
      write(file);
    for (const dir of ["cloudflare/app", "core", "connect", "scripts"])
      write(`${dir}/kept.js`);
    git("add", "-A");
    expect(ready.unseenByGit(root)).toEqual([]);
    write("scripts/coverage/read.js");
    expect(ready.unseenByGit(root)).toEqual(["scripts/coverage/"]);
  });
});

describe("CI-15: a step that changes what it runs is noticed", () => {
  // Only names are listed, so a step could keep its name and do more. When this fails: make
  // ready.js do what the changed step now does (or move the job to STAYS), then put the new value.
  const SEEN = "1319513a894db124";

  it("holds the covered steps, and the scripts they call, as last compared with ready.js", () => {
    const steps = covered.map(([, file, id]) => {
      const { env, steps: all } = flows[file].jobs[id];
      return [file, id, env, all?.map((s) => [s.name, s.run, s.env, s.if])];
    });
    const scripts = (dir) =>
      JSON.parse(fs.readFileSync(path.join(ROOT, dir, "package.json"), "utf8"))
        .scripts;
    const root = scripts(".");
    const app = scripts("cloudflare");
    const called = [
      root["test:unit:namespaced"],
      ...["app:test", "test"].map((name) => app[name])
    ];
    const now = require("crypto")
      .createHash("sha256")
      .update(JSON.stringify([steps, called]))
      .digest("hex")
      .slice(0, 16);
    expect(now).toBe(SEEN);
  });
});
