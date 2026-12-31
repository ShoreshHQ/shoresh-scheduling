const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const yaml = require("js-yaml");
const { createSeal } = require("./data/sealed-run");
const { decide, decideOrg } = require("../ci-once");
const { categorize } = require("../ci-pr-category");

// CI-12 (docs/ci-setup.md): a push to main skips a workflow's work only when GitHub's own records
// show that workflow passed on identical files as a pull request. Every doubt runs everything.

const sha = (c) => c.repeat(40);
const [PUSH, BASE, HEAD, TESTED, TREE, OTHER] = [
  "1",
  "2",
  "3",
  "4",
  "5",
  "6"
].map(sha);
const REPO = "o/r";
const ENV = {
  GITHUB_EVENT_NAME: "push",
  GITHUB_REF: "refs/heads/main",
  GITHUB_RUN_ATTEMPT: "1",
  GITHUB_REPOSITORY: REPO,
  GITHUB_SHA: PUSH
};

const world = () => ({
  commits: {
    [PUSH]: { tree: { sha: TREE }, parents: [{ sha: BASE }, { sha: HEAD }] },
    [TESTED]: { tree: { sha: TREE }, parents: [{ sha: BASE }, { sha: HEAD }] }
  },
  runs: [
    {
      id: 9,
      event: "pull_request",
      path: ".github/workflows/ci.yml",
      head_sha: HEAD,
      repository: { full_name: REPO },
      head_repository: { full_name: REPO },
      status: "completed",
      conclusion: "success",
      display_title: `tests ${TESTED} (#12): A title`,
      html_url: "https://example.test/runs/9"
    }
  ],
  jobs: [{ conclusion: "success" }, { conclusion: "success" }],
  total: undefined
});

const ask = (w, env = {}) => {
  const api = (at) => {
    if (at.startsWith("git/commits/")) {
      const found = w.commits[at.slice("git/commits/".length)];
      if (!found) throw new Error("HTTP 404");
      return found;
    }
    if (at.startsWith("actions/workflows/ci.yml/runs?")) {
      expect(at).toContain("event=pull_request");
      expect(at).toContain(`head_sha=${HEAD}`);
      return { workflow_runs: w.runs };
    }
    if (at.startsWith("actions/runs/9/jobs?")) {
      return { jobs: w.jobs, total_count: w.total ?? w.jobs.length };
    }
    throw new Error(`unexpected question ${at}`);
  };
  return decide({ env: { ...ENV, ...env }, workflow: "ci.yml", api });
};

