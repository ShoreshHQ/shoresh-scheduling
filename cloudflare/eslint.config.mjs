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
  "test/deploy-camp.test.ts": ["node:child_process"],
  // What that file and camp-care.test.ts share: the install skill's scripts, run with stand-ins.
  "test/install-camp.ts": ["node:child_process"],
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
  regex:
    "^\\./\\./|/\\./|//|[^./][^/]*/\\.\\.?(/|$)|\\.\\./\\./|^\\./\\.\\./|^(\\.\\./)+src/",
  message: "Write the path the short way, so the folder rules can read it."
};
const outsideOwnFolder = (allowed) => ({
  regex: `^\\.\\./(?!\\.\\./)(?!(${allowed.join("|")})$)`,
  message:
    "This folder may not use that file: see docs/adr/0035-the-shape-of-the-codebase.md."
});
// The Worker loads no engine: a week is worked out in the person's browser
// (docs/adr/0035-the-shape-of-the-codebase.md).
const NO_ENGINE = {
  regex: "core/target/",
  message: "The Worker doesn't load the engine."
};
// Within screens a path never climbs out and back in, so the stacking below can read it.
const SCREENS_SHORT = {
  regex: "^(\\.\\./)+screens/",
  message: "Write the path the short way, so the folder rules can read it."
};
// The folders of app/door, one per feature. Each uses its own files and app/door/shared, and of the
// others only the files named below, so they import one way with no circle. The files at the top of
// app/door wire them together and have no rule.
const DOOR_SHORT = {
  regex: "^(\\.\\./)+(cloudflare/)?(app/)?door/",
  message: "Write the path the short way, so the folder rules can read it."
};
const doorFolder = (...others) => [outsideOwnFolder(others), DOOR_SHORT];
const DOOR_SHARED = "shared/[a-z-]+\\.ts";
const DOOR = {
  "app/door/shared/**": doorFolder(),
  // The list of every kind of row a tab keeps names the shapes of the folders that keep them.
  "app/door/shared/kept-kinds.ts": doorFolder(
    "import/import-(files|log)\\.ts",
    "learned/learned-book\\.ts"
  ),
  "app/door/learned/**": doorFolder(DOOR_SHARED),
  "app/door/published/**": doorFolder(DOOR_SHARED),
  "app/door/week/**": doorFolder(
    DOOR_SHARED,
    "published/(open-schedule|publish|published-changes|published-names|restore)\\.ts"
  ),
  "app/door/special/**": doorFolder(
    DOOR_SHARED,
    "week/(added-activities|manual-draft)\\.ts"
  ),
  // elective-run.ts and elective-uses.ts are elective seats' files, still at the top of app/door.
  "app/door/import/**": doorFolder(
    DOOR_SHARED,
    "learned/learned-(book|changes|guesses)\\.ts",
    "special/special-(placing|start)\\.ts",
    "elective-run\\.ts"
  ),
  "app/door/setup/**": doorFolder(
    DOOR_SHARED,
    "import/(import-kinds|import-log|import-standing|season-contents)\\.ts",
    "special/special-start\\.ts",
    "elective-uses\\.ts"
  ),
  "app/door/choices/**": doorFolder(
    DOOR_SHARED,
    "import/import-(answers|lists)\\.ts",
    "elective-run\\.ts"
  )
};
const FOLDERS = {
  ...DOOR,
  "src/access/**": [outsideOwnFolder(["settings\\.ts"]), NO_ENGINE],
  "src/storage/**": [
    outsideOwnFolder(["log\\.ts", "access/people\\.ts"]),
    NO_ENGINE
  ],
  "src/requests/**": [NO_ENGINE],
  "src/*.{ts,mts,cts}": [NO_ENGINE],
  // page and core stand alone: outside src, page uses only its built page, core nothing.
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
      regex: "^(\\.\\./){2}",
      message: "src/core uses nothing from outside src."
    }
  ],
  // The screens stack up: setup's rules, then records (the one doorway), then week, then seats. A
  // folder uses only those below it.
  "screens/setup/**": [
    {
      regex: "^(\\.\\./)+(records|week|seats)/",
      message:
        "screens/setup is the bottom of screens: it uses no other screens folder."
    },
    SCREENS_SHORT
  ],
  // Today's exception, a circle to remove once screens/records is free to change: these two read
  // records/shape.ts and records/records.ts.
  "screens/setup/{season,setup}.ts": [
    {
      regex: "^\\.\\./(?!records/(shape|records)\\.ts$)(records|week|seats)/",
      message:
        "screens/setup is the bottom of screens: it uses no other screens folder."
    },
    SCREENS_SHORT
  ],
  "screens/records/**": [
    {
      regex: "^(\\.\\./)+(week|seats)/",
      message: "screens/records uses only setup below it."
    },
    SCREENS_SHORT
  ],
  "screens/week/**": [
    { regex: "^(\\.\\./)+seats/", message: "screens/week does not use seats." },
    SCREENS_SHORT
  ],
  "screens/seats/**": [SCREENS_SHORT],
  // An AI's way in finds, asks and answers; every rule of scheduling is behind the door it calls.
  "app/ai/**": [
    {
      regex:
        "^(?!\\./[^/]+$|\\.\\./door/([^/.]+/)?[^/]+$|(\\.\\./){3}screens/)",
      message:
        "app/ai uses only app/door and screens: it holds no rule of its own."
    }
  ],
  "src/log.ts": [
    { regex: "^\\./", message: "log.ts uses nothing else in src." },
    NO_ENGINE
  ],
  "src/settings.ts": [
    {
      regex: "^\\./(?!(storage/camp\\.ts|access/people\\.ts)$)",
      message: "settings.ts uses only storage/camp.ts and access/people.ts."
    },
    NO_ENGINE
  ]
};

