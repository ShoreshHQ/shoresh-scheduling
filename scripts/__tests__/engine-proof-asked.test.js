/**
 * What a run of the long proofs may be asked (scripts/engine-proof.sh plan), and what its totals pass
 * (report): elective seats visits alone are enough, and nothing at all never is.
 */
const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createSeal } = require("./data/sealed-run");

const { load } = require("js-yaml");

const SCRIPT = path.join(__dirname, "..", "engine-proof.sh");
const SHA = "a".repeat(40);
let at;

/** The step's exit code and all it said, with these settings. */
function step(args, settings) {
  const code = path.join(at, "code");
  fs.mkdirSync(code, { recursive: true });
  const seal = createSeal();
  seal.expectLocalGit();
  try {
    const git = (...rest) =>
      execFileSync("git", ["-C", code, ...rest], { env: seal.env() });
    git("init", "-q");
    git(
      ...["-c", "user.name=t", "-c", "user.email=t@example.com"],
      ...["-c", "core.hooksPath=/dev/null"],
      ...["commit", "-q", "--allow-empty", "-m", "code"]
    );
    const { status, stdout, stderr } = spawnSync("bash", [SCRIPT, ...args], {
      encoding: "utf8",
      env: seal.env({ PROOF_CODE: code, ...settings })
    });
    return { status, said: stdout + stderr };
  } finally {
    seal.finish();
  }
}
const plan = (settings) => step(["plan"], settings);
/** No shard of camps and no mistakes: only what the settings say. */
const report = (settings) =>
  step(["report", path.join(at, "counts")], {
    PROOF_SHARDS: "0",
    PROOF_SHA: SHA,
    PROOF_ASKED: "random:1:0 loose:1:0 floors:1:0",
    RESULT_DIFF: "skipped",
    RESULT_MUTANTS: "skipped",
    ...settings
  });

beforeEach(() => {
  at = fs.mkdtempSync(path.join(os.tmpdir(), "engine-proof-"));
});
afterEach(() => fs.rmSync(at, { recursive: true, force: true }));

describe("engine-proof.sh plan", () => {
  it("refuses a run asked to test nothing", () => {
    const { status, said } = plan({});
    expect(status).not.toBe(0);
    expect(said).toContain("nothing asked for");
  });

  it("takes elective seats visits alone, with no shard of camps", () => {
    const { status, said } = plan({ SEAT_BOARDS: "5000" });
    expect(said).toContain('{"include":[]}');
    expect(status).toBe(0);
  });

  it.each(["299", "-1", "many", "0300"])(
    "refuses %s of them, before a job starts",
    (SEAT_BOARDS) => {
      const { status, said } = plan({ SEAT_BOARDS });
      expect(status).not.toBe(0);
      expect(said).toContain("SEAT_BOARDS must be");
    }
  );
});

describe("engine-proof.sh report", () => {
  it("passes elective seats visits alone, and says how many", () => {
    const { status, said } = report({
      SEAT_BOARDS: "5000",
      RESULT_BOARDS: "success"
    });
    expect(said).toContain("20000 made-up runs");
    expect(said).not.toContain("covered exactly once");
    expect(status).toBe(0);
  });

  it.each(["failure", "cancelled", "skipped", ""])(
    "fails when they were asked for and ended %j",
    (RESULT_BOARDS) => {
      const { status, said } = report({ SEAT_BOARDS: "5000", RESULT_BOARDS });
      expect(status).not.toBe(0);
      expect(said).toContain("visits did not succeed");
    }
  );

  it.each([undefined, "", "0"])(
    "fails when visits failed though the number asked reads %j",
    (SEAT_BOARDS) => {
      for (const RESULT_BOARDS of ["failure", "cancelled"]) {
        const { status, said } = report({
          ...(SEAT_BOARDS !== undefined && { SEAT_BOARDS }),
          RESULT_BOARDS,
          // Camps were asked for as well: a mistakes run stands in for them.
          RESULT_MUTANTS: "success"
        });
        expect(said).toContain("visits did not succeed");
        expect(status).not.toBe(0);
      }
    }
  );

  it("fails when nothing ran", () => {
    const { status, said } = report({});
    expect(status).not.toBe(0);
    expect(said).toContain("Nothing ran");
  });
});

describe("engine-proof.yml", () => {
  const { jobs } = load(
    fs.readFileSync(
      path.join(__dirname, "../../.github/workflows/engine-proof.yml"),
      "utf8"
    )
  );
  const stepOf = (job, name) => job.steps.find((one) => one.name === name);

  it("gives the totals what the elective seats visits came to", () => {
    expect(jobs.report.needs).toContain("boards");
    const { env } = stepOf(
      jobs.report,
      "Totals, and every shard accounted for"
    );
    expect(env.RESULT_BOARDS).toBe("${{ needs.boards.result }}");
    expect(env.SEAT_BOARDS).toBe("${{ inputs.seat_boards }}");
  });

  it("lets no failed visit pass", () => {
    const visits = stepOf(jobs.boards, "The boards");
    for (const one of [jobs.boards, ...jobs.boards.steps]) {
      expect(one).not.toHaveProperty("continue-on-error");
    }
    // Named, bash stops at the first failure in a pipe; unnamed, it takes tee's word.
    expect(visits.shell).toBe("bash");
    const [, ran] = visits.run.split(/(?=^node --test )/m);
    expect(ran.trim()).toBe(
      'node --test test/seat-boards.test.ts test/seats-open-as-today.test.ts | tee -a "$GITHUB_STEP_SUMMARY"'
    );
    expect(visits.run).not.toMatch(/set \+/);
  });
});
