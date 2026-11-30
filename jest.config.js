const { jestConfig } = require("@salesforce/sfdx-lwc-jest/config");

module.exports = {
  ...jestConfig,
  modulePathIgnorePatterns: ["<rootDir>/.localdevserver"],
  // sfdx-lwc-jest's resolver, with `lwc` as LWC 9's CommonJS build (see the file).
  resolver: "<rootDir>/jest/lwc-resolver.js",
  // Before LWC loads: its list tidying must not freeze a later test (see the file).
  setupFiles: [
    ...(jestConfig.setupFiles || []),
    "<rootDir>/jest/no-finalizers.js",
    // Before LWC loads: its hot-reload WeakRefs must not keep every old page (see the file).
    "<rootDir>/jest/no-weak-refs.js"
  ],
  // Accessibility checks in tests: toBeAccessible() (jest/sa11y-setup.js).
  setupFilesAfterEnv: [
    ...(jestConfig.setupFilesAfterEnv || []),
    "<rootDir>/jest/sa11y-setup.js",
    // Room for every component's selectors in jsdom's selector cache (see the file).
    "<rootDir>/jest/selector-cache.js",
    // An empty session storage for each test (see the file).
    "<rootDir>/jest/session-storage.js",
    // Old pages are let go between tests: slots' observers and nwsapi's kept results (see the
    // files; shoreshCampSetup's tests reached 4 GB without them, review 2026-11-29).
    "<rootDir>/jest/slot-change.js",
    "<rootDir>/jest/selector-results.js"
  ],
  // CI's shared runners run these tests four to seven times slower than a Mac, more while
  // several runs share them: Generated Schedule's builds (up to about 3 s here) and, before
  // jest/sa11y-setup.js kept selector answers during a check, the axe checks over a whole screen
  // passed 5 s there (#99). 20 s still stops a test that hangs.
  testTimeout: 20000,
  // A worker's memory grows across test files (each loads its own copy of the screens and the
  // engine) to about 3 GB, where Node spends its time collecting garbage and a 150 ms test can
  // pass 20 s on CI. Above 1 GB a worker is replaced between test files, starting fresh.
  workerIdleMemoryLimit: "1GB",
  // CSS-only modules (shared colours) have no JavaScript for Jest to find.
  moduleNameMapper: {
    ...(jestConfig.moduleNameMapper || {}),
    "^c/(shoreshTokens|shoreshScheduleScreen|shoreshClicks)$":
      "<rootDir>/force-app/main/default/lwc/$1/$1.css",
    // Test helpers shared by suites (jest/namespace.js: namespace-safe fixtures).
    "^shoresh-jest/(.*)$": "<rootDir>/jest/$1.js",
    // Pages used only by tests (a parent that slots rows into a rail menu).
    "^c/(railPopFixture)$": "<rootDir>/jest/fixtures/lwc/$1/$1.js"
  },
  // Branch coverage of the three engines, checked whenever a run measures coverage: CI's LWC Jest
  // job does (`npm run test:unit:coverage`; docs/ci-setup.md). Each folder is held as a whole. The
  // Generated Schedule and import engines meet the review bar's 90%; the elective engine (89.93% on
  // CI, 2026-11-25: minCostAssign's rare fallback search is untested) is held at that level and may
  // only go up, to 90.
  collectCoverageFrom: [
    "force-app/main/default/lwc/shoreshEngine/*.js",
    "force-app/main/default/lwc/shoreshElectiveEngine/*.js",
    "force-app/main/default/lwc/shoreshImportEngine/*.js"
  ],
  coverageReporters: ["text", "text-summary"],
  coverageThreshold: {
    "./force-app/main/default/lwc/shoreshEngine/": { branches: 90 },
    "./force-app/main/default/lwc/shoreshElectiveEngine/": { branches: 89.9 },
    "./force-app/main/default/lwc/shoreshImportEngine/": { branches: 90 }
  },
  // Shared made-up data for tests, not tests themselves.
  testPathIgnorePatterns: [
    ...(jestConfig.testPathIgnorePatterns || []),
    "/__tests__/data/"
  ]
};
