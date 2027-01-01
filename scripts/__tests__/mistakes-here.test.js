/**
 * scripts/mistakes-here.mjs on a small made-up change: which mistakes the tests miss is named, and a
 * mistake can't reach anything outside its copy.
 */
const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SCRIPT = path.join(__dirname, "..", "mistakes-here.mjs");
const LOCK = path.join(__dirname, "../../skills/helper-brief/heavy-lock.sh");
const PACKAGES = fs.realpathSync(path.join(__dirname, "../../node_modules"));
const onMac = process.platform === "darwin" ? describe : describe.skip;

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

  it("refuses work that isn't committed, and a slip in its options", () => {
    change({ "connect/a.js": big });
    expect(go("--mots", "3").status).toBe(1);
    expect(go("--most", "0").status).toBe(1);
    put("connect/a.js", "exports.big = 1;\n");
    expect(go().status).toBe(1);
  }, 30000);
});
