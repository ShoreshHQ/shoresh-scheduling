const fs = require("fs");
const os = require("os");
const path = require("path");
const { sfJson, apex } = require("../org-session");

// A stand-in for sf, first on PATH: notes each call, answers what FAKE_SF_STDOUT/STDERR say.
const FAKE = `#!${process.execPath}
const fs = require("fs");
const a = process.argv.slice(2);
const file = a.includes("--file") && a[a.indexOf("--file") + 1];
fs.appendFileSync(process.env.FAKE_SF_LOG, JSON.stringify({ a, file, cwd: process.cwd(),
  off: process.env.SF_DISABLE_AUTOUPDATE, apex: file && fs.readFileSync(file, "utf8") }) + "\\n");
process.stderr.write(process.env.FAKE_SF_STDERR || "");
process.stdout.write(process.env.FAKE_SF_STDOUT || "");
`;
const said = (result, more) => JSON.stringify({ status: 0, result, ...more });
const ORG = { org: "the-org" };
let dir, log, path0;

beforeEach(() => {
  path0 = process.env.PATH;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "org-session-test-"));
  fs.writeFileSync(path.join(dir, "sf"), FAKE, { mode: 0o755 });
  log = path.join(dir, "calls.log");
  Object.assign(process.env, { PATH: `${dir}:${path0}`, FAKE_SF_LOG: log });
  process.env.FAKE_SF_STDOUT = process.env.FAKE_SF_STDERR = "";
});
afterEach(() => {
  process.env.PATH = path0;
  fs.rmSync(dir, { recursive: true, force: true });
});

const sfSays = (stdout, stderr = "") =>
  Object.assign(process.env, {
    FAKE_SF_STDOUT: stdout,
    FAKE_SF_STDERR: stderr
  });
const call = () =>
  JSON.parse(fs.readFileSync(log, "utf8").trim().split("\n")[0]);
const failure = (options = ORG) => {
  try {
    apex("x", options);
  } catch (e) {
    return e.message;
  }
  throw new Error("nothing was thrown");
};
const NO_ANSWER =
  "failed: no answer from the test org: run sf org display to see why";

describe("apex", () => {
  it("runs the source from a file in the org, asking for JSON, and gives the log", () => {
    sfSays(said({ success: true, logs: "the log" }));
    expect(apex("System.debug(1);", ORG)).toBe("the log");
    const c = call();
    expect(c.a).toEqual([
      "apex",
      "run",
      "--file",
      c.file,
      "--target-org",
      "the-org",
      "--json"
    ]);
    expect(c.apex).toBe("System.debug(1);");
    expect(c.off).toBe("true");
    expect(c.cwd).toBe(fs.realpathSync(path.join(__dirname, "..", "..")));
  });

  it("a run that failed with no reason says that, not that nobody answered", () => {
    for (const out of [
      said({ success: false }),
      JSON.stringify({ status: 1, data: { success: false } })
    ]) {
      sfSays(out);
      expect(failure()).toBe(
        "Anonymous Apex failed: the test org gave no reason"
      );
    }
  });

  it("says the exception when sf answers a failed run under data, as it does", () => {
    sfSays(
      JSON.stringify({
        name: "executeRuntimeFailure",
        message: "someone@example.com",
        status: 1,
        data: {
          success: false,
          compiled: true,
          compileProblem: "",
          exceptionMessage: "System.QueryException: List has no rows",
          line: 4
        }
      })
    );
    expect(failure()).toBe(
      "Anonymous Apex failed: System.QueryException: List has no rows (line 4)"
    );
  });

  it("gives an empty log when the run had none, and the temp file is gone", () => {
    sfSays(said({ success: true }));
    expect(apex("x", ORG)).toBe("");
    expect(fs.existsSync(path.dirname(call().file))).toBe(false);
  });

  it("says a compile problem with its line, under the label", () => {
    sfSays(
      said({
        success: false,
        compileProblem: "Bad token",
        exceptionMessage: "no",
        line: 3
      })
    );
    expect(failure({ ...ORG, label: "seed.apex" })).toBe(
      "seed.apex failed: Bad token (line 3)"
    );
    expect(fs.existsSync(path.dirname(call().file))).toBe(false);
  });

  it("says an exception with no line when Salesforce gives none", () => {
    sfSays(
      said({ success: false, exceptionMessage: "Too many SOQL", line: -1 })
    );
    expect(failure()).toBe("Anonymous Apex failed: Too many SOQL");
  });

  it("falls to the first line of the trace", () => {
    sfSays(
      said({
        success: false,
        exceptionStackTrace: "Class.X: line 1\nClass.Y: line 2",
        line: 1
      })
    );
    expect(failure()).toBe("Anonymous Apex failed: Class.X: line 1 (line 1)");
  });

  it("says no answer when sf answered nothing usable", () => {
    for (const out of ["", "{}", "null", "plain words"]) {
      sfSays(out);
      expect(failure()).toBe(`Anonymous Apex ${NO_ANSWER}`);
    }
  });

  it("says no answer when sf is missing", () => {
    process.env.PATH = path.join(dir, "nowhere");
    expect(failure()).toBe(`Anonymous Apex ${NO_ANSWER}`);
  });

  it("never shows sf's own message, stderr or stdout", () => {
    sfSays(
      JSON.stringify({ status: 1, message: "No auth for me@example.org" }),
      "https://login.example/?sid=1"
    );
    expect(failure()).not.toMatch(/example/);
    sfSays("Open https://login.example/?sid=2", "me@example.org");
    expect(failure()).not.toMatch(/example/);
  });
});

describe("sfJson", () => {
  it("adds --json and gives the parsed answer", () => {
    sfSays(JSON.stringify({ status: 0, result: 1 }));
    expect(sfJson(["org", "list"])).toEqual({ status: 0, result: 1 });
  });

  it("gives sf's own words when it did not answer in JSON", () => {
    sfSays("on stdout", "on stderr");
    expect(sfJson(["x"])).toEqual({ status: 0, message: "on stderr" });
  });
});
