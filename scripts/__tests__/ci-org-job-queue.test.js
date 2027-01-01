const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const yaml = require("js-yaml");

// CI-8 (docs/ci-setup.md): the org job takes turns in one line, and a nightly or by-hand run
// tests the branch as it is when the job starts.
const DIR = path.join(__dirname, "..", "..", ".github", "workflows");
const load = (file) => yaml.load(fs.readFileSync(path.join(DIR, file), "utf8"));
const WORKFLOW = load("ci-org.yml");
const JOB = WORKFLOW.jobs["scratch-org"];

describe("CI-8: the org job", () => {
  it("is the only job that touches the shared test org", () => {
    const users = fs.readdirSync(DIR).flatMap((file) =>
      Object.entries(load(file).jobs)
        .filter(([, job]) =>
          /SFDX_AUTH_URL_CI|sf org login|shared-test-org/.test(
            JSON.stringify(job)
          )
        )
        .map(([id]) => `${file} ${id}`)
    );
    expect(users).toEqual(["ci-org.yml scratch-org"]);
  });

  it("the test org's sign-in is on the two steps that use it, and on no other step or the job", () => {
    expect(JOB.env.SFDX_AUTH_URL_CI).toBeUndefined();
    const named = JOB.steps
      .filter((s) => s.env && "SFDX_AUTH_URL_CI" in s.env)
      .map((s) => s.name);
    expect(named).toEqual([
      "Check the shared test org secret is set",
      "Log in to the shared test org"
    ]);
    // The build and the packages' install come before the login.
    const at = (re) => JOB.steps.findIndex((s) => re.test(s.run || ""));
    expect(at(/build-connect/)).toBeLessThan(at(/org login sfdx-url/));
    // Nothing after the login reads the variable: it works from sf's saved login.
    const later = JOB.steps.slice(at(/org login sfdx-url/) + 1);
    expect(JSON.stringify(later)).not.toMatch(/SFDX_AUTH_URL_CI/);
  });

  // Green meant "passed" to whoever read it (2026-12-25: a 4-second run told to Greg as the full tests).
  it("is red when the org's tests were put off, and green when nothing was", () => {
    const step = JOB.steps.find((s) => s.name === "What this change needs");
    const at = fs.mkdtempSync(path.join(os.tmpdir(), "ci-org-"));
    const exit = (CATEGORY) =>
      spawnSync("bash", ["-e", "-c", step.run], {
        env: {
          PATH: process.env.PATH,
          CATEGORY,
          APEX_TESTS: "all",
          GITHUB_STEP_SUMMARY: path.join(at, "summary")
        }
      }).status;
    try {
      expect(exit("later")).toBe(1);
      expect(["docs", "screen", "reused", "full"].map(exit)).toEqual([
        0, 0, 0, 0
      ]);
    } finally {
      fs.rmSync(at, { recursive: true, force: true });
    }
    // A step or job skipped for `later` would count as passed.
    expect(step.if).toBeUndefined();
    expect(JOB.if).toBe("${{ !cancelled() }}");
    expect(step["continue-on-error"]).toBeUndefined();
    expect(JOB["continue-on-error"]).toBeUndefined();
  });

  it("queues behind others in one shared group and never cancels one", () => {
    expect(JOB.concurrency["cancel-in-progress"]).toBe(false);
    // Without queue: max GitHub keeps one waiting run and cancels the older ones.
    expect(JOB.concurrency.queue).toBe("max");
    expect(JOB.concurrency.group).toMatch(
      /\|\| 'shared-test-org' }}$|^shared-test-org$/
    );
  });

  it("gives a run its own group only when it never touches the org", () => {
    const group = JOB.concurrency.group;
    // The single other group is chosen only for the docs and later categories, which set ORG=no.
    expect(group.match(/no-test-org-/g)).toHaveLength(1);
    expect(group).toContain('contains(fromJSON(\'["docs","later","reused"]\')');
    expect(group).toContain("needs.pr-category.result == 'success'");
    expect(JOB.env.ORG).toContain(
      'contains(fromJSON(\'["docs","later","reused"]\')'
    );
    expect(JOB.env.ORG).toContain("'no' || 'yes'");
  });

  it("never cancels or replaces a waiting nightly or by-hand run at the workflow level", () => {
    // The workflow's group may cancel older pull request runs. A nightly or by-hand run
    // has its own group (its run id): GitHub keeps one waiting run per group, so a shared group
    // would let a second by-hand run replace the first while it waits.
    const cancel = WORKFLOW.concurrency["cancel-in-progress"];
    expect(cancel).toContain("github.event_name == 'pull_request'");
    expect(cancel).not.toContain("schedule");
    expect(cancel).not.toContain("workflow_dispatch");
    const group = WORKFLOW.concurrency.group;
    expect(group).toContain("github.event_name == 'schedule'");
    expect(group).toContain("github.event_name == 'workflow_dispatch'");
    expect(group).toContain("&& github.run_id ||");
  });

  it("checks out the branch's latest commit for a nightly or by-hand run, the pull request's own for a pull request", () => {
    const checkout = JOB.steps.find((s) => /^actions\/checkout@/.test(s.uses));
    expect(checkout.if).toBe("env.ORG == 'yes'");
    expect(checkout.with.ref).toBe(
      "${{ github.event_name == 'pull_request' && github.sha || github.ref_name }}"
    );
  });

  it("prints which commit it tested, right after the checkout", () => {
    const names = JOB.steps.map((s) => s.name || s.uses);
    const say = names.indexOf("Say which commit the org gets");
    expect(say).toBe(names.findIndex((n) => /^actions\/checkout@/.test(n)) + 1);
    expect(JOB.steps[say].run).toContain("git rev-parse HEAD");
    expect(JOB.steps[say].run).toContain("GITHUB_STEP_SUMMARY");
  });

  it("keeps every step it had: deploy, permission set, and Apex tests", () => {
    const names = JOB.steps.map((s) => s.name || s.uses);
    for (const n of [
      "What this change needs",
      "Check the shared test org secret is set",
      "Install Salesforce CLI",
      "Log in to the shared test org",
      "Deploy",
      "Apex tests"
    ]) {
      expect(names).toContain(n);
    }
    expect(JOB["timeout-minutes"]).toBe(90);
  });
});

