/**
 * scripts/limits-guard.js refuses a loosened limit the pull request's description doesn't name
 * (project rule: a check is never weakened quietly). Each case loosens a real file of the repo.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { LIMITS, unsaid, main } = require("../limits-guard");

const ROOT = path.join(__dirname, "../..");
let at;
const put = (dir, file, text) => {
  fs.mkdirSync(path.dirname(path.join(at, dir, file)), { recursive: true });
  fs.writeFileSync(path.join(at, dir, file), text);
};
const real = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
/** The loosenings found when `file` is edited by `change`. */
const after = (file, change, body) => {
  const before = real(file);
  const edited = change(before);
  expect(edited).not.toBe(before);
  put("base", file, before);
  put("head", file, edited);
  return unsaid(path.join(at, "base"), path.join(at, "head"), body);
};
const data = (edit) => (text) => {
  const value = JSON.parse(text);
  edit(value);
  return JSON.stringify(value);
};
const swap = (from, to) => (text) => text.replace(from, to);

beforeEach(() => {
  at = fs.mkdtempSync(path.join(os.tmpdir(), "limits-"));
});
afterEach(() => fs.rmSync(at, { recursive: true, force: true }));

describe("a loosened limit is refused", () => {
  it.each([
    ["jest.config.js", swap("branches: 89.9", "branches: 89")],
    ["jest.config.js", swap(/.*importEngine\/": \{.*\n/, "")],
    ["rulebook/differential/baseline.json", data((d) => (d.wasmBytes += 1))],
    ["rulebook/differential/baseline.json", data((d) => (d.margin = 0.6))],
    ["scripts/lwc-file-size.js", swap("LIMIT = 120000", "LIMIT = 130000")],
    [
      "scripts/style-drift-lists.json",
      data((d) => d.stillToRestyle["cloudflare/app/page/page.css"].push("x"))
    ],
    [
      "scripts/style-drift-lists.json",
      data((d) => (d.exceptions[0].count += 1))
    ],
    [
      "scripts/wording-exceptions.json",
      data((d) => d.push({ file: "f", text: "t" }))
    ],
    [
      "scripts/wording-spoken.json",
      data((d) => d.push({ part: "p", source: "s" }))
    ],
    ["scripts/system-mode-sites.json", data((d) => (d.TermsGate += 1))],
    ["scripts/template-classes.json", data((d) => (d["about .x"] = "why"))],
    [
      "code-analyzer.yml",
      swap("max_suppressed_violations: 1", "max_suppressed_violations: 2")
    ],
    ["code-analyzer.yml", swap(/\n {6}max_suppressed_violations: 1/, "")],
    [
      "code-analyzer.yml",
      swap(
        '- "**/staticresources/**"',
        '- "**/staticresources/**"\n    - "**/lwc/**"'
      )
    ]
  ])("%s", (file, change) => {
    expect(after(file, change)).toHaveLength(1);
  });

  it("finds something to hold in every file it watches", () => {
    for (const [file, kinds] of Object.entries(LIMITS))
      expect([
        file,
        kinds.some(([, values]) => Object.keys(values(real(file))).length > 0)
      ]).toEqual([file, true]);
  });
});

describe("a list of exceptions nobody watches", () => {
  // template-classes.json could gain an entry unsaid from 2026-12-25 until 2027-01-01.
  const ELSEWHERE = {
    "scripts/apex-coverage-floors.json": "apex-coverage-floors-guard.js",
    "scripts/apex-coverage-floors-renames.json":
      "apex-coverage-floors-guard.js",
    "scripts/old-name-allowlist.json": "old-name-allowlist-guard.js",
    "scripts/held-words-list.json": "held-words.js",
    "scripts/ci-test-times.json": "times, which allow nothing"
  };
  it("is refused: each list in scripts/ is held here, or named with what holds it", () => {
    const lists = spawnSync("git", ["ls-files", "scripts/*.json"], {
      cwd: ROOT,
      encoding: "utf8"
    })
      .stdout.split("\n")
      .filter((file) => file && !file.includes("__tests__/"));
    expect(lists.length).toBeGreaterThan(8);
    const known = [...Object.keys(LIMITS), ...Object.keys(ELSEWHERE)];
    expect(lists.filter((file) => !known.includes(file))).toEqual([]);
  });
});

const ANALYZER = "code-analyzer.yml";
const ENGINE = '"force-app/main/default/lwc/engine/*.js",';
const append = (more) => (text) => `${text}\n${more}\n`;

describe("slips the review planted (2026-12-31), each refused", () => {
  it.each([
    [
      "an ignored path changed to everything",
      ANALYZER,
      swap('- "**/staticresources/**"', '- "**/*"')
    ],
    [
      "a design rule swapped for a security one",
      ANALYZER,
      swap("pmd:TooManyFields", "pmd:ApexCRUDViolation")
    ],
    ["a rule swapped for all", ANALYZER, swap("pmd:TooManyFields", "all")],
    [
      "one file's suppression widened to the whole folder",
      ANALYZER,
      swap('"main/default/lwc/ask/__tests__":', '"main":')
    ],
    [
      "a rule disabled",
      ANALYZER,
      append("rules:\n  pmd:\n    ApexCRUDViolation:\n      disabled: true")
    ],
    [
      "a whole engine disabled",
      ANALYZER,
      append("engines:\n  pmd:\n    disable_engine: true")
    ],
    [
      "ignored paths added as a one-line list",
      ANALYZER,
      swap(
        / {2}files:\n[\s\S]*?- "\*\*\/staticresources\/\*\*"/,
        '  files: ["**/staticresources/**", "**/lwc/**"]'
      )
    ],
    [
      "an engine folder left out of coverage",
      "jest.config.js",
      swap(ENGINE, "")
    ],
    [
      "an engine folder excluded from coverage",
      "jest.config.js",
      swap(ENGINE, `${ENGINE}\n    "!force-app/main/default/lwc/engine/*.js",`)
    ],
    [
      "a coverage ignore list",
      "jest.config.js",
      swap(
        "coverageReporters:",
        'coveragePathIgnorePatterns: ["/engine/"],\n  coverageReporters:'
      )
    ],
    [
      "a tests ignore entry",
      "jest.config.js",
      swap('"/__tests__/data/",', '"/__tests__/data/",\n    "/engine/",')
    ],
    [
      "a new key in the style lists",
      "scripts/style-drift-lists.json",
      data((d) => (d.anyFile = ["x.css"]))
    ],
    [
      "a new field on a style exception",
      "scripts/style-drift-lists.json",
      data((d) => (d.exceptions[0].anyValue = true))
    ],
    [
      "a style exception copied, which adds to its allowance",
      "scripts/style-drift-lists.json",
      data((d) => d.exceptions.push({ ...d.exceptions[0] }))
    ]
  ])("%s", (_, file, change) => {
    expect(after(file, change).length).toBeGreaterThan(0);
  });

  it("a guarded file that disappears", () => {
    const file = "scripts/wording-exceptions.json";
    put("base", file, real(file));
    const found = unsaid(path.join(at, "base"), path.join(at, "head"));
    expect(found.map((f) => `${f.file} ${f.name}`)).toEqual([
      `${file} deleted`
    ]);
  });

  it("the line inside an HTML comment doesn't count", () => {
    const change = data((d) => (d.TermsGate += 1));
    const line =
      "Limit loosened: scripts/system-mode-sites.json TermsGate (a new read)";
    const file = "scripts/system-mode-sites.json";
    expect(after(file, change, `<!--\n${line}\n-->`)).toHaveLength(1);
    expect(after(file, change, `<!-- ${line}`)).toHaveLength(1);
    expect(after(file, change, `<!-- x -->\n${line}`)).toEqual([]);
  });

  it("says what to do before there is a pull request, and after an edit", () => {
    const file = "scripts/system-mode-sites.json";
    put("base", file, real(file));
    put("head", file, data((d) => (d.TermsGate += 1))(real(file)));
    const said = jest.spyOn(console, "error").mockImplementation(() => {});
    expect(main([path.join(at, "base"), path.join(at, "head")], {})).toBe(1);
    const text = said.mock.calls.flat().join("\n");
    said.mockRestore();
    expect(text).toContain("npm run ready -- --pr-body");
    expect(text).toContain("push a commit");
  });

  it("works as CI runs it: a copy of the guard outside the repository", () => {
    for (const file of Object.keys(LIMITS)) put("base", file, real(file));
    put("copy", "limits-guard.js", real("scripts/limits-guard.js"));
    const out = spawnSync(
      process.execPath,
      [path.join(at, "copy/limits-guard.js"), path.join(at, "base")],
      { cwd: ROOT, encoding: "utf8", env: { PATH: process.env.PATH } }
    );
    expect(out.stderr).toBe("");
    expect(out.status).toBe(0);
  });
});

describe("what goes through", () => {
  it("a tighter analyzer suppression, or one taken away", () => {
    expect(
      after(
        "code-analyzer.yml",
        swap("max_suppressed_violations: 6", "max_suppressed_violations: 5")
      )
    ).toEqual([]);
    expect(
      after(
        "code-analyzer.yml",
        swap(/ {2}"main\/default\/lwc\/ask\/__tests__":\n( {4}.*\n){3}/, "")
      )
    ).toEqual([]);
  });

  it("a tightened limit", () => {
    expect(
      after(
        "scripts/lwc-file-size.js",
        swap("LIMIT = 120000", "LIMIT = 100000")
      )
    ).toEqual([]);
    expect(
      after(
        "scripts/system-mode-sites.json",
        data((d) => delete d.TermsGate)
      )
    ).toEqual([]);
  });

  it("a loosening named in the description, and only that one", () => {
    const change = data((d) => {
      d.TermsGate += 1;
      d.WeekExceptions += 1;
    });
    const found = after(
      "scripts/system-mode-sites.json",
      change,
      "Limit loosened: scripts/system-mode-sites.json TermsGate (a new read)"
    );
    expect(found.map((f) => f.name)).toEqual(["WeekExceptions"]);
  });

  it("the repo against itself, and says so by exit code", () => {
    for (const file of Object.keys(LIMITS)) put("base", file, real(file));
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    expect(main([path.join(at, "base"), ROOT], {})).toBe(0);
    log.mockRestore();
  });
});
