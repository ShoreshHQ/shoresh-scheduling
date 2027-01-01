const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const {
  heldInScript,
  heldInApex,
  repeats,
  problems,
  main,
  LIST
} = require("../held-words.js");

// Built from pieces, so the check doesn't read these as sentences this file holds.
const said = ["The pool", "is closed", "for the day."].join(" ");
const product = {
  "app/errors.js": `export const CLOSED = ${JSON.stringify(said)};`
};
const testWith = (...bodies) =>
  bodies
    .map((body, i) => `test(${JSON.stringify(`case ${i}`)}, () => {${body}});`)
    .join("\n");
const run = (tests, list = {}, base = null) => {
  const files = { ...product, ...tests };
  return problems(
    repeats(Object.keys(files), (f) => files[f]),
    list,
    base
  );
};
const holds = `expect(x).toBe(${JSON.stringify(said)});`;
const inA = (...bodies) => ({ "app/__tests__/a.test.js": testWith(...bodies) });

describe("held words", () => {
  it("lets one test hold a sentence, however often", () => {
    expect(run(inA(holds + holds))).toEqual([]);
  });

  it("refuses a second test, naming the files, lines and what to do", () => {
    const [first] = run(inA(holds, holds));
    expect(first).toContain("app/__tests__/a.test.js:1");
    expect(first).toContain("app/__tests__/a.test.js:2");
    expect(first).toContain("app/errors.js");
  });

  it("accepts the sentence taken from the code that owns it", () => {
    const imported = `import { CLOSED } from "../errors.js";\n`;
    const source = imported + testWith("expect(x).toBe(CLOSED);", holds);
    expect(run({ "app/__tests__/a.test.js": source })).toEqual([]);
  });

  it.each([
    ["without its full stop", JSON.stringify(said.slice(0, -1))],
    ["as a plain regular expression", `/${said}/`],
    [
      "joined from pieces",
      `${JSON.stringify(said.slice(0, 9))} + ${JSON.stringify(said.slice(9))}`
    ],
    ["inside a longer one", JSON.stringify(`Sorry. ${said} Come back.`)]
  ])("sees the sentence %s", (name, written) => {
    expect(run(inA(holds, `expect(x).toMatch(${written});`))).not.toEqual([]);
  });

  it("counts every test that names a constant or calls a helper", () => {
    const source =
      `const check = (x) => { expect(x).toBe(${JSON.stringify(said)}); };\n` +
      testWith("check(a);", "check(b);");
    expect(run({ "app/__tests__/a.test.js": source })).toHaveLength(1);
  });

  it("reads no test names and no failure messages", () => {
    const name = `test(${JSON.stringify(said)}, () => {});\n`;
    const message = `assert.equal(a, b, ${JSON.stringify(said)});`;
    expect(
      run({ "app/test/a.test.ts": name + name + testWith(message, message) })
    ).toEqual([]);
  });

  it("leaves made-up data that no assertion compares alone", () => {
    const data = `const n = "a note about one camper";`;
    expect(run(inA(data, data))).toEqual([]);
  });

  it("reads an Apex test class by its methods, not its messages", () => {
    const apex = `@IsTest class T {
      @IsTest static void a() { Assert.areEqual('${said}', x, 'why it must be so here'); }
    }`;
    const found = heldInApex(apex, "c/TTest.cls");
    expect(found.map((f) => f.text)).toEqual([said]);
    expect(found[0].units).toEqual(["c/TTest.cls:2"]);
  });

  it("lets the list shrink and never grow", () => {
    const key = said.slice(0, -1);
    const two = inA(holds, holds);
    expect(run(two, { [key]: 2 }, { [key]: 2 })).toEqual([]);
    expect(run(two, { [key]: 3 }, { [key]: 3 })[0]).toContain("--shrink");
    expect(run(two, { [key]: 2 }, {})[0]).toContain("only shrinks");
  });

  it("reads a TypeScript test", () => {
    const source = testWith(`const x: string = ${JSON.stringify(said)};`);
    expect(heldInScript(source, "w/test/a.test.ts")).toHaveLength(1);
  });

  const words = JSON.stringify(said);
  const check = "expect(x).toBe(S);";

  it("counts the tests that use a constant declared inside a describe", () => {
    const source = `describe("d", () => {\n const S = ${words};\n ${testWith(check, check)} });`;
    expect(run({ "app/__tests__/a.test.js": source })).toHaveLength(1);
  });

  it("counts a constant reached through a helper or a second constant", () => {
    const source =
      `const S = ${words};\nconst T = S;\nfunction same() { expect(x).toBe(T); }\n` +
      testWith("same();", "same();");
    expect(run({ "app/__tests__/a.test.js": source })).toHaveLength(1);
  });

  it.each([
    ["an import", `import { S } from "./h.js";`, `export const S = W;`, "S"],
    [
      "a renamed export",
      `import { T as S } from "./h";`,
      `const q = W;\nexport { q as T };`,
      "S"
    ],
    [
      "a require",
      `const { S } = require("./h.js");`,
      `module.exports = { S: W };`,
      "S"
    ],
    [
      "a whole module",
      `import * as h from "./h.js";`,
      `export const S = W;`,
      "h.S"
    ],
    ["a default", `import S from "./h.js";`, `export default W;`, "S"],
    ["a re-export", `import { S } from "./i.js";`, `export const S = W;`, "S"],
    [
      "a called function",
      `import { f } from "./h.js";`,
      `export function f() { expect(x).toBe(W); }`,
      "f()"
    ],
    [
      "the jest folder's alias",
      `import { S } from "test-support/shared";`,
      `export const S = W;`,
      "S"
    ]
  ])("counts two test files sharing words by %s", (name, top, helper, use) => {
    const test = `${top}\n${testWith(`expect(x).toBe(${use});`)}`;
    const at = name.includes("alias") ? "jest/shared.js" : "app/__tests__/h.js";
    const files = {
      [at]: helper.replaceAll("W", words),
      "app/__tests__/i.js": `export * from "./h.js";`,
      "app/__tests__/a.test.js": test,
      "app/__tests__/b.test.js": test
    };
    expect(run(files)).toHaveLength(1);
  });

  it("does not count every test that runs a stand-in for words it only says", () => {
    const helper = `export function serve() { return { says: ${words} }; }`;
    const test = `import { serve } from "./h.js";\n${testWith("serve();", "serve();")}`;
    const files = {
      "app/__tests__/h.js": helper,
      "app/__tests__/a.test.js": test
    };
    expect(run(files)).toEqual([]);
  });

  const two = (top, use) => ({
    "app/__tests__/a.test.js": `${top}\n${testWith(use, use)}`
  });

  it.each([
    ["an arrow at the top", "const said = () => W;"],
    [
      "a function expression at the top",
      "const said = function () { return W; };"
    ],
    ["a function at the top", "function said() { return W; }"],
    ["a getter", "const o = { get said() { return W; } };"],
    ["a method on the words", "const said = () => W.trim();"],
    ["a function returning a constant", "const S = W;\nconst said = () => S;"],
    [
      "a function returning another's answer",
      "function one() { return W; }\nconst said = () => one();"
    ],
    ["a function returning one of two", "const said = (n) => (n ? W : null);"],
    [
      "a function inside a describe",
      'describe("d", () => { const said = () => W; });'
    ]
  ])("counts the tests that get words from %s", (name, top) => {
    const use = name === "a getter" ? "f(o.said);" : "f(said());";
    const source = two(top.replaceAll("W", words), use);
    if (name.includes("describe")) {
      const inside = `describe("d", () => { const said = () => ${words};\n${testWith(use, use)} });`;
      source["app/__tests__/a.test.js"] = inside;
    }
    expect(run(source)).toHaveLength(1);
  });

  it.each([
    ["an arrow", "export const said = () => W;"],
    ["a function", "export function said() { return W; }"]
  ])(
    "counts two test files that get words from a shared %s",
    (name, helper) => {
      const test = `import { said } from "./h.js";\n${testWith("f(said());")}`;
      const files = {
        "app/__tests__/h.js": helper.replace("W", words),
        "app/__tests__/a.test.js": test,
        "app/__tests__/b.test.js": test
      };
      expect(run(files)).toHaveLength(1);
    }
  );

  it("counts a CommonJS object's method that returns words", () => {
    const test = `const h = require("./h.js");\n${testWith("f(h.said());")}`;
    const files = {
      "app/__tests__/h.js": `module.exports = { said() { return ${words}; } };`,
      "app/__tests__/a.test.js": test,
      "app/__tests__/b.test.js": test
    };
    expect(run(files)).toHaveLength(1);
  });

  it.each([
    ["a choice", "static String said(Boolean b) { return b ? W : null; }"],
    ["a join", "static String said(String p) { return p + W; }"],
    ["a property", "static String said { get { return W; } }"]
  ])("counts an Apex return through %s", (name, helper) => {
    const use = name === "a property" ? "f(said);" : "f(said(true));";
    const method = (m) => `\n@IsTest static void ${m}() { ${use} }\n`;
    const body = helper.replace("W", `'${said}'`);
    const source = `@IsTest class TTest {\n${body}${method("a")}${method("b")}}`;
    expect(run({ "c/TTest.cls": source })).toHaveLength(1);
  });

  it("counts a stand-in's data once its answer is compared", () => {
    const helper = `export function serve() { return { says: ${words} }; }`;
    const test = (body) => `import { serve } from "./h.js";\n${testWith(body)}`;
    const files = (body) => ({
      "app/__tests__/h.js": helper,
      "app/__tests__/a.test.js": test(body),
      "app/__tests__/b.test.js": test(body)
    });
    expect(run(files("expect(x).toBe(serve().says);"))).toHaveLength(1);
    expect(run(files("expect(serve).toBeDefined; serve();"))).toHaveLength(1);
    expect(run(files("mock.mockReturnValue(serve());"))).toEqual([]);
  });

  it("counts an Apex method's returned words for each method that calls it", () => {
    const method = (name) => `\n@IsTest static void ${name}() { f(said()); }\n`;
    const helper = `\nstatic String said() { return '${said}'; }\n`;
    const source = `@IsTest class TTest {${helper}${method("a")}${method("b")}}`;
    expect(run({ "c/TTest.cls": source })).toHaveLength(1);
  });

  it("counts each entry of a table for the tests that take that entry", () => {
    const other = ["The barn", "is open", "all week."].join(" ");
    const top = `const T = { a: ${words}, b: ${JSON.stringify(other)} };`;
    const source = (one, two) => ({
      "app/errors.js": `const c = [${words}, ${JSON.stringify(other)}];`,
      "app/__tests__/a.test.js": `${top}\n${testWith(one, two)}`
    });
    expect(run(source("f(T.a);", 'f(T["b"]);'))).toEqual([]);
    expect(run(source("f(T.a);", "f(T.a);"))).toHaveLength(1);
    expect(run(source("f(T.a);", "f(T);"))).toHaveLength(1);
  });

  it("takes no property name for a use of a constant", () => {
    const source =
      `const message = ${words};\n` +
      testWith(
        "expect(x).toBe(message);",
        "expect(e.message).toBe(1); const o = { message: 2 };",
        "const message = 3; expect(message).toBe(3);"
      );
    expect(run({ "app/__tests__/a.test.js": source })).toEqual([]);
  });

  it("counts the Apex methods that use a field or a helper", () => {
    const apex = (body) => ({
      "c/TTest.cls": `@IsTest class TTest {\n${body}\n}`
    });
    const method = (name, body) =>
      `\n@IsTest static void ${name}() { ${body} }\n`;
    const field = `static final String S = '${said}';`;
    const use = "Assert.areEqual(S, x);";
    expect(run(apex(field + method("a", use) + method("b", use)))).toHaveLength(
      1
    );
    const helper = `\nstatic void h() { Assert.areEqual('${said}', x); }`;
    expect(
      run(apex(method("a", "h();") + helper + method("b", "h();")))
    ).toHaveLength(1);
    expect(
      run(apex(field + method("a", use) + method("b", "x = y.S;")))
    ).toEqual([]);
    const other = {
      "c/HTest.cls": `@IsTest class HTest { ${field} }`,
      "c/TTest.cls": `@IsTest class TTest { ${method("a", "f(HTest.S);")} ${method("b", "f(HTest.S);")} }`
    };
    expect(run({ ...other, "c/TTest.cls": other["c/TTest.cls"] })).toHaveLength(
      1
    );
  });

  it("tells whoever raised the list what to do next", () => {
    const key = said.slice(0, -1);
    expect(run(inA(holds, holds), { [key]: 2 }, {})[0]).toContain("Undo");
  });
});

