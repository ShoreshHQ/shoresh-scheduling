const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawn, spawnSync } = require("child_process");
const ready = require("../ready");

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
  const always = ["scripts/__tests__/s.test.js", "jest/__tests__/j.test.js"];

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

describe("CI-13: the Worker test files a change reaches", () => {
  const root = made_({
    "cloudflare/test/a.test.ts": 'import "../src/a.ts";',
    "cloudflare/test/b.test.ts": 'import { x } from "c/terms";',
    "cloudflare/test/reads.test.ts": "readdirSync(here)",
    "cloudflare/src/a.ts": 'import "../../screens/one.ts";',
    "cloudflare/src/lost.ts": "",
    "screens/one.ts": "",
    [`${LWC}/terms/terms.js`]: ""
  });
  const tests = ["a", "b", "reads"].map((n) => `cloudflare/test/${n}.test.ts`);
  const units = (...changed) =>
    [
      ...ready.workerUnits(changed, {
        root,
        tests,
        filter:
          /^(cloudflare|screens|core|force-app\/main\/default\/lwc\/terms)\//
      })
    ].sort();

  it("follows imports, c/ names among them, and always the tests that list folders", () => {
    expect(units("screens/one.ts")).toEqual([tests[0], tests[2]]);
    expect(units(`${LWC}/terms/terms.js`)).toEqual([tests[1], tests[2]]);
  });

  it("runs the whole suite for a file it can't place, or the core", () => {
    expect(units("cloudflare/src/lost.ts")).toEqual(tests);
    expect(units("core/engine/src/lib.rs")).toEqual(tests);
  });

  it("runs none for what CI's own filter leaves out", () => {
    expect(units("docs/x.md", "cloudflare/README.md")).toEqual([]);
  });
});

describe("CI-13: what can't alter a check's answer", () => {
  it("is a workflow, or a package.json whose scripts alone changed", () => {
    const files = [".github/workflows/ci.yml", "package.json", "a.js"];
    expect(ready.reaching(files, true)).toEqual(["a.js"]);
    expect(ready.reaching(files, false)).toEqual(["package.json", "a.js"]);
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
    const root = made_({
      "report.json": "{}",
      "a.test.js": "",
      "b.test.js": ""
    });
    const report = path.join(root, "report.json");
    const real = fs.realpathSync(root);
    fs.writeFileSync(
      report,
      JSON.stringify({
        testResults: [
          { name: path.join(real, "a.test.js"), status: "passed" },
          { name: path.join(real, "b.test.js"), status: "failed" }
        ]
      })
    );
    const units = ["a.test.js", "b.test.js"];
    expect(ready.jestPassed(report, units, root)).toEqual(["a.test.js"]);
    expect(ready.jestPassed(path.join(root, "no"), units, root)).toEqual([]);
  });
});

describe("CI-13: a change in screens/ or cloudflare/", () => {
  it("runs the whole types and lint commands", async () => {
    const ran = [];
    const ctx = {
      root: ROOT,
      seconds: [],
      filters: { core: ready.workflowFilter(ROOT, "core-changes") },
      reaching: (files) => files,
      sh: (cmd, args, options) => {
        ran.push(`${options?.cwd || "."}: ${cmd} ${args.join(" ")}`);
        return true;
      }
    };
    for (const file of ["screens/week/a.ts", "cloudflare/src/a.ts"]) {
      for (const piece of ready.pieces(ctx)) {
        if (!/^cloudflare (types|lint)$/.test(piece.kind)) continue;
        expect(piece.select([file]).size).toBe(1);
        await piece.run([piece.kind]);
      }
    }
    expect(ran).toEqual(
      expect.arrayContaining([
        "cloudflare: npm run types",
        "cloudflare: npm run lint"
      ])
    );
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
    expect(said).toContain("browser walk");
  });
});

describe("CI-13: when a pass is recorded", () => {
  // ready.main in a throwaway clone, with made-up pieces of work in place of the real ones.
  const DRIVER = `
    const ready = require(process.argv[2]);
    const mode = process.argv[3];
    let ctx;
    const make = () => (ctx = { tmp: require("fs").mkdtempSync(require("os").tmpdir() + "/d-"), filters: {}, kill: () => {} });
    const piece = (kind, run, more = {}) => ({ kind, run, select: () => new Set([kind]), here: () => "", ...more });
    const work = () => [
      piece("first", () => { console.log("RAN first"); return true; }),
      piece("second", async () => {
        console.log("RAN second");
        if (mode === "stop") await new Promise((r) => setTimeout(r, 60000));
        return mode !== "fail";
      }, mode === "cannot" ? { cannot: () => "no tool" } : mode === "missing" ? { here: () => "install it" } : {}),
      piece("files", (units) => {
        console.log("FILES " + units.join(",") + " CHANGED " + ctx.changed.join(","));
        return mode === "part" ? { ok: false, passed: ["one"] } : true;
      }, { select: () => new Set(["one", "two"]) })
    ];
    ready.main(process.argv.slice(4), process.cwd(), make, work).then((c) => process.exit(c));
  `;
  let root;
  let work;
  const env = {
    ...process.env,
    GIT_ALLOW_PROTOCOL: "file",
    GIT_CONFIG_GLOBAL: "/dev/null"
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
  const drive = (mode, ...argv) =>
    spawnSync(
      process.execPath,
      [
        path.join(root, "driver.js"),
        path.join(ROOT, "scripts/ready.js"),
        mode,
        ...argv
      ],
      {
        cwd: work,
        env,
        encoding: "utf8",
        timeout: 60000
      }
    );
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

  it("lists every failure with its command, and keeps what passed", () => {
    const out = drive("part");
    expect(out.status).toBe(1);
    expect(out.stdout).toContain("RAN second");
    expect(out.stdout).toContain('npm run ready -- --only "files"');
    expect(record()).toBe(false);
    const again = drive("pass");
    expect(again.stdout).toContain("FILES two ");
    expect(again.stdout).not.toContain("RAN");
    expect(record()).toBe(true);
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

  it("records nothing when stopped part way", async () => {
    const child = spawn(
      process.execPath,
      [
        path.join(root, "driver.js"),
        path.join(ROOT, "scripts/ready.js"),
        "stop"
      ],
      {
        cwd: work,
        env,
        timeout: 30000
      }
    );
    await new Promise((resolve) => {
      child.stdout.on(
        "data",
        (d) => String(d).includes("RAN second") && child.kill("SIGTERM")
      );
      child.on("exit", resolve);
    });
    expect(record()).toBe(false);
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
