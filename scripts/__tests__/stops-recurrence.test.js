/** scripts/stops-recurrence.js: a fix/ pull request names what stops it coming back. */
const { spawnSync } = require("child_process");
const path = require("path");
const { missing } = require("../stops-recurrence");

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
});
