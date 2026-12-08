const fs = require("fs");
const path = require("path");
const { ciUsingTheOrg, FRESH_MS } = require("../ci-busy");

const NOW = Date.parse("2026-12-08T12:00:00Z");
const ago = (ms) => new Date(NOW - ms).toISOString();
const MIN = 60 * 1000;

/** A fake gh: `runs` by status, `jobs` by run id. */
const fake = (runs, jobs = {}) => {
  const asked = [];
  const gh = (args) => {
    asked.push(args);
    if (args[1] === "list") return runs[args[3]] || [];
    return { jobs: jobs[args[2]] || [] };
  };
  gh.asked = asked;
  return gh;
};
const check = (gh) => ciUsingTheOrg({ gh, now: NOW });
const ORG = "Scratch org deploy and Apex tests";

describe("ciUsingTheOrg", () => {
  it("is free when nothing is queued or running", () => {
    expect(check(fake({}))).toEqual({ busy: false, ignored: [] });
  });

  it("(a) is busy while a queued or running run's org job hasn't finished", () => {
    for (const [status, jobStatus] of [
      ["in_progress", "in_progress"],
      ["queued", "queued"],
      ["in_progress", "waiting"],
      ["in_progress", "pending"]
    ]) {
      const gh = fake(
        { [status]: [{ databaseId: 1, createdAt: ago(5 * 60 * MIN) }] },
        {
          1: [
            { name: "LWC Jest", status: "completed" },
            { name: ORG, status: jobStatus }
          ]
        }
      );
      expect(check(gh).busy).toBe(true);
    }
  });

  it("is free when the org job is finished or skipped, as on a push to main", () => {
    const gh = fake(
      { in_progress: [{ databaseId: 1, createdAt: ago(MIN) }] },
      {
        1: [
          { name: "LWC Jest", status: "in_progress" },
          { name: ORG, status: "completed", conclusion: "skipped" }
        ]
      }
    );
    expect(check(gh)).toEqual({ busy: false, ignored: [] });
  });

  it("(b) is busy for a run made in the last 30 minutes that has no jobs yet", () => {
    for (const status of ["queued", "in_progress"]) {
      const gh = fake({
        [status]: [{ databaseId: 2, createdAt: ago(FRESH_MS - MIN) }]
      });
      expect(check(gh)).toEqual({ busy: true, ignored: [] });
    }
  });

  it("is busy when a run's creation time can't be read (when in doubt)", () => {
    expect(check(fake({ queued: [{ databaseId: 2 }] })).busy).toBe(true);
    expect(
      check(fake({ queued: [{ databaseId: 2, createdAt: "garbage" }] })).busy
    ).toBe(true);
  });

  it("the ghost: a queued run with no jobs for over 30 minutes is not busy, and is named", () => {
    const since = "2026-12-07T09:15:00Z";
    const gh = fake({
      queued: [{ databaseId: 47899624194, createdAt: since }]
    });
    expect(check(gh)).toEqual({
      busy: false,
      ignored: [`ignored: run 47899624194 queued with no jobs since ${since}`]
    });
  });

  it("the ghost does not hide a real busy run beside it", () => {
    const gh = fake(
      {
        queued: [
          { databaseId: 3, createdAt: "2026-12-07T09:15:00Z" },
          { databaseId: 4, createdAt: ago(MIN) }
        ]
      },
      { 4: [{ name: ORG, status: "queued" }] }
    );
    const out = check(gh);
    expect(out.busy).toBe(true);
    expect(out.ignored).toHaveLength(1);
  });

  it("asks for every state a run can wait in, and each run once", () => {
    const gh = fake({
      queued: [{ databaseId: 5, createdAt: ago(MIN) }],
      pending: [{ databaseId: 5, createdAt: ago(MIN) }]
    });
    check(gh);
    const listed = gh.asked.filter((a) => a[1] === "list").map((a) => a[3]);
    expect(listed).toEqual(
      expect.arrayContaining([
        "in_progress",
        "queued",
        "waiting",
        "pending",
        "requested"
      ])
    );
    expect(gh.asked.filter((a) => a[1] === "view")).toHaveLength(1);
  });

  it("stops (throws) when CI can't be read", () => {
    const broken = () => {
      throw new Error("could not connect");
    };
    expect(() => check(broken)).toThrow("could not connect");
    const viewBroken = (args) => {
      if (args[1] === "view") throw new Error("view failed");
      return args[3] === "queued"
        ? [{ databaseId: 6, createdAt: ago(MIN) }]
        : [];
    };
    expect(() => check(viewBroken)).toThrow("view failed");
  });
});

describe("the five by-hand scripts", () => {
  const SCRIPTS = [
    "a11y-browser-check.mjs",
    "e2e-connect.js",
    "large-camp.js",
    "run-apex-tests.mjs",
    "break-rebuild/lib.js"
  ];
  it.each(SCRIPTS)("%s asks the shared check, not its own gh calls", (name) => {
    const text = fs.readFileSync(path.join(__dirname, "..", name), "utf8");
    expect(text).toMatch(/ci-busy/);
    expect(text).toMatch(/ciUsingTheOrg\(\)/);
    // It acts on the answer (stops or waits) and prints what the check ignored.
    expect(text).toMatch(/\.busy/);
    expect(text).toMatch(/\.ignored/);
    expect(text).not.toMatch(/"run",\s*"list"/);
    expect(text).not.toMatch(/"run",\s*"view"/);
  });
});
