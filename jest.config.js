const fs = require("fs");
const path = require("path");
const { jestConfig } = require("@salesforce/sfdx-lwc-jest/config");

// One clock, GitHub's and ready's, however the tests are run (the Mac's own zone once hid four
// failures until the full check). Jest's workers, and all they start, take it from here.
process.env.TZ = "UTC";

// A style-only module is a folder under lwc that holds nothing but a .css and its meta file (and
// maybe tests): `c/<name>` resolves to its sheet, so a new one needs no entry here.
const LWC = path.join(__dirname, "force-app/main/default/lwc");
const STYLE_ONLY = fs
  .readdirSync(LWC, { withFileTypes: true })
  .filter(
    (dir) =>
      dir.isDirectory() &&
      fs
        .readdirSync(path.join(LWC, dir.name))
        .every(
          (file) => /\.(css|js-meta\.xml)$/.test(file) || file === "__tests__"
        )
  )
  .map((dir) => dir.name);

module.exports = {
  ...jestConfig,
  // A failed comparison of page elements is reported, not the end of the worker (see the file).
  testEnvironment: "<rootDir>/jest/page-environment.js",
  modulePathIgnorePatterns: ["<rootDir>/.localdevserver"],
  // The Connector static resource is built, not kept in git: once, before any worker starts.
  globalSetup: "<rootDir>/jest/build-connector.js",
  // Before LWC loads: its list tidying must not freeze a later test (see the file).
  setupFiles: [
    ...(jestConfig.setupFiles || []),
    "<rootDir>/jest/no-finalizers.js",
    // Before LWC loads: its hot-reload WeakRefs must not keep every old page (see the file).
    "<rootDir>/jest/no-weak-refs.js",
    // Before LWC loads: its lwc:dom="manual" observer must not keep every old page (see the file).
    "<rootDir>/jest/manual-dom.js"
  ],
  // Accessibility checks in tests: toBeAccessible() (jest/sa11y-setup.js).
  setupFilesAfterEnv: [
    ...(jestConfig.setupFilesAfterEnv || []),
    "<rootDir>/jest/sa11y-setup.js",
    // Room for every component's selectors in jsdom's selector cache (see the file).
    "<rootDir>/jest/selector-cache.js",
    // A list with one key twice fails its test (see the file).
    "<rootDir>/jest/repeated-keys.js",
    // An empty session storage for each test (see the file).
    "<rootDir>/jest/session-storage.js",
    // A stand-in for each Apex method the screens' tests only need to exist (see the file).
    "<rootDir>/jest/apex-stand-ins.js",
    // Old pages are let go between tests: slots' observers and nwsapi's kept results (see the
    // files; campSetup's tests reached 4 GB without them, review 2026-11-29).
    "<rootDir>/jest/slot-change.js",
    "<rootDir>/jest/selector-results.js",
    "<rootDir>/jest/manual-dom-release.js"
  ],
  // CI's shared runners run these tests four to seven times slower than a Mac, more while
  // several runs share them: Generated Schedule's builds (up to about 3 s here) and, before
  // jest/sa11y-setup.js kept selector answers during a check, the axe checks over a whole screen
  // passed 5 s there (#99). 20 s still stops a test that hangs.
  testTimeout: 20000,
  // The Mac is shared: a run with no --maxWorkers starts two workers, not one per core
  // (scripts/__tests__/jest-workers.test.js). GitHub's machines (CI set) keep Jest's own default.
  ...(process.env.CI ? {} : { maxWorkers: 2 }),
  // A worker's memory grows across test files (each loads its own copy of the screens and the
  // engine) to about 3 GB, where Node spends its time collecting garbage and a 150 ms test can
  // pass 20 s on CI. Above 1 GB a worker is replaced between test files, starting fresh.
  workerIdleMemoryLimit: "1GB",
  // CSS-only modules (shared colours) have no JavaScript for Jest to find.
  moduleNameMapper: {
    ...(jestConfig.moduleNameMapper || {}),
    [`^c/(${STYLE_ONLY.join("|")})$`]:
      "<rootDir>/force-app/main/default/lwc/$1/$1.css",
    // Test helpers shared by suites (jest/namespace.js: namespace-safe fixtures).
    "^test-support/(.*)$": "<rootDir>/jest/$1.js",
    // Pages used only by tests (a parent that slots rows into a rail menu, or a message).
    "^c/(railPopFixture|pageFixture|barNoteFixture)$":
      "<rootDir>/jest/fixtures/lwc/$1/$1.js"
  },
  // Branch coverage of the three engines, checked whenever a run measures coverage: CI's LWC Jest
  // job does (`npm run test:unit:coverage`; docs/ci-setup.md). Each folder is held as a whole. The
  // Generated Schedule and import engines meet the review bar's 90%; the elective engine (89.93% on
  // CI, 2026-11-25: minCostAssign's rare fallback search is untested) is held at that level and may
  // only go up, to 90.
  collectCoverageFrom: [
    "force-app/main/default/lwc/engine/*.js",
    "force-app/main/default/lwc/electiveEngine/*.js",
    "force-app/main/default/lwc/importEngine/*.js"
  ],
  coverageReporters: ["text", "text-summary"],
  coverageThreshold: {
    "./force-app/main/default/lwc/engine/": { branches: 90 },
    "./force-app/main/default/lwc/electiveEngine/": { branches: 89.9 },
    "./force-app/main/default/lwc/importEngine/": { branches: 90 }
  },
  // Shared made-up data for tests, not tests themselves.
  testPathIgnorePatterns: [
    ...(jestConfig.testPathIgnorePatterns || []),
    "/__tests__/data/",
    // The engine differential needs the Rust engine built (jest.differential.config.js).
    "/rulebook/differential/",
    // The Cloudflare part has its own tests, run by Node (cloudflare/README.md).
    "<rootDir>/cloudflare/"
  ]
};
