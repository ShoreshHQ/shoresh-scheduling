const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const yaml = require("js-yaml");
const libCoverage = require("istanbul-lib-coverage");
const {
  assign,
  problems,
  makeProof,
  parseResults,
  testPatterns,
  disagreements,
  homeless,
  readTimes,
  timesOf,
  main
} = require("../ci-split");
const { unmet, main: mergeCoverage } = require("../ci-coverage-merge");

// Long checks in parts (docs/ci-setup.md, "Long checks in parts"): the split balances by time, the
// proof fails on any file not run exactly once, and the coverage limits hold on the parts together.

const names = (n) =>
  Array.from(
    { length: n },
    (_, i) => `t/f${String(i).padStart(2, "0")}.test.js`
  );
const total = (parts, cost) =>
  parts.map((p) => p.reduce((s, f) => s + cost(f), 0));

describe("assign", () => {
  it("gives every file to exactly one part, the same way each time", () => {
    const files = names(40);
    const times = Object.fromEntries(files.map((f, i) => [f, (i % 7) + 1]));
    const a = assign(files, times, {}, 3);
    expect(assign([...files].reverse(), times, {}, 3)).toEqual(a);
    expect(a.flat().sort()).toEqual(files);
  });

  it("balances by time, not by count", () => {
    const files = names(10);
    const times = { [files[0]]: 100 };
    for (const f of files.slice(1)) times[f] = 10;
    const parts = assign(files, times, {}, 2);
    // One 100 s file alone against nine 10 s files: 100 and 90, not five and five.
    expect(parts.map((p) => p.length).sort()).toEqual([1, 9]);
    expect(total(parts, (f) => times[f]).sort((a, b) => a - b)).toEqual([
      90, 100
    ]);
  });

  it("puts a file with no time yet by its size, beside the known ones", () => {
    const files = names(4);
    const times = { [files[0]]: 50, [files[1]]: 50, [files[2]]: 10 };
    const sizes = {
      [files[0]]: 1000,
      [files[1]]: 1000,
      [files[2]]: 200,
      [files[3]]: 2000
    };
    // The rate is 110 s / 2200 B = 0.05 s per byte, so the new file counts for 100 s.
    const parts = assign(files, times, sizes, 2);
    const withNew = parts.find((p) => p.includes(files[3]));
    expect(withNew).not.toContain(files[0]);
    expect(withNew).not.toContain(files[1]);
  });

  it("splits by size alone when no file has a time", () => {
    const files = names(3);
    const parts = assign(
      files,
      {},
      { [files[0]]: 9, [files[1]]: 5, [files[2]]: 4 },
      2
    );
    expect(parts.find((p) => p.includes(files[0]))).toEqual([files[0]]);
  });
});

describe("the committed times (scripts/ci-test-times.json)", () => {
  it("name only files the suite still has, so a deleted or moved test file leaves the list", () => {
    const { universe } = require("../ci-split");
    const times = require("../ci-test-times.json");
    for (const suite of Object.keys(times)) {
      const has = new Set(universe(suite));
      const stale = Object.keys(times[suite]).filter((f) => !has.has(f));
      expect({ suite, stale }).toEqual({ suite, stale: [] });
    }
  });
});

describe("last night's times", () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ci-times-"));
  afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

  it("split the parts where GitHub has them, and the kept ones otherwise, saying so", () => {
    const file = path.join(folder, "times.json");
    fs.writeFileSync(file, '{"jest":{"a":3}}');
    expect(readTimes(file)).toEqual({ jest: { a: 3 } });
    const said = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const kept = require("../ci-test-times.json");
      expect(readTimes(path.join(folder, "gone.json"))).toEqual(kept);
      expect(said.mock.calls.join()).toMatch(/^::warning::/);
      said.mockClear();
      expect(readTimes("")).toEqual(kept);
      expect(said).not.toHaveBeenCalled();
    } finally {
      said.mockRestore();
    }
  });

  it("come from every part, for the files there still are; a suite the run lacks keeps its own", () => {
    fs.writeFileSync(path.join(folder, "a.test.js"), "");
    fs.writeFileSync(path.join(folder, "b.test.js"), "");
    const part = (file, seconds) => ({
      suite: "jest",
      files: { [file]: { seconds } }
    });
    const proofs = [
      part("b.test.js", 2.04),
      part("a.test.js", 1),
      part("gone.test.js", 9)
    ];
    expect(
      timesOf(proofs, { jest: { old: 5 }, walk: { w: 7 } }, folder)
    ).toEqual({ jest: { "a.test.js": 1, "b.test.js": 2 }, walk: { w: 7 } });
  });
});

