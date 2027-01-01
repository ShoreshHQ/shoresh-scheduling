/**
 * scripts/protocol-index.js: every protocol statement ID is read, each is proved only by a test
 * that names it and asserts, every test a Test column names exists, and each statement proved
 * stays proved, and the number proved may only go up, so a deleted statement is seen too
 * (docs/protocol/README.md). A new statement needs its test, or a line in NOT_PROVED; raise
 * ENCODED_FLOOR when a change proves more.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  protocolIndex,
  counts,
  testsIn,
  proves,
  missingTests,
  apiIndex
} = require("../protocol-index.js");

const ENCODED_FLOOR = 780;

// Built, not written, so this file names no ID itself.
const ID = ["LOCK", "4.3"].join("-");
// The only statements no test proves yet.
const NOT_PROVED = [["PROG", "1.1"].join("-")];

describe("the protocol's conformance index", () => {
  const statements = protocolIndex();

  it("reads every document's statements, each ID once", () => {
    const ids = statements.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    const prefixes = new Set(ids.map((id) => id.split("-")[0]));
    expect([...prefixes].sort()).toEqual([
      "API",
      "CLOSE",
      "CORE",
      "DIV",
      "ELECT",
      "GEN",
      "INGEST",
      "LOCK",
      "MEMO",
      "PROG",
      "PUB",
      "SPECIAL",
      "WEEK"
    ]);
  });

  it("never has fewer statements proved by a test than the floor, so deleting one is seen", () => {
    expect(counts(statements).ENCODED).toBeGreaterThanOrEqual(ENCODED_FLOOR);
  });

  it("names every statement no test proves, so one can't quietly take another's place", () => {
    expect(
      statements.filter((s) => s.status !== "ENCODED").map((s) => s.id)
    ).toEqual(NOT_PROVED);
  });

  it("finds every test a Test column names", () => {
    const missing = statements
      .filter((s) => s.missing.length)
      .map((s) => `${s.id}: ${s.missing.join(", ")}`);
    expect(missing).toEqual([]);
  });

  it("reads an ID whole: one ID is not found inside a longer one", () => {
    const short = statements.find((s) => s.id === ["CORE", "1.2"].join("-"));
    expect(short.citedBy.every((f) => !f.includes("campSetup.test.js"))).toBe(
      true
    );
  });

  it("names in api.md every part of API and the statements written in it", () => {
    const index = fs.readFileSync(
      path.join(__dirname, "../../docs/protocol/api.md"),
      "utf8"
    );
    // "| [Title](api/x.md) | about | A-1.1 to 1.10, A-1.15, ... |": each range opened out.
    // An entry not written so (another layer after "to", a misspelt prefix) is named as wrong.
    const api = ["API", ""].join("-");
    const listed = {};
    for (const [, file, ids] of index.matchAll(
      /^\| \[[^\]]+\]\((api\/[\w-]+\.md)\) *\|.*\| *([^|]+?) *\| *$/gm
    )) {
      listed[`docs/protocol/${file}`] = ids.split(",").flatMap((entry) => {
        const m = /^(\S+)(\d+)\.(\d+)(?: to (\d+)\.(\d+))?$/.exec(entry.trim());
        if (!m || m[1] !== api || (m[4] && m[4] !== m[2])) {
          return [`not an entry: ${entry.trim()}`];
        }
        const [from, to] = [Number(m[3]), Number(m[5] || m[3])];
        return Array.from(
          { length: to - from + 1 },
          (_, i) => `${m[2]}.${from + i}`
        );
      });
    }
    const written = {};
    for (const s of statements.filter((s) => s.id.startsWith("API-"))) {
      (written[s.document] = written[s.document] || []).push(s.id.slice(4));
    }
    const byNumber = (a, b) =>
      a.split(".")[0] - b.split(".")[0] || a.split(".")[1] - b.split(".")[1];
    const parts = fs
      .readdirSync(path.join(__dirname, "../../docs/protocol/api"))
      .filter((f) => f.endsWith(".md"))
      .map((f) => `docs/protocol/api/${f}`)
      .sort();
    expect(Object.keys(listed).sort()).toEqual(parts);
    for (const part of parts) {
      expect([part, ...(written[part] || []).sort(byNumber)]).toEqual([
        part,
        ...listed[part]
      ]);
    }
  });
});

describe("api.md's Statements column", () => {
  it("is filled from the parts, when a part has gained a statement", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "protocol-"));
    try {
      fs.cpSync(
        path.join(__dirname, "../../docs/protocol"),
        path.join(root, "docs/protocol"),
        { recursive: true }
      );
      const index = path.join(root, "docs/protocol/api.md");
      const before = fs.readFileSync(index, "utf8");
      expect(apiIndex(root)).toBe(before);
      fs.appendFileSync(
        path.join(root, "docs/protocol/api/connector.md"),
        `\n| ${["API", "1.9998"].join("-")} | x | y | none |\n`
      );
      expect(apiIndex(root)).not.toBe(before);
      expect(apiIndex(root)).toMatch(/connector\.md\).*1\.9998 *\|/);
      const command = (option) =>
        spawnSync(
          process.execPath,
          [path.join(__dirname, "../protocol-index.js"), option],
          { env: { ...process.env, PROTOCOL_ROOT: root }, encoding: "utf8" }
        ).status;
      expect(command("--missing")).toBe(1);
      expect(command("--write")).toBe(0);
      expect(fs.readFileSync(index, "utf8")).toBe(apiIndex(root));
      expect(fs.readFileSync(index, "utf8")).not.toBe(before);
      expect(command("--missing")).toBe(0);
      // A document no list names is refused, not passed over.
      fs.writeFileSync(path.join(root, "docs/protocol/new.md"), "");
      expect(command("--missing")).toBe(1);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("what proves a statement", () => {
  const jest = (source) => testsIn("a/b.test.js", source);
  const apex = (source) => testsIn("a/BTest.cls", source);
  const proved = (tests) => tests.some((t) => proves(t, ID));

  it("an it with the ID in the comment directly above, or its title, that expects", () => {
    expect(
      proved(jest(`// ${ID}\nit("refuses", () => {\n  expect(1).toBe(1);\n});`))
    ).toBe(true);
    expect(
      proved(jest(`it("${ID}: refuses", () => {\n  expect(1).toBe(1);\n});`))
    ).toBe(true);
  });

  it("every it inside a describe with the ID above it", () => {
    const tests = jest(
      `// ${ID}\ndescribe("locks", () => {\n  it("one", () => {\n    expect(1).toBe(1);\n  });\n});\n` +
        `it("outside", () => {\n  expect(1).toBe(1);\n});`
    );
    expect(tests.filter((t) => proves(t, ID)).map((t) => t.name)).toEqual([
      "one"
    ]);
  });

  it("an Apex method with the ID above @IsTest, that asserts", () => {
    expect(
      proved(
        apex(
          `@IsTest\nprivate class BTest {\n  // ${ID}\n  @IsTest\n  static void refused() {\n    Assert.isTrue(true);\n  }\n}`
        )
      )
    ).toBe(true);
  });

  it("not a gutted test: one that asserts nothing", () => {
    expect(proved(jest(`// ${ID}\nit("refuses", () => {});`))).toBe(false);
    expect(
      proved(
        apex(
          `@IsTest\nprivate class BTest {\n  // ${ID}\n  @IsTest\n  static void refused() {\n  }\n}`
        )
      )
    ).toBe(false);
  });

  it("not a skipped test, or one in a skipped describe", () => {
    const ok = `() => {\n  expect(1).toBe(1);\n}`;
    expect(proved(jest(`// ${ID}\nit.skip("refuses", ${ok});`))).toBe(false);
    expect(
      proved(
        jest(
          `// ${ID}\ndescribe.skip("locks", () => {\n  it("one", ${ok.replace(/\n/g, "\n  ")});\n});`
        )
      )
    ).toBe(false);
  });

  it("not one whose only assert is commented out, or after its own body", () => {
    expect(
      proved(
        jest(`// ${ID}\nit("refuses", () => {\n  // expect(1).toBe(1);\n});`)
      )
    ).toBe(false);
    expect(
      proved(
        jest(
          `// ${ID}\nit("refuses", () => {\n  run();\n});\nafterEach(() => {\n  expect(1).toBe(1);\n});`
        )
      )
    ).toBe(false);
    expect(
      proved(
        apex(
          `@IsTest\nprivate class BTest {\n  // ${ID}\n  @IsTest\n  static void refused() {\n    run();\n  }\n  static void run() {\n    Assert.isTrue(true);\n  }\n}`
        )
      )
    ).toBe(false);
  });

  it("a one-line describe covers nothing after it", () => {
    const tests = jest(
      `// ${ID}\ndescribe.each(cases)("%s", run);\nit("other", () => {\n  expect(1).toBe(1);\n});`
    );
    expect(tests.some((t) => proves(t, ID))).toBe(false);
  });

  it("not a comment-only citation: a file header, a test's body, or a comment a line apart", () => {
    const body = `it("refuses", () => {\n  expect(1).toBe(1);\n});`;
    expect(proved(jest(`/**\n * ${ID}\n */\nconst x = 1;\n\n${body}`))).toBe(
      false
    );
    expect(
      proved(
        jest(`it("refuses", () => {\n  // ${ID}\n  expect(1).toBe(1);\n});`)
      )
    ).toBe(false);
    expect(proved(jest(`// ${ID}\n\n${body}`))).toBe(false);
    expect(
      proved(
        apex(
          `/** ${ID} */\n@IsTest\nprivate class BTest {\n  @IsTest\n  static void refused() {\n    Assert.isTrue(true);\n  }\n}`
        )
      )
    ).toBe(false);
  });
});