// No program is started by one asked for while running.
const LATE_START =
  "ImportExpression[source.value=/^(node:)?(child_process|cluster)$|^(miniflare|wrangler)$|program\\.ts$/]";
// Desktop only, no phones (Greg, 2026-11-10, 2026-12-30): a walk's window is set only through
// app/test/chrome.ts, and a test page's only by its size() (local/browser.ts). Both types refuse under 768.
const PHONE_WAYS = [
  "MemberExpression[property.name='setViewportSize']",
  "MemberExpression[property.value='setViewportSize']",
  "Property[key.name=/^(hasTouch|isMobile|viewport)$/]",
  "Literal[value=/DeviceMetrics/]"
].map((selector) => ({
  selector,
  message:
    "Desktop only, no phones: set a walk's window with walked or resize (app/test/chrome.ts)."
}));

// The 400% zoom window (320 wide) is for the one proof that holds WCAG 1.4.10, in last-year.test.ts.
const ZOOM = {
  selector: "[source.value=/zoom-400/]",
  message: "Only last-year.test.ts holds the 400% zoom proof (WCAG 1.4.10)."
};

// A test belongs to the file that defines it, and only a *.test.ts file is counted as having run.
const TEST_ELSEWHERE = {
  selector:
    "ImportDeclaration[source.value='node:test'] > :matches(ImportDefaultSpecifier, ImportNamespaceSpecifier, ImportSpecifier[imported.name=/^(describe|it|test|suite|only|skip|todo)$/]), :matches(ExportNamedDeclaration, ExportAllDeclaration, ImportExpression)[source.value='node:test']",
  message:
    "Define tests in a *.test.ts file: give it a list of checks to define (test/ai-shared.ts)."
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
      "no-restricted-syntax": ["error", LATE_START],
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
  {
    files: ["test/**"],
    rules: {
      "no-restricted-syntax": ["error", LATE_START, ...PHONE_WAYS, ZOOM]
    }
  },
  {
    files: ["test/**"],
    ignores: ["test/**/*.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        LATE_START,
        ...PHONE_WAYS,
        ZOOM,
        TEST_ELSEWHERE
      ]
    }
  },
  {
    files: ["app/test/**"],
    ignores: ["app/test/chrome.ts"],
    rules: {
      "no-restricted-syntax": ["error", LATE_START, ...PHONE_WAYS, ZOOM]
    }
  },
  {
    files: ["app/test/last-year.test.ts"],
    rules: {
      "no-restricted-syntax": ["error", LATE_START, ...PHONE_WAYS]
    }
  },
  {
    // Seats and choices may not all be here (app/door/shared/kept.ts): they are read a run at a time.
    files: ["app/door/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        LATE_START,
        {
          selector:
            "CallExpression[callee.property.name='kept'][arguments.0.value=/^(seats|camperChoices)$/]",
          message: "Bring the runs, then read them with inRuns."
        }
      ]
    }
  },
  {
    // Nor by asking for it while running, or naming its types another way round the rule on imports.
    files: ["app/ai/**"],
    rules: {
      "no-restricted-syntax": ["error", "ImportExpression", "TSImportType"]
    }
  },
  {
    // The camp's storage is taken in its constructor alone, so every answer goes through its one way
    // to what it keeps, which looks for a restore first.
    files: ["src/storage/camp.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        LATE_START,
        ...[
          ":not(MemberExpression[property.name='blockConcurrencyWhile']) > MemberExpression[property.name='ctx']",
          "Property[key.name='ctx']",
          "TSTypeReference[typeName.name='DurableObjectStorage']"
        ].map((selector) => ({
          selector,
          message: "Reach what the camp keeps through #kept."
        }))
      ]
    }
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
