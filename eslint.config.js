const { defineConfig } = require("eslint/config");
const eslintJs = require("@eslint/js");
const jestPlugin = require("eslint-plugin-jest");
const auraConfig = require("@salesforce/eslint-plugin-aura");
const lwcConfig = require("@salesforce/eslint-config-lwc/recommended");
const globals = require("globals");

// The connector's own rules for running programs and code (the connect/*.js block below).
const CHILD_PROCESS = "/^(node:)?child_process$/";
const NO_SHELL = [
  {
    selector: `CallExpression[callee.name='require'][arguments.0.value=${CHILD_PROCESS}]:not(VariableDeclarator[id.type='ObjectPattern'] > CallExpression)`,
    message:
      'Take only execFile from child_process: const { execFile } = require("child_process").'
  },
  {
    selector: `VariableDeclarator[init.arguments.0.value=${CHILD_PROCESS}] > ObjectPattern > Property[key.name!='execFile']`,
    message:
      "Run a program with execFile and its arguments as a list, so no shell reads them."
  },
  {
    selector: "Property[key.name='shell'], Property[key.value='shell']",
    message:
      "No shell: run the program with execFile and its arguments as a list."
  }
];
const NO_VM = {
  selector:
    "CallExpression[callee.name='require'][arguments.0.value=/^(node:)?vm$/]",
  message:
    "Only script.js runs text as code, in its walled-off worker (API-1.119)."
};

