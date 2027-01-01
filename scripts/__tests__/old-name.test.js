const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const {
  check,
  trackedFiles,
  textOf,
  visibleWord,
  globToRegExp
} = require("../old-name");
const { widened, main: guard } = require("../old-name-allowlist-guard");

const entries = (list) =>
  list.map((e) => ({ ...e, pattern: globToRegExp(e.path) }));
const run = (files, allowlist = []) =>
  check(Object.keys(files), (f) => files[f], entries(allowlist));

describe("old-name", () => {
  it("reads a link to a folder as where it points, and still finds the old name there", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "old-name-link-"));
    try {
      fs.mkdirSync(path.join(dir, "shoresh-kit"));
      fs.symlinkSync("shoresh-kit", path.join(dir, "kit"));
      expect(textOf(dir)("kit")).toBe("shoresh-kit");
      expect(check(["kit"], textOf(dir), []).found).toHaveLength(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("finds the old name in a link that points nowhere, and skips a file taken out of the folder", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "old-name-lost-"));
    try {
      const git = (...args) => execFileSync("git", args, { cwd: dir });
      git("init", "-q");
      fs.symlinkSync("../shoresh-gone", path.join(dir, "lost"));
      fs.symlinkSync("nowhere", path.join(dir, "shoresh-lost"));
      fs.writeFileSync(path.join(dir, "deleted.js"), "shoreshTerms");
      git("add", "-A");
      fs.rmSync(path.join(dir, "deleted.js"));
      const { found } = check(trackedFiles(dir), textOf(dir), []);
      expect(found.map((f) => [f.file, f.line])).toEqual([
        ["lost", 1],
        ["shoresh-lost", 0]
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("the visible word on its own passes: Shoresh, Shoresh's, at a sentence's end, in a string", () => {
    for (const text of [
      "Open Shoresh.",
      "Shoresh's connector",
      "“Shoresh’s words”",
      "'Shoresh\\'s plain words'",
      "x\\nShoresh: made-up",
      "expect(x).toMatch(/Shoresh asks first/)",
      "<label>Shoresh Scheduler</label>"
    ]) {
      expect([text, visibleWord(text, text.indexOf("Shoresh"))]).toEqual([
        text,
        true
      ]);
    }
  });

  it("every other form fails, with its file and line", () => {
    const files = {
      "a.js": [
        'import x from "c/shoreshTerms";',
        "<c-shoresh-menu></c-shoresh-menu>",
        "color: var(--shoresh-text-1);",
        "ShoreshTestData.camp();",
        "Shoresh__StartDate__c",
        "SHORESH_ORG",
        "node shoresh.js",
        "Shoresh.mcpb",
        "~/Dev/Shoresh/x",
        "WHERE NamespacePrefix = 'Shoresh'",
        'const ns = "Shoresh";',
        "window.Shoresh",
        "$Shoresh",
        "<namespace>Shoresh</namespace>"
      ].join("\n")
    };
    const { found } = run(files);
    expect(found.map((f) => f.line)).toEqual([
      1, 2, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14
    ]);
    expect(found[0]).toMatchObject({ file: "a.js", line: 1 });
  });

  it("a value that is the word alone fails in code, as the old namespace would be written, but not in Markdown", () => {
    const line = 'The app is "Shoresh" and its tab is <b>Shoresh</b>.';
    expect(run({ "a.cls": line }).found).toHaveLength(2);
    expect(run({ "a.md": line }).found).toEqual([]);
  });

  it("an allowlist entry needs its text, or anyText", () => {
    const { readAllowlist } = require("../old-name");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "old-name-list-"));
    try {
      fs.mkdirSync(path.join(dir, "scripts"));
      fs.writeFileSync(
        path.join(dir, "scripts/old-name-allowlist.json"),
        JSON.stringify([{ path: "a.js", text: "" }])
      );
      expect(() => readAllowlist(dir)).toThrow("needs its text");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("a path that carries the word fails, even when its text is clean", () => {
    const { found } = run({ "force-app/lwc/shoreshMenu/menu.js": "ok" });
    expect(found).toEqual([
      expect.objectContaining({
        file: "force-app/lwc/shoreshMenu/menu.js",
        line: 0
      })
    ]);
  });

  it("an allowlist entry covers its exact text in its paths only; anyText covers a whole file", () => {
    const files = {
      "scripts/a.sh": "sf org display -o shoresh-test",
      "scripts/b.sh": "sf org display -o shoresh-test",
      "docs/adr/0001-x.md": "c/shoreshTerms, ShoreshSchema"
    };
    const { found, unused } = run(files, [
      { path: "scripts/a.sh", text: "shoresh-test" },
      { path: "docs/adr/**", anyText: true }
    ]);
    expect(found.map((f) => f.file)).toEqual(["scripts/b.sh"]);
    expect(unused).toEqual([]);
  });

  it("an entry that covers nothing fails, so the list only shrinks as spots go away", () => {
    const { found, unused } = run({ "a.js": "clean" }, [
      { path: "a.js", text: "shoresh-test" }
    ]);
    expect(found).toEqual([]);
    expect(unused.map((e) => e.text)).toEqual(["shoresh-test"]);
  });

  it("the repo as it is passes, with every allowlist entry in use", () => {
    const root = path.join(__dirname, "../..");
    const { readAllowlist } = require("../old-name");
    const { found, unused } = check(
      trackedFiles(root),
      textOf(root),
      readAllowlist(root)
    );
    expect(found).toEqual([]);
    expect(unused).toEqual([]);
  });

  // 2026-12-31: three branches passed their own lint and failed here only when they were joined.
  it("is part of npm run lint, which every branch runs", () => {
    const { scripts } = require("../../package.json");
    expect(scripts.lint.split(" && ")).toContain("node scripts/old-name.js");
  });

  it("every allowlist entry says why and names its bucket", () => {
    for (const e of require("../old-name-allowlist.json")) {
      expect([e.path, typeof e.reason, e.reason.length > 0]).toEqual([
        e.path,
        "string",
        true
      ]);
      expect(["C1", "C2", "D", "pending"]).toContain(e.bucket);
      expect(e.anyText === true || typeof e.text === "string").toBe(true);
    }
  });
});

describe("old-name-allowlist-guard", () => {
  const base = [{ path: "a.sh", text: "shoresh-test" }];

  it("taking entries out passes; a new allowlist (no base) passes", () => {
    expect(widened(base, [])).toEqual([]);
    expect(widened(null, base)).toEqual([]);
  });

  it("an added entry fails unless the description names it on its own line", () => {
    const head = [...base, { path: "b.js", text: "shoreshX" }];
    expect(widened(base, head, "")).toEqual(["b.js: shoreshX"]);
    expect(widened(base, head, "Widened b.js shoreshX")).toEqual([
      "b.js: shoreshX"
    ]);
    expect(
      widened(
        base,
        head,
        "Summary\nOld-name allowlist widened: b.js shoreshX (why)"
      )
    ).toEqual([]);
    const any = [...base, { path: "docs/x/**", anyText: true }];
    expect(widened(base, any, "Old-name allowlist widened: docs/x/**")).toEqual(
      ["docs/x/**: any text"]
    );
    expect(
      widened(base, any, "Old-name allowlist widened: docs/x/** any text")
    ).toEqual([]);
  });

  it("reads the files and the description, and exits 1 on a widening", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "old-name-guard-"));
    const b = path.join(dir, "base.json");
    const h = path.join(dir, "head.json");
    fs.writeFileSync(b, JSON.stringify(base));
    fs.writeFileSync(h, JSON.stringify([...base, { path: "c", text: "d" }]));
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    try {
      expect(guard([b, h], {})).toBe(1);
      expect(
        guard([b, h], { PR_BODY: "Old-name allowlist widened: c d" })
      ).toBe(0);
      expect(guard([path.join(dir, "none.json"), h], {})).toBe(0);
    } finally {
      spy.mockRestore();
      log.mockRestore();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
