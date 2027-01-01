const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const yaml = require("js-yaml");
const { createSeal } = require("./data/sealed-run");
const {
  categorize,
  unplaced,
  MIRRORED_SCREENS,
  APEX_READ_RESOURCES
} = require("../ci-pr-category");
const {
  MIRRORED_SCREENS: pairedWithApex,
  EXAMPLES_READ_BY
} = require("../ci-apex-tests");

const category = (files) => categorize(files).category;

describe("ci-pr-category", () => {
  it("names the same mirrored screens as ci-apex-tests", () => {
    expect([...MIRRORED_SCREENS].sort()).toEqual(
      Object.keys(pairedWithApex).sort()
    );
  });

  it("names the same shared examples as ci-apex-tests", () => {
    expect([...APEX_READ_RESOURCES].sort()).toEqual(
      Object.keys(EXAMPLES_READ_BY).sort()
    );
  });

  it("full: shared examples an Apex test reads, so that test runs", () => {
    for (const f of [
      "force-app/main/default/staticresources/SeatExamples.json",
      "force-app/main/default/staticresources/CellExamples.resource-meta.xml"
    ]) {
      expect(category([f])).toBe("full");
    }
    expect(
      category(["force-app/main/default/staticresources/SeatExamplesX.json"])
    ).toBe("screen");
  });

  it("screen: the connector's version, which the Connector static resource carries and the deploy builds", () => {
    expect(
      category(["connect/extension/version.json", "package-lock.json"])
    ).toBe("screen");
    expect(category(["connect/extension/manifest.json"])).toBe("screen");
  });

  it("docs: files the test org never sees", () => {
    expect(
      category([
        "docs/ci-setup.md",
        "README.md",
        "CLAUDE.md",
        ".claude/agents/x.md",
        "prototypes/a/b.cls",
        "jest/namespace.js"
      ])
    ).toBe("docs");
  });

  it("docs: the skills folders' steps and scripts, which the org check never runs", () => {
    expect(
      category([
        "skills/helper-brief/heavy-lock.sh",
        "skills/helper-brief/SKILL.md"
      ])
    ).toBe("docs");
    expect(
      category([
        "skills/helper-brief/heavy-lock.sh",
        "force-app/main/default/classes/SlotIds.cls"
      ])
    ).toBe("full");
    // The org check's own workflow and scripts name nothing in skills/, so this stays true.
    const root = path.join(__dirname, "../..");
    [
      ".github/workflows/ci-org.yml",
      "scripts/run-apex-tests.mjs",
      "scripts/ci-busy.js",
      "scripts/apex-coverage-floors-guard.js"
    ].forEach((file) =>
      expect(fs.readFileSync(path.join(root, file), "utf8")).not.toMatch(
        /\bskills\//
      )
    );
  });

  it("docs: the Rust core and the shared rulebook, which nothing deploys", () => {
    expect(
      category(["rulebook/cases/cells.json", "rulebook/js/adapter.js"])
    ).toBe("docs");
    expect(
      category([
        "core/Cargo.toml",
        "core/engine/src/cell.rs",
        "core/Cargo.lock"
      ])
    ).toBe("docs");
    expect(
      category([
        "core/engine/src/cell.rs",
        "rulebook/cases/cells.json",
        "force-app/main/default/classes/SlotIds.cls"
      ])
    ).toBe("full");
    // Its own checks' scripts, too.
    expect(category(["core/Cargo.lock", "scripts/engine-wasm-check.mjs"])).toBe(
      "docs"
    );
  });

  it("docs: our own scripts and the screens' and connector's tests, which the org never sees", () => {
    for (const f of [
      "scripts/ready.js",
      "scripts/ci-test-times.json",
      "scripts/renew-test-org.sh",
      "connect/__tests__/camp.test.js",
      "force-app/main/default/lwc/about/__tests__/about.test.js",
      "force-app/main/default/lwc/weekEditor/__tests__/weekEditor.test.js"
    ])
      expect([f, category([f])]).toEqual([f, "docs"]);
  });

  it("docs: cargo's settings, which nothing deploys", () => {
    expect(category([".cargo/config.toml"])).toBe("docs");
  });

  it("docs: the Cloudflare part, which Salesforce never gets", () => {
    expect(
      category([
        "cloudflare/src/worker.ts",
        "cloudflare/package-lock.json",
        "screens/records/records.ts"
      ])
    ).toBe("docs");
    expect(
      category([
        "cloudflare/src/worker.ts",
        "force-app/main/default/classes/SlotIds.cls"
      ])
    ).toBe("full");
  });

  it("screen: LWC bundles and static resources, with or without docs", () => {
    expect(category(["force-app/main/default/lwc/about/about.js"])).toBe(
      "screen"
    );
    expect(
      category(["force-app/main/default/lwc/about/about.css", "docs/a.md"])
    ).toBe("screen");
    expect(category(["connect/camp.js"])).toBe("screen");
    expect(
      category([
        "force-app/main/default/staticresources/SheetJS.resource-meta.xml"
      ])
    ).toBe("screen");
  });

  it("full: a screen whose rules Apex repeats (the Agent* classes act as the screen does)", () => {
    for (const f of [
      "force-app/main/default/lwc/weekEditor/weekEditor.js",
      "force-app/main/default/lwc/campSetup/campSetup.js",
      "force-app/main/default/lwc/program/program.html",
      "force-app/main/default/lwc/errors/errors.js"
    ]) {
      expect(category([f])).toBe("full");
    }
    expect(category(["force-app/main/default/lwc/weekEditorX/a.js"])).toBe(
      "screen"
    );
  });

  it("full: Apex, objects, fields, permission sets, tabs, apps", () => {
    for (const f of [
      "force-app/main/default/classes/Scheduler.cls",
      "force-app/main/default/triggers/WeekTrigger.trigger",
      "force-app/main/default/objects/Week__c/fields/StartDate__c.field-meta.xml",
      "force-app/main/default/permissionsets/Scheduler.permissionset-meta.xml",
      "force-app/main/default/tabs/Camp__c.tab-meta.xml",
      "force-app/main/default/applications/Camp_Scheduling.app-meta.xml",
      "force-app/main/default/flows/X.flow-meta.xml",
      "force-app/main/default/customMetadata/X.md-meta.xml"
    ]) {
      expect(category(["force-app/main/default/lwc/a/a.js", f])).toBe("full");
    }
  });

  it("docs: the other checks' own files, which the org job never reads", () => {
    for (const f of [
      ".github/workflows/ci.yml",
      ".github/workflows/ci-mac.yml",
      ".github/workflows/ci-mac-retry.yml",
      ".github/workflows/engine-proof.yml",
      ".github/workflows/walk-screens.yml",
      ".github/dependabot.yml",
      "package.json",
      "package-lock.json",
      "jest.harvest.config.js",
      "jest.differential.config.js",
      "scripts/ci-mac-retry.js",
      ".github/workflows/machine-mistakes.yml",
      "scripts/machine-mistakes.mjs",
      "scripts/old-name-allowlist.json",
      "scripts/__tests__/ci-busy.test.js"
    ]) {
      expect([f, category([f])]).toEqual([f, "docs"]);
      expect(category([f, "force-app/main/default/classes/SlotIds.cls"])).toBe(
        "full"
      );
    }
  });

  it("the org job installs packages only to build the connector's copy, and runs only the files that stay full", () => {
    // Why package.json and the other checks' files can be docs above: fails if that changes.
    const root = path.join(__dirname, "..", "..");
    const job = yaml.load(
      fs.readFileSync(path.join(root, ".github/workflows/ci-org.yml"), "utf8")
    ).jobs["scratch-org"];
    const ran = job.steps.map((s) => s.run || "").join("\n");
    // npm ci, for scripts/build-connect.js: what a package change alters there moves
    // connect/extension/version.json, which is not docs (connector-built.test.js).
    expect(ran).not.toMatch(/npm (run|test)|npm install(?! --global)|npx/);
    // Without install scripts, and before the login, with no sign-in in its environment (ci-org.yml says why).
    expect(ran.match(/npm ci.*/g)).toEqual(["npm ci --ignore-scripts"]);
    const build = job.steps.find((s) => /build-connect/.test(s.run || ""));
    expect(build.env).toBeUndefined();
    expect(build.run).not.toMatch(/\|\||continue-on-error/);
    expect(build["continue-on-error"]).toBeUndefined();
    expect([...new Set(ran.match(/scripts\/[\w.-]+\.m?js/g))]).toEqual([
      "scripts/build-connect.js",
      "scripts/run-apex-tests.mjs"
    ]);
    // "type" decides how Node reads the org job's own .js files.
    expect(require("../../package.json").type).toBeUndefined();
    const seen = new Set();
    const read = (file) => {
      if (seen.has(file)) return;
      seen.add(file);
      const text = fs.readFileSync(path.join(root, file), "utf8");
      for (const [, next] of text.matchAll(
        /(?:from |require\()"\.\/([\w.-]+)"/g
      )) {
        read(`scripts/${/\.m?js$/.test(next) ? next : `${next}.js`}`);
      }
    };
    read("scripts/run-apex-tests.mjs");
    read("scripts/build-connect.js");
    expect(seen.size).toBeGreaterThan(1);
    for (const f of seen) expect([f, category([f])]).toEqual([f, "full"]);
  });

  it("full: the org's workflow, scripts, project and org config", () => {
    for (const f of [
      ".github/workflows/ci-org.yml",
      ".github/workflows/something-new.yml",
      "scripts/run-apex-tests.mjs",
      "sfdx-project.json",
      "config/project-scratch-def.json",
      ".forceignore"
    ]) {
      expect(category(["docs/a.md", f])).toBe("full");
    }
  });

  it("full when in doubt: unknown paths and an empty list", () => {
    expect(category(["something-new.txt"])).toBe("full");
    expect(category(["force-app/main/default/lwc.cls"])).toBe("full");
    expect(category([])).toBe("full");
  });

  it("a new folder or file nobody placed is refused by lint, until it is placed", () => {
    expect(
      unplaced([
        "docs/a.md",
        "scripts/new.js",
        "connect/a.js",
        "force-app/main/default/flows/X.flow-meta.xml",
        "phone/app.ts",
        "deno.json",
        ".github/workflows/new.yml"
      ])
    ).toEqual(["phone/app.ts", "deno.json", ".github/workflows/new.yml"]);
  });

  it("names what made it full", () => {
    expect(categorize(["docs/a.md", "scripts/ci-busy.js"]).reason).toContain(
      "scripts/ci-busy.js"
    );
  });

  it("full: look-alike paths inside force-app, scripts or .github", () => {
    for (const f of [
      "force-app/main/default/classes/docs/X.cls",
      "force-app/main/default/classes/.vscode/X.cls",
      "nested/docs/x.cls",
      "force-app/main/default/classes/README.md",
      "force-app/main/default/classes/lwc/X.cls",
      "force-app/main/default/objects/lwc/fields/X__c.field-meta.xml",
      "force-app/main/default/classes/jest/X.cls",
      "force-app/main/default/classes/NOTICE",
      "force-app/prototypes/X.cls",
      "NOTICE.cls",
      "jest.config.js.cls",
      "force-app/main/default/classes/__tests__/x.cls",
      "scripts.js",
      "scripts/ci-once.js",
      "scripts/apex-coverage-floors.json",
      ".github/pull_request_template.cls"
    ]) {
      expect([f, category([f])]).toEqual([f, "full"]);
    }
  });
});

describe("ci-pr-category, run on a git repository", () => {
  const script = path.join(__dirname, "..", "ci-pr-category.js");
  let dir;
  let seal;
  const git = (...args) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
      { cwd: dir, stdio: "pipe", env: seal.env() }
    );
  const write = (f, text = "x") => {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  };
  const run = (base) =>
    execFileSync("node", [script, base], {
      cwd: dir,
      encoding: "utf8",
      stdio: "pipe",
      env: seal.env()
    });

  beforeEach(() => {
    // Git works on this folder only: a push, fetch or pull, or any other program, fails the test.
    seal = createSeal();
    seal.expectLocalGit();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "ci-pr-category-"));
    git("init", "-q", "-b", "main");
    write("force-app/main/default/classes/A.cls", "class A {}");
    git("add", "-A");
    git("commit", "-qm", "base");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git("switch", "-qc", "pr");
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    seal.finish();
  });

  it("an unknown base branch gives full", () => {
    write("docs/a.md");
    git("add", "-A");
    git("commit", "-qm", "docs");
    expect(run("no-such-branch")).toMatch(
      /^category=full\nreason=could not list the changed files/
    );
  });

  it("only what the pull request changed counts, not later changes on the base", () => {
    write("docs/a.md");
    git("add", "-A");
    git("commit", "-qm", "docs");
    git("switch", "-q", "main");
    write("force-app/main/default/classes/B.cls", "class B {}");
    git("add", "-A");
    git("commit", "-qm", "apex on main");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git("switch", "-q", "pr");
    expect(run("main")).toMatch(/^category=docs\n/);
  });

  it("moving an Apex class into docs/ counts the class it moved", () => {
    fs.mkdirSync(path.join(dir, "docs"));
    git("mv", "force-app/main/default/classes/A.cls", "docs/A.cls");
    git("commit", "-qm", "move");
    expect(run("main")).toMatch(
      /^category=full\nreason=.*force-app\/main\/default\/classes\/A\.cls/
    );
  });
});
