/**
 * Each strict rule catches a deliberate mistake: a rule that is switched off, or lost in an
 * upgrade, fails here. The mistakes are checked in memory, as if each were src/worker.ts.
 */
import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { ESLint } from "eslint";
import ts from "typescript";

const FOLDER = path.resolve(import.meta.dirname, "..");
const FILE = path.join(FOLDER, "src/worker.ts");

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
    "a switch that misses a kind",
    2366,
    'export function a(b: "x" | "y"): number { switch (b) { case "x": return 1; } }'
  ]
];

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
  const rulesFor = async (code: string): Promise<(string | null)[]> => {
    const results = await eslint.lintText(code, { filePath: FILE });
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

  it("code with no mistake passes", async () => {
    assert.deepEqual(await rulesFor("export const a = 1;\n"), []);
  });
});

describe("each compiler setting catches its mistake", () => {
  const errorsIn = (code: string): number[] => {
    const file = path.join(FOLDER, "tsconfig.json");
    const { options } = ts.parseJsonConfigFileContent(
      ts.readConfigFile(file, (name) => ts.sys.readFile(name)).config,
      ts.sys,
      FOLDER
    );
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
      assert.deepEqual(errorsIn(code), [error]);
    });
  }

  it("code with no mistake passes", () => {
    assert.deepEqual(errorsIn("export const a = 1;\n"), []);
  });
});
