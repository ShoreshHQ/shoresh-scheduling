const fs = require("fs");
const os = require("os");
const path = require("path");
const { walk, lineAt } = require("../check-kit");

function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "check-kit-"));
  for (const file of files) {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, "x");
  }
  return root;
}
const rel = (root, list) => list.map((f) => path.relative(root, f));

describe("check-kit walk", () => {
  it("lists files in nested folders, in name order", () => {
    const root = tree([
      "b.txt",
      "a/z.txt",
      "a/deep/y.txt",
      "a/b.txt",
      "c/d.txt"
    ]);
    expect(rel(root, walk(root))).toEqual([
      "a/b.txt",
      "a/deep/y.txt",
      "a/z.txt",
      "b.txt",
      "c/d.txt"
    ]);
  });

  it("returns nothing for a folder that is not there", () => {
    expect(walk(path.join(os.tmpdir(), "check-kit-no-such-folder"))).toEqual(
      []
    );
  });

  it("leaves out a skipped folder wherever it sits, and only a folder", () => {
    const root = tree([
      "a.js",
      "__tests__/t.js",
      "x/__tests__/t.js",
      "x/jest-mocks/m.js",
      "x/keep.js",
      "__tests__.js"
    ]);
    expect(rel(root, walk(root, { skip: ["__tests__"] }))).toEqual([
      "__tests__.js",
      "a.js",
      "x/jest-mocks/m.js",
      "x/keep.js"
    ]);
    expect(
      rel(root, walk(root, { skip: ["__tests__", "jest-mocks"] }))
    ).toEqual(["__tests__.js", "a.js", "x/keep.js"]);
  });
});

describe("check-kit lineAt", () => {
  const code = "one\ntwo\nthree";
  it("counts the first and last line from 1", () => {
    expect(lineAt(code, 0)).toBe(1);
    expect(lineAt(code, code.length - 1)).toBe(3);
  });
  it("puts the newline itself on the line it ends", () => {
    expect(lineAt(code, 3)).toBe(1);
    expect(lineAt(code, 4)).toBe(2);
  });
  it("reads one line as line 1", () => {
    expect(lineAt("abc", 2)).toBe(1);
  });
});
