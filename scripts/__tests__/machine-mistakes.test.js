const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createSeal } = require("./data/sealed-run");

// The script is an ES module, so its parts are asked in a Node of their own.
const SCRIPT = path.join(__dirname, "..", "machine-mistakes.mjs");
// Every Node and git it starts is sealed: an empty HOME, no sign-in variables, and stand-ins for
// the programs that reach an account (sf, gh, npx, wrangler, curl, ...), so a mistake planted in
// the script cannot reach a real one. Git works on local folders only.
const sealed = () => {
  const seal = createSeal();
  seal.expectLocalGit();
  return seal;
};
const ask = (code) => {
  const seal = sealed();
  try {
    return JSON.parse(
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
        { encoding: "utf8", env: seal.env() }
      )
    );
  } finally {
    seal.finish();
  }
};

describe("machine-made mistakes", () => {
  it("reads the changed lines of each file from the diff", () => {
    const diff =
      "+++ b/a.ts\n@@ -1 +2,2 @@\n+x\n+y\n@@ -9,2 +8,0 @@\n+++ b/b.ts\n@@ -0,0 +1 @@\n+z\n+++ b/two words.ts\t\n@@ -0,0 +1 @@\n+z";
    expect(
      ask(
        `[...m.changedLines(${JSON.stringify(diff)})].map(([f, l]) => [f, [...l]])`
      )
    ).toEqual([
      ["a.ts", [2, 3]],
      ["b.ts", [1]],
      ["two words.ts", [1]]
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
      "if (!d) ;"
    ]);
    expect(made([4])).toEqual(["const e = f || 2;", "const e = f && (2 + 1);"]);
  });

  it("counts a changed line inside a longer call, and leaves out what wouldn't parse", () => {
    const text = "save(\n  b\n);\n";
    expect(
      ask(
        `m.mistakesIn(ts, ${JSON.stringify(text)}, new Set([2])).map((x) => [x.line, x.to])`
      )
    ).toEqual([[2, ";"]]);
  });

  it("shares every one out once, the first few spread over the whole change", () => {
    const parts = ask(
      "[0, 1, 2, 3].map((s) => m.share([...Array(101).keys()], s, 4))"
    );
    expect(parts.flat().sort((a, b) => a - b)).toEqual([...Array(101).keys()]);
    for (const part of parts) {
      const first = part.slice(0, 5).sort((a, b) => a - b);
      expect(first[0]).toBeLessThan(35);
      expect(first[4]).toBeGreaterThan(65);
    }
  });
});

describe("the app's own code", () => {
  const ROOT = path.join(__dirname, "../..");
  // TypeScript as the repository has it here: cloudflare/node_modules isn't there for these tests.
  const loaded = new Set(
    ask(`[...m.loadedByTests(ts, ${JSON.stringify(ROOT)})]`)
  );

  it("is tried where a Cloudflare test loads it from source, bundled as it runs or not", () => {
    for (const file of [
      "door/shared/here.ts",
      "door/week/week-apply.ts",
      "core/request.ts"
    ]) {
      expect([file, loaded.has(`cloudflare/app/${file}`)]).toEqual([
        file,
        true
      ]);
    }
  });

  it("is known to be loaded by the tests that swap it into today's screen by its path", () => {
    const by = ask(
      `[...m.loadedByEach(ts, ${JSON.stringify(ROOT)})].filter(([, files]) => files.has("screens/seats/counter.ts")).map(([test]) => test)`
    );
    expect(by).toEqual(
      expect.arrayContaining([
        "test/app-seats.test.ts",
        "test/seat-boards.test.ts",
        "test/seats-board-rules.test.ts"
      ])
    );
    expect(by).not.toContain("test/open-week.test.ts");
  });

  it("isn't where no Cloudflare test loads it, so a mistake in it would seem to survive", () => {
    expect(loaded.has("cloudflare/app/page/start.ts")).toBe(false);
    expect(fs.existsSync(path.join(ROOT, "cloudflare/app/page/start.ts"))).toBe(
      true
    );
  });
});

it("names the changed files the jobs' picks left out", () => {
  const all = [..."aaaaaaaaab"].map((file) => ({ file }));
  expect(ask(`m.notPicked(${JSON.stringify(all)}, 1, 1)`)).toEqual(["b"]);
  expect(ask(`m.notPicked(${JSON.stringify(all)}, 1, 10)`)).toEqual([]);
});

