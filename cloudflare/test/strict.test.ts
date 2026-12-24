/**
 * Each strict rule catches a deliberate mistake: a rule that is switched off, or lost in an
 * upgrade, fails here. The mistakes are checked in memory, as if each were a file of the Worker's,
 * the tests' or the tools'.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { ESLint } from "eslint";
import ts from "typescript";

const FOLDER = path.resolve(import.meta.dirname, "..");
const FILE = path.join(FOLDER, "src/worker.ts");
/** One file in each folder that holds code. */
const ONE_EACH = [
  "src/worker.ts",
  "test/strict.test.ts",
  "local/server.ts",
  "bench/measure.ts"
];

const LINT: [string, string][] = [
  ["@typescript-eslint/no-explicit-any", "export const a: any = 1;"],
  [
    "@typescript-eslint/no-unsafe-assignment",
    'export const a: string = JSON.parse("1");'
  ],
  [
    "@typescript-eslint/no-unsafe-member-access",
    'export const a = String(JSON.parse("1").b);'
  ],
  [
    "@typescript-eslint/ban-ts-comment",
    '// @ts-ignore\nexport const a: number = "1";'
  ],
  [
    "@typescript-eslint/ban-ts-comment",
    '// @ts-expect-error: a reason does not help\nexport const a: number = "1";'
  ],
  ["@typescript-eslint/ban-ts-comment", "// @ts-nocheck\nexport const a = 1;"],
  [
    "@typescript-eslint/switch-exhaustiveness-check",
    'export function a(b: "x" | "y"): void { switch (b) { case "x": console.log(b); } }'
  ],
  [
    "@typescript-eslint/switch-exhaustiveness-check",
    'export function a(b: "x" | "y"): void { switch (b) { case "x": break; default: console.log(b); } }'
  ],
  [
    "@typescript-eslint/no-floating-promises",
    "export function a(): void { Promise.resolve(1); }"
  ],
  [
    "@typescript-eslint/no-misused-promises",
    "export function a(b: number[]): void { b.forEach(async () => { await Promise.resolve(); }); }"
  ],
  [
    "@typescript-eslint/no-non-null-assertion",
    "export const a = (b: string | null): string => b!;"
  ]
];

const TYPES: [string, number, string][] = [
  ["strict", 2322, "export const a: string = null;"],
  [
    "noUncheckedIndexedAccess",
    2322,
    "export const a = (b: string[]): string => b[0];"
  ],
  [
    "exactOptionalPropertyTypes",
    2375,
    "export const a: { b?: string } = { b: undefined };"
  ],
  [
    "noImplicitOverride",
    4114,
    "class A { a(): number { return 1; } }\nexport class B extends A { a(): number { return 2; } }"
  ],
  [
    "noImplicitReturns",
    7030,
    "export function a(b: boolean) { if (b) { return 1; } }"
  ],
  [
    "noFallthroughCasesInSwitch",
    7029,
    "export function a(b: number): void { switch (b) { case 1: console.log(b); case 2: break; } }"
  ],
  ["noUnusedLocals", 6133, "const a = 1;\nexport {};"],
  ["noUnusedParameters", 6133, "export function a(b: number): void {}"],
  ["erasableSyntaxOnly", 1294, "export enum A { B }"],
  [
    "verbatimModuleSyntax",
    1484,
    'import { Reply } from "./core.ts";\nexport type A = Reply;'
  ],
  [
    "a switch that misses a kind",
    2366,
    'export function a(b: "x" | "y"): number { switch (b) { case "x": return 1; } }'
  ]
];

function settings(name: string): ts.ParsedCommandLine {
  const file = path.join(FOLDER, name);
  const { config } = ts.readConfigFile(file, (at) => ts.sys.readFile(at)) as {
    config: unknown;
  };
  return ts.parseJsonConfigFileContent(config, ts.sys, FOLDER);
}

