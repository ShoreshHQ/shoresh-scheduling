const {
  heldInScript,
  heldInApex,
  repeats,
  problems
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
});
