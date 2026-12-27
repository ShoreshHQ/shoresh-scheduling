/**
 * The connector's copy (force-app/.../staticresources/Connector/) is built, not kept in git
 * (scripts/build-connect.js). What goes to Salesforce must never be an empty or old one: every
 * way of deploying builds first, and a deploy from a tree that wasn't built stops, since the
 * resource's meta file stays in git and sf refuses a StaticResource with no content.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const yaml = require("js-yaml");
const path = require("path");

const ROOT = path.resolve(__dirname, "../..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const FOLDER = "force-app/main/default/staticresources/Connector";

// Every file that deploys to an org or makes a package, and the text that builds the copy first.
// A new one fails the last test until it is here, built the same way.
const DEPLOYS = {
  ".github/workflows/ci-org.yml": "node scripts/build-connect.js",
  "scripts/try-in-test-org.sh": "node scripts/build-connect.js",
  "scripts/break-rebuild/lib.js": "ensureConnector()",
  ".claude/rules/apex.md": "node scripts/build-connect.js && sf project deploy",
  "docs/adr/0009-namespace-safe-names.md":
    "node scripts/build-connect.js && sf package version create",
  "README.md": "node scripts/build-connect.js"
};
// Every form of a deploy, a validation or a package version, in a command or a list of arguments.
const DEPLOY_FORMS =
  /project\s+deploy\s+(start|validate|quick|preview)|package\s+version\s+create|"project",\s*"deploy"|"package",\s*"version",\s*"create"/;

describe("the connector's copy is built, not committed", () => {
  it("nothingBuiltIsInGit: git holds none of the folder, and ignores it", () => {
    const tracked = execFileSync("git", ["ls-files", "--", FOLDER], {
      cwd: ROOT,
      encoding: "utf8"
    });
    expect(tracked).toBe("");
    const ignored = execFileSync(
      "git",
      ["check-ignore", `${FOLDER}/connector.js`],
      { cwd: ROOT, encoding: "utf8" }
    );
    expect(ignored.trim()).toBe(`${FOLDER}/connector.js`);
    // The meta file stays: without it a deploy would skip the resource without a word.
    expect(fs.existsSync(path.join(ROOT, `${FOLDER}.resource-meta.xml`))).toBe(
      true
    );
  });

  it("everyDeployBuildsFirst: CI's deploy, the by-hand scripts and the rule's command each build the copy before they deploy", () => {
    for (const [file, builds] of Object.entries(DEPLOYS)) {
      const text = read(file);
      const at = text.indexOf(builds);
      expect([file, at]).not.toEqual([file, -1]);
      const deploy = text.search(DEPLOY_FORMS);
      // README only mentions the package step; the others deploy after they build.
      expect([
        file,
        deploy === -1 || at < deploy || file === "README.md"
      ]).toEqual([file, true]);
    }
  });

  it("theBuildCannotBeSkipped: no `|| true`, continue-on-error or other way past a failed build, in CI or the scripts", () => {
    const workflow = yaml.load(read(".github/workflows/ci-org.yml"));
    const step = workflow.jobs["scratch-org"].steps.find((s) =>
      /build-connect/.test(s.run || "")
    );
    expect(step.run).not.toMatch(/\|\||;\s*$|set \+e/m);
    expect(step["continue-on-error"]).toBeUndefined();
    expect(step.run.indexOf("npm ci")).toBeLessThan(
      step.run.indexOf("build-connect")
    );
    // The deploy in break-rebuild builds inside its own function, before its command.
    const lib = read("scripts/break-rebuild/lib.js");
    const body = lib.slice(lib.indexOf("function deployBranch()"));
    expect(body.indexOf("ensureConnector()")).toBeGreaterThan(-1);
    expect(body.indexOf("ensureConnector()")).toBeLessThan(
      body.indexOf('"deploy"')
    );
    // The by-hand scripts stop on a failed build (set -e, or an explicit exit).
    const hand = read("scripts/try-in-test-org.sh");
    expect(hand).toMatch(/set -euo pipefail/);
    expect(hand).toMatch(
      /if ! node scripts\/build-connect\.js[^\n]*; then[\s\S]*?exit 1/
    );
  });

  it("theVersionGuardRunsInCi: pull requests are held to connect/extension/version.json only going up with what ships", () => {
    const text = read(".github/workflows/ci.yml");
    // Against the merge's own first parent, not the base branch as it is now.
    expect(text).toMatch(/base="\$GITHUB_SHA\^1"/);
    expect(text).toMatch(/git show "\$base:connect\/extension\/version\.json"/);
    expect(text).toMatch(
      /node "\$guard" "\$RUNNER_TEMP\/base-version\.json" connect\/extension\/version\.json/
    );
  });

  it("noOtherWayToDeploy: nothing else in the scripts, workflows, docs or package.json deploys or makes a package version", () => {
    const files = execFileSync(
      "git",
      [
        "ls-files",
        "scripts",
        "skills",
        ".github",
        ".claude/rules",
        ".claude/agents",
        "docs",
        "README.md",
        "package.json"
      ],
      { cwd: ROOT, encoding: "utf8" }
    )
      .split("\n")
      .filter((f) => f && !f.includes("__tests__") && !DEPLOYS[f]);
    const deploying = files.filter((f) => DEPLOY_FORMS.test(read(f)));
    expect(deploying).toEqual([]);
  });
});