describe("each lint rule catches its mistake", () => {
  // In CI the lint reads each file from disk once; here the text it is given changes each time.
  const eslint = new ESLint({
    cwd: FOLDER,
    overrideConfig: {
      languageOptions: {
        parserOptions: { disallowAutomaticSingleRunInference: true }
      }
    }
  });
  const rulesFor = async (
    code: string,
    file = FILE
  ): Promise<(string | null)[]> => {
    const results = await eslint.lintText(code, { filePath: file });
    return results.flatMap(({ messages }) =>
      messages.filter(({ severity }) => severity === 2).map((m) => m.ruleId)
    );
  };

  for (const [rule, code] of LINT) {
    it(`${rule}: ${code}`, async () => {
      assert.ok((await rulesFor(code)).includes(rule));
    });
    it(`${rule} can't be switched off by a comment: ${code}`, async () => {
      const off = `/* eslint-disable */\n${code}`;
      assert.ok((await rulesFor(off)).includes(rule));
    });
  }

  for (const file of ONE_EACH) {
    it(`the same rules hold in ${path.dirname(file)}/`, async () => {
      const at = path.join(FOLDER, file);
      for (const [rule, code] of LINT) {
        assert.ok(
          (await rulesFor(code, at)).includes(rule),
          `${rule}: ${code}`
        );
      }
      assert.deepEqual(await rulesFor("export const a = 1;\n", at), []);
    });
  }

  it("every file of code is linted, and checked by the compiler", async () => {
    const { scripts } = JSON.parse(
      readFileSync(path.join(FOLDER, "package.json"), "utf8")
    ) as { scripts: Record<string, string> };
    assert.equal(scripts["lint"], "eslint --max-warnings 0 .");
    assert.equal(
      scripts["types"],
      "tsc -p tsconfig.json && tsc -p tsconfig.node.json"
    );
    const compiled = new Set(
      ["tsconfig.json", "tsconfig.node.json"].flatMap(
        (name) => settings(name).fileNames
      )
    );
    const files = readdirSync(FOLDER, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.[mc]?ts$/.test(file))
      .filter((file) => !/^(node_modules|\.wrangler)[\\/]/.test(file))
      .map((file) => path.join(FOLDER, file));
    assert.ok(files.length > ONE_EACH.length);
    for (const file of files) {
      assert.equal(await eslint.isPathIgnored(file), false, file);
      assert.ok(compiled.has(file), file);
    }
  });

  it(".mts and .cts files are held to the same rules as .ts", async () => {
    const rulesOf = async (file: string): Promise<unknown> => {
      const config = (await eslint.calculateConfigForFile(
        path.join(FOLDER, file)
      )) as { rules: unknown } | undefined;
      return config?.rules;
    };
    for (const { folder, name } of ONE_EACH.map((file) => ({
      folder: path.dirname(file),
      name: file
    }))) {
      const held = await rulesOf(name);
      assert.ok(held);
      assert.deepEqual(await rulesOf(`${folder}/any.mts`), held);
      assert.deepEqual(await rulesOf(`${folder}/any.cts`), held);
    }
  });
});

describe("each compiler setting catches its mistake", () => {
  const errorsIn = (code: string, name = "tsconfig.json"): number[] => {
    const { options } = settings(name);
    const host = ts.createCompilerHost(options);
    const readFile = host.getSourceFile.bind(host);
    host.getSourceFile = (name, language) =>
      path.resolve(name) === FILE
        ? ts.createSourceFile(name, code, language)
        : readFile(name, language);
    const program = ts.createProgram([FILE], options, host);
    return ts.getPreEmitDiagnostics(program).map((found) => found.code);
  };

  for (const [setting, error, code] of TYPES) {
    it(`${setting}: ${code}`, () => {
      // The Worker's settings, and the tests' and tools'.
      for (const name of ["tsconfig.json", "tsconfig.node.json"]) {
        assert.deepEqual(errorsIn(code, name), [error], name);
      }
    });
  }

  it("code with no mistake passes", () => {
    assert.deepEqual(errorsIn("export const a = 1;\n"), []);
  });
});