describe("testPatterns", () => {
  it("reads the quoted patterns of the script npm test runs", () => {
    expect(
      testPatterns(
        'node --test --import ./test/limit.ts --test-concurrency=1 "test/*.test.ts"'
      )
    ).toEqual(["test/*.test.ts"]);
    expect(testPatterns("node --test")).toEqual([]);
  });
});

const proof = (part, of, assigned, ran, extra = {}) => ({
  suite: "jest",
  part,
  of,
  assigned,
  files: Object.fromEntries(
    ran.map((f) => [f, { seconds: 1, tests: 2, failed: 0, ...extra }])
  )
});

describe("problems: the proof that every file ran in exactly one part", () => {
  const all = ["a", "b", "c", "d"];
  const good = [
    proof(1, 2, ["a", "c"], ["a", "c"]),
    proof(2, 2, ["b", "d"], ["b", "d"])
  ];

  it("finds nothing wrong when each file ran once", () => {
    expect(problems("jest", all, good)).toEqual([]);
  });

  it("finds a file that exists and ran nowhere (a new file left out of the parts)", () => {
    const found = problems("jest", [...all, "e"], good);
    expect(found).toEqual(["e exists and ran in no part."]);
  });

  it("finds a file that ran twice", () => {
    const found = problems("jest", all, [
      proof(1, 2, ["a", "c"], ["a", "c", "b"]),
      proof(2, 2, ["b", "d"], ["b", "d"])
    ]);
    expect(found.join("\n")).toMatch("b ran in 2 parts (1, 2).");
  });

  it("finds a file given to a part that did not run it", () => {
    const found = problems("jest", all, [
      proof(1, 2, ["a", "c"], ["a"]),
      proof(2, 2, ["b", "d"], ["b", "d"])
    ]);
    expect(found).toContain("c was given to part 1 and did not run there.");
    expect(found).toContain("c exists and ran in no part.");
  });

  it("finds a file that ran but is not a test file of the suite", () => {
    const found = problems("jest", all, [
      good[0],
      proof(2, 2, ["b", "d"], ["b", "d", "z"])
    ]);
    expect(found.join("\n")).toMatch(
      "z ran but is not a test file of this suite."
    );
  });

  it("finds a part that left no proof, and no proof at all", () => {
    expect(problems("jest", all, [good[0]])).toContain(
      "Part 2 of 2 left no proof."
    );
    expect(problems("jest", all, [])).toHaveLength(1);
  });

  it("finds a part counted twice and parts that disagree on how many there are", () => {
    expect(problems("jest", all, [good[0], good[0], good[1]])).toContain(
      "Part 1 of 2 left 2 proofs."
    );
    const found = problems("jest", all, [good[0], { ...good[1], of: 3 }]);
    expect(found.join("\n")).toMatch("says there are 3 parts");
  });
});

describe("what a part ran, read from each tool's own file", () => {
  it("reads Jest's --json file, a suite that failed to load as one failed test", () => {
    const root = "/r";
    const files = parseResults(
      "jest",
      {
        testResults: [
          {
            name: "/r/x/a.test.js",
            status: "passed",
            startTime: 1000,
            endTime: 3500,
            assertionResults: [{ status: "passed" }, { status: "failed" }]
          },
          {
            name: "/r/x/b.test.js",
            status: "failed",
            startTime: 0,
            endTime: 10,
            assertionResults: []
          }
        ]
      },
      root
    );
    expect(files).toEqual({
      "x/a.test.js": { seconds: 2.5, tests: 2, failed: 1 },
      "x/b.test.js": { seconds: 0.01, tests: 0, failed: 1 }
    });
  });

  it("reads the node:test reporter's file", () => {
    const made = makeProof(
      "cloudflare",
      1,
      2,
      ["cloudflare/test/a.test.ts"],
      {
        files: {
          "/r/cloudflare/test/a.test.ts": { seconds: 3, tests: 5, failed: 0 }
        }
      },
      "/r"
    );
    expect(made.files).toEqual({
      "cloudflare/test/a.test.ts": { seconds: 3, tests: 5, failed: 0 }
    });
  });
});

