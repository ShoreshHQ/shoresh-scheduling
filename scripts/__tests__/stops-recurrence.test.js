/** scripts/stops-recurrence.js: a fix/ pull request names what stops it coming back. */
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { missing, merged } = require("../stops-recurrence");

const SCRIPT = path.join(__dirname, "../stops-recurrence.js");
const run = (HEAD_REF, PR_BODY) =>
  spawnSync(process.execPath, [SCRIPT], {
    env: { PATH: process.env.PATH, HEAD_REF, PR_BODY },
    encoding: "utf8"
  });

describe("Stops recurrence", () => {
  it("refuses a fix/ pull request without the line", () => {
    expect(missing("fix/seat-count", "Fixes the seat count.")).toMatch(
      /Stops recurrence/
    );
    expect(missing("fix/seat-count", "")).not.toBeNull();
    expect(missing("fix/seat-count", undefined)).not.toBeNull();
  });

  it("refuses the line with nothing after it, or only mentioned mid-sentence", () => {
    expect(missing("fix/a", "Stops recurrence:\n")).not.toBeNull();
    expect(missing("fix/a", "Stops recurrence:   ")).not.toBeNull();
    expect(missing("fix/a", "Stops recurrence:\n\nWiki: none.")).not.toBeNull();
    expect(
      missing("fix/a", "**Stops recurrence:**\nWiki: none.")
    ).not.toBeNull();
    expect(
      missing("fix/a", "<!--\nStops recurrence: a check\n-->")
    ).not.toBeNull();
    expect(
      missing("fix/a", "We forgot the Stops recurrence: line")
    ).not.toBeNull();
  });

  it("accepts the line, also as a list item or in bold", () => {
    expect(missing("fix/a", "Body\n\nStops recurrence: test x.")).toBeNull();
    expect(missing("fix/a", "- Stops recurrence: lint rule y")).toBeNull();
    expect(missing("fix/a", "**Stops recurrence:** rule line")).toBeNull();
    expect(missing("fix/a", "**Stops recurrence**: a test")).toBeNull();
    expect(missing("fix/a", "stops recurrence: a check")).toBeNull();
  });

  it("leaves other branches alone", () => {
    expect(missing("feat/x", "")).toBeNull();
    expect(missing("batch/x", "")).toBeNull();
    expect(missing("prefix/fix/x", "")).toBeNull();
    expect(missing(undefined, "")).toBeNull();
  });

  it("fails CI's step by exit code", () => {
    expect(run("fix/a", "nothing").status).toBe(1);
    expect(run("fix/a", "Stops recurrence: test").status).toBe(0);
    expect(run("feat/a", "").status).toBe(0);
  });

  it("refuses a batch that merges a fix/ branch without the line", () => {
    expect(missing("batch/x", "Changes.", ["fix/a"])).toMatch(/fix\/a/);
    expect(
      missing("batch/x", "Stops recurrence: a test", ["fix/a"])
    ).toBeNull();
    expect(missing("batch/x", "Changes.", [])).toBeNull();
  });

  const repo = (message) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recur-"));
    const git = (...args) =>
      spawnSync(
        "git",
        [
          "-c",
          "user.email=a@b.c",
          "-c",
          "user.name=t",
          "-c",
          "core.hooksPath=.git/hooks",
          ...args
        ],
        { cwd: dir, encoding: "utf8" }
      );
    git("init", "-q", "-b", "main");
    git("commit", "-qm", "1", "--allow-empty");
    git("checkout", "-qb", "fix/a");
    git("commit", "-qm", "the fix", "--allow-empty");
    git("checkout", "-q", "main");
    git("checkout", "-qb", "batch/x");
    git("merge", "-q", "--no-ff", "fix/a", "-m", message);
    return { dir, git };
  };

  it("finds the fix by its branch, or by the merge's words where it isn't here", () => {
    const named = repo("Join #920's mend");
    const worded = repo("Join origin/fix/a 1234abc");
    try {
      expect(merged("main", named.dir)).toEqual(["fix/a"]);
      worded.git("branch", "-qD", "fix/a");
      expect(merged("main", worded.dir)).toEqual(["fix/a"]);
      const out = spawnSync(process.execPath, [SCRIPT, "main"], {
        cwd: named.dir,
        env: { PATH: process.env.PATH, HEAD_REF: "batch/x", PR_BODY: "" },
        encoding: "utf8"
      });
      expect(out.status).toBe(1);
    } finally {
      for (const { dir } of [named, worded])
        fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