describe("CI-12: when a push to main runs nothing again", () => {
  it("skips when a passing run of this workflow tested these very files, and says which", () => {
    const answer = ask(world());
    expect(answer).toMatchObject({ skip: true, run: 9 });
    expect(answer.why).toContain("run 9");
    expect(answer.why).toContain("#12");
    expect(answer.why).toContain(TESTED);
  });

  // Each planted case must lead to a full run.
  const planted = {
    "other files": (w) => (w.commits[TESTED].tree.sha = OTHER),
    "a run on an older base, whose files differ": (w) => {
      w.commits[TESTED] = {
        tree: { sha: OTHER },
        parents: [{ sha: OTHER }, { sha: HEAD }]
      };
    },
    "a failed run": (w) => (w.runs[0].conclusion = "failure"),
    "a cancelled run": (w) => (w.runs[0].conclusion = "cancelled"),
    "a skipped run": (w) => (w.runs[0].conclusion = "skipped"),
    "a run still going": (w) => (w.runs[0].status = "in_progress"),
    "a skipped job in a passing run": (w) => (w.jobs[1].conclusion = "skipped"),
    "a failed job in a passing run": (w) => (w.jobs[1].conclusion = "failure"),
    "a job list cut short": (w) => (w.total = 101),
    "no jobs": (w) => (w.jobs = []),
    "a run from a fork": (w) => (w.runs[0].head_repository.full_name = "x/r"),
    "a fork since deleted": (w) => (w.runs[0].head_repository = null),
    "another repository's run": (w) => (w.runs[0].repository.full_name = "x/r"),
    "another workflow": (w) =>
      (w.runs[0].path = ".github/workflows/walk-screens.yml"),
    "a workflow with a longer name": (w) =>
      (w.runs[0].path = ".github/workflows/ci.yml.yml"),
    "a push run": (w) => (w.runs[0].event = "push"),
    "a run by hand": (w) => (w.runs[0].event = "workflow_dispatch"),
    "another head": (w) => (w.runs[0].head_sha = OTHER),
    "no run": (w) => (w.runs = []),
    "a run that doesn't say what it tested": (w) =>
      (w.runs[0].display_title = "A title"),
    "a title that names a commit": (w) =>
      (w.runs[0].display_title = `A title tests ${TESTED} (#12): x`),
    "a named commit that isn't the run's own merge": (w) =>
      (w.commits[TESTED].parents = [{ sha: BASE }, { sha: OTHER }]),
    "a named commit that isn't a merge": (w) =>
      (w.commits[TESTED].parents = [{ sha: HEAD }]),
    "a named commit GitHub no longer has": (w) => delete w.commits[TESTED],
    "a direct push": (w) => (w.commits[PUSH].parents = [{ sha: BASE }]),
    "a pushed commit GitHub can't show": (w) => delete w.commits[PUSH]
  };
  for (const [name, plant] of Object.entries(planted)) {
    it(`runs everything for ${name}`, () => {
      const w = world();
      plant(w);
      let answer;
      try {
        answer = ask(w);
      } catch {
        // An unanswered question: main() turns it into skip=no (below).
        return;
      }
      expect(answer.skip).toBe(false);
    });
  }

  it("runs everything on any event but a first run of a push to main", () => {
    for (const env of [
      { GITHUB_EVENT_NAME: "pull_request" },
      { GITHUB_EVENT_NAME: "schedule" },
      { GITHUB_EVENT_NAME: "workflow_dispatch" },
      { GITHUB_REF: "refs/heads/other" },
      { GITHUB_RUN_ATTEMPT: "2" }
    ]) {
      expect(ask(world(), env).skip).toBe(false);
    }
  });

  it("run whole, against a made-up GitHub: an API error is skip=no, and nothing else is asked", () => {
    const seal = createSeal();
    seal.expect("gh", `#!/bin/bash\necho "HTTP 500" >&2\nexit 1\n`);
    let out;
    try {
      out = execFileSync(
        process.execPath,
        [path.join(__dirname, "..", "ci-once.js"), "ci.yml"],
        {
          encoding: "utf8",
          stdio: "pipe",
          timeout: 30000,
          env: {
            ...seal.env(ENV),
            GITHUB_RUN_ATTEMPT: "1",
            GITHUB_REF: ENV.GITHUB_REF,
            GITHUB_SHA: PUSH
          }
        }
      );
      expect(seal.calls()).toEqual([`gh api repos/o/r/git/commits/${PUSH}`]);
    } finally {
      seal.finish();
    }
    expect(out).toMatch(/^skip=no\nrun=\nwhy=could not tell/);
  });
});

