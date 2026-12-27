const fs = require("fs");
const os = require("os");
const path = require("path");
const { sfJson, apex, apexFile } = require("../org-session");

/**
 * A stand-in for sf, first on PATH: it notes each call (its arguments, whether autoupdate was off,
 * and the Apex it was given) in a log and answers what the test sets in FAKE_SF_*.
 */
const FAKE = `#!${process.execPath}
const fs = require("fs");
const args = process.argv.slice(2);
const file = args[args.indexOf("--file") + 1];
fs.appendFileSync(process.env.FAKE_SF_LOG, JSON.stringify({
  args,
  autoupdateOff: process.env.SF_DISABLE_AUTOUPDATE,
  cwd: process.cwd(),
  apex: args.includes("--file") ? fs.readFileSync(file, "utf8") : null,
  file
}) + "\\n");
const wait = Number(process.env.FAKE_SF_SLEEP || 0);
if (wait) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait); }
if (process.env.FAKE_SF_STDERR) process.stderr.write(process.env.FAKE_SF_STDERR);
if (process.env.FAKE_SF_STDOUT) process.stdout.write(process.env.FAKE_SF_STDOUT);
if (process.env.FAKE_SF_STDOUT_FILE) process.stdout.write(fs.readFileSync(process.env.FAKE_SF_STDOUT_FILE));
process.exitCode = Number(process.env.FAKE_SF_EXIT || 0);
`;

const answer = (result, extra = {}) =>
  JSON.stringify({ status: 0, result, ...extra });
const GOOD = answer({ success: true, logs: "the debug log" });

let dir;
let log;
const saved = { ...process.env };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "org-session-test-"));
  fs.writeFileSync(path.join(dir, "sf"), FAKE, { mode: 0o755 });
  log = path.join(dir, "calls.log");
  process.env.PATH = `${dir}:${saved.PATH}`;
  process.env.FAKE_SF_LOG = log;
  for (const k of ["STDOUT", "STDOUT_FILE", "STDERR", "EXIT", "SLEEP"]) {
    delete process.env[`FAKE_SF_${k}`];
  }
});

afterEach(() => {
  process.env.PATH = saved.PATH;
  fs.rmSync(dir, { recursive: true, force: true });
});

const sfSays = (stdout, more = {}) => {
  process.env.FAKE_SF_STDOUT = stdout;
  Object.entries(more).forEach(([k, v]) => {
    process.env[`FAKE_SF_${k}`] = String(v);
  });
};
const calls = () =>
  fs.existsSync(log)
    ? fs
        .readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l))
    : [];
const thrown = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.message;
  }
  throw new Error("nothing was thrown");
};

// The way each by-hand script said its Apex errors.
const A11Y = {
  org: "the-org",
  label: "Anonymous Apex",
  unreadable: "Anonymous Apex gave no answer from the test org.",
  lastResort: "stackTrace",
  noReason: "no reason given",
  showLine: true
};
const E2E = {
  org: "the-org",
  label: "seed.apex",
  unreadable: "seed.apex failed: no answer"
};
const BREAK = { org: "the-org" };