describe("how much of the change a run tries", () => {
  const PART = "ONLY PART OF THE CHANGE";

  // 2026-12-26: 103 possible, 12 a job, so 9 parts and 4 jobs. The run was green and read as whole.
  it("is said, and warned about, when the Rust jobs leave parts out", () => {
    const said = (...args) =>
      execFileSync("node", [SCRIPT, "--rust-tried", ...args], {
        encoding: "utf8",
        env: { ...process.env, GITHUB_STEP_SUMMARY: "" }
      });
    const part = said("103", "9");
    expect(part).toContain(
      `**${PART}: this run's jobs together are given 48 of the 103`
    );
    expect(part).toContain("The other 55 are NOT tried");
    expect(part).toMatch(/^::warning title=Rust::ONLY PART/m);
    const whole = said("41", "4");
    expect(whole).toContain("are given all 41 mistakes");
    expect(whole).not.toContain("::warning");
  });

  it("is said by a Rust job that ended early, and only called out of time when it was", () => {
    // 10 mistakes over 4 parts: 3, 3, 2 and 2.
    const ended = (...args) => {
      const did = spawnSync("node", [SCRIPT, "--rust-ended", ...args], {
        encoding: "utf8",
        env: { ...process.env, GITHUB_STEP_SUMMARY: "" }
      });
      return [did.status, did.stdout.trim().split("\n")[0]];
    };
    for (const code of ["0", "2", "3"]) {
      expect(ended("10", "4", "1", "3", code)).toEqual([0, ""]);
      expect(ended("10", "4", "2", "2", code)).toEqual([0, ""]);
    }
    const rest =
      "this job tried 1 of its 3 mistakes. The other 2 are NOT TRIED, and this run says nothing about them.**";
    for (const code of ["124", "137"]) {
      expect(ended("10", "4", "1", "1", code)).toEqual([
        1,
        `**OUT OF TIME: ${rest}`
      ]);
    }
    for (const code of ["0", "1", "4"]) {
      expect(ended("10", "4", "1", "1", code)).toEqual([
        1,
        `**FAILED (cargo-mutants ended with ${code}; its own message is in the job's log): ${rest}`
      ]);
    }
    // Broken or stopped at the very end is red too.
    expect(ended("10", "4", "3", "2", "4")[0]).toBe(1);
    expect(ended("10", "4", "3", "2", "124")[0]).toBe(1);
    expect(ended("10", "4", "3")[0]).toBe(1);
  });

  it("is asked by the Rust jobs, of the workflow's own copy of the script", () => {
    const flow = fs.readFileSync(
      path.join(__dirname, "../../.github/workflows/machine-mistakes.yml"),
      "utf8"
    );
    expect(flow).toContain(
      'node ../own/scripts/machine-mistakes.mjs --rust-tried "$total" "$shards"'
    );
    expect(flow).toContain(
      'node ../own/scripts/machine-mistakes.mjs --rust-ended "$total" "$shards" "${{ matrix.shard }}" "$tried" "$code"'
    );
    // timeout takes 0 as no limit.
    expect(flow).toContain('if [ "$left" -lt 1 ]; then left=1; fi');
    // Every job stops itself, with time left for its summary, before GitHub stops it.
    const stops = [...flow.matchAll(/date \+%s\) \+ (\d+) \* 60/g)];
    const ends = [...flow.matchAll(/timeout-minutes: 120$/gm)];
    expect([stops.length, ends.length]).toEqual([2, 2]);
    for (const [, minutes] of stops) {
      expect(Number(minutes)).toBeLessThanOrEqual(112);
    }
    // Four jobs, as rustTried counts them.
    expect(flow.match(/shard: \[0, 1, 2, 3\]/g)).toHaveLength(2);
  });
});