describe("a Test column's names", () => {
  const tests = [
    ...testsIn(
      "force-app/main/default/classes/GeneratedLocksTest.cls",
      "@IsTest\nprivate class GeneratedLocksTest {\n  @IsTest\n  static void aBuildIsRefused() {\n    Assert.isTrue(true);\n  }\n}"
    ),
    ...testsIn(
      "force-app/x/__tests__/rules.test.js",
      'it("never repeats an activity in a day", () => {\n  expect(1).toBe(1);\n});\n' +
        'it.each([["a"]])("rule 1: a bunk %s on Wednesday", () => {\n  expect(1).toBe(1);\n});'
    )
  ];

  it("are found when they exist, either way an Apex method is written", () => {
    expect(
      missingTests(
        'Apex GeneratedLocksTest aBuildIsRefused; GeneratedLocksTest.aBuildIsRefused; Jest rules: "never repeats an…"; "rule 1: a bunk off / on a trip on Wednesday"',
        tests
      )
    ).toEqual([]);
  });

  it("are missing when renamed or deleted", () => {
    expect(
      missingTests(
        'Apex GeneratedLocksTest aBuildWasRefused; GoneTest; rules.test.js; Jest "never repeats a group"',
        tests
      )
    ).toEqual([
      "GeneratedLocksTest aBuildWasRefused",
      "GoneTest",
      "never repeats a group"
    ]);
  });
});