describe("CI-12: how the workflows use it", () => {
  const load = (name) =>
    yaml.load(
      fs.readFileSync(
        path.join(__dirname, "..", "..", ".github", "workflows", name),
        "utf8"
      )
    );

  /** Every job a job waits for, however far back. */
  const ancestors = (jobs, id) =>
    [jobs[id].needs || []].flat().flatMap((n) => [n, ...ancestors(jobs, n)]);

  for (const name of ["ci.yml", "ci-mac.yml"]) {
    const flow = load(name);
    it(`${name}: a pull request run says first what it tested`, () => {
      expect(flow["run-name"]).toBe(
        "${{ github.event_name == 'pull_request' && format('tests {0} (#{1}): {2}', github.sha, github.event.number, github.event.pull_request.title) || '' }}"
      );
    });

    it(`${name}: the question is asked with read access only, on pushes, by the tested script`, () => {
      const { once } = flow.jobs;
      expect(once.if).toBeUndefined();
      expect(once.needs).toBeUndefined();
      expect(once.permissions).toEqual({ actions: "read", contents: "read" });
      for (const step of once.steps)
        expect(step.if).toBe("github.event_name == 'push'");
      expect(once.steps[1].run).toContain(
        `node scripts/ci-once.js ${name}) || answer="skip=no"`
      );
      // Nothing of GitHub's context goes into the shell's text.
      for (const step of once.steps)
        expect(step.run || "").not.toContain("${{");
    });

    it(`${name}: every job waits for the answer and runs when it isn't yes`, () => {
      for (const [id, job] of Object.entries(flow.jobs)) {
        if (id === "once") continue;
        expect([id, ancestors(flow.jobs, id).includes("once")]).toEqual([
          id,
          true
        ]);
        const needs = [job.needs].flat();
        // A job with no status function is skipped with whatever it needs; one that has one, or
        // needs `once` itself, must say so.
        if (needs.includes("once") && id !== "static") {
          expect([id, job.if]).toEqual([
            id,
            expect.stringContaining("needs.once.outputs.skip != 'yes'")
          ]);
          expect(job.if).toMatch(/always\(\)|!cancelled\(\)/);
        }
        if (/always\(\)|!cancelled\(\)/.test(job.if || "") && id !== "static") {
          expect([id, needs.includes("once")]).toEqual([id, true]);
        }
      }
    });
  }

  it("ci.yml's summary passes a skip only when the question itself passed", () => {
    const step = load("ci.yml").jobs.static.steps[0];
    const run = (env) => {
      const results = "success success success success success success";
      const script = step.run.replace(/\$\{[A-Z_]+:-[a-z]+\}/g, "x").toString();
      try {
        execFileSync("/bin/bash", ["-e", "-c", script], {
          stdio: "pipe",
          timeout: 30000,
          env: {
            RESULTS: results,
            CORE_RUN: "yes",
            CORE_RESULTS: "success success success",
            SCREENS_RUN: "yes",
            SCREENS_RESULT: "success",
            WORKER_RUN: "yes",
            WORKER_RESULT: "success",
            ...env
          }
        });
        return true;
      } catch {
        return false;
      }
    };
    const skipped = {
      RESULTS: "skipped skipped skipped skipped skipped skipped",
      CORE_RESULTS: "skipped skipped skipped",
      SCREENS_RESULT: "skipped",
      WORKER_RESULT: "skipped",
      WORKER_RUN: "",
      CORE_RUN: "",
      SCREENS_RUN: ""
    };
    expect(run({ ...skipped, ALREADY: "yes", ONCE_RESULT: "success" })).toBe(
      true
    );
    expect(run({ ...skipped, ALREADY: "yes", ONCE_RESULT: "failure" })).toBe(
      false
    );
    expect(run({ ...skipped, ALREADY: "no", ONCE_RESULT: "success" })).toBe(
      false
    );
    expect(run({ ...skipped, ALREADY: "", ONCE_RESULT: "skipped" })).toBe(
      false
    );
    expect(run({ ALREADY: "", ONCE_RESULT: "success" })).toBe(true);
    expect(run({ ALREADY: "", ONCE_RESULT: "failure" })).toBe(false);
    // The Worker's job may be skipped only when the change was said not to need it.
    const worker = (WORKER_RUN) =>
      run({
        ALREADY: "",
        ONCE_RESULT: "success",
        WORKER_RUN,
        WORKER_RESULT: "skipped"
      });
    expect([worker("yes"), worker(""), worker("no")]).toEqual([
      false,
      false,
      true
    ]);
  });
});