describe("the node:test reporter", () => {
  it("counts a group a shared helper makes for the test file that fills it", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ci-reporter-"));
    try {
      const write = (name, text) =>
        fs.writeFileSync(path.join(dir, name), text);
      write(
        "helper.mjs",
        'import { describe } from "node:test"; export const group = (fill) => describe("g", fill);'
      );
      const slow =
        'import { it } from "node:test"; import { group } from "./helper.mjs"; group(() => it("waits", () => new Promise((done) => setTimeout(done, 300))));';
      write("a.test.mjs", slow);
      write(
        "b.test.mjs",
        'import { it } from "node:test"; it("one", () => {});'
      );
      const reporter = path.join(__dirname, "../ci-node-test-reporter.mjs");
      const said = execFileSync(
        process.execPath,
        [
          ...["--test", "--test-concurrency=1"],
          `--test-reporter=${reporter}`,
          ...["a.test.mjs", "b.test.mjs"]
        ],
        {
          cwd: dir,
          encoding: "utf8",
          timeout: 30000,
          env: { PATH: process.env.PATH }
        }
      );
      const files = Object.fromEntries(
        Object.entries(JSON.parse(said).files).map(([f, r]) => [
          path.basename(f),
          r
        ])
      );
      expect(Object.keys(files).sort()).toEqual(["a.test.mjs", "b.test.mjs"]);
      expect(files["a.test.mjs"].tests).toBe(1);
      expect(files["a.test.mjs"].seconds).toBeGreaterThan(0.25);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("a test nothing runs", () => {
  it("is found by its name, wherever it is", () => {
    const run = new Set(["connect/__tests__/a.test.js"]);
    const files = [
      "connect/__tests__/a.test.js",
      "rulebook/differential/__tests__/seeds-1.test.js",
      "cloudflare/test/limit.ts",
      "cloudflare/trial/b.test.ts",
      "scripts/__tests__/c.test.mjs"
    ];
    expect(homeless(files, run)).toEqual(files.slice(3));
  });
});

describe("prove, run as the gathering job runs it", () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ci-split-"));
  afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));
  const lines = [];
  const out = { log: (line) => lines.push(line) };

  it("passes when the proofs hold every file the suite has once, and fails when one is dropped", () => {
    // The real cloudflare suite: every file `npm test` runs there.
    const existing = require("../ci-split").universe("cloudflare");
    expect(existing.length).toBeGreaterThan(10);
    expect(
      existing.every((f) => /^cloudflare\/test\/[^/]+\.test\.ts$/.test(f))
    ).toBe(true);
    const write = (part, assigned) => {
      const dir = path.join(folder, `part-${part}`);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, "ran.json"),
        JSON.stringify({
          ...proof(part, 2, assigned, assigned),
          suite: "cloudflare"
        })
      );
    };
    const half = Math.ceil(existing.length / 2);
    write(1, existing.slice(0, half));
    write(2, existing.slice(half));
    expect(main(["prove", "cloudflare", folder], out)).toBe(0);
    write(2, existing.slice(half + 1));
    lines.length = 0;
    expect(main(["prove", "cloudflare", folder], out)).toBe(1);
    expect(lines.join("\n")).toContain(
      `::error::${existing[half]} exists and ran in no part.`
    );
  });
});

