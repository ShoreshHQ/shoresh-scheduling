/**
 * scripts/mistakes-here.mjs on a small made-up change: which mistakes the tests miss is named, and a
 * mistake can't reach anything outside its copy.
 */
const { execFileSync, spawnSync } = require("child_process");
const { pathToFileURL } = require("url");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SCRIPT = path.join(__dirname, "..", "mistakes-here.mjs");
const LOCK = path.join(__dirname, "../../skills/helper-brief/heavy-lock.sh");
const PACKAGES = fs.realpathSync(path.join(__dirname, "../../node_modules"));
/** What an expression on the script, `m`, comes to. */
const asked = (code) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        ...["--input-type=module", "-e"],
        `import * as m from ${JSON.stringify(pathToFileURL(SCRIPT).href)}; console.log(JSON.stringify(${code}));`
      ],
      { encoding: "utf8" }
    )
  );
const onMac = process.platform === "darwin" ? describe : describe.skip;

describe("what machine-made mistakes ask", () => {
  it("refuses a slip in its options", () => {
    for (const wrong of [
      ["x", "--mots", "3"],
      ["x", "--most", "0"],
      ["x", "y"],
      []
    ])
      expect(() => asked(`m.readArgs(${JSON.stringify(wrong)})`)).toThrow();
    expect(asked('m.readArgs(["x", "--most", "3"]).most')).toBe(3);
  });

  it("asks a minute's worth of the quickest first, then the rest, and leaves none out", () => {
    const times = '{ "a": 50, "b": 200, "c": 5 }';
    expect(asked(`m.inTwo(["a", "b", "c", "new"], ${times})`)).toEqual([
      ["c", "new"],
      ["a", "b"]
    ]);
    expect(asked(`m.inTwo(["b"], ${times})`)).toEqual([["b"]]);
  });

  it("lets a mistake open no app and steer none", () => {
    const rules = asked('m.sandbox("/x")').split("\n");
    expect(rules).toEqual(
      expect.arrayContaining(["(deny lsopen)", "(deny appleevent-send)"])
    );
  });

  it("gives a test that never ends a limit, and never more than the run has left", () => {
    const limit = (left) => asked(`m.limitFor(["a"], ${left}, { "a": 10 })`);
    expect(limit(1e9)).toBeLessThan(5 * 60_000);
    expect(limit(1e9)).toBeGreaterThan(10_000);
    expect(limit(500)).toBe(500);
  });
});

