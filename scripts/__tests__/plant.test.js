/**
 * scripts/plant.mjs says CAUGHT only when a planted mistake is caught by the test meant to catch
 * it. Its cases are plants taken as proof that proved nothing (2026-12-30/31): one that failed on
 * a build error, not the check (23:56); one the bundler dropped, so the app never had it (00:41);
 * and words that showed up elsewhere in the output than in what a failed test said.
 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  readPlant,
  readList,
  lastVerdict,
  tally,
  planted,
  verdict,
  said,
  holdIndex,
  restorePlant
} = require("../plant-rules.js");

const pass = {
  status: 0,
  output: "a.test.js: Tests:       3 passed, 3 total",
  failures: []
};
const failing = (
  failures,
  output = "a.test.js: Tests:       1 failed, 2 passed, 3 total  NOT PASSED: 1 failed"
) => ({
  status: 1,
  output,
  failures
});
const caught = failing([
  {
    name: "message › covered at 1440",
    message: "Expected false",
    loadFailed: false
  }
]);

describe("plant: the verdict", () => {
  it("caught: passes clean, and a failed test says the words", () => {
    expect(verdict(pass, caught, "covered at 1440")).toBeNull();
    const inMessage = failing([
      {
        name: "x",
        message: "AssertionError: covered at 1440",
        loadFailed: false
      }
    ]);
    expect(verdict(pass, inMessage, "covered at 1440")).toBeNull();
  });

  it("a failure that doesn't say the words proves nothing (23:56: a build error, not the check)", () => {
    const other = failing([
      {
        name: "x",
        message: "Error: Node-only module in the browser build",
        loadFailed: false
      }
    ]);
    expect(verdict(pass, other, "covered at 1440")).toMatch(
      /no failed test said/
    );
  });

  it("the words in a passing test's name, or anywhere in the output, are not the proof", () => {
    const elsewhere = failing(
      [{ name: "beta holds", message: "Expected 1", loadFailed: false }],
      "✓ alpha holds\n✕ beta holds\nNOT PASSED: 1 failed"
    );
    expect(verdict(pass, elsewhere, "alpha holds")).toMatch(
      /no failed test said/
    );
  });

  it("the words in the test's own source, quoted under a failure, are not the proof", () => {
    const quoted = failing([
      {
        name: "beta holds",
        message:
          "Expected 1\n  > 12 |   expect(alpha).toBe('covered at 1440');\n     13 | });\n    at Object.toBe (a.test.js:12:9)",
        loadFailed: false
      }
    ]);
    expect(verdict(pass, quoted, "covered at 1440")).toMatch(
      /no failed test said/
    );
  });

  it("a test file that didn't build or load proves nothing, in either runner", () => {
    const nodeLoad = failing([
      {
        name: "test/a.test.ts",
        message: "SyntaxError: broken",
        loadFailed: true
      }
    ]);
    expect(verdict(pass, nodeLoad, "broken")).toMatch(/didn't build or load/);
    const noSummary = failing(
      [],
      "a.test.js: no summary  NOT PASSED: no summary"
    );
    expect(verdict(pass, noSummary, "broken")).toMatch(/didn't build or load/);
  });

  it("a run stopped before it finished proves nothing", () => {
    expect(
      verdict(pass, { ...caught, status: null }, "covered at 1440")
    ).toMatch(/stopped/);
    expect(
      verdict(
        pass,
        { ...caught, error: new Error("ENOBUFS") },
        "covered at 1440"
      )
    ).toMatch(/stopped/);
  });

  it("an app built the same with the mistake in proves nothing (00:41: the bundler dropped it)", () => {
    expect(verdict(pass, caught, "covered at 1440", false)).toMatch(
      /app built the same/
    );
    expect(verdict(pass, caught, "covered at 1440", true)).toBeNull();
  });

  it("a mistake every test passes with survived", () => {
    expect(verdict(pass, pass, "covered at 1440")).toMatch(/^SURVIVED/);
  });

  it("tests that fail without the mistake prove nothing", () => {
    expect(verdict(caught, caught, "covered at 1440")).toMatch(
      /don't pass without the mistake/
    );
  });
});

describe("plant: what node's runner reports as failed", () => {
  it("only a test that ran and says the words counts: not node's quoted source, not a cancelled test", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plant-test-"));
    const file = path.join(dir, "failures.jsonl");
    spawnSync(
      process.execPath,
      [
        "--test",
        `--test-reporter=${path.join(__dirname, "..", "run-tests-reporter.mjs")}`,
        path.join(__dirname, "data", "plant", "fails.sample.mjs")
      ],
      { encoding: "utf8", env: { ...process.env, RUN_TESTS_FAILURES: file } }
    );
    const failures = fs
      .readFileSync(file, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    fs.rmSync(dir, { recursive: true, force: true });
    const saying = failures
      .filter((f) => said(f).includes("covered at 1440"))
      .map((f) => f.name);
    expect(saying).toEqual(["says its own words"]);
    expect(failures.some((f) => f.loadFailed)).toBe(true);
  });
});

describe("plant: putting it in", () => {
  it("replaces the text once", () => {
    expect(planted("a b c", "b", "x")).toBe("a x c");
  });

  it("refuses text that isn't there, or is there twice", () => {
    expect(() => planted("a b c", "z", "x")).toThrow(/isn't in the file/);
    expect(() => planted("b b", "b", "x")).toThrow(/more than once/);
  });

  it("refuses a plant that changes nothing, or has no test or no proof named", () => {
    const base = ["--in", "f.js", "--old", "a", "--expect", "w", "t.test.js"];
    expect(() => readPlant([...base, "--new", "a"])).toThrow(/plants nothing/);
    expect(() =>
      readPlant(["--in", "f.js", "--old", "a", "--new", "b", "--expect", "w"])
    ).toThrow(/Name the test files/);
    expect(() =>
      readPlant(["--in", "f.js", "--old", "a", "--new", "b", "t.test.js"])
    ).toThrow(/--expect is needed/);
    expect(readPlant([...base, "--new", "b"])).toMatchObject({
      file: "f.js",
      old: "a",
      new: "b",
      expect: "w"
    });
  });
});

describe("plant: nothing is committed while the mistake is in", () => {
  const git = (cwd, ...args) =>
    spawnSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=t", ...args], {
      cwd,
      encoding: "utf8"
    });

  it("git refuses to commit until the file is put back", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plant-held-"));
    try {
      const file = path.join(dir, "f.js");
      git(dir, "init", "-q");
      fs.writeFileSync(file, "right\n");
      git(dir, "add", "f.js");
      expect(git(dir, "commit", "-qm", "1", "--no-verify").status).toBe(0);
      const release = holdIndex(file);
      fs.writeFileSync(file, "planted\n");
      const commit = git(dir, "commit", "-qam", "2", "--no-verify");
      expect(commit.status).not.toBe(0);
      expect(commit.stderr).toContain("index.lock");
      expect(() => holdIndex(file)).toThrow(/git is busy/);
      release();
      expect(git(dir, "commit", "-qam", "3", "--no-verify").status).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("after a killed run, the commit still refuses and says how to put the file back", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plant-killed-"));
    const commit = (message) =>
      git(dir, "-c", "core.hooksPath=.git/hooks", "commit", "-qm", message);
    try {
      const file = path.join(dir, "f.js");
      git(dir, "init", "-q");
      fs.writeFileSync(file, "right\n");
      git(dir, "add", "f.js");
      expect(commit("1").status).toBe(0);
      holdIndex(file, "planted\n");
      fs.writeFileSync(file, "planted\n");
      // The run is killed here, and git's message says to remove the lock.
      fs.rmSync(path.join(dir, ".git/index.lock"));
      git(dir, "add", "f.js");
      const refused = commit("2");
      expect(refused.status).not.toBe(0);
      expect(refused.stderr).toContain("f.js");
      expect(refused.stderr).toContain("plant.mjs --restore");
      // The process that planted it is this one, still alive: say it isn't.
      restorePlant(dir, () => false);
      expect(fs.readFileSync(file, "utf8")).toBe("right\n");
      expect(git(dir, "status", "--porcelain").stdout).toBe("");
      fs.writeFileSync(file, "next\n");
      git(dir, "add", "f.js");
      expect(commit("3").status).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("plant: a list, and its count (four counts by hand were wrong in one day, 2026-12-31)", () => {
  const one = { in: "a.js", old: "x", new: "y", expect: "w", tests: ["t"] };

  it("reads each as one plant's arguments, and refuses a wrong or empty list", () => {
    expect(readList(JSON.stringify([one]))).toEqual([
      ["--in", "a.js", "--old", "x", "--new", "y", "--expect", "w", "t"]
    ]);
    for (const wrong of [
      [],
      {},
      [{ ...one, tests: [] }],
      [{ ...one, old: "y" }]
    ])
      expect(() => readList(JSON.stringify(wrong))).toThrow();
  });

  it("counts a run that ended any other way as proving nothing", () => {
    expect(
      tally(["CAUGHT: a", "SURVIVED: b", "PROVED NOTHING: c", "", "CAUGHT: d"])
    ).toBe("Planted 5: CAUGHT 2, SURVIVED 1, PROVED NOTHING 2.");
  });

  it("reads the verdict though its words run over several lines", () => {
    expect(lastVerdict('x\nCAUGHT: with "one\ntwo" with it\n')).toMatch(
      /^CAUGHT/
    );
    expect(lastVerdict("it broke")).toBe("");
  });

  it("runs every one of a list, and fails unless all were caught", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plant-list-"));
    try {
      const list = path.join(dir, "plants.json");
      const gone = {
        ...one,
        in: path.join(dir, "gone.js"),
        tests: [__filename]
      };
      fs.writeFileSync(list, JSON.stringify([gone, gone]));
      const go = () =>
        spawnSync(
          process.execPath,
          [path.join(__dirname, "..", "plant.mjs"), "--list", list],
          { encoding: "utf8" }
        );
      const ran = go();
      expect(ran.status).toBe(1);
      expect(ran.stdout).toContain("Planted 2: CAUGHT 0");
      // A list it can't read is refused, with the reason.
      fs.writeFileSync(list, "[]");
      const refused = go();
      expect(refused.status).toBe(2);
      expect(refused.stderr).toMatch(/\S/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20000);
});
