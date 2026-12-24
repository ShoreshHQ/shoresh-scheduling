import { defineConfig } from "eslint/config";
import { configs } from "typescript-eslint";

export default defineConfig([
  { ignores: [".wrangler/", "node_modules/"] },
  {
    files: ["**/*.{ts,mts,cts}"],
    extends: [configs.strictTypeChecked, configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        project: [
          "./tsconfig.json",
          "./tsconfig.node.json",
          "./tsconfig.page.json"
        ],
        tsconfigRootDir: import.meta.dirname
      }
    },
    // No comment in a file can switch a rule off.
    linterOptions: { noInlineConfig: true },
    rules: {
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
  }
]);
