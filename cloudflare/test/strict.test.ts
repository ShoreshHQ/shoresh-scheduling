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
  "test/ai-shared.ts",
  "local/camp.ts",
  "build/page.ts",
  "page/dom.ts"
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
    'import { Reply } from "./core/core.ts";\nexport type A = Reply;'
  ],
  [
    "a switch that misses a kind",
    2366,
    'export function a(b: "x" | "y"): number { switch (b) { case "x": return 1; } }'
  ]
];

/** What screens share, held to the same rules from here (package.json, "lint" and "types"). */
const SCREENS = path.resolve(FOLDER, "../screens");
const SCREENS_FILE = path.join(SCREENS, "records/records.ts");

/** Every file of code in a folder, but what is installed or built there. */
function codeIn(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.[mc]?ts$/.test(file))
    .filter((file) => !/^(node_modules|\.wrangler)[\\/]/.test(file))
    .map((file) => path.join(folder, file));
}

function settings(name: string): ts.ParsedCommandLine {
  const file = path.join(FOLDER, name);
  const { config } = ts.readConfigFile(file, (at) => ts.sys.readFile(at)) as {
    config: unknown;
  };
  return ts.parseJsonConfigFileContent(config, ts.sys, FOLDER);
}

describe("each lint rule catches its mistake", () => {
  // In CI the lint reads each file from disk once; here the text it is given changes each time.
  const overrideConfig = {
    languageOptions: {
      parserOptions: { disallowAutomaticSingleRunInference: true }
    }
  };
  const eslint = new ESLint({ cwd: FOLDER, overrideConfig });
  // As the lint script runs it: these settings, from the folder above.
  const screensEslint = new ESLint({
    cwd: path.dirname(FOLDER),
    overrideConfigFile: path.join(FOLDER, "eslint.config.mjs"),
    overrideConfig
  });
  const rulesFor = async (
    code: string,
    file = FILE,
    by = eslint
  ): Promise<(string | null)[]> => {
    const results = await by.lintText(code, { filePath: file });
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

  it("no other file starts a program", async () => {
    const starts = [
      'import { spawn } from "node:child_process";\nexport const a = spawn;',
      'import { fork } from "child_process";\nexport const a = fork;',
      'export * from "node:child_process";',
      'import { Miniflare } from "miniflare";\nexport const a = Miniflare;',
      'import { unstable_startWorker } from "wrangler";\nexport const a = unstable_startWorker;',
      'import { startProgram } from "../local/program.ts";\nexport const a = startProgram;',
      'export const a = await import("node:child_process");',
      'export const a = await import("../local/program.ts");'
    ];
    for (const file of [
      "test/app-front.test.ts",
      "test/place.ts",
      "local/made-up.ts"
    ]) {
      for (const code of starts) {
        const rules = await rulesFor(code, path.join(FOLDER, file));
        assert.ok(
          rules.some((rule) => rule?.startsWith("no-restricted-")),
          `${file}: ${code}`
        );
      }
    }
    // Those that may are only let do their own.
    const own = path.join(FOLDER, "local/server.ts");
    const [spawns = ""] = starts;
    assert.ok((await rulesFor(spawns, own)).includes("no-restricted-imports"));
  });

  it("the camp's storage is reached only through the way in that looks for a restore", async () => {
    const at = path.join(FOLDER, "src/storage/camp.ts");
    const inCamp = (code: string) =>
      rulesFor(
        `export class A { ctx = { storage: 1, blockConcurrencyWhile: 1 }; #b: unknown; a(): unknown { ${code} } }`,
        at
      );
    for (const code of [
      "return this.ctx.storage;",
      'return this.ctx["storage"];',
      "const { storage } = this.ctx; return storage;",
      "const { ctx } = this; return ctx.storage;",
      "const { ctx: { storage } } = this; return storage;",
      "return this.#b as DurableObjectStorage;"
    ]) {
      assert.ok((await inCamp(code)).includes("no-restricted-syntax"), code);
    }
    const allowed = await inCamp("return this.ctx.blockConcurrencyWhile;");
    assert.ok(!allowed.includes("no-restricted-syntax"));
  });

  it("a test is defined only in a test file, where it is counted", async () => {
    for (const names of [
      "import { it }",
      "import { describe as d }",
      "import { only }",
      "import test",
      "import * as t",
      "export { it }",
      "export *"
    ]) {
      const code = `${names} from "node:test";\nexport {};`;
      const rules = (file: string) => rulesFor(code, path.join(FOLDER, file));
      assert.ok(
        (await rules("test/place.ts")).includes("no-restricted-syntax"),
        names
      );
      assert.ok(
        !(await rules("test/strict.test.ts")).includes("no-restricted-syntax"),
        names
      );
    }
  });

  it("the same rules hold in ../screens/", async () => {
    for (const [rule, code] of LINT) {
      assert.ok(
        (await rulesFor(code, SCREENS_FILE, screensEslint)).includes(rule),
        `${rule}: ${code}`
      );
    }
    assert.deepEqual(
      await rulesFor("export const a = 1;\n", SCREENS_FILE, screensEslint),
      []
    );
  });

  // docs/adr/0035-the-shape-of-the-codebase.md: what each folder may use, refused and let through.
  it("each folder uses only what the map lets it", async () => {
    const REFUSED = "no-restricted-imports";
    const cases: [string, string, boolean, ESLint][] = [
      ["src/storage/camp.ts", "../requests/requests.ts", false, eslint],
      ["src/storage/camp.ts", "./../requests/requests.ts", false, eslint],
      ["src/storage/camp.ts", "../../src/requests/requests.ts", false, eslint],
      ["src/storage/camp.ts", "../core/core.ts", false, eslint],
      ["src/access/keys.ts", "../storage/camp.ts", false, eslint],
      ["src/page/page.ts", "../../local/server.ts", false, eslint],
      ["src/page/page.ts", "../../../screens/week/grid.ts", false, eslint],
      ["src/page/page.ts", "../../page/built/page.bin", true, eslint],
      ["src/core/core.ts", "../../../screens/week/grid.ts", false, eslint],
      ["src/core/core.ts", "../../../core/target/engine.wasm", false, eslint],
      ["app/ai/week.ts", "../door/door.ts", true, eslint],
      ["app/ai/week.ts", "../door/shared/here.ts", true, eslint],
      ["app/ai/week.ts", "../door/../core/core.ts", false, eslint],
      ["app/ai/week.ts", "../../../screens/week/names.ts", true, eslint],
      ["app/ai/week.ts", "./answer.ts", true, eslint],
      ["app/ai/week.ts", "../core/core.ts", false, eslint],
      ["app/ai/week.ts", "../../src/core/core.ts", false, eslint],
      ["app/ai/week.ts", "../../../core/target/engine.wasm", false, eslint],
      ["app/ai/week.ts", "../../../connect/common.js", false, eslint],
      ["app/ai/week.ts", "c/schema", false, eslint],
      ["../screens/setup/setup.ts", "../week/grid.ts", false, screensEslint],
      ["../screens/setup/setup.ts", "../records/web.ts", false, screensEslint],
      [
        "../screens/setup/setup.ts",
        "../records/records.ts",
        true,
        screensEslint
      ],
      [
        "../screens/records/records.ts",
        "../week/grid.ts",
        false,
        screensEslint
      ],
      [
        "../screens/records/records.ts",
        "../setup/setup.ts",
        true,
        screensEslint
      ],
      ["../screens/week/grid.ts", "../seats/saves.ts", false, screensEslint],
      ["../screens/seats/saves.ts", "../week/grid.ts", true, screensEslint],
      ["src/storage/camp.ts", "./x/../../requests/requests.ts", false, eslint],
      ["src/storage/camp.ts", ".//../requests/requests.ts", false, eslint],
      [
        "src/page/page.ts",
        "../../page/built/../../local/server.ts",
        false,
        eslint
      ],
      [
        "src/requests/requests.ts",
        "../../../core/target/engine.wasm",
        false,
        eslint
      ],
      [
        "src/storage/camp.ts",
        "../../../core/target/engine.wasm",
        false,
        eslint
      ],
      ["src/worker.ts", "../../core/target/engine.wasm", false, eslint],
      ["src/log.ts", "./settings.ts", false, eslint],
      ["src/log.ts", "../../core/target/engine.wasm", false, eslint],
      ["src/settings.ts", "../../core/target/engine.wasm", false, eslint],
      ["src/access/keys.ts", "../../../core/target/engine.wasm", false, eslint],
      ["src/storage/camp.ts", "././../requests/requests.ts", false, eslint],
      [
        "../screens/week/grid.ts",
        "././../seats/saves.ts",
        false,
        screensEslint
      ],
      ["src/settings.ts", "./requests/requests.ts", false, eslint],
      ["src/settings.ts", "./storage/camp.ts", true, eslint],
      [
        "../screens/setup/season.ts",
        "../records/shape.ts",
        true,
        screensEslint
      ],
      ["../screens/setup/season.ts", "../records/web.ts", false, screensEslint],
      [
        "../screens/setup/groups.ts",
        "../records/shape.ts",
        false,
        screensEslint
      ],
      [
        "../screens/setup/groups.ts",
        "../setup/../week/grid.ts",
        false,
        screensEslint
      ],
      [
        "../screens/setup/groups.ts",
        "../../screens/week/grid.ts",
        false,
        screensEslint
      ],
      [
        "../screens/records/test/cases.ts",
        "../../week/grid.ts",
        false,
        screensEslint
      ],
      [
        "../screens/week/grid.ts",
        "../../screens/seats/saves.ts",
        false,
        screensEslint
      ],
      // app/door's folders.
      ["app/door/shared/camp.ts", "../weeks.ts", false, eslint],
      ["app/door/shared/camp.ts", "../week/since.ts", false, eslint],
      ["app/door/shared/camp.ts", "../import/import-log.ts", false, eslint],
      ["app/door/shared/camp.ts", "./kept.ts", true, eslint],
      [
        "app/door/shared/kept-kinds.ts",
        "../import/import-log.ts",
        true,
        eslint
      ],
      [
        "app/door/shared/kept-kinds.ts",
        "../import/import-undo.ts",
        false,
        eslint
      ],
      ["app/door/learned/learned-book.ts", "../shared/camp.ts", true, eslint],
      [
        "app/door/learned/learned-book.ts",
        "../import/import-log.ts",
        false,
        eslint
      ],
      [
        "app/door/published/publish.ts",
        "../week/manual-draft.ts",
        false,
        eslint
      ],
      ["app/door/published/publish.ts", "../shared/drafts.ts", true, eslint],
      [
        "app/door/week/manual-draft.ts",
        "../published/publish.ts",
        true,
        eslint
      ],
      [
        "app/door/week/manual-draft.ts",
        "../published/published-runs.ts",
        false,
        eslint
      ],
      [
        "app/door/week/manual-draft.ts",
        "../special/special-plan.ts",
        false,
        eslint
      ],
      ["app/door/week/manual-draft.ts", "../weeks.ts", false, eslint],
      ["app/door/week/manual-draft.ts", "../../door/weeks.ts", false, eslint],
      [
        "app/door/week/manual-draft.ts",
        "../../../app/door/weeks.ts",
        false,
        eslint
      ],
      ["app/door/week/manual-draft.ts", "../shared/../weeks.ts", false, eslint],
      [
        "app/door/special/special-plan.ts",
        "../week/manual-draft.ts",
        true,
        eslint
      ],
      ["app/door/special/special-plan.ts", "../week/since.ts", false, eslint],
      [
        "app/door/special/special-plan.ts",
        "../import/import-log.ts",
        false,
        eslint
      ],
      [
        "app/door/import/import-lists.ts",
        "../special/special-start.ts",
        true,
        eslint
      ],
      ["app/door/import/import-lists.ts", "../setup/seasons.ts", false, eslint],
      [
        "app/door/import/import-lists.ts",
        "../choices/choices-sheet.ts",
        false,
        eslint
      ],
      ["app/door/import/import-lists.ts", "../elective-run.ts", true, eslint],
      [
        "app/door/import/import-lists.ts",
        "../elective-finish.ts",
        false,
        eslint
      ],
      ["app/door/setup/seasons.ts", "../import/import-log.ts", true, eslint],
      ["app/door/setup/seasons.ts", "../import/import-lists.ts", false, eslint],
      [
        "app/door/choices/choices-sheet.ts",
        "../import/import-lists.ts",
        true,
        eslint
      ],
      [
        "app/door/choices/choices-sheet.ts",
        "../setup/seasons.ts",
        false,
        eslint
      ],
      [
        "app/door/week/manual-draft.ts",
        "../../../../screens/records/records.ts",
        true,
        eslint
      ]
    ];
    for (const [file, from, allowed, by] of cases) {
      const rules = await rulesFor(
        `import "${from}";\n`,
        path.join(FOLDER, file),
        by
      );
      // A file the lint can't read reports no rule at all, which would pass as allowed.
      assert.ok(!rules.includes(null), `${file} was read`);
      assert.equal(!rules.includes(REFUSED), allowed, `${file} uses ${from}`);
    }
  });

  it("app/ai asks for nothing while running, nor for a type round the rule on imports", async () => {
    for (const code of [
      'export const a = await import("../core/core.ts");',
      'export type A = typeof import("../core/core.ts");'
    ]) {
      const rules = await rulesFor(code, path.join(FOLDER, "app/ai/week.ts"));
      assert.ok(rules.includes("no-restricted-syntax"), code);
    }
  });

  it("every file of code is linted, and checked by the compiler", async () => {
    const { scripts } = JSON.parse(
      readFileSync(path.join(FOLDER, "package.json"), "utf8")
    ) as { scripts: Record<string, string> };
    assert.equal(
      scripts["lint"],
      "eslint --max-warnings 0 . && cd .. && cloudflare/node_modules/.bin/eslint --max-warnings 0 -c cloudflare/eslint.config.mjs screens"
    );
    assert.equal(
      scripts["types"],
      "tsc -p tsconfig.json && tsc -p tsconfig.page.json && tsc -p tsconfig.app.json && tsc -p tsconfig.node.json && tsc -p tsconfig.screens.json"
    );
    const compiled = new Set(
      [
        "tsconfig.json",
        "tsconfig.node.json",
        "tsconfig.page.json",
        "tsconfig.app.json"
      ].flatMap((name) => settings(name).fileNames)
    );
    const files = codeIn(FOLDER);
    assert.ok(files.length > ONE_EACH.length);
    for (const file of files) {
      assert.equal(await eslint.isPathIgnored(file), false, file);
      assert.ok(compiled.has(file), file);
    }
    const shared = codeIn(SCREENS);
    assert.ok(shared.includes(SCREENS_FILE));
    const platformFree = new Set(settings("tsconfig.screens.json").fileNames);
    for (const file of shared) {
      assert.equal(await screensEslint.isPathIgnored(file), false, file);
      assert.ok(compiled.has(file), file);
      // Its tests run in Node; the rest may use nothing of Node's or Cloudflare's.
      const isTest = path.dirname(file).endsWith(`${path.sep}test`);
      assert.equal(platformFree.has(file), !isTest, file);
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
  const errorsIn = (
    code: string,
    name = "tsconfig.json",
    file = FILE
  ): number[] => {
    const { options } = settings(name);
    const host = ts.createCompilerHost(options);
    const readFile = host.getSourceFile.bind(host);
    host.getSourceFile = (name, language) =>
      path.resolve(name) === file
        ? ts.createSourceFile(name, code, language)
        : readFile(name, language);
    const program = ts.createProgram([file], options, host);
    return ts.getPreEmitDiagnostics(program).map((found) => found.code);
  };

  for (const [setting, error, code] of TYPES) {
    it(`${setting}: ${code}`, () => {
      // The Worker's settings, the tests' and tools', and the two pages'.
      for (const name of [
        "tsconfig.json",
        "tsconfig.node.json",
        "tsconfig.page.json",
        "tsconfig.app.json"
      ]) {
        assert.deepEqual(errorsIn(code, name), [error], name);
      }
    });
  }

  it("the same settings hold in ../screens/, with nothing of Node's or Cloudflare's", () => {
    // The import mistake needs a type that is there to import.
    const errors = (code: string): number[] =>
      errorsIn(
        code
          .replace(
            'Reply } from "./core/core.ts"',
            'Failure } from "./failure.ts"'
          )
          .replace("= Reply", "= Failure"),
        "tsconfig.screens.json",
        SCREENS_FILE
      );
    for (const [setting, error, code] of TYPES) {
      assert.deepEqual(errors(code), [error], setting);
    }
    assert.notDeepEqual(errors('export * from "node:fs";'), []);
    assert.notDeepEqual(errors('export * from "cloudflare:workers";'), []);
    assert.notDeepEqual(
      errors('export * from "../../cloudflare/src/who.ts";'),
      []
    );
  });

  it("code with no mistake passes", () => {
    assert.deepEqual(errorsIn("export const a = 1;\n"), []);
  });
});