describe("machine-made mistakes, run on a made-up change", () => {
  const TYPES = path.dirname(require.resolve("typescript/package.json"));
  let dir;
  let seal;
  /** What a test adds to the script's environment. */
  let env;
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
      { cwd: dir, stdio: "pipe", env: seal.env() }
    );
  const go = (source, test, ...numbers) => {
    put("cloudflare/src/a.ts", source);
    put("cloudflare/test/a.test.ts", test);
    git("add", "-A");
    git("commit", "-qm", "change");
    const did = spawnSync(
      "node",
      [SCRIPT, dir, "HEAD~1", ...(numbers.length ? numbers : ["0", "1", "50"])],
      {
        encoding: "utf8",
        env: seal.env({
          MISTAKES_TEST_LIMIT_MS: "8000",
          GITHUB_STEP_SUMMARY: "",
          ...env
        })
      }
    );
    expect(fs.readFileSync(path.join(dir, "cloudflare/src/a.ts"), "utf8")).toBe(
      source
    );
    return did;
  };
  const verdicts = (did) =>
    did.stdout
      .split("\n")
      .filter((l) => /^\| [A-Z]/.test(l) && !l.startsWith("| Verdict"))
      .map((l) => `${l.split("|")[1].trim()}: ${/`(.*)`/.exec(l)[1]}`)
      .sort();
  const head = 'import assert from "node:assert/strict";\n';

  beforeEach(() => {
    env = {};
    seal = sealed();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "machine-mistakes-"));
    put(".gitignore", "node_modules\nran\n");
    put(
      "cloudflare/tsconfig.json",
      '{"compilerOptions":{"strict":true,"noEmit":true,"types":[],"module":"nodenext","target":"es2024"},"include":["src"]}'
    );
    put("cloudflare/package.json", '{"type":"module"}');
    fs.mkdirSync(path.join(dir, "cloudflare/node_modules"));
    fs.symlinkSync(TYPES, path.join(dir, "cloudflare/node_modules/typescript"));
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-qm", "base");
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    seal.finish();
  });

  it("says which a test caught, which survived, and which only the types stop", () => {
    const did = go(
      "export const big = (n: number): boolean => n > 5;\nexport const twice = (n: number): number => n + n;\nexport const yes: true = true;\n",
      `${head}import { big } from "../src/a.ts";\nassert.ok(big(6));\nassert.ok(!big(5));\n`
    );
    expect(verdicts(did)).toEqual([
      "CAUGHT: 5  ->  (5 + 1)",
      "CAUGHT: >  ->  >=",
      "SURVIVED: +  ->  -",
      "TYPES ONLY: true  ->  false"
    ]);
    expect(did.stdout).toContain("4 mistakes possible");
    expect(did.stdout).toContain("are given all 4 mistakes");
    expect(did.stdout).not.toContain("::warning");
    expect(did.status).toBe(0);
  });

  it("says so when it tries only some of them", () => {
    const did = go(
      "export const [a, b, c] = [true, true, true];\n",
      `${head}import { a, b, c } from "../src/a.ts";\nassert.ok(a && b && c);\n`,
      ...["0", "2", "1"]
    );
    expect(verdicts(did)).toHaveLength(1);
    expect(did.stdout).toContain("are given 2 of the 3 possible mistakes");
    expect(did.stdout).toMatch(/^::warning title=TypeScript::ONLY PART/m);
  });

  it("tries the app's code a test loads, and names what it tried nothing in", () => {
    put(
      "cloudflare/app/door/a.ts",
      "export const on = (): boolean => true;\nexport const off = false;\n"
    );
    put("cloudflare/app/page/start.ts", "export const yes = true;\n");
    put("cloudflare/app/door/shape.ts", "export type A = 1;\n");
    put("cloudflare/app/door/names.d.ts", "declare const a: 1;\n");
    put("scripts/other.ts", "export const yes = true;\n");
    const did = go(
      "export type B = 1;\n",
      `${head}import type { yes } from "../app/page/start.ts";\nimport type { A } from "../app/door/shape.ts";\nimport { on } from "../app/door/a.ts";\nassert.ok(on());\n`
    );
    expect(verdicts(did)).toEqual([
      "CAUGHT: true  ->  false",
      "SURVIVED: false  ->  true"
    ]);
    expect(did.stdout.match(/^- `.*$/gm).sort()).toEqual([
      "- `cloudflare/app/door/names.d.ts`: a test's own code, or only types: never tried",
      "- `cloudflare/app/door/shape.ts`: none of the mistakes this knows fits its changed lines, or lines were only removed; read it yourself",
      "- `cloudflare/app/page/start.ts`: no test this runs loads it (cloudflare/test); only the app's own tests might (app/test)",
      "- `cloudflare/src/a.ts`: none of the mistakes this knows fits its changed lines, or lines were only removed; read it yourself",
      "- `cloudflare/test/a.test.ts`: a test's own code, or only types: never tried",
      "- `scripts/other.ts`: not in the code this tries"
    ]);
    expect(did.stdout).toContain("NO mistake tried in it: 6");
    // The two left out are in start.ts and other.ts, which no test this runs could catch.
    expect(did.stdout).toContain("are given 2 of the 4 possible mistakes");
    expect(did.stdout).toMatch(/^::warning title=TypeScript::ONLY PART/m);
  });

  it("an empty run says which changed files it says nothing about", () => {
    put("cloudflare/app/page/start.ts", "export const yes = true;\n");
    const did = go("export type B = 1;\n", "");
    expect(did.status).toBe(0);
    expect(did.stdout).toContain(
      "- `cloudflare/app/page/start.ts`: no test this runs loads it"
    );
    expect(did.stdout).toContain("are given 0 of the 1 possible mistakes");
    expect(did.stdout).not.toContain("given all");
  });

  // 2026-12-27: 4 parts of 20 were stopped by GitHub at 2 hours, and their summaries went with them.
  it("stops before its job does, names what it didn't try, and fails", () => {
    // Quick with no mistake in it, and slower than the time that is left with one.
    env = { MISTAKES_STOP_AT: String(Date.now() / 1000 + 12) };
    const did = go(
      "export const [a, b] = [true, true];\n",
      `import { a, b } from "../src/a.ts";\nif (!a || !b) setInterval(() => {}, 1000);\n`
    );
    const { stdout } = did;
    const tried = verdicts(did).length;
    expect(tried).toBeLessThan(2);
    expect(stdout).toContain(
      `OUT OF TIME: this job tried ${tried} of its 2 mistakes. The other ${2 - tried} are NOT TRIED`
    );
    expect(stdout.match(/^- NOT TRIED: /gm)).toHaveLength(2 - tried);
    expect(stdout).toMatch(/^::error title=TypeScript::OUT OF TIME/m);
    expect(did.status).toBe(1);
  });

  it("says none was tried when its time went before the first", () => {
    env = { MISTAKES_STOP_AT: "1" };
    const did = go("export const on = true;\n", "");
    expect(verdicts(did)).toEqual([]);
    expect(did.stdout).toContain("this job tried 0 of its 1 mistakes");
    expect(did.status).toBe(1);
  });

  it("asks the tests that load the file first, and the others before it says one survived", () => {
    // Each notes that it was asked; b's name comes after a's, and only b loads the file.
    const note = (name) =>
      `import { appendFileSync } from "node:fs";\nappendFileSync("ran", "${name}");\n`;
    put(
      "cloudflare/test/b.test.ts",
      `${head}${note("b")}import { on } from "../src/a.ts";\nassert.ok(on);\n`
    );
    const did = go(
      "export const on = true;\nexport const no = false;\n",
      note("a")
    );
    expect(verdicts(did)).toEqual([
      "CAUGHT: true  ->  false",
      "SURVIVED: false  ->  true"
    ]);
    const asked = fs.readFileSync(path.join(dir, "cloudflare/ran"), "utf8");
    // Clean: a, b. Caught: b, b again, b without it. Survived: b, then a.
    expect(["abbbbba", "abbabbb"]).toContain(asked);
  });

  it("never calls a test that didn't finish caught", () => {
    const did = go(
      "export const on = (): boolean => true;\n",
      `import { on } from "../src/a.ts";\nif (!on()) setInterval(() => {}, 1000);\n`
    );
    expect(verdicts(did)).toEqual(["TIMED OUT: true  ->  false"]);
  });

  it("never calls one caught when the test fails without it too", () => {
    // Passes the first time only, as a flaky test might.
    const did = go(
      "export const on = true;\n",
      `import { appendFileSync, readFileSync } from "node:fs";\nappendFileSync("ran", "x");\nif (readFileSync("ran", "utf8").length > 1) throw new Error("flaky");\n`
    );
    expect(verdicts(did)).toEqual(["NO VERDICT: true  ->  false"]);
  });

  it("never calls one caught when its test failed only once", () => {
    // Fails the second time it is asked, whatever the code says.
    const did = go(
      "export const on = true;\n",
      `import { appendFileSync, readFileSync } from "node:fs";\nappendFileSync("ran", "x");\nif (readFileSync("ran", "utf8").length === 2) throw new Error("chance");\n`
    );
    expect(verdicts(did)).toEqual(["NO VERDICT: true  ->  false"]);
  });

  it("refuses tests that fail with no mistake in them, and a bad number", () => {
    const failing = go("export const on = true;\n", "throw new Error();\n");
    expect(failing.status).not.toBe(0);
    expect(failing.stderr).toContain("with no mistake in it");
    for (const most of ["0", "abc", "-1", ""]) {
      const did = go(
        `export const on = false; // ${most}\n`,
        `// ${most}\n`,
        ...["0", "1", most]
      );
      expect([most, did.status === 0]).toEqual([most, false]);
    }
  });
});