describe("held words against main's list", () => {
  const dirs = [];
  afterAll(() => {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
  });
  const git = (cwd, ...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t.test",
        "-c",
        "commit.gpgsign=false",
        ...args
      ],
      { cwd, stdio: "ignore", timeout: 10000 }
    );
  const write = (root, file, text) => {
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  /** A repo whose origin/main holds `onMain` as its list (undefined: no list). */
  const repo = (onMain) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "held-"));
    dirs.push(root);
    git(root, "init", "-q");
    write(root, "readme", "x");
    if (onMain !== undefined) write(root, LIST, onMain);
    git(root, "add", "-A");
    git(root, "commit", "-qm", "one");
    git(root, "update-ref", "refs/remotes/origin/main", "HEAD");
    return root;
  };
  const check = (root, ...argv) => {
    const lines = [];
    const spies = ["log", "error"].map((k) =>
      jest.spyOn(console, k).mockImplementation((t) => lines.push(t))
    );
    try {
      return { code: main(argv, root), said: lines.join("\n") };
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  };

  it("passes where main truly has no list yet", () => {
    expect(check(repo()).code).toBe(0);
  });

  it("fails, saying so, where main can't be reached", () => {
    const root = repo();
    git(root, "update-ref", "-d", "refs/remotes/origin/main");
    const got = check(root);
    expect(got.code).toBe(1);
    expect(got.said).toContain("origin/main");
  });

  it("fails in a one-commit copy that lacks the branch point", () => {
    const from = repo("{}");
    write(from, "more", "y");
    git(from, "add", "-A");
    git(from, "commit", "-qm", "two");
    const root = `${from}-one`;
    dirs.push(root);
    git(from, "clone", "-q", "--depth=1", `file://${from}`, root);
    git(root, "update-ref", "-d", "refs/remotes/origin/main");
    expect(check(root).code).toBe(1);
  });

  it("fails on main's list when it can't be parsed", () => {
    const root = repo("<<<<<<< x");
    write(root, LIST, "{}");
    expect(check(root).code).toBe(1);
  });

  it.each([
    ["merge markers", "<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> other\n"],
    ["a list instead of counts", "[1]"]
  ])("answers a list file with %s in one line", (name, text) => {
    const root = repo();
    write(root, LIST, text);
    for (const argv of [[], ["--shrink"]]) {
      const got = check(root, ...argv);
      expect(got.code).toBe(1);
      expect(got.said).toContain("--shrink");
      expect(got.said.split("\n")).toHaveLength(1);
    }
  });
});