describe("coverage limits on the parts together", () => {
  const root = "/r";
  const file = (name, covered, total) => ({
    path: `${root}/lwc/engine/${name}`,
    statementMap: {},
    fnMap: {},
    branchMap: Object.fromEntries(
      Array.from({ length: total }, (_, i) => [
        String(i),
        {
          type: "if",
          locations: [
            { start: { line: 1, column: 0 }, end: { line: 1, column: 1 } }
          ]
        }
      ])
    ),
    s: {},
    f: {},
    b: Object.fromEntries(
      Array.from({ length: total }, (_, i) => [
        String(i),
        [i < covered ? 1 : 0]
      ])
    )
  });
  const mapOf = (...files) => {
    const map = libCoverage.createCoverageMap({});
    for (const f of files) map.merge({ [f.path]: f });
    return map;
  };

  it("holds the folder as a whole, as Jest does", () => {
    const limits = { "./lwc/engine/": { branches: 90 } };
    // Two files of 10 branches: 10 + 8 covered is 90%, which meets the limit.
    expect(
      unmet(mapOf(file("a.js", 10, 10), file("b.js", 8, 10)), limits, root)
    ).toEqual([]);
    expect(
      unmet(mapOf(file("a.js", 10, 10), file("b.js", 7, 10)), limits, root)
    ).toEqual([
      'Jest: "./lwc/engine/" coverage threshold for branches (90%) not met: 85%'
    ]);
  });

  it("adds up a file measured in two parts", () => {
    const limits = { "./lwc/engine/": { branches: 90 } };
    // Each part alone is under 90%; together every branch of the file is covered.
    const a = { ...file("a.js", 5, 10) };
    const b = {
      ...file("a.js", 10, 10),
      b: Object.fromEntries(
        Array.from({ length: 10 }, (_, i) => [String(i), [i < 5 ? 0 : 1]])
      )
    };
    expect(unmet(mapOf(a), limits, root)).toHaveLength(1);
    expect(unmet(mapOf(a, b), limits, root)).toEqual([]);
  });

  it("fails a folder with no data, and refuses a limit it can't hold", () => {
    expect(
      unmet(
        mapOf(file("a.js", 1, 1)),
        { "./lwc/other/": { branches: 1 } },
        root
      )
    ).toEqual(["Jest: Coverage data for ./lwc/other/ was not found."]);
    expect(() => unmet(mapOf(), { global: { branches: 1 } }, root)).toThrow(
      /folders only/
    );
  });

  it("fails when there is no coverage at all", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "ci-cov-"));
    try {
      expect(mergeCoverage(empty, { log() {} })).toBe(1);
    } finally {
      fs.rmSync(empty, { recursive: true, force: true });
    }
  });

  it("reads its limits from jest.config.js, which still names every engine", () => {
    const { coverageThreshold } = require("../../jest.config.js");
    expect(coverageThreshold).toEqual({
      "./force-app/main/default/lwc/engine/": { branches: 90 },
      "./force-app/main/default/lwc/electiveEngine/": { branches: 89.9 },
      "./force-app/main/default/lwc/importEngine/": { branches: 90 }
    });
  });
});

