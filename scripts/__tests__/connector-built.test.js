/**
 * The connector's copy (force-app/.../staticresources/Connector/) is built, not kept in git
 * (scripts/build-connect.js). What goes to Salesforce must never be an empty or old one: every
 * way of deploying builds first, and a deploy from a tree that wasn't built stops, since the
 * resource's meta file stays in git and sf refuses a StaticResource with no content.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "../..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const FOLDER = "force-app/main/default/staticresources/Connector";

// Every file in the repo that deploys to an org, and what it builds with first. A new one fails
// the last test until it is here, built the same way.
const DEPLOYS = {
  ".github/workflows/ci-org.yml": "node scripts/build-connect.js",
  "scripts/try-in-test-org.sh": "node scripts/build-connect.js",
  "scripts/break-rebuild/lib.js": "ensureConnector()",
  ".claude/rules/apex.md": "node scripts/build-connect.js && sf project deploy"
};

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
      if (file.endsWith("ci-org.yml")) {
        expect(text.indexOf("npm ci")).toBeGreaterThan(-1);
        expect(text.indexOf("npm ci")).toBeLessThan(
          text.indexOf("sf project deploy start")
        );
      }
      const deploy = text.search(/project deploy|"deploy",/);
      expect([file, at < deploy || file.endsWith("apex.md")]).toEqual([
        file,
        true
      ]);
    }
  });

  it("noOtherWayToDeploy: no other tracked script, workflow or rule runs a deploy to an org", () => {
    const files = execFileSync(
      "git",
      [
        "ls-files",
        "scripts",
        "skills",
        ".github",
        ".claude/rules",
        ".claude/agents",
        "docs/ci-setup.md"
      ],
      { cwd: ROOT, encoding: "utf8" }
    )
      .split("\n")
      .filter((f) => f && !f.includes("__tests__") && !DEPLOYS[f]);
    const deploying = files.filter((f) =>
      /sf project deploy start|"project",\s*"deploy"/.test(read(f))
    );
    expect(deploying).toEqual([]);
  });
});
