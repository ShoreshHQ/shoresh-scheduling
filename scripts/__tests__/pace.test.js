const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");
const {
  tooSlow: judge,
  redNight,
  TESTED,
  ALL_TESTED,
  BUDGET: BUDGETS,
  WATCHED
} = require("../pace");

// A batch's checks may not slow down unnoticed (pace.js), against a stand-in for GitHub's API.
const start = "2027-01-01T10:00:00Z";
const after = (minutes) =>
  new Date(Date.parse(start) + minutes * 60000).toISOString();

/**
 * GitHub, newest first: how long each batch's checks took, and its Salesforce job (0: not tested there).
 * A number in quotes is a run that left something out. `nights`: main's nightly Salesforce jobs;
 * `mac`: the minutes of each Mac run's jobs.
 */
const github =
  (checks, org = [], { nights = [], mac = [], ...more } = {}) =>
  (at) => {
    const lists = { c: checks, o: org, n: nights, m: mac };
    const runs = (kind) =>
      JSON.stringify({
        workflow_runs: lists[kind].map((m, i) => ({
          id: `${kind}${i}`,
          head_branch: `batch/${i}`,
          run_attempt: 1,
          run_started_at: start,
          updated_at: after(Number(m) || 1),
          ...more
        }))
      });
    if (at.startsWith("actions/workflows/ci.yml/")) return runs("c");
    if (at.startsWith("actions/workflows/ci-mac.yml/")) return runs("m");
    if (at.startsWith("actions/workflows/ci-org.yml/"))
      return runs(at.includes("event=schedule") ? "n" : "o");
    const [, kind, i] = /runs\/([comn])(\d+)\/jobs\?per_page=100$/.exec(at);
    // The nightly runs here are newer than the batches, and the first in a list the newest.
    const began = (kind === "n" ? 10000 : 0) - Number(i) * 100;
    return JSON.stringify({
      jobs: [lists[kind][i]].flat().map((m) => {
        const whole = typeof m === "number";
        return {
          conclusion: whole ? "success" : "skipped",
          started_at: after(began),
          completed_at: after(began + (Number(m) || 1)),
          steps: [
            { name: TESTED, conclusion: Number(m) ? "success" : "skipped" },
            { name: ALL_TESTED, conclusion: whole ? "success" : "skipped" }
          ]
        };
      })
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
    const names = steps.map((step) => step.name);
    expect(names).toEqual(expect.arrayContaining([TESTED, ALL_TESTED]));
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

describe("a speed-up is kept", () => {
  const MAC = "GitHub's Mac checks";
  const ORG = "Salesforce's tests";

  it("minutes far above what whole runs take now are refused, with the number to put", () => {
    expect(tooSlow(github([], [20, 22, 24]), "", { [ORG]: 80 })).toContain(
      "put 30, not 80"
    );
    expect(tooSlow(github([], [20, 22, 24]), "", { [ORG]: 30 })).toBe("");
    expect(
      tooSlow(github([10, 11, 12]), "", { "GitHub's checks": 20 })
    ).toContain("put 15, not 20");
    expect(tooSlow(github([10, 11, 12]), "", { "GitHub's checks": 17 })).toBe(
      ""
    );
    expect(tooSlow(github([], [50, 52, 56]), "", { [ORG]: 80 })).toBe("");
  });

  it("a run that left something out lowers nothing", () => {
    expect(tooSlow(github([], ["4", "4", "4"]), "", { [ORG]: 80 })).toBe("");
    expect(
      tooSlow(github(["9", "9", "9"]), "", { "GitHub's checks": 20 })
    ).toBe("");
  });

  it("the nightly Salesforce runs, always whole, count beside older batches", () => {
    const gh = github([], ["4", "4", "4", 69, 69], { nights: [20, 21, 22] });
    expect(tooSlow(gh, "", { [ORG]: 80 })).toContain("put 28, not 80");
  });

  it("a Mac run is its longest job", () => {
    const gh = github([], [], {
      mac: [
        [2, 14],
        [13, 1],
        [2, 15]
      ]
    });
    expect(tooSlow(gh, "", { [MAC]: 10 })).toMatch(/14, 13, 15/);
  });

  it("every budget is measured, and everything measured has a budget", () => {
    // A name on one side only ends the whole question, and a push goes on without an answer.
    expect(Object.keys(BUDGETS).sort()).toEqual(Object.keys(WATCHED).sort());
  });
});

describe("a batch waits while main's nightly run is red", () => {
  const now = Date.parse("2027-01-02T12:00:00Z");
  const good = { conclusion: "success", created_at: "2027-01-02T08:00:00Z" };
  const red = { ...good, conclusion: "failure", html_url: "THE-RUN" };
  const night = (org, { byHand = [], body = "" } = {}) =>
    redNight(
      (at) => {
        expect(at).toContain("branch=main");
        const event = /event=(\w+)/.exec(at)[1];
        const nights = at.includes("ci-org.yml") ? org : [good];
        const list = event === "schedule" ? nights : byHand;
        return JSON.stringify({
          workflow_runs: list.map((run) => ({ ...run, event }))
        });
      },
      body,
      now
    );

  it("names the red one; the night's own stopped one is no pass, a person's says nothing", () => {
    expect(night([good, red])).toBe("");
    expect(night([red, good])).toContain("THE-RUN");
    const stopped = { ...good, conclusion: "cancelled" };
    const before = { ...good, created_at: "2026-12-31T08:00:00Z" };
    expect(night([stopped, before])).toContain("cancelled");
    expect(night([{ ...good, conclusion: null }, before])).toBe("");
    const later = { ...stopped, created_at: "2027-01-02T11:00:00Z" };
    expect(night([good], { byHand: [later] })).toBe("");
  });

  it("until a whole run by hand passes, or the text says what is being done", () => {
    const later = { ...good, created_at: "2027-01-02T11:00:00Z" };
    expect(night([red], { byHand: [later] })).toBe("");
    expect(night([red], { body: "Nightly run: this batch fixes it" })).toBe("");
  });

  it("when nothing has run for three days", () => {
    const old = { ...good, created_at: "2026-12-29T08:00:00Z" };
    expect(night([old])).toMatch(/three days/);
    expect(night([])).toMatch(/three days/);
  });
});
