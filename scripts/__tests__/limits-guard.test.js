/**
 * scripts/limits-guard.js refuses a loosened limit the pull request's description doesn't name
 * (project rule: a check is never weakened quietly). Each case loosens a real file of the repo.
 */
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
    for (const [file, [, values]] of Object.entries(LIMITS))
      expect([file, Object.keys(values(real(file))).length > 0]).toEqual([
        file,
        true
      ]);
  });
});

describe("what goes through", () => {
  it("a tighter analyzer suppression, and a swap of one for another", () => {
    expect(
      after(
        "code-analyzer.yml",
        swap("max_suppressed_violations: 6", "max_suppressed_violations: 5")
      )
    ).toEqual([]);
    expect(
      after(
        "code-analyzer.yml",
        swap("pmd:ProtectSensitiveData", "pmd:SomethingElse")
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