describe("org-session apex", () => {
  it("runs the Apex from a file, in the org, asking for JSON, and gives the log back", () => {
    sfSays(GOOD);
    expect(apex("System.debug(1);", BREAK)).toBe("the debug log");
    const [call] = calls();
    expect(call.args).toEqual([
      "apex",
      "run",
      "--file",
      call.file,
      "--target-org",
      "the-org",
      "--json"
    ]);
    expect(call.apex).toBe("System.debug(1);");
    expect(call.autoupdateOff).toBe("true");
  });

  it("gives an empty log when the run had none, and takes the file away after", () => {
    sfSays(answer({ success: true }));
    expect(apex("x", BREAK)).toBe("");
    expect(fs.existsSync(calls()[0].file)).toBe(false);
    expect(fs.existsSync(path.dirname(calls()[0].file))).toBe(false);
  });

  it("takes the file away after a failure too", () => {
    sfSays(answer({ success: false, compileProblem: "bad" }));
    expect(() => apex("x", BREAK)).toThrow("bad");
    expect(fs.existsSync(path.dirname(calls()[0].file))).toBe(false);
  });

  it("apexFile runs a file as it is and leaves it", () => {
    const mine = path.join(dir, "mine.apex");
    fs.writeFileSync(mine, "System.debug(2);");
    sfSays(GOOD);
    expect(apexFile(mine, E2E)).toBe("the debug log");
    expect(calls()[0].file).toBe(mine);
    expect(fs.existsSync(mine)).toBe(true);
  });

  it("takes a debug log of megabytes", () => {
    const big = path.join(dir, "big.json");
    fs.writeFileSync(
      big,
      answer({ success: true, logs: "x".repeat(3 * 1024 * 1024) })
    );
    process.env.FAKE_SF_STDOUT_FILE = big;
    expect(apex("x", BREAK)).toHaveLength(3 * 1024 * 1024);
  });

  it("runs sf in the folder asked for", () => {
    sfSays(GOOD);
    apex("x", { ...BREAK, cwd: fs.realpathSync(dir) });
    expect(calls()[0].cwd).toBe(fs.realpathSync(dir));
  });

  describe("a compile problem", () => {
    const said = answer({
      success: false,
      compileProblem: "Unexpected token",
      exceptionMessage: "ignored",
      line: 3
    });
    it.each([
      ["a11y", A11Y, "Anonymous Apex failed: Unexpected token (line 3)"],
      ["e2e", E2E, "seed.apex failed: Unexpected token"],
      ["break-rebuild", BREAK, "Unexpected token"]
    ])("%s says it in its own words", (_n, options, words) => {
      sfSays(said);
      expect(thrown(() => apex("x", options))).toBe(words);
    });
  });

  describe("an exception", () => {
    const said = answer({
      success: false,
      exceptionMessage: "Too many SOQL",
      exceptionStackTrace: "Class.X: line 1",
      line: -1
    });
    it.each([
      ["a11y", A11Y, "Anonymous Apex failed: Too many SOQL"],
      ["e2e", E2E, "seed.apex failed: Too many SOQL"],
      ["break-rebuild", BREAK, "Too many SOQL"]
    ])(
      "%s says it in its own words (no line when there is none)",
      (_n, options, words) => {
        sfSays(said);
        expect(thrown(() => apex("x", options))).toBe(words);
      }
    );
  });

  it("a11y falls to the stack trace; the others to sf's own message", () => {
    sfSays(
      answer(
        { success: false, exceptionStackTrace: "Class.X: line 1", line: 7 },
        { message: "sf's words" }
      )
    );
    expect(thrown(() => apex("x", A11Y))).toBe(
      "Anonymous Apex failed: Class.X: line 1 (line 7)"
    );
    expect(thrown(() => apex("x", E2E))).toBe("seed.apex failed: sf's words");
    expect(thrown(() => apex("x", BREAK))).toBe("sf's words");
  });

  it("a11y never says sf's own message (it can name the org's user)", () => {
    sfSays(
      JSON.stringify({ status: 1, message: "No auth for me@example.org" })
    );
    const words = thrown(() => apex("x", A11Y));
    expect(words).toBe("Anonymous Apex failed: no reason given");
    expect(words).not.toContain("example.org");
  });

  describe("no answer", () => {
    it.each([
      ["a11y", A11Y, "Anonymous Apex gave no answer from the test org."],
      ["e2e", E2E, "seed.apex failed: no answer"],
      ["break-rebuild", BREAK, "no answer"]
    ])("%s: sf said nothing", (_n, options, words) => {
      sfSays("", { EXIT: 1 });
      expect(thrown(() => apex("x", options))).toBe(words);
    });

    it("an answer with no result says no answer (a11y: no reason given)", () => {
      sfSays("{}");
      expect(thrown(() => apex("x", BREAK))).toBe("no answer");
      expect(thrown(() => apex("x", E2E))).toBe("seed.apex failed: no answer");
      expect(thrown(() => apex("x", A11Y))).toBe(
        "Anonymous Apex failed: no reason given"
      );
    });
  });

  describe("an answer that isn't JSON", () => {
    it.each([
      ["a11y", A11Y, "Anonymous Apex gave no answer from the test org."],
      ["e2e", E2E, "seed.apex failed: no answer"]
    ])("%s: its own sentence", (_n, options, words) => {
      sfSays("Warning: something plain", { EXIT: 1 });
      expect(thrown(() => apex("x", options))).toBe(words);
    });

    it("break-rebuild: sf's own words, stderr first", () => {
      sfSays("on stdout", { STDERR: "on stderr", EXIT: 1 });
      expect(thrown(() => apex("x", BREAK))).toBe("on stderr");
      delete process.env.FAKE_SF_STDERR;
      expect(thrown(() => apex("x", BREAK))).toBe("on stdout");
    });

    it("a JSON that isn't an answer (null) is not an answer", () => {
      sfSays("null");
      expect(thrown(() => apex("x", A11Y))).toBe(
        "Anonymous Apex gave no answer from the test org."
      );
    });
  });

  describe("sf is missing", () => {
    it.each([
      ["a11y", A11Y, "Anonymous Apex gave no answer from the test org."],
      ["e2e", E2E, "seed.apex failed: no answer"],
      ["break-rebuild", BREAK, "no answer"]
    ])("%s says no answer", (_n, options, words) => {
      process.env.PATH = path.join(dir, "nowhere");
      expect(thrown(() => apex("x", options))).toBe(words);
    });
  });

  describe("a time limit", () => {
    it("is kept: a slow sf is stopped and said so", () => {
      sfSays(GOOD, { SLEEP: 3000 });
      const started = Date.now();
      expect(thrown(() => apex("x", { ...E2E, timeoutMs: 300 }))).toBe(
        "seed.apex failed: sf gave no answer within 0.3 seconds"
      );
      expect(Date.now() - started).toBeLessThan(2500);
      expect(fs.existsSync(path.dirname(calls()[0].file))).toBe(false);
    });

    it("is not there unless asked for: a slow sf is waited for", () => {
      sfSays(GOOD, { SLEEP: 600 });
      expect(apex("x", BREAK)).toBe("the debug log");
    });
  });
});

