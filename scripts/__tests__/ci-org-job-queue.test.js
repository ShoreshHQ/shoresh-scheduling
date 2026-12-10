const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");

// CI-8 (docs/ci-setup.md): the org job takes turns in one line, and a nightly or by-hand run
// tests the branch as it is when the job starts.
const TEXT = fs.readFileSync(
  path.join(__dirname, "..", "..", ".github", "workflows", "ci.yml"),
  "utf8"
);
const WORKFLOW = yaml.load(TEXT);
const JOB = WORKFLOW.jobs["scratch-org"];

describe("CI-8: the org job", () => {
  it("is the only job that touches the shared test org", () => {
    const users = Object.entries(WORKFLOW.jobs)
      .filter(([, job]) =>
        /SFDX_AUTH_URL_CI|sf org login|shared-test-org/.test(
          JSON.stringify(job)
        )
      )
      .map(([id]) => id);
    expect(users).toEqual(["scratch-org"]);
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
    expect(group).toContain('contains(fromJSON(\'["docs","later"]\')');
    expect(group).toContain("needs.pr-category.result == 'success'");
    expect(JOB.env.ORG).toContain('contains(fromJSON(\'["docs","later"]\')');
    expect(JOB.env.ORG).toContain("'no' || 'yes'");
  });

  it("never cancels or replaces a waiting nightly or by-hand run at the workflow level", () => {
    // The workflow's group may cancel older pull request or push runs. A nightly or by-hand run
    // has its own group (its run id): GitHub keeps one waiting run per group, so a shared group
    // would let a second by-hand run replace the first while it waits.
    const cancel = WORKFLOW.concurrency["cancel-in-progress"];
    expect(cancel).toContain("github.event_name == 'pull_request'");
    expect(cancel).toContain("github.event_name == 'push'");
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
