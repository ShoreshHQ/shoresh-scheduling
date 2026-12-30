import { defineConfig } from "eslint/config";
import { configs } from "typescript-eslint";

/**
 * The only files that may start a program, and with what, so that none is left running or has its
 * files deleted while it still writes them (local/program.ts).
 */
const STARTERS = {
  "local/program.ts": ["node:child_process"],
  // Chrome and the Worker.
  "local/browser.ts": ["startProgram"],
  "local/server.ts": ["startProgram"],
  // A Chrome whose tabs are in front or behind as a person's are, closed and started again with all it had.
  "app/test/real-tabs.ts": ["startProgram"],
  // Asks the system which programs run.
  "local/processes.ts": ["node:child_process"],
  // Runs wrangler's own commands, to see them stopped.
  "test/not-online.test.ts": ["node:child_process"],
  // Runs the deploy script of the preview, with stand-ins for Wrangler and the network.
  "test/app-deploy-preview.test.ts": ["node:child_process"],
  // Runs the preview's live check against this computer's own server only (localhost), to see it wait and give up.
  "test/app-check-live.test.ts": ["node:child_process"],
  // Runs test files that never end, and a program that ends slowly.
  "test/time-limit.test.ts": ["node:child_process", "startProgram"],
  // The Worker as uploaded, which wrangler is stopped from building.
  "test/uploaded.test.ts": ["miniflare"]
};

/**
 * What each folder of src may use (docs/adr/0035-the-shape-of-the-codebase.md). requests answers
 * the Worker's requests and may use every folder; storage keeps a camp's data; access says who
 * someone is and what they may do; page and core stand alone. Paths are matched as written in
 * the file, relative to it. A path written the long way round (./../x, ../../src/x, x/../y, //) is
 * refused, so every path can be read by these rules. Not checked: a dynamic import() and a type
 * written as import("x"); src has neither.
 */
const SHORT_PATH = {
  regex: "//|[^./][^/]*/\\.\\.?(/|$)|\\.\\./\\./|^\\./\\.\\./|^(\\.\\./)+src/",
  message: "Write the path the short way, so the folder rules can read it."
};
const outsideOwnFolder = (allowed) => ({
  regex: `^\\.\\./(?!\\.\\./)(?!(${allowed.join("|")})$)`,
  message:
    "This folder may not use that part of src: see docs/adr/0035-the-shape-of-the-codebase.md."
});
const FOLDERS = {
  "src/access/**": outsideOwnFolder(["settings\\.ts"]),
  "src/storage/**": outsideOwnFolder([
    "core/core\\.ts",
    "core/engine\\.ts",
    "log\\.ts",
    "access/people\\.ts"
  ]),
  // page and core stand alone: outside src, page uses only its built page, core only the engine.
  "src/page/**": [
    outsideOwnFolder([]),
    {
      regex: "^(\\.\\./){2}(?!page/built/)",
      message: "src/page uses only page/built from outside src."
    }
  ],
  "src/core/**": [
    outsideOwnFolder([]),
    {
      regex: "^(\\.\\./){2}(?!\\.\\./core/target/)",
      message: "src/core uses only the built engine from outside src."
    }
  ],
  // The screens stack up: setup's rules, then records (the one doorway), then week, then seats. A
  // folder uses only those below it. setup's two reads of records/ are today's exceptions, listed.
  "screens/setup/**": {
    regex: "^\\.\\./(?!records/(shape|records)\\.ts$)(records|week|seats)/",
    message:
      "screens/setup is the bottom of screens: it uses no other screens folder."
  },
  "screens/records/**": {
    regex: "^\\.\\./(week|seats)/",
    message: "screens/records uses only setup below it."
  },
  "screens/week/**": {
    regex: "^\\.\\./seats/",
    message: "screens/week does not use seats."
  },
  "src/log.ts": { regex: "^\\./", message: "log.ts uses nothing else in src." },
  "src/settings.ts": {
    regex: "^\\./(?!(storage/camp\\.ts|access/people\\.ts)$)",
    message: "settings.ts uses only storage/camp.ts and access/people.ts."
  }
};

const startsNothing = (but = [], folderRules = []) => ({
  "no-restricted-imports": [
    "error",
    {
      paths: [
        "child_process",
        "node:child_process",
        "cluster",
        "node:cluster",
        "miniflare",
        "wrangler"
      ]
        .filter((name) => !but.includes(name))
        .map((name) => ({
          name,
          message:
            "Chrome and the Worker are started by local/browser.ts and local/server.ts."
        })),
      patterns: [
        ...folderRules,
        ...(but.includes("startProgram")
          ? []
          : [
              {
                group: ["**/program.ts"],
                importNames: ["startProgram"],
                message:
                  "Chrome and the Worker are started by local/browser.ts and local/server.ts."
              }
            ])
      ]
    }
  ]
});

export default defineConfig([
  {
    ignores: [
      ".wrangler/",
      "node_modules/",
      // Lightning components, compiled by Salesforce's compiler.
      "app/lwc/",
      "app/test/lwc/",
      "app/built/",
      "app/built-for-walks/"
    ]
  },
  {
    files: ["**/*.{ts,mts,cts}"],
    extends: [configs.strictTypeChecked, configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        project: [
          "./tsconfig.json",
          "./tsconfig.node.json",
          "./tsconfig.page.json",
          "./tsconfig.app.json"
        ],
        tsconfigRootDir: import.meta.dirname
      }
    },
    // No comment in a file can switch a rule off.
    linterOptions: { noInlineConfig: true },
    rules: {
      ...startsNothing(),
      // The same, asked for while running.
      "no-restricted-syntax": [
        "error",
        "ImportExpression[source.value=/^(node:)?(child_process|cluster)$|^(miniflare|wrangler)$|program\\.ts$/]"
      ],
      // Every kind handled by name; a `default` can't hide a kind added later.
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        {
          allowDefaultCaseForExhaustiveSwitch: false,
          considerDefaultExhaustiveForUnions: false,
          requireDefaultForNonUnion: true
        }
      ],
      // No expected-error comments either, with or without a reason.
      "@typescript-eslint/ban-ts-comment": [
        "error",
        {
          "ts-expect-error": true,
          "ts-ignore": true,
          "ts-nocheck": true,
          "ts-check": false
        }
      ],
      // node:test runs what describe and it return; they are not promises to wait for.
      "@typescript-eslint/no-floating-promises": [
        "error",
        {
          allowForKnownSafeCalls: [
            {
              from: "package",
              name: ["describe", "it", "before", "after"],
              package: "node:test"
            }
          ]
        }
      ]
    }
  },
  {
    // The screens read a refusal in Salesforce's own shape, which is not an Error.
    files: ["app/door/**"],
    rules: { "@typescript-eslint/only-throw-error": "off" }
  },
  ...Object.entries(FOLDERS).map(([files, rule]) => ({
    files: [files],
    rules: startsNothing([], [...[rule].flat(), SHORT_PATH])
  })),
  ...Object.entries(STARTERS).map(([file, what]) => ({
    files: [file],
    rules: startsNothing(what)
  }))
]);