describe("org-session sfJson", () => {
  it("adds --json and gives the parsed answer", () => {
    sfSays(JSON.stringify({ status: 0, result: { records: [1] } }));
    expect(sfJson(["data", "query", "-q", "SELECT 1"])).toEqual({
      status: 0,
      result: { records: [1] }
    });
    expect(calls()[0].args).toEqual([
      "data",
      "query",
      "-q",
      "SELECT 1",
      "--json"
    ]);
  });

  it("answers an error's JSON as it came, even when sf exited with a failure", () => {
    sfSays(JSON.stringify({ status: 1, message: "refused" }), { EXIT: 1 });
    expect(sfJson(["x"])).toEqual({ status: 1, message: "refused" });
  });

  it("answers what sf said plainly when it wasn't JSON", () => {
    sfSays("plain", { STDERR: "", EXIT: 2 });
    expect(sfJson(["x"])).toEqual({
      status: 2,
      message: "plain",
      unreadable: true
    });
  });

  it("answers no message when sf is missing", () => {
    process.env.PATH = path.join(dir, "nowhere");
    const said = sfJson(["x"]);
    expect(said.unreadable).toBe(true);
    expect(said.message).toBeFalsy();
  });

  it("marks a time limit that ran out", () => {
    sfSays(GOOD, { SLEEP: 3000 });
    expect(sfJson(["x"], { timeoutMs: 300 }).timedOut).toBe(true);
  });

  it("prints nothing itself", () => {
    const out = jest.spyOn(process.stdout, "write");
    const err = jest.spyOn(process.stderr, "write");
    sfSays(GOOD);
    apex("x", BREAK);
    sfSays("{}");
    thrown(() => apex("x", A11Y));
    expect(out).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
    out.mockRestore();
    err.mockRestore();
  });
});
