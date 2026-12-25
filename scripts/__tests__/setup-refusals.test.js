const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  sitesOfApex,
  scan,
  problems,
  namedButUnlisted
} = require("../setup-refusals");

const ROOT = path.resolve(__dirname, "..", "..");
const CLASSES = "force-app/main/default/classes";

/** A small force-app in a folder of its own, files by path. */
function camp(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "refusals-"));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  return dir;
}

const handler = (n) =>
  `public class H { void f(SObject r) { ${"r.addError('No.'); ".repeat(n)} } }`;

describe("setup refusals list", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("counts addError and throw in code, never in comments or strings, never in a test class", () => {
    expect(sitesOfApex(handler(2))).toBe(2);
    expect(sitesOfApex("class A { void f() { throw new X('a'); } }")).toBe(1);
    expect(
      sitesOfApex(
        "class A { // r.addError('x') and throw\n String s = 'throw'; }"
      )
    ).toBe(0);
    expect(
      sitesOfApex("@IsTest private class T { void f() { throw new X(); } }")
    ).toBe(0);
  });

  it("fails when a trigger handler has a refusal the list doesn't have", () => {
    const dir = camp({ [`${CLASSES}/NewTriggerHandler.cls`]: handler(1) });
    expect(problems(scan(dir, new Set()), {})).toEqual([
      `${CLASSES}/NewTriggerHandler.cls (trigger handler) has 1 refusal site(s) and is not on the list`
    ]);
  });

  it("fails when a refusal is added to a file the list counts", () => {
    const file = `${CLASSES}/SomeTriggerHandler.cls`;
    const list = { [file]: { sites: 1, mark: "M somewhere" } };
    expect(
      problems(scan(camp({ [file]: handler(1) }), new Set([file])), list)
    ).toEqual([]);
    expect(
      problems(scan(camp({ [file]: handler(2) }), new Set([file])), list)
    ).toEqual([`${file} has 2 refusal site(s); the list says 1`]);
  });

  it("counts a validation rule, and fails for one the list lacks", () => {
    const file =
      "force-app/main/default/objects/X__c/validationRules/R.validationRule-meta.xml";
    const dir = camp({
      [file]:
        "<ValidationRule><errorMessage>No.</errorMessage></ValidationRule>"
    });
    expect(problems(scan(dir, new Set()), {})).toHaveLength(1);
  });

  it("fails for a listed class that lost its refusals, and for a list entry with no mark", () => {
    const file = `${CLASSES}/Helper.cls`;
    const list = { [file]: { sites: 1, mark: "" } };
    expect(
      problems(
        scan(camp({ [file]: "public class Helper {}" }), new Set([file])),
        list
      )
    ).toEqual([
      `${file} is on the list and has no refusal site any more (or is gone)`,
      `${file} is on the list with no mark (moved, or left with a register row)`
    ]);
  });

  it("does not look at a class outside the family that is not listed", () => {
    const dir = camp({ [`${CLASSES}/Elsewhere.cls`]: handler(3) });
    expect(scan(dir, new Set())).toEqual({});
  });

  it("fails for a class that can refuse, a listed class names, and nobody listed", () => {
    const listed = `${CLASSES}/Listed.cls`;
    const other = `${CLASSES}/Other.cls`;
    const dir = camp({
      [listed]: "public class Listed { void f() { Other.go(); } }",
      [other]: "public class Other { static void go() { throw new X(); } }"
    });
    const list = { [listed]: { sites: 0, mark: "M" } };
    expect(namedButUnlisted(dir, list, {})).toEqual({ [other]: ["Listed"] });
    // listed, or given a reason, it passes; apex ignores case; a comment or string is no naming
    expect(
      namedButUnlisted(dir, { ...list, [other]: { mark: "M" } }, {})
    ).toEqual({});
    expect(
      namedButUnlisted(dir, list, { [other]: "not a setup save" })
    ).toEqual({});
    fs.writeFileSync(
      path.join(dir, listed),
      "class Listed { void f() { other.go(); } }"
    );
    expect(namedButUnlisted(dir, list, {})).toEqual({ [other]: ["Listed"] });
    fs.writeFileSync(
      path.join(dir, listed),
      "class Listed { // Other.go()\n String s = 'Other'; }"
    );
    expect(namedButUnlisted(dir, list, {})).toEqual({});
  });

  it("does not follow a class marked follow:false", () => {
    const listed = `${CLASSES}/Edge.cls`;
    const other = `${CLASSES}/Beyond.cls`;
    const dir = camp({
      [listed]: "public class Edge { void f() { Beyond.go(); } }",
      [other]: "public class Beyond { static void go() { throw new X(); } }"
    });
    const list = { [listed]: { sites: 0, mark: "R", follow: false } };
    expect(namedButUnlisted(dir, list, {})).toEqual({});
  });

  it("holds for force-app as it is, against docs/conversion/setup-refusals.json", () => {
    const list = JSON.parse(
      fs.readFileSync(
        path.join(ROOT, "docs/conversion/setup-refusals.json"),
        "utf8"
      )
    );
    expect(
      problems(scan(ROOT, new Set(Object.keys(list.files))), list.files)
    ).toEqual([]);
    expect(namedButUnlisted(ROOT, list.files, list.notASetupSave)).toEqual({});
  });
});
