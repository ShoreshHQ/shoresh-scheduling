const { execFileSync } = require("child_process");
const path = require("path");

// The script is an ES module, so its parts are asked in a Node of their own.
const SCRIPT = path.join(__dirname, "..", "machine-mistakes.mjs");
const ask = (code) =>
  JSON.parse(
    execFileSync(
      "node",
      [
        "--input-type=module",
        "-e",
        `import { createRequire } from "node:module";
         import * as m from ${JSON.stringify(SCRIPT)};
         const ts = createRequire(${JSON.stringify(SCRIPT)})("typescript");
         console.log(JSON.stringify(${code}));`
      ],
      { encoding: "utf8" }
    )
  );

describe("machine-made mistakes", () => {
  it("reads the changed lines of each file from the diff", () => {
    const diff =
      "+++ b/a.ts\n@@ -1 +2,2 @@\n+x\n+y\n@@ -9,2 +8,0 @@\n+++ b/b.ts\n@@ -0,0 +1 @@\n+z";
    expect(
      ask(
        `[...m.changedLines(${JSON.stringify(diff)})].map(([f, l]) => [f, [...l]])`
      )
    ).toEqual([
      ["a.ts", [2, 3]],
      ["b.ts", [1]]
    ]);
  });

  it("changes only changed lines, and never a type", () => {
    const text =
      "const a = b === c;\nlet t: 1 | true;\nif (!d) save();\nconst e = f && 2;\n";
    const made = (lines) =>
      ask(
        `m.mistakesIn(ts, ${JSON.stringify(text)}, new Set(${JSON.stringify(lines)})).map((x) => ${JSON.stringify(text)}.slice(0, x.start) + x.to + ${JSON.stringify(text)}.slice(x.end)).map((t, i) => t.split("\\n").find((l, j) => l !== ${JSON.stringify(text)}.split("\\n")[j]))`
      );
    expect(made([1])).toEqual(["const a = b !== c;"]);
    expect(made([2])).toEqual([]);
    expect(made([3])).toEqual([
      "if (false) save();",
      "if (true) save();",
      "if (d) save();",
      "if (!d) "
    ]);
    expect(made([4])).toEqual(["const e = f || 2;", "const e = f && (2 + 1);"]);
  });

  it("shares them out with none twice, spread over the whole change", () => {
    const parts = ask(
      "[0, 1, 2, 3].map((s) => m.share([...Array(100).keys()], s, 4, 5))"
    );
    const tried = parts.flat().sort((a, b) => a - b);
    expect(new Set(tried).size).toBe(20);
    expect(tried[19]).toBe(95);
    expect(
      ask("[0, 1].map((s) => m.share([1, 2, 3], s, 2, 5))").flat().sort()
    ).toEqual([1, 2, 3]);
  });
});
