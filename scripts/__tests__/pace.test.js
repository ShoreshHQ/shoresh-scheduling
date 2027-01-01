const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");
const { tooSlow: judge, TESTED } = require("../pace");

// A batch's checks may not slow down unnoticed (pace.js), against a stand-in for GitHub's API.
const start = "2027-01-01T10:00:00Z";
const after = (minutes) =>
  new Date(Date.parse(start) + minutes * 60000).toISOString();

/** GitHub, newest first: how long each batch's checks took, and its Salesforce job (0: not tested there). */
const github =
  (checks, org = [], more = {}) =>
  (at) => {
    if (at.startsWith("actions/workflows/ci.yml/"))
      return JSON.stringify({
        workflow_runs: checks.map((m, i) => ({
          head_branch: `batch/${i}`,
          run_attempt: 1,
          run_started_at: start,
          updated_at: after(m),
          ...more
        }))
      });
    if (at.startsWith("actions/workflows/ci-org.yml/"))
      return JSON.stringify({
        workflow_runs: org.map((m, id) => ({
          id,
          head_branch: `batch/${id}`,
          run_attempt: 1
        }))
      });
    const m = org[Number(/runs\/(\d+)\/jobs/.exec(at)[1])];
    return JSON.stringify({
      jobs: [
        {
          started_at: start,
          completed_at: after(m || 1),
          steps: [{ name: TESTED, conclusion: m ? "success" : "skipped" }]
        }
      ]
    });
  };
let notes;
const tooSlow = (gh, body, budget) =>
  judge(gh, body, { budget, note: (line) => notes.push(line) });
beforeEach(() => {
  notes = [];
});
const BUDGET = { "GitHub's checks": 20, "Salesforce's tests": 30 };

describe("a batch waits while the last ones were slow", () => {
  it("when the middle one of the last three is over its minutes", () => {
    expect(tooSlow(github([21, 16, 25]), "", BUDGET)).toMatch(/21, 16, 25/);
    expect(tooSlow(github([16], [69, 69, 20]), "", BUDGET)).toMatch(/69, 69/);
  });

  it("not for one slow run, older ones, or too few to tell", () => {
    expect(tooSlow(github([40, 16, 16]), "", BUDGET)).toBe("");
    expect(tooSlow(github([16, 16, 16, 40, 40, 40]), "", BUDGET)).toBe("");
    expect(tooSlow(github([40, 40]), "", BUDGET)).toBe("");
  });

  it("counts only batches, and only those tested in Salesforce", () => {
    expect(
      tooSlow(github([40, 40, 40], [], { head_branch: "fix/x" }), "", BUDGET)
    ).toBe("");
    expect(tooSlow(github([16], [0, 69, 0, 69, 69]), "", BUDGET)).toMatch(/69/);
  });

  it("when one Salesforce run was slow between quick ones", () => {
    expect(tooSlow(github([16], [5, 69, 6]), "", BUDGET)).toMatch(/5, 69, 6/);
  });

  it("counts a batch once, and never a run that was run again", () => {
    for (const more of [{ head_branch: "batch/x" }, { run_attempt: 2 }]) {
      notes = [];
      expect(tooSlow(github([40, 40, 40], [], more), "", BUDGET)).toBe("");
      expect(notes).toHaveLength(2);
    }
  });

  it("looks for a step the Salesforce workflow has", () => {
    const { jobs } = yaml.load(
      fs.readFileSync(
        path.join(__dirname, "../../.github/workflows/ci-org.yml"),
        "utf8"
      )
    );
    const steps = Object.values(jobs).flatMap((job) => job.steps ?? []);
    expect(steps.map((step) => step.name)).toContain(TESTED);
  });

  it("until the pull request's text says what is being done", () => {
    const slow = github([40, 40, 40]);
    expect(tooSlow(slow, "Slower checks: cutting the walk", BUDGET)).toBe("");
    for (const text of [
      "Slower checks:",
      "<!-- Slower checks: hidden -->",
      "they are slower checks"
    ])
      expect(tooSlow(slow, text, BUDGET)).not.toBe("");
  });
});
