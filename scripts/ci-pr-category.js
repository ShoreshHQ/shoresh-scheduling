#!/usr/bin/env node
/**
 * Decides how much of the shared test org a pull request needs (docs/ci-setup.md):
 * - `docs`:   nothing CI deploys or runs against the org changed. The org check passes at once
 *             and never waits in line for the test org.
 * - `screen`: only screens (LWC bundles) or static resources changed. No Apex test can see
 *             those, so the check deploys to prove the source deploys, and runs no Apex tests.
 *             Except the screens in MIRRORED_SCREENS, whose rules Apex repeats, and the shared
 *             examples in APEX_READ_RESOURCES, which Apex tests read: those are `full`.
 * - `full`:   anything else (Apex, objects, fields, permission sets, the org job's own files,
 *             project config, or any path not listed below): deploy, and the Apex tests
 *             ci-apex-tests.js picks, every one when in doubt.
 * When in doubt it says `full`: an unknown path, an empty file list, or a failed `git diff`.
 *
 * Usage: node scripts/ci-pr-category.js <base-ref>
 * Prints `category=<docs|screen|full>` and `reason=<...>` lines (for $GITHUB_OUTPUT).
 */
const { execFileSync } = require("child_process");

// The scripts the org job runs or is judged by, said once for both lists below (a test follows what
// the job loads).
const ORG_SCRIPTS =
  "(build-connect|run-apex-tests|ci-busy|ci-apex-tests|ci-pr-category|ci-once|apex-coverage-floors(-guard)?)\\.";

// Paths CI never deploys and the org check never runs. They only affect the
// "LWC Jest and Code Analyzer" and Mac checks, which always run.
const NO_ORG_EFFECT = [
  /^docs\//,
  /^\.claude\//,
  /^prototypes\//,
  /^jest\//,
  // The Rust core (core/README.md) and the shared rulebook (rulebook/README.md): only force-app
  // deploys (sfdx-project.json), so neither can affect an Apex test. CI's core and Jest jobs
  // check them.
  /^core\//,
  // How cargo runs on this Mac (the turn its tests take).
  /^\.cargo\//,
  /^rulebook\//,
  // The Cloudflare part (cloudflare/README.md): its own program, never deployed to Salesforce.
  /^cloudflare\//,
  // What screens know and do, in plain TypeScript (screens/README.md): nothing in the org reads it.
  /^screens\//,
  // How we work, written down (skills/<name>/): steps and the scripts they run by hand. The org
  // check runs none of them.
  /^skills\//,
  // The front door to those scripts: a link to skills/shoresh/cli.js.
  /^shoresh$/,
  /^\.vscode\//,
  /^(?!force-app\/|\.github\/)[^/].*\.md$/,
  // The org job (ci-org.yml) installs the npm packages only to build the connector's copy
  // (scripts/build-connect.js), so a package change reaches the org only through what that ships,
  // and a change to that moves connect/extension/version.json (SCREEN_ONLY below). A workflow not
  // named here, ci-org.yml first of all, stays full.
  /^package(-lock)?\.json$/,
  /^\.github\/(dependabot|workflows\/(ci|ci-mac|ci-mac-retry|engine-proof|machine-mistakes|walk-screens))\.yml$/,
  new RegExp(`^scripts/(?!${ORG_SCRIPTS})`),
  // Tests of the screens and the connector: .forceignore and the connector's build leave them out.
  /^force-app\/main\/default\/lwc\/\w+\/__tests__\//,
  /^connect\/__tests__\//,
  /^\.github\/pull_request_template\.md$/,
  /^(NOTICE|LICENSE|\.gitignore|\.gitleaksignore|\.gitleaks\.toml|\.prettierrc|\.prettierignore|eslint\.config\.js|code-analyzer\.yml|jest\.(config|full\.config|namespaced\.config|harvest\.config|differential\.config)\.js)$/
];

// Metadata no Apex test can read: LWC bundles (their Jest tests live in __tests__, which
// .forceignore keeps out of the deploy) and static resources (but APEX_READ_RESOURCES).
const SCREEN_ONLY = [
  /^force-app\/main\/default\/lwc\//,
  /^force-app\/main\/default\/staticresources\//,
  // The connector and its version: only the Connector static resource, built at deploy time.
  /^connect\//
];