module.exports = defineConfig([
  // `npm run lint` reads every script there is, so a new folder needs no entry. Left out: the online
  // app, which has its own (cloudflare/eslint.config.mjs), and others' code kept as it came.
  {
    ignores: [
      "cloudflare/**",
      "screens/**",
      ".claude/**",
      "core/target/**",
      "force-app/main/default/staticresources/**"
    ]
  },
  // Aura configuration
  {
    files: ["**/aura/**/*.js"],
    extends: [...auraConfig.configs.recommended, ...auraConfig.configs.locker]
  },

  // LWC configuration
  {
    files: ["**/lwc/**/*.js"],
    extends: [lwcConfig]
  },

  // No rule is turned off inside a component's file: Code Analyzer refuses it in CI
  // (no-inline-disable), so lint does here. One older test does, and it lets that one pass.
  {
    files: ["**/lwc/**/*.js"],
    ignores: ["**/editableTable/__tests__/editableTable.test.js"],
    linterOptions: { noInlineConfig: true }
  },

  // The living dot field draws its frames with requestAnimationFrame, the browser's own clock
  // for animation (ADR 0015 choice 13). One file, one rule; the same in code-analyzer.yml.
  {
    files: ["**/lwc/dotField/dotField.js"],
    rules: {
      "@lwc/lwc/no-async-operation": "off"
    }
  },

  // Elective seats follows a large camp's save in the background (repo ADR 0018 choice 59): one
  // pause between reads. One file, one rule; the same in code-analyzer.yml.
  {
    files: ["**/lwc/electiveSeats/saves.js"],
    rules: {
      "@lwc/lwc/no-async-operation": "off"
    }
  },

  // Shoresh's one model of motion (Roots' table, ADR 0020) draws its frames, and counts its short
  // waits, with requestAnimationFrame. One file, one rule; the same in code-analyzer.yml.
  {
    files: ["**/lwc/motion/motion.js"],
    rules: {
      "@lwc/lwc/no-async-operation": "off"
    }
  },

  // Salesforce's Code Analyzer refuses an event that is both bubbles and composed, and it runs only
  // in CI: caught here before a push instead (PR 920 lost a round to it, 2026-12-27).
  {
    files: ["**/lwc/**/*.js"],
    ignores: ["**/__tests__/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "ObjectExpression:has(> Property[key.name='bubbles'][value.value=true]) > Property[key.name='composed'][value.value=true]",
          message:
            "Not both bubbles and composed: the component around it passes the event on (as c/savingNow's passOnSaving)."
        }
      ]
    }
  },

  // LWC configuration with override for LWC test files
  {
    files: ["**/lwc/**/*.test.js"],
    extends: [lwcConfig],
    rules: {
      "@lwc/lwc/no-unexpected-wire-adapter-usages": "off"
    },
    languageOptions: {
      globals: {
        ...globals.node
      }
    }
  },

  // The import engine's tests write the season with bare names, and ./data/engine hands it over
  // as the package would: straight from c/importEngine they pass here and fail in CI's namespaced
  // run (2026-12-25; ADR 0009).
  {
    files: ["**/importEngine/__tests__/*.test.js"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "ImportDeclaration[source.value=/importEngine$/] > ImportSpecifier[imported.name=/^(buildProposal|planFor)$/]",
          message:
            'Import buildProposal and planFor from "./data/engine", so the test also passes in the namespaced run.'
        }
      ]
    }
  },

  // The AI connector (connect/, shipped as the Connector static resource and run on the
  // director's own computer) and the repository's scripts: Node code, so Node's rules.
  {
    files: ["connect/**/*.js", "scripts/**/*.js", "skills/**/*.js"],
    ignores: ["connect/view/**"],
    languageOptions: {
      sourceType: "commonjs",
      ecmaVersion: "latest",
      globals: { ...globals.node }
    },
    plugins: { eslintJs },
    extends: ["eslintJs/recommended"],
    rules: {
      // `const { confirm, ...rest } = x` is how the connector leaves a field out of a copy.
      "no-unused-vars": ["error", { ignoreRestSiblings: true }]
    }
  },
  {
    files: ["scripts/**/*.mjs", "scripts/import-corpus/**/*.js"],
    languageOptions: {
      sourceType: "module",
      ecmaVersion: "latest",
      globals: { ...globals.node }
    },
    plugins: { eslintJs },
    extends: ["eslintJs/recommended"]
  },
  // `npm run ready` (CI-13): a command's answer is a promise, which is true in a condition, so a
  // failed one would count as passed. It is awaited before anything asks about it.
  {
    files: ["scripts/ready*.js"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            ":matches(LogicalExpression, IfStatement, ConditionalExpression, UnaryExpression[operator='!'], ReturnStatement) > CallExpression:matches([callee.name=/^(sh|runPiece)$/], [callee.property.name=/^(sh|stop)$/])",
          message: "await this first: its promise is always true."
        },
        {
          selector:
            "CallExpression[callee.property.name=/^(every|some|filter|find|findIndex)$/] > :function[async=true]",
          message: "An async test is always true: use a for loop with await."
        }
      ]
    }
  },
  // A script's files go in a folder of its own: one by-hand check emptied the person's Downloads.
  {
    files: ["scripts/**/*.js", "scripts/**/*.mjs"],
    rules: {
      "no-restricted-properties": [
        "error",
        {
          object: "os",
          property: "homedir",
          message:
            "Never the person's own folders: make one with fs.mkdtempSync(path.join(os.tmpdir(), ...)); a connector download takes it as `folder` (scripts/e2e-connect-cli.js)."
        }
      ]
    }
  },
  // The connector's two browser pages' entries (built into its .html files by build-connect.js).
  {
    files: ["connect/view/*.js"],
    languageOptions: {
      sourceType: "module",
      ecmaVersion: "latest",
      globals: { ...globals.browser }
    },
    plugins: { eslintJs },
    extends: ["eslintJs/recommended"]
  },
  // The shipped connector runs programs on the director's computer: always a program and its
  // arguments as a list (execFile), never a command line a shell reads; and it runs text as code
  // only in script.js's walled-off worker (API-1.119), so `vm` is refused everywhere else.
  {
    files: ["connect/*.js", "connect/places/**/*.js"],
    rules: {
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-restricted-syntax": ["error", ...NO_SHELL, NO_VM]
    }
  },
  {
    files: ["connect/script.js"],
    rules: { "no-restricted-syntax": ["error", ...NO_SHELL] }
  },
  // Browser checks hand functions to Playwright, which runs them inside the page; and the focus
  // check's own test runs that function in Jest's browser stand-in (jsdom).
  {
    files: [
      "scripts/a11y-browser-check.mjs",
      "scripts/engine-browser-timing.mjs",
      "scripts/break-rebuild/screens.mjs",
      "scripts/__tests__/a11y-browser-check-lib.test.js"
    ],
    languageOptions: { globals: { ...globals.browser } }
  },
  // The connector's tests and the scripts' tests run in Jest.
  {
    files: ["connect/__tests__/**/*.js", "scripts/__tests__/**/*.js"],
    languageOptions: {
      globals: { ...globals.node, ...jestPlugin.environments.globals.globals }
    }
  },

  // The shared rulebook's runner, adapter and harvest (rulebook/README.md): run only by Jest.
  {
    files: ["rulebook/**/*.js"],
    languageOptions: {
      sourceType: "module",
      ecmaVersion: "latest",
      globals: { ...globals.node, ...jestPlugin.environments.globals.globals }
    },
    plugins: {
      eslintJs
    },
    extends: ["eslintJs/recommended"]
  },

  // Jest mocks configuration
  {
    files: ["**/jest-mocks/**/*.js"],
    languageOptions: {
      sourceType: "module",
      ecmaVersion: "latest",
      globals: {
        ...globals.node,
        ...globals.es2021,
        ...jestPlugin.environments.globals.globals
      }
    },
    plugins: {
      eslintJs
    },
    extends: ["eslintJs/recommended"]
  },

  // Every test file: no test left focused (`it.only` would run alone, and CI would stay green) or
  // switched off, and every test asserts something: a complete expect(...).toX(...), or one of the
  // repository's helpers that does (jest/week-editor.js's two, lists' roundtrip and
  // noDivision suites', version.test.js's checkGrid, Camp Setup's three on its held
  // pickers). A new helper that asserts goes in this list.
  {
    files: ["**/__tests__/**/*.js"],
    plugins: { jest: jestPlugin },
    rules: {
      "jest/no-focused-tests": "error",
      "jest/no-disabled-tests": "error",
      "jest/expect-expect": [
        "error",
        {
          assertFunctionNames: [
            "expect",
            "expectCleanGrid",
            "expectFocusInGrid",
            "expectNoChanges",
            "expectInNone",
            "expectLinkStays",
            "expectHeld",
            "expectLetGo",
            "checkGrid",
            "expectPushed",
            "expectRefused"
          ]
        }
      ],
      "jest/valid-expect": "error"
    }
  }
]);