// docs/engine/protocol.md names its tests as `suite: "title"`; a test renamed since (GEN-1.11's
// "Try another" became "Try Another") left a rule's case untagged and nothing noticed.
describe("the week engine's rules name tests that exist", () => {
  const dir = path.join(
    __dirname,
    "../../force-app/main/default/lwc/engine/__tests__"
  );
  const words = (text) =>
    text.replace(/['"`]/g, "").replace(/\s*\([^)]*\)/g, "");
  // The oddCamps suite's test names are its camp library's `name:` entries (data/oddCamps.js).
  const LIBRARY = { oddCamps: path.join(dir, "data/oddCamps.js") };

  it('every `suite: "title"` of its Test column is in that suite, its … gaps allowed', () => {
    const named = {};
    for (const file of fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".test.js"))) {
      const source = fs.readFileSync(path.join(dir, file), "utf8");
      named[file.replace(/\.test\.js$/, "")] = [
        // Any written-out text: an `it.each` title is not the first argument of `it`.
        ...source.matchAll(/(["'`])((?:\\.|(?!\1).){8,})\1/g)
      ].map((m) => words(m[2]));
    }
    for (const [suite, file] of Object.entries(LIBRARY)) {
      named[suite].push(
        ...[
          ...fs.readFileSync(file, "utf8").matchAll(/\bname: "([^"]+)"/g)
        ].map((m) => m[1])
      );
    }
    const rows = fs
      .readFileSync(
        path.join(__dirname, "../../docs/engine/protocol.md"),
        "utf8"
      )
      .split("\n")
      .filter((line) => /^\| \d+\.\d+ /.test(line));
    const missing = [];
    for (const row of rows) {
      const cell = row.split("|")[4] || "";
      for (const [, suite, list] of cell.matchAll(
        /(\w+): ((?:"[^"]+"(?:, )?)+)/g
      )) {
        if (!named[suite]) continue;
        for (const [, title] of list.matchAll(/"([^"]+)"/g)) {
          const pieces = words(title)
            .split("…")
            .map((p) => p.trim())
            .filter(Boolean);
          if (!named[suite].some((n) => pieces.every((p) => n.includes(p)))) {
            missing.push(`${row.split("|")[1].trim()} ${suite}: ${title}`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
