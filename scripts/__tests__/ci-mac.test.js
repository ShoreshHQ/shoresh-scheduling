const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");
const { decide, MAX_ATTEMPTS } = require("../ci-mac-retry");

// CI-11 (docs/ci-setup.md): the Mac checks run apart from the others, with the same steps, and
// only one GitHub never started is rerun by itself.
const workflow = (name) =>
  yaml.load(
    fs.readFileSync(
      path.join(__dirname, "..", "..", ".github", "workflows", name),
      "utf8"
    )
  );
const MAC = workflow("ci-mac.yml");
const CI = workflow("ci.yml");

describe("CI-11: the Mac checks' own workflow", () => {
  it("runs the same steps as the other systems' checks", () => {
    for (const id of ["connector", "core-engine"]) {
      expect(MAC.jobs[id].steps).toEqual(CI.jobs[id].steps);
      expect(MAC.jobs[id].env).toEqual(CI.jobs[id].env);
      expect(MAC.jobs[id].defaults).toEqual(CI.jobs[id].defaults);
      expect(MAC.jobs[id].if).toEqual(CI.jobs[id].if);
      expect(MAC.jobs[id]["timeout-minutes"]).toEqual(
        CI.jobs[id]["timeout-minutes"]
      );
    }
    expect(MAC.jobs["core-changes"].steps).toEqual(
      CI.jobs["core-changes"].steps
    );
  });

  it("runs whenever the other checks run", () => {
    expect(MAC.on).toEqual(CI.on);
  });

  it("holds every Mac job, under the names the merge guard looks for", () => {
    expect(JSON.stringify(CI.jobs)).not.toContain("macos");
    expect(MAC.jobs.connector.strategy.matrix.os).toEqual(["macos-15"]);
    expect(MAC.jobs.connector.name).toBe("Connector on ${{ matrix.os }}");
    expect(MAC.jobs["core-engine"].name).toBe("Core engine on macos-15");
    expect(MAC.jobs["core-engine"]["runs-on"]).toBe("macos-15");
  });

  it("is the workflow the rerun watches, by name", () => {
    const retry = workflow("ci-mac-retry.yml");
    expect(retry.on.workflow_run.workflows).toEqual([MAC.name]);
  });
});

describe("CI-11: which run is rerun", () => {
  const stalled = {
    name: "Core engine on macos-15",
    conclusion: "cancelled",
    runner_name: "",
    steps: [],
    notes: [
      "The job was not acquired by Runner of type hosted even after multiple attempts"
    ]
  };
  const good = { name: "Connector on macos-15", conclusion: "success" };
  const ask = (jobs, run = {}, newestRunId = 7) =>
    decide({ run: { id: 7, run_attempt: 1, ...run }, jobs, newestRunId }).rerun;

  it("one GitHub never started", () => {
    expect(ask([good, stalled])).toBe(true);
    expect(ask([{ ...good, conclusion: "skipped" }, stalled])).toBe(true);
  });

  it("never one with a real failure, alone or beside a stalled job", () => {
    const failed = { ...stalled, conclusion: "failure" };
    expect(ask([failed])).toBe(false);
    expect(ask([stalled, failed])).toBe(false);
  });

  it("never a job that got a runner or ran a step", () => {
    expect(ask([{ ...stalled, runner_name: "GitHub Actions 1" }])).toBe(false);
    expect(ask([{ ...stalled, steps: [{ name: "x" }] }])).toBe(false);
  });

  it("never one a person or a newer push cancelled", () => {
    expect(ask([{ ...stalled, notes: [] }])).toBe(false);
    expect(ask([stalled], {}, 8)).toBe(false);
    expect(ask([stalled], {}, null)).toBe(false);
  });

  it("never one that passed", () => {
    expect(ask([good])).toBe(false);
  });

  it("stops after three reruns", () => {
    expect(MAX_ATTEMPTS).toBe(4);
    expect(ask([stalled], { run_attempt: 3 })).toBe(true);
    expect(ask([stalled], { run_attempt: 4 })).toBe(false);
  });
});