describe("CI-14: when an earlier Apex run still stands", () => {
  const [MERGE, HEAD1, HEAD2, NOW, WAS, OWN, NOWTREE] = [
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7"
  ].map(sha);
  const FLOW = ".github/workflows/ci-org.yml";
  const files = (more = {}) => ({
    [FLOW]: "f1",
    "force-app/main/default/classes/A.cls": "a1",
    "docs/a.md": "d1",
    ...more
  });
  const world = () => ({
    commits: {
      [NOW]: {
        tree: { sha: NOWTREE },
        parents: [{ sha: BASE }, { sha: HEAD2 }]
      },
      [MERGE]: { tree: { sha: WAS }, parents: [{ sha: BASE }, { sha: HEAD1 }] },
      [HEAD1]: { tree: { sha: OWN }, parents: [{ sha: BASE }] }
    },
    trees: {
      [WAS]: files(),
      [OWN]: files(),
      [NOWTREE]: files({ "docs/a.md": "d2" })
    },
    truncated: false,
    runs: [
      {
        id: 9,
        event: "pull_request",
        path: FLOW,
        head_sha: HEAD1,
        repository: { full_name: REPO },
        head_repository: { full_name: REPO },
        status: "completed",
        conclusion: "success",
        display_title: `tests ${MERGE} (#12): A batch`,
        html_url: "https://example.test/runs/9"
      }
    ],
    jobs: [
      { name: "Which org checks this change needs", conclusion: "success" },
      {
        name: "Scratch org deploy and Apex tests",
        conclusion: "success",
        steps: [
          { name: "Deploy", conclusion: "success" },
          { name: "Apex tests", conclusion: "success" },
          { name: "Every Apex test ran", conclusion: "success" }
        ]
      }
    ]
  });
  const ask = (w, env = {}) =>
    decideOrg({
      env: {
        GITHUB_EVENT_NAME: "pull_request",
        GITHUB_RUN_ATTEMPT: "1",
        GITHUB_RUN_ID: "10",
        GITHUB_REPOSITORY: REPO,
        GITHUB_SHA: NOW,
        PR_NUMBER: "12",
        HEAD_REF: "batch/x",
        ...env
      },
      categorize,
      api: (at) => {
        if (at.startsWith("actions/workflows/ci-org.yml/runs?")) {
          expect(at).toContain("branch=batch%2Fx");
          return { workflow_runs: w.runs };
        }
        if (at.startsWith("actions/runs/9/jobs?")) {
          return { jobs: w.jobs, total_count: w.jobs.length };
        }
        const [, kind, id] = /^git\/(commits|trees)\/(\w+)/.exec(at) || [];
        if (kind === "commits" && w.commits[id]) return w.commits[id];
        if (kind === "trees" && w.trees[id]) {
          return {
            truncated: w.truncated,
            tree: Object.entries(w.trees[id]).map(([path, blob]) => ({
              path,
              sha: blob,
              mode: "100644",
              type: "blob"
            }))
          };
        }
        throw new Error("HTTP 404");
      }
    });

  it("stands when only what the org never sees changed, and says which run and commit", () => {
    const answer = ask(world());
    expect(answer).toMatchObject({ reuse: true, run: 9 });
    expect(answer.why).toContain("run 9");
    expect(answer.why).toContain(MERGE);
  });

  const job = (w) => w.jobs[1];
  const planted = {
    "an Apex class changed": (w) =>
      (w.trees[NOWTREE]["force-app/main/default/classes/A.cls"] = "a2"),
    "a screen changed": (w) =>
      (w.trees[NOWTREE]["force-app/main/default/lwc/x/x.js"] = "x"),
    "a class removed": (w) =>
      delete w.trees[NOWTREE]["force-app/main/default/classes/A.cls"],
    "an unknown file": (w) => (w.trees[NOWTREE]["new.txt"] = "n"),
    "the org's workflow changed since": (w) => (w.trees[NOWTREE][FLOW] = "f2"),
    "a run whose own commit had another workflow, naming a commit of today's files":
      (w) => {
        w.trees[OWN][FLOW] = "skips-everything";
      },
    "a failed run": (w) => (w.runs[0].conclusion = "failure"),
    "a cancelled run": (w) => (w.runs[0].conclusion = "cancelled"),
    "a skipped org job": (w) => (job(w).conclusion = "skipped"),
    "a job that only passed, the org untouched": (w) => {
      job(w).steps = job(w).steps.map((s) => ({ ...s, conclusion: "skipped" }));
    },
    "a deploy with no Apex tests (screen)": (w) =>
      (job(w).steps[2].conclusion = "skipped"),
    "a run from before the marker": (w) => job(w).steps.pop(),
    "no deploy": (w) => job(w).steps.shift(),
    "no org job": (w) => w.jobs.pop(),
    "a run from a fork": (w) => (w.runs[0].head_repository.full_name = "x/r"),
    "another workflow": (w) => (w.runs[0].path = ".github/workflows/ci.yml"),
    "a nightly run": (w) => (w.runs[0].event = "schedule"),
    "a push run": (w) => (w.runs[0].event = "push"),
    "another pull request's run": (w) =>
      (w.runs[0].display_title = `tests ${MERGE} (#13): x`),
    "this run itself": (w) => (w.runs[0].id = 10),
    "a run that doesn't say what it tested": (w) =>
      (w.runs[0].display_title = "A batch"),
    "a named commit that isn't its own merge": (w) =>
      (w.commits[MERGE].parents[1].sha = HEAD2),
    "an older base with other Apex": (w) =>
      (w.trees[WAS]["force-app/main/default/classes/B.cls"] = "b"),
    "a file list cut short": (w) => (w.truncated = true),
    "a commit GitHub can't show": (w) => delete w.commits[MERGE],
    "no run": (w) => (w.runs = [])
  };
  for (const [name, plant] of Object.entries(planted)) {
    it(`runs everything for ${name}`, () => {
      const w = world();
      plant(w);
      let answer;
      try {
        answer = ask(w);
      } catch {
        return; // an unanswered question: the command says reuse=no
      }
      expect(answer.reuse).toBe(false);
    });
  }

  it("runs everything for a run started again, or no pull request", () => {
    expect(ask(world(), { GITHUB_RUN_ATTEMPT: "2" }).reuse).toBe(false);
    expect(ask(world(), { GITHUB_EVENT_NAME: "schedule" }).reuse).toBe(false);
  });

  it("the workflow reads the base branch's copy, never queues for a reused run, and marks only a full one", () => {
    const flow = yaml.load(
      fs.readFileSync(
        path.join(__dirname, "..", "..", ".github/workflows/ci-org.yml"),
        "utf8"
      )
    );
    const reuse = flow.jobs["pr-category"].steps.find((s) => s.id === "reuse");
    expect(reuse.run).toContain(
      'git show "origin/$BASE_REF:scripts/ci-once.js"'
    );
    expect(reuse.run).not.toContain("${{");
    const org = flow.jobs["scratch-org"];
    expect(org.name).toBe("Scratch org deploy and Apex tests");
    expect(org.if).toBe("${{ !cancelled() }}");
    expect(org.concurrency.group).toContain('"reused"');
    expect(org.env.ORG).toContain('"reused"');
    const names = org.steps.map((s) => s.name);
    expect(names).toContain("Deploy");
    expect(names.at(-1)).toBe("Every Apex test ran");
    expect(org.steps.at(-1).if).toBe(
      "env.ORG == 'yes' && env.CATEGORY != 'screen' && env.APEX_TESTS == 'all'"
    );
    expect(org.steps.every((s) => !s["continue-on-error"])).toBe(true);
  });

  // The step's own lines, with `base` as the base branch's scripts, run where the pull request's
  // own copy of ci-once.js would say yes.
  const reuseWith = (base) => {
    const step = yaml
      .load(
        fs.readFileSync(
          path.join(__dirname, "..", "..", ".github/workflows/ci-org.yml"),
          "utf8"
        )
      )
      .jobs["pr-category"].steps.find((s) => s.id === "reuse");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ci-reuse-"));
    const says = (who) => `console.log("reuse=yes\\nwhy=says ${who}")`;
    fs.mkdirSync(path.join(dir, "scripts"));
    fs.writeFileSync(path.join(dir, "scripts/ci-once.js"), says("the pr"));
    fs.writeFileSync(path.join(dir, "base.js"), base ? says("the base") : "");
    const seal = createSeal();
    seal.expect(
      "git",
      `#!/bin/sh\ncase "$*" in "show origin/main:scripts/ci-once.js"|"show origin/main:scripts/ci-pr-category.js") ${base ? `cat "${dir}/base.js"` : "exit 1"} ;; *) exit 99 ;; esac\n`
    );
    seal.replace("node", `#!/bin/sh\nexec "${process.execPath}" "$@"\n`);
    const out = path.join(dir, "out");
    fs.writeFileSync(out, "");
    try {
      execFileSync("/bin/bash", ["-e", "-c", step.run], {
        cwd: dir,
        stdio: "pipe",
        timeout: 30000,
        env: seal.env({
          BASE_REF: "main",
          RUNNER_TEMP: dir,
          GITHUB_OUTPUT: out
        })
      });
      return fs.readFileSync(out, "utf8");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      seal.finish();
    }
  };

  it("judges with the base branch's scripts, never the pull request's", () => {
    expect(reuseWith(true)).toBe("category=reused\nreason=says the base\n");
    expect(reuseWith(false)).toBe("");
  });
});

describe("CI-12: a required check is never skipped by a failed `once`", () => {
  // GitHub counts a skipped required check as passed, and without a status function a job is
  // skipped when anything above it failed.
  const load = (file) =>
    yaml.load(
      fs.readFileSync(
        path.join(__dirname, "..", "..", ".github/workflows", file),
        "utf8"
      )
    ).jobs;
  const above = (jobs, id) =>
    [].concat(jobs[id].needs || []).flatMap((n) => [n, ...above(jobs, n)]);

  it.each([
    ["ci.yml", "static"],
    ["ci-mac.yml", "connector"],
    ["ci-mac.yml", "core-engine"]
  ])("%s %s runs even so", (file, id) => {
    const jobs = load(file);
    expect(above(jobs, id)).toContain("once");
    expect(jobs[id].if).toMatch(/!cancelled\(\)|always\(\)/);
  });
});