describe("which single changes need no batch", () => {
  const { spawnSync } = require("child_process");
  const os = require("os");
  const { createSeal } = require("./data/sealed-run");
  const step = WORKFLOW.jobs["pr-category"].steps.find(
    (s) => s.id === "decide"
  );
  // Runs the workflow's own lines, with `judge` as the base branch's ci-pr-category.js.
  const decide = (branch, judge, base = "main") => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ci-decide-"));
    const git = judge === null ? "exit 1" : `cat "${dir}/judge.js"`;
    fs.writeFileSync(path.join(dir, "judge.js"), judge || "");
    // Only git is expected (it hands back the judge); any other program fails the test.
    const seal = createSeal();
    // The step asks for one file only: `git show origin/<base>:scripts/ci-pr-category.js`.
    seal.expect(
      "git",
      `#!/bin/sh\ncase "$*" in "show origin/"*":scripts/ci-pr-category.js") ${git} ;; *) echo "unexpected git $*" >&2; exit 99 ;; esac\n`
    );
    const out = path.join(dir, "out");
    let text;
    try {
      spawnSync("bash", ["-e", "-c", step.run], {
        env: seal.env({
          GITHUB_EVENT_NAME: "pull_request",
          GITHUB_OUTPUT: out,
          RUNNER_TEMP: dir,
          BASE_REF: base,
          HEAD_REF: branch
        })
      });
      text = fs.readFileSync(out, "utf8");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      seal.finish();
    }
    return text.match(/^category=(.*)$/m)[1];
  };
  const says = (category) => `console.log("category=${category}\\nreason=x")`;

  it("only one the org never sees", () => {
    expect(decide("fix/a", says("docs"))).toBe("docs");
    expect(decide("fix/a", says("screen"))).toBe("later");
    expect(decide("fix/a", says("full"))).toBe("later");
  });

  it("not one stacked on another branch: its answer leaves out what that branch changes", () => {
    expect(decide("fix/a", says("docs"), "feat/b")).toBe("later");
  });

  it("in doubt, it waits for a batch", () => {
    expect(decide("fix/a", null)).toBe("later");
    expect(decide("fix/a", "process.exit(1)")).toBe("later");
  });

  it("a batch gets what it needs, and everything in doubt", () => {
    expect(decide("batch/1", says("screen"))).toBe("screen");
    expect(decide("batch/1", says("full"))).toBe("full");
    expect(decide("batch/1", null)).toBe("full");
  });
});
