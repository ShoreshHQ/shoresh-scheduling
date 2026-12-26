/**
 * How a run of deliberate mistakes ends (scripts/engine-proof.sh mutants), with a stand-in for cargo:
 * its tests fail when the code says "noticed", and pass whatever else a mistake writes.
 */
const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createSeal } = require("./data/sealed-run");

const SCRIPT = path.join(__dirname, "..", "engine-proof.sh");
const CARGO = `#!/usr/bin/env bash
case "$*" in clean* | *--no-run*) exit 0 ;; esac
if grep -q noticed code.txt; then
  echo "test a_rule ... FAILED"
  echo "test result: FAILED. 4 passed; 1 failed; 0 ignored"
  exit 101
fi
echo "test result: ok. 5 passed; 0 failed; 0 ignored"
`;
let at;

const mistake = (to) =>
  `--- a/core/code.txt\n+++ b/core/code.txt\n@@ -1 +1 @@\n-right\n+${to}\n`;

/** The run's exit code and all it said, for these files in the patch folder and these settings. */
function run(files, settings = {}, afterCommit = () => {}) {
  const code = path.join(at, "code");
  const patches = path.join(code, "core", "mistakes");
  fs.mkdirSync(patches, { recursive: true });
  // Only cargo (the stand-in) and git on these folders are expected; any other program, or a git
  // push, fetch or pull, fails the test.
  const seal = createSeal();
  seal.expect("cargo", CARGO);
  seal.expectLocalGit();
  try {
    fs.writeFileSync(path.join(code, "core", "code.txt"), "right\n");
    for (const [name, text] of Object.entries(files)) {
      fs.writeFileSync(path.join(patches, name), text);
    }
    const git = (...args) =>
      execFileSync("git", ["-C", code, ...args], { env: seal.env() });
    git("init", "-q");
    git("add", ".");
    git(
      ...["-c", "user.name=t", "-c", "user.email=t@example.com"],
      ...["-c", "core.hooksPath=/dev/null", "commit", "-qm", "code"]
    );
    afterCommit(code);
    const { status, stdout, stderr } = spawnSync(
      "bash",
      [SCRIPT, "mutants", "core/mistakes"],
      {
        encoding: "utf8",
        env: seal.env({
          PROOF_CODE: code,
          PROOF_WORK: path.join(at, "work"),
          ...settings
        })
      }
    );
    return { status, said: stdout + stderr };
  } finally {
    seal.finish();
  }
}

describe("engine-proof.sh mutants", () => {
  beforeEach(() => {
    at = fs.mkdtempSync(path.join(os.tmpdir(), "engine-proof-"));
  });
  afterEach(() => fs.rmSync(at, { recursive: true, force: true }));

  it("passes when every mistake was caught", () => {
    const { status, said } = run({ "1-a.patch": mistake("noticed") });
    expect(said).toContain("1 caught, 0 survived");
    expect(status).toBe(0);
  });

  it("fails naming each mistake no test noticed", () => {
    const { status, said } = run({
      "1-a.patch": mistake("noticed"),
      "2-b.patch": mistake("missed"),
      "3-c.patch": mistake("missed too")
    });
    expect(status).not.toBe(0);
    expect(said).toContain("no test noticed: 2-b.patch 3-c.patch.");
  });

  it("stops, naming the file, when the code has a change that is not committed", () => {
    const { status, said } = run(
      { "1-a.patch": mistake("noticed") },
      {},
      (code) =>
        fs.writeFileSync(path.join(code, "core", "code.txt"), "edited\n")
    );
    expect(status).not.toBe(0);
    expect(said).toContain("uncommitted changes in");
    expect(said).toContain("core/code.txt");
    expect(said).not.toContain("caught");
  });

  it("passes a mistake said to change nothing, and shows why", () => {
    const { status, said } = run({
      "1-a.patch": mistake("the same"),
      "changes-nothing.txt": "1-a.patch: the sort after it puts them back\n"
    });
    expect(said).toContain("the sort after it puts them back");
    expect(said).toContain("0 survived, 1 known to change nothing");
    expect(status).toBe(0);
  });

  it.each([
    ["says so of one a test caught", "1-a.patch: no reason", "is wrong about"],
    ["gives no reason", "1-a.patch: ", "gives no reason for 1-a.patch"],
    ["names no patch there", "9-z.patch: gone", "which is no patch"]
  ])("fails when changes-nothing.txt %s", (_, line, why) => {
    const { status, said } = run({
      "1-a.patch": mistake("noticed"),
      "changes-nothing.txt": line
    });
    expect(status).not.toBe(0);
    expect(said).toContain(why);
  });

  it("fails when no mistake could be tried, even where some may go untried", () => {
    const stale = mistake("noticed").replace("-right", "-gone");
    const { status, said } = run(
      { "1-a.patch": stale, "2-b.patch": stale },
      { ALLOW_UNTRIED: "1" }
    );
    expect(status).not.toBe(0);
    expect(said).toContain("none of the 2 patches could be tried");
  });

  it("passes with one untried beside one caught, where that is allowed", () => {
    const { status } = run(
      {
        "1-a.patch": mistake("noticed").replace("-right", "-gone"),
        "2-b.patch": mistake("noticed")
      },
      { ALLOW_UNTRIED: "1" }
    );
    expect(status).toBe(0);
  });

  it.each(["2-b.PATCH", "3-c.patch.txt", "notes.md", ".4-d.patch"])(
    "fails naming %s, which is no patch by its name",
    (name) => {
      const { status, said } = run({
        "1-a.patch": mistake("noticed"),
        [name]: mistake("missed")
      });
      expect(status).not.toBe(0);
      expect(said).toContain(`'${name}'`);
    }
  );
});