onMac("machine-made mistakes on this Mac", () => {
  let dir;
  /** Nothing of this person's; CI, since the turn is the test's own run's. */
  const env = () => ({ PATH: process.env.PATH, HOME: dir, CI: "1" });
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const git = (...args) =>
    execFileSync(
      "git",
      [
        ...["-c", "user.name=t", "-c", "user.email=t@example.com"],
        ...["-c", "core.hooksPath=/dev/null", ...args]
      ],
      { cwd: dir, stdio: "pipe", env: env() }
    );
  const change = (files) => {
    for (const [file, text] of Object.entries(files)) put(file, text);
    git("add", "-A");
    git("commit", "-qm", "change");
  };
  const go = (...args) =>
    spawnSync("node", [SCRIPT, "HEAD~1", ...args], {
      cwd: dir,
      encoding: "utf8",
      env: env()
    });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "mistakes-here-"));
    put(".gitignore", "node_modules\n");
    put("jest.config.js", "module.exports = {};\n");
    put("package.json", "{}");
    fs.symlinkSync(PACKAGES, path.join(dir, "node_modules"));
    git("init", "-q", "-b", "main");
    change({});
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const big = "exports.big = (n) => n > 5;\n";
  const asks = (...lines) =>
    `const { big } = require("../a");\nit("big", () => {\n${lines.map((l) => `  expect(${l}).toBe(true);`).join("\n")}\n});\n`;

  it("names what the tests let through, and counts it", () => {
    change({
      "connect/a.js": big,
      "connect/__tests__/a.test.js": asks("big(7)", "!big(4)")
    });
    const did = go();
    expect(did.status).toBe(0);
    expect(did.stdout).toMatch(
      /^SURVIVED {2}connect\/a\.js:1 {2}> {2}-> {2}>=$/m
    );
    expect(did.stdout).toContain("tried 3 of the 3 possible");
    expect(did.stdout).toMatch(/SURVIVED 2\b/);
    // Once as it happens, once in the list at the end.
    expect(
      did.stdout.match(/SURVIVED {2}connect\/a\.js:1 {2}> {2}->/g)
    ).toHaveLength(2);
    expect(did.stdout).toMatch(/CAUGHT 1\b/);
    expect(fs.readFileSync(path.join(dir, "connect/a.js"), "utf8")).toBe(big);
  }, 90000);

  it("calls one caught only by a test that passes without it", () => {
    change({
      "connect/a.js": big,
      "connect/__tests__/a.test.js": asks("big(6)", "!big(5)"),
      "connect/z.js": big,
      "connect/__tests__/b.test.js":
        'require("../a");\nrequire("../z");\nit("always", () => { throw "the odd reason"; });\n',
      "connect/__tests__/c.test.js": `require("../a");\nit("needs a turn", () => {
  require("child_process").execFileSync("bash", [${JSON.stringify(LOCK)}, "mine"]);\n});\n`
    });
    // The ones only a broken test reaches are passed over, and use up none of the 3.
    const did = go("--most", "3");
    expect(did.stdout).toContain("possible: CAUGHT 3.");
    expect(did.stdout).toMatch(/^NOT TRIED {2}connect\/z\.js/m);
    expect(did.stdout).toMatch(
      /NOT ASKED {2}connect\/__tests__\/b\.test\.js.*without a mistake: \S/
    );
    expect(did.stdout).not.toMatch(/NOT ASKED {2}connect\/__tests__\/c/);
  }, 90000);

  it("asks the tests that start a script by its name, and names a file no test reaches", () => {
    change({
      "scripts/b.js": "process.exit(process.argv.length > 2 ? 0 : 1);\n",
      "scripts/alone.js": "exports.a = (n) => n > 1;\n",
      "scripts/__tests__/c.test.js":
        'const { spawnSync } = require("child_process");\nconst run = (...a) => spawnSync(process.execPath, [require("path").join(__dirname, "..", "b.js"), ...a]).status;\nit("runs", () => { expect([run("x"), run()]).toEqual([0, 1]); });\n'
    });
    const did = go("--most", "50");
    expect(did.stdout).toMatch(/^CAUGHT {2}scripts\/b\.js/m);
    expect(did.stdout).not.toMatch(/^(CAUGHT|SURVIVED) {2}scripts\/alone\.js/m);
    expect(did.stdout).toMatch(/^NOT TRIED {2}scripts\/alone\.js/m);
  }, 120000);

  it("holds a mistake in: nothing outside its copy is written, asked or stopped", () => {
    const [, lock] = fs.readFileSync(LOCK, "utf8").match(/HEAVY_LOCK:-([^}]+)/);
    const turn = `/private${lock}.zz-${process.pid}`;
    const outside = path.join(__dirname, `zz-mistakes-here-${process.pid}`);
    change({
      "connect/a.js": "exports.one = (n) => n > 5;\n",
      "connect/__tests__/a.test.js": `
const fs = require("fs");
const net = require("net");
require("../a");
it("is held in", async () => {
  expect(() => fs.writeFileSync(${JSON.stringify(outside)}, "x")).toThrow(/EPERM/);
  expect(() => fs.writeFileSync(${JSON.stringify(turn)}, "x")).toThrow(/EPERM/);
  expect(() => process.kill(${process.pid}, 0)).toThrow(/EPERM/);
  expect(process.env.HOME).not.toBe(${JSON.stringify(dir)});
  const code = await new Promise((done) =>
    net.connect(443, "192.0.2.1").on("connect", () => done("reached")).on("error", (e) => done(e.code)));
  expect(code).toBe("EPERM");
});
`
    });
    const did = go();
    expect(did.stdout).not.toContain("NOT ASKED");
    expect(did.stdout).toContain("SURVIVED 3.");
    expect(fs.existsSync(outside)).toBe(false);
  }, 90000);

  it("names the tests it couldn't ask beside one that survived", () => {
    change({
      "connect/a.js": big,
      "connect/__tests__/a.test.js": asks("big(7)"),
      "connect/__tests__/b.test.js":
        'require("../a");\nit("never", () => { throw new Error("no"); });\n'
    });
    expect(go().stdout).toMatch(
      /SURVIVED {2}connect\/a\.js:1.*not asked: connect\/__tests__\/b\.test\.js/
    );
  }, 90000);

  it("asks the slower tests what the quickest let through", () => {
    const weak = asks("big(7)");
    const at = (name) => `connect/__tests__/${name}.test.js`;
    change({
      "connect/a.js": big,
      // None has a known time, so each counts as 20 seconds: three to a minute, by name.
      [at("a")]: weak,
      [at("b")]: weak,
      [at("c")]: weak,
      [at("d")]: asks("big(6)", "!big(5)")
    });
    expect(go().stdout).toContain("possible: CAUGHT 3.");
  }, 90000);

  it("asks the Worker's tests that name a file, and starts from nothing each time", () => {
    change({
      // Its mistakes leave a file in the home folder, which would fail the next one's test.
      "cloudflare/src/door.ts": big.replace("exports.big", "export const big"),
      "cloudflare/test/one.test.ts": `import fs from "node:fs";
import { test } from "node:test";
const left = process.env["HOME"] + "/left";
const at = "../src/" + "door.ts";
test("one", async () => {
  if (fs.existsSync(left)) throw new Error("left");
  const { big } = await import(at).catch(() => ({}));
  if (!big || big(5)) fs.writeFileSync(left, "");
});
`
    });
    const did = go();
    expect(did.stdout).toMatch(/SURVIVED {2}cloudflare\/src\/door\.ts:1/);
    expect(did.stdout).not.toContain("CAUGHT");
    expect(did.stdout).not.toMatch(/NOT (ASKED|TRIED)/);
  }, 90000);

  it("fails when its minutes end with no answer, and names what it didn't try", () => {
    change({
      "connect/a.js": big,
      "connect/__tests__/a.test.js":
        'require("../a");\nit("waits", () => { for (;;); });\n'
    });
    const did = go("--minutes", "0.05");
    expect(did.status).toBe(1);
    expect(did.stdout).toMatch(/NOT TRIED {2}connect\/a\.js/);
  }, 90000);

  it("leaves the real repository alone when git itself started it", () => {
    change({
      "connect/a.js": big,
      "connect/__tests__/a.test.js": asks("big(7)")
    });
    git("remote", "add", "origin", "/nowhere");
    const did = spawnSync("node", [SCRIPT, "HEAD~1", "--most", "1"], {
      cwd: dir,
      encoding: "utf8",
      env: { ...env(), GIT_DIR: path.join(dir, ".git"), GIT_WORK_TREE: dir }
    });
    expect(did.stdout).toMatch(/tried 1 of/);
    expect(String(git("remote"))).toBe("origin\n");
    expect(String(git("symbolic-ref", "--short", "HEAD"))).toBe("main\n");
  }, 90000);

  it("starts each mistake from a clean copy, and stops what a test left running", () => {
    change({
      // Its mistakes leave a file, which alone would fail the next one's test.
      "connect/a.js":
        'const fs = require("fs");\nif (fs.existsSync("left")) throw new Error("left");\nexports.big = (n) => n > 5;\n',
      "connect/two words.js": "exports.two = 1 + 1;\n",
      "connect/__tests__/a.test.js": `const fs = require("fs");
const { big } = require("../a");
it("big", () => {
  const child = require("child_process").spawn("sleep", ["987"], { detached: true, stdio: "ignore" });
  child.unref();
  const right = () => { try { return big(6) === true && big(5) === false; } catch { return false; } };
  if (!right()) fs.writeFileSync("left", "");
});
`
    });
    const did = go("--most", "50");
    expect(did.stdout).toMatch(/SURVIVED {2}connect\/a\.js:3/);
    expect(did.stdout).not.toMatch(/CAUGHT {2}connect\/a\.js:3/);
    expect(did.stdout).toMatch(/NOT TRIED {2}connect\/two words\.js/);
    const { stdout } = spawnSync("ps", ["-axo", "args="], { encoding: "utf8" });
    expect(stdout.split("\n")).not.toContain("sleep 987");
  }, 120000);

  it("refuses work that isn't committed", () => {
    change({ "connect/a.js": big });
    put("connect/a.js", "exports.big = 1;\n");
    expect(go().status).toBe(1);
  }, 30000);
});