// Screens whose rules the Agent* Apex classes repeat word for word, promising to act as the screen
// does: a change to one may need the Apex (and its tests) to change too, so it runs everything.
//   weekEditor   AgentCell's locked-cell refusal (refuseLocked)
//   campSetup,   AgentSetupNewRow's new row (the tables' defaults)
//   program,
//   newRows
//   errors       AgentVersions.failed (failed())
//   sameLocation AgentSameLocations.keptByDefault (the place the question starts on)
//   setupKinds   SetupKinds (each setup kind's fields, parent and order)
const MIRRORED_SCREENS = [
  "weekEditor",
  "campSetup",
  "program",
  "newRows",
  "errors",
  "sameLocation",
  "setupKinds"
];
const MIRRORED_PATHS = MIRRORED_SCREENS.map(
  (name) => new RegExp(`^force-app/main/default/lwc/${name}/`)
);

// Shared examples both the screens and an Apex test pass (the same list as ci-apex-tests.js's
// EXAMPLES_READ_BY; a test keeps them so): a change to one runs that Apex test.
const APEX_READ_RESOURCES = [
  "CellExamples",
  "FixedOverExamples",
  "JoinExamples",
  "NewRowExamples",
  "RuleExamples",
  "SameNameExamples",
  "SeatExamples",
  "UndoRecordExamples",
  "SetupKinds"
];
const APEX_READ_PATHS = APEX_READ_RESOURCES.map(
  (name) => new RegExp(`^force-app/main/default/staticresources/${name}[./]`)
);

// What Salesforce does see, or the org job runs or is judged by. Anything in no list here is in doubt
// and runs everything; `--unplaced` (npm run lint) refuses such a file, so a new folder or script is
// placed when it is added (one left in doubt costs every batch it is in an hour: 2026-12-24 to 2027-01-01).
const SEEN = [
  /^force-app\//,
  /^config\//,
  /^(\.forceignore|sfdx-project\.json)$/,
  /^\.github\/workflows\/ci-org\.yml$/,
  new RegExp(`^scripts/${ORG_SCRIPTS}`)
];

const unplaced = (files) =>
  files.filter(
    (f) => ![...NO_ORG_EFFECT, ...SCREEN_ONLY, ...SEEN].some((r) => r.test(f))
  );

const unseen = (f) => NO_ORG_EFFECT.some((r) => r.test(f));

/** Whether an Apex test could tell that this file changed. */
const seenByApex = (f) =>
  !unseen(f) &&
  (MIRRORED_PATHS.some((r) => r.test(f)) ||
    APEX_READ_PATHS.some((r) => r.test(f)) ||
    !SCREEN_ONLY.some((r) => r.test(f)));

function categorize(files) {
  if (files.length === 0) {
    return {
      category: "full",
      reason: "no changed files found, so running everything"
    };
  }
  const other = files.filter(seenByApex);
  if (other.length > 0) {
    const shown =
      other.slice(0, 5).join(", ") +
      (other.length > 5 ? ` and ${other.length - 5} more` : "");
    return {
      category: "full",
      reason: `changes that can affect Apex tests: ${shown}`
    };
  }
  const screens = files.filter((f) => !unseen(f));
  if (screens.length > 0) {
    return {
      category: "screen",
      reason: `only screens or static resources changed under force-app (${screens.length} file${screens.length === 1 ? "" : "s"})`
    };
  }
  return {
    category: "docs",
    reason: `only files the test org never sees changed (${files.length} file${files.length === 1 ? "" : "s"})`
  };
}

function changedFiles(baseRef) {
  // --no-renames: a moved file shows as a deletion and an addition, so both paths count.
  const out = execFileSync(
    "git",
    ["diff", "--name-only", "--no-renames", `origin/${baseRef}...HEAD`],
    { encoding: "utf8" }
  );
  return out.split("\n").filter(Boolean);
}

if (require.main === module && process.argv[2] === "--unplaced") {
  const files = execFileSync("git", ["ls-files", "-z"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024
  });
  const found = unplaced(files.split("\0").filter(Boolean));
  for (const file of found)
    console.log(
      `${file}: does Salesforce see it? Add it to NO_ORG_EFFECT or SEEN in scripts/ci-pr-category.js.`
    );
  console.log(
    `Salesforce's view check ${found.length ? `failed: ${found.length} file(s) in doubt` : "passed: every file has its place"}.`
  );
  process.exitCode = found.length ? 1 : 0;
} else if (require.main === module) {
  let result;
  try {
    result = categorize(changedFiles(process.argv[2]));
  } catch (e) {
    result = {
      category: "full",
      reason: `could not list the changed files (${e.message.split("\n")[0]}), so running everything`
    };
  }
  console.log(`category=${result.category}`);
  console.log(`reason=${result.reason.replace(/[\r\n]/g, " ")}`);
}

module.exports = {
  categorize,
  seenByApex,
  unplaced,
  MIRRORED_SCREENS,
  APEX_READ_RESOURCES
};
