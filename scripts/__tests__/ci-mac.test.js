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
  // The Mac's connector job has one system and one Node, written out (its name below says why).
  const onMac = (steps) =>
    JSON.parse(
      JSON.stringify(steps)
        .replace('"${{ matrix.node }}"', "22")
        .replace(/\$\{\{ matrix\.os == 'windows-2025' [^}]*\}\}/, "")
    );

  it("runs the same steps as the other systems' checks", () => {
    for (const id of ["connector", "core-engine"]) {
      expect(MAC.jobs[id].steps).toEqual(onMac(CI.jobs[id].steps));
      expect(MAC.jobs[id].env).toEqual(CI.jobs[id].env);
      expect(MAC.jobs[id].defaults).toEqual(CI.jobs[id].defaults);
      if (id === "core-engine") {
        expect(MAC.jobs[id].if).toContain(
          "needs.core-changes.outputs.run != 'no'"
        );
      }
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

  it("holds every Mac job, under the names main's ruleset P2 requires", () => {
    expect(JSON.stringify(CI.jobs)).not.toContain("macos");
    // Written out, with no matrix: a job left out reports its name as it is written, and GitHub
    // adds a matrix's values to it, so P2 would wait for a check that never comes.
    for (const [id, name] of [
      ["connector", "Connector on macos-15"],
      ["core-engine", "Core engine on macos-15"]
    ]) {
      expect(MAC.jobs[id].name).toBe(name);
      expect(MAC.jobs[id]["runs-on"]).toBe("macos-15");
      expect(MAC.jobs[id].strategy).toBeUndefined();
      expect(JSON.stringify(MAC.jobs[id])).not.toContain("matrix.");
    }
  });

  it("is the workflow the rerun watches, by name", () => {
    const retry = workflow("ci-mac-retry.yml");
    expect(retry.on).toEqual({
      workflow_run: { workflows: [MAC.name], types: ["completed"] }
    });
    expect(retry.permissions).toEqual({
      actions: "write",
      checks: "read",
      contents: "read"
    });
  });
});

describe("CI-11: the rerun, run against a made-up GitHub", () => {
  const { execFileSync } = require("child_process");
  const os = require("os");
  const { createSeal } = require("./data/sealed-run");
  const rerunAsked = (newest) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ci-mac-"));
    const log = path.join(dir, "asked");
    const answers = {
      "actions/runs/7": {
        id: 7,
        run_attempt: 2,
        workflow_id: 5,
        head_branch: "fix/a",
        event: "pull_request"
      },
      "actions/runs/7/attempts/2/jobs?per_page=100": {
        jobs: [
          { id: 1, name: "a", conclusion: "success" },
          {
            id: 2,
            name: "b",
            conclusion: "cancelled",
            runner_name: "",
            steps: []
          }
        ]
      },
      "check-runs/2/annotations": [
        { message: "The job was not acquired by Runner of type hosted" }
      ],
      "actions/workflows/5/runs?branch=fix%2Fa&event=pull_request&per_page=1": {
        workflow_runs: [{ id: newest }]
      }
    };
    // Only gh is expected; any other program the script starts fails the test.
    const seal = createSeal();
    seal.expect(
      "gh",
      `#!${process.execPath}
const args = process.argv.slice(2);
require("fs").appendFileSync(${JSON.stringify(log)}, args.join(" ") + "\\n");
const answer = ${JSON.stringify(answers)}[args.at(-1).replace("repos/o/r/", "")];
const rerun = "repos/o/r/actions/runs/7/rerun-failed-jobs";
if (args.includes("POST")) {
  if (args.join(" ") !== "api --method POST " + rerun) process.exit(99);
} else if (answer === undefined) {
  process.exit(99);
} else {
  console.log(JSON.stringify(answer));
}
`
    );
    let asked;
    try {
      execFileSync(
        process.execPath,
        [path.join(__dirname, "..", "ci-mac-retry.js"), "7"],
        { env: seal.env({ GITHUB_REPOSITORY: "o/r" }) }
      );
      asked = fs.readFileSync(log, "utf8").split("\n");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      seal.finish();
    }
    return asked.filter((line) => line.includes("POST"));
  };

  it("asks GitHub to rerun only the jobs that didn't pass", () => {
    expect(rerunAsked(7)).toEqual([
      "api --method POST repos/o/r/actions/runs/7/rerun-failed-jobs"
    ]);
  });

  it("asks nothing when a newer run has replaced it", () => {
    expect(rerunAsked(8)).toEqual([]);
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