describe("ci.yml: the jobs that gather the parts can't pass over a part that didn't", () => {
  const CI = yaml.load(
    fs.readFileSync(
      path.join(__dirname, "..", "..", ".github", "workflows", "ci.yml"),
      "utf8"
    )
  ).jobs;
  const WALK = yaml.load(
    fs.readFileSync(
      path.join(__dirname, "../../.github/workflows/walk-screens.yml"),
      "utf8"
    )
  ).jobs;

  it("shares every long check out by last night's times, one file for all its parts", () => {
    expect(CI["test-times"].steps.map((s) => s.run).join()).toContain(
      "ci-split.js recent test-times.json"
    );
    for (const [job, needs] of [
      [CI["jest-part"], CI["jest-part"].needs],
      [CI["cloudflare-tests"], CI["cloudflare-tests"].needs],
      [WALK.walk, CI["real-screens"].needs]
    ]) {
      expect(needs).toContain("test-times");
      const at = job.steps.findIndex((s) => s.with?.name === "test-times");
      const split = job.steps.findIndex((s) =>
        /ci-split\.js part/.test(s.run || "")
      );
      expect(at).toBeGreaterThan(-1);
      expect(split).toBeGreaterThan(at);
      expect(job.steps[at]["continue-on-error"]).toBe(true);
      expect(job.env.TEST_TIMES).toBe(
        `${job.steps[at].with.path}/test-times.json`
      );
    }
  });

  it("runs every half of the namespaced run", () => {
    const { strategy, steps } = CI["jest-namespaced"];
    const count = strategy.matrix.part.length;
    expect(strategy.matrix.part).toEqual(
      Array.from({ length: count }, (_, i) => i + 1)
    );
    expect(steps.map((s) => s.run || "").join("\n")).toContain(
      "--shard=${{ matrix.part }}/${{ strategy.job-total }}"
    );
  });

  it("keeps the names that merging and the docs look for", () => {
    expect(CI.jest.name).toBe("LWC Jest");
    expect(CI.cloudflare.name).toBe("Cloudflare Worker, run locally");
    expect(CI.static.name).toBe("LWC Jest and Code Analyzer");
    expect(CI.static.needs).toEqual(
      expect.arrayContaining(["jest", "cloudflare"])
    );
    // No part has a gathering job's name, so a check looking for one can't find a part.
    for (const [id, job] of Object.entries(CI)) {
      if (!["jest", "cloudflare"].includes(id)) {
        expect(job.name).not.toMatch(
          /^(LWC Jest|Cloudflare Worker, run locally)$/
        );
      }
    }
  });

  it("makes each gathering job wait for every part and run even when one failed", () => {
    // "once" (CI-12) only says whether a push to main was already proved; it is not a part.
    expect(CI.jest.needs).toEqual(["once", "jest-part"]);
    expect(WALK.walked.needs).toBe("walk");
    expect(WALK.walked.if).toBeUndefined();
    expect(CI.jest.if).toMatch(/^\$\{\{ always\(\)/);
    expect(CI.cloudflare.needs).toEqual(
      expect.arrayContaining([
        "cloudflare-build",
        "cloudflare-checks",
        "cloudflare-tests"
      ])
    );
    expect(CI.cloudflare.if).toMatch(/^\$\{\{ always\(\) && /);
  });

  it("starts by failing on any part result but success", () => {
    const first = (job) => job.steps[0].run;
    expect(first(CI.jest)).toMatch(/!= "success"/);
    expect(first(CI.jest)).toMatch(/exit 1/);
    expect(first(CI.cloudflare)).toMatch(/!= "success"/);
    expect(first(CI.cloudflare)).toMatch(/exit 1/);
    expect(CI.jest.steps[0].env.PARTS_RESULT).toBe(
      "${{ needs.jest-part.result }}"
    );
    for (const need of CI.cloudflare.needs.filter((n) => n !== "once")) {
      expect(CI.cloudflare.steps[0].env.RESULTS).toContain(
        `needs.${need}.result`
      );
    }
  });

  it("proves every file ran once, and holds the limits, in the gathering jobs", () => {
    const runs = (job) => job.steps.map((s) => s.run || "").join("\n");
    expect(runs(CI.jest)).toContain("ci-split.js prove jest");
    expect(runs(CI.jest)).toContain("ci-coverage-merge.js");
    expect(runs(CI.cloudflare)).toContain("ci-split.js prove cloudflare");
    expect(runs(WALK.walked)).toContain("ci-split.js prove walk");
  });

  it("does not hold a part to the limits alone, and leaves the limits where they were", () => {
    const partRun = CI["jest-part"].steps.map((s) => s.run || "").join("\n");
    expect(partRun).toContain("--coverageThreshold='{}'");
    expect(JSON.stringify(CI)).not.toMatch(/branches[^"]*[0-9]/);
  });

  it("runs types and lint once, outside the test parts", () => {
    const runs = (job) => job.steps.map((s) => s.run || "").join("\n");
    expect(runs(CI["cloudflare-checks"])).toMatch(
      /npm run types[\s\S]*npm run lint/
    );
    expect(runs(CI["cloudflare-tests"])).not.toMatch(/npm run (types|lint)/);
  });
});

describe("what ci.yml runs is what the repository says it runs", () => {
  const read = (...file) =>
    fs.readFileSync(path.join(__dirname, "..", "..", ...file), "utf8");
  const CI = yaml.load(read(".github", "workflows", "ci.yml")).jobs;
  const MAC = yaml.load(read(".github", "workflows", "ci-mac.yml")).jobs;
  const WALK = yaml.load(read(".github", "workflows", "walk-screens.yml")).jobs;

  it.each([
    ["the Worker's tests", CI["cloudflare-tests"], "test", ""],
    ["the walks", WALK.walk, "app:test", "node app/build.ts && "]
  ])("runs %s with exactly the command npm runs", (_, job, script, first) => {
    const pkg = JSON.parse(read("cloudflare", "package.json"));
    const step = job.steps.find((s) => (s.run || "").includes("node --test"));
    const command = step.run
      .replace(/\\\n/g, " ")
      .split("\n")
      .find((line) => line.trim().startsWith("node --test"));
    // Only what CI adds: its own reporters, and this part's files for the pattern.
    const asNpmRuns = command
      .replace(/--test-reporter(-destination)?=\S+/g, "")
      .replace(
        '"${files[@]}"',
        testPatterns(pkg.scripts[script])
          .map((p) => `"${p}"`)
          .join(" ")
      )
      .split(/\s+/)
      .filter(Boolean)
      .join(" ");
    expect(`${first}${asNpmRuns}`).toBe(pkg.scripts[script]);
    if (first) expect(step.run).toContain("\nnode app/build.ts\n");
    // npm would run these around it, and CI wouldn't.
    expect(pkg.scripts.pretest).toBeUndefined();
    expect(pkg.scripts.posttest).toBeUndefined();
  });

  it("decides the Cloudflare and core checks are needed when the splitter changes", () => {
    for (const jobs of [CI, MAC]) {
      const run = jobs["core-changes"].steps.find((s) => s.id === "decide").run;
      const rule = new RegExp(/grep -qE '([^']*)'/.exec(run)[1]);
      for (const file of [
        "scripts/ci-split.js",
        "scripts/ci-node-test-reporter.mjs",
        "scripts/ci-test-times.json",
        "scripts/ci-coverage-merge.js",
        "cloudflare/package.json",
        "jest.config.js"
      ]) {
        expect(rule.test(file)).toBe(true);
      }
      expect(rule.test("scripts/old-name.js")).toBe(false);
    }
  });

  it("checks the parts' files against a read of the folder that shares no code with the splitter", () => {
    const runs = (job) => job.steps.map((s) => s.run || "").join("\n");
    expect(runs(CI.cloudflare)).toMatch(
      /ci-test-files\.sh cloudflare >[\s\S]*prove cloudflare parts "\$RUNNER_TEMP\/exist\.txt"/
    );
    expect(runs(CI.jest)).toMatch(
      /ci-test-files\.sh jest >[\s\S]*prove jest parts "\$RUNNER_TEMP\/exist\.txt"/
    );
    const list = fs.readFileSync(
      path.join(__dirname, "../ci-test-files.sh"),
      "utf8"
    );
    expect(list).toContain("ls cloudflare/test/*.test.ts");
    expect(list).toContain("git ls-files");
    expect(list).not.toMatch(/ci-split\.js [a-z]|node /);
  });

  it("lets a part that is run again in the same run replace its files", () => {
    for (const id of ["jest-part", "cloudflare-tests"]) {
      const upload = CI[id].steps.find((s) =>
        (s.uses || "").startsWith("actions/upload-artifact")
      );
      expect(upload.with.overwrite).toBe(true);
    }
  });
});

describe("a splitter that loses files cannot agree with itself", () => {
  it("finds files only one of the two listings has", () => {
    expect(disagreements(["a", "b"], ["a", "b"])).toEqual([]);
    expect(disagreements(["a"], ["a", "app-x"])).toEqual([
      "app-x is in the folder but ci-split.js does not list it."
    ]);
    expect(disagreements(["a", "z"], ["a"])).toEqual([
      "z is listed by ci-split.js but is not in the folder."
    ]);
    expect(disagreements(["a"], [])).toHaveLength(1);
  });

  it("fails a file whose tests are all skipped: it proved nothing", () => {
    const files = parseResults(
      "jest",
      {
        testResults: ["pending", "passed"].map((status, i) => ({
          name: `/r/${i}.test.js`,
          status: "passed",
          startTime: 0,
          endTime: 0,
          assertionResults: [{ status }]
        }))
      },
      "/r"
    );
    const all = Object.keys(files);
    expect(
      problems("jest", all, [
        { suite: "jest", part: 1, of: 1, assigned: all, files }
      ])
    ).toEqual([expect.stringContaining("0.test.js ran no test")]);
  });

  it("fails when the reporter says nothing ran", () => {
    const all = ["a", "b"];
    const found = problems("jest", all, [
      { suite: "jest", part: 1, of: 1, assigned: all, files: {} }
    ]);
    expect(found).toEqual([
      "a was given to part 1 and did not run there.",
      "b was given to part 1 and did not run there.",
      "a exists and ran in no part.",
      "b exists and ran in no part."
    ]);
  });
});

// Taken out of the lint command, each of these would go quiet with every test green.
it("npm run lint asks what nothing runs and what nobody placed", () => {
  const { lint } = require("../../package.json").scripts;
  expect(lint).toContain("scripts/ci-split.js homeless");
  expect(lint).toContain("scripts/ci-pr-category.js --unplaced");
});

describe("a negative coverage limit", () => {
  it("means at most that many unmet, as in Jest", () => {
    const map = libCoverage.createCoverageMap({});
    map.merge({
      "/r/lwc/engine/a.js": {
        path: "/r/lwc/engine/a.js",
        statementMap: {},
        fnMap: {},
        branchMap: { 0: { type: "if", locations: [{}, {}] } },
        s: {},
        f: {},
        b: { 0: [1, 0, 0] }
      }
    });
    const at = (limit) =>
      unmet(map, { "./lwc/engine/": { branches: limit } }, "/r");
    expect(at(-2)).toEqual([]);
    expect(at(-1)).toEqual([
      'Jest: "./lwc/engine/" coverage threshold for branches (1 unmet) not met: 2 unmet'
    ]);
  });
});
