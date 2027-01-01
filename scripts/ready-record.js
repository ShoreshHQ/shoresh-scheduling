/**
 * The record of a full `npm run ready` on GitHub, and what it stands in for there
 * (docs/ci-setup.md, rule CI-15). A commit status on the exact commit says which files were
 * checked, on which main, and which parts passed whole. A part it doesn't name runs on GitHub.
 *
 * The one list tying each of GitHub's jobs to what covers it. Every job a pull request starts is
 * in PARTS (left out when the record names that part) or in STAYS (always runs), and every step of
 * a job in PARTS names the check of scripts/ready.js that does the same here, or null when it only
 * carries files or results. scripts/__tests__/ready-record.test.js fails when a workflow gains a
 * job or a step that isn't listed.
 *
 * Kept free of packages: GitHub runs main's copy of this file on its own (ci-once.js).
 */
const CONTEXT = "Checked before the push";
const FORMAT = "ready1";

const FOUND = "every test file is found";
const CONNECTOR_STEPS = {
  "Files as they are in the repository (no Windows line endings)": null,
  "Windows Defender skips the workspace, Node and temp folders": null,
  "Connector tests": "jest",
  "Install Salesforce CLI": null,
  "The connector finds and starts the Salesforce command line":
    "the connector starts sf"
};
const PINNED_RUST =
  "The Rust pinned in core/rust-toolchain.toml, whose library's licences the page gives";
const REPO_PACKAGES =
  "The repo's own packages, whose types the real screens' build is checked against";

/** What the record may stand in for. `name` is the job's as GitHub shows it when it is left out. */
const PARTS = {
  jest: {
    "ci.yml": {
      "jest-part": {
        name: "LWC Jest, part ${{ matrix.part }} of ${{ strategy.job-total }}",
        steps: {
          "This part's test files": null,
          "LWC Jest on this part's files, measuring coverage": "jest",
          "What this part ran": null
        }
      },
      jest: {
        name: "LWC Jest",
        steps: {
          "Every part passed": null,
          "Every test file ran in exactly one part": FOUND,
          "The engines' branch coverage, all parts together": [
            "coverage:engine",
            "coverage:electiveEngine",
            "coverage:importEngine"
          ]
        }
      }
    }
  },
  names: {
    "ci.yml": {
      "jest-namespaced": {
        name: "LWC Jest, as if the package had its namespace, part ${{ matrix.part }} of ${{ strategy.job-total }}",
        steps: {
          "LWC Jest, as if the package had its namespace":
            "jest as if namespaced",
          "No field or object names written as text": "check:namespace",
          "No component found or styled by its c- tag": "check:tag-lookups"
        }
      }
    }
  },
  files: {
    "ci.yml": {
      "code-analyzer": {
        name: "Code Analyzer and Apex file checks",
        steps: {
          "ESLint on the screens, the connector and the scripts": "lint",
          "Coverage floors only go up": "coverage floors only go up",
          "No old name in internal names": "check:old-name",
          "The old-name allowlist only shrinks":
            "old-name allowlist only shrinks",
          "No limit is loosened unsaid": "no limit loosened unsaid",
          "A fix says what stops it coming back": "stops recurrence said",
          "No Apex test expects words the rulebook has changed":
            "check:old-words",
          "The connector's version only goes up with what it ships":
            "connector version",
          "Every Apex class and trigger has its -meta.xml": "check:meta",
          "No Apex name that clashes with a class name": "check:name-clash",
          "Every refusal of a setup save is on the conversion list":
            "check:setup-refusals",
          "No Apex name that is a reserved word": "check:reserved-words",
          "Only the Table static resource styles inside Salesforce's fields":
            "check:salesforce-insides",
          "No component file near Salesforce's 128 KB limit": "check:lwc-size",
          "Every class that uses system mode is in the security-review register":
            "check:system-mode",
          "Every way into Shoresh's Apex asks whether its terms are accepted":
            "check:terms-gate",
          "Every heading, button, tab and menu item follows the wording rule":
            "check:wording",
          "Install Salesforce CLI and Code Analyzer": null,
          "Salesforce Code Analyzer": "Code Analyzer",
          "Code Analyzer on the connector's source":
            "Code Analyzer on the connector",
          // The first scan's rules hold these; it only makes the report (the nightly run's stays).
          "AppExchange security-review report": "Code Analyzer"
        }
      }
    }
  },
  app: {
    "ci.yml": {
      "cloudflare-build": {
        name: "Cloudflare, WebAssembly built once",
        // Each of the app's checks here builds both first.
        steps: {
          "The Rust pinned in core/rust-toolchain.toml": null,
          "Build the WebAssembly": "worker",
          "Build the browser's own copy, which says how a Generate is going as it goes":
            "worker"
        }
      },
      "cloudflare-checks": {
        name: "Cloudflare, types and lint",
        steps: {
          [REPO_PACKAGES]: null,
          "Strict TypeScript": "cloudflare types",
          "Strict lint, every warning an error": "cloudflare lint"
        }
      },
      "cloudflare-tests": {
        name: "Cloudflare Worker tests, part ${{ matrix.part }} of ${{ strategy.job-total }}",
        steps: {
          [PINNED_RUST]: null,
          [REPO_PACKAGES]: null,
          "This part's test files": null,
          "Every rulebook week built, the Worker's camp records, the preview's choice of camp in the runner's own Chrome, bad requests, and each strict rule's own proof":
            "worker",
          "What this part ran": null
        }
      },
      cloudflare: {
        name: "Cloudflare Worker, run locally",
        steps: {
          "Every job passed": null,
          "Every test file ran in exactly one part": FOUND
        }
      }
    }
  },
  walk: {
    "ci.yml": { "real-screens": { name: "Real screens", steps: {} } },
    "walk-screens.yml": {
      walk: {
        name: "The real screens, walked",
        steps: {
          "The Rust pinned in core/rust-toolchain.toml": null,
          "Build both cores, the Worker's and the browser's, with no folder of the builder's inside":
            "walk",
          "This part's test files": null,
          "Build the app, and walk it": "walk",
          "What this part ran": null
        }
      },
      walked: {
        name: "The real screens, every file walked",
        steps: { "Every test file ran in exactly one part": FOUND }
      }
    }
  },
  "connector-mac": {
    "ci-mac.yml": {
      connector: { name: "Connector on macos-15", steps: CONNECTOR_STEPS }
    }
  },
  "core-mac": {
    "ci-mac.yml": {
      "core-engine": {
        name: "Core engine on macos-15",
        steps: {
          "Files as they are in the repository (no Windows line endings)": null,
          "The Rust pinned in core/rust-toolchain.toml": null,
          Format: "cargo fmt",
          "Clippy, every warning an error": "cargo clippy",
          "Tests, the shared rulebook byte for byte among them": "cargo test"
        }
      }
    }
  }
};

/** What always runs on GitHub, and why. */
const STAYS = {
  "ci.yml": {
    once: "asks what already passed",
    "test-times": "last night's times, which the parts are shared out by",
    connector: "Windows and Linux, and other Node versions",
    "core-changes": "decides what a change needs",
    "worker-changes": "decides what a change needs",
    "screens-changes": "decides what a change needs",
    "core-engine": "Windows and Linux",
    "core-wasm": "the long random-camp comparison and the speed guard",
    static: "gathers the results"
  },
  "ci-mac.yml": {
    once: "asks what already passed",
    "core-changes": "decides what a change needs"
  },
  "ci-org.yml": {
    "pr-category": "decides what a change needs",
    "scratch-org": "Apex, in the test org"
  }
};

/**
 * What a record may vouch for: product code, its tests, and words. Any other file could change how
 * checks run, a file nobody has placed too, so a change to one runs everything on GitHub.
 */
const PRODUCT =
  /^((force-app|connect|screens|rulebook|docs)\/|core\/[^/]+\/(src|tests)\/|cloudflare\/(src|app|page|build|test)\/|(LICENSE|NOTICE|scripts\/ci-test-times\.json)$)|\.md$/;
/** In those folders all the same: settings, scripts, and the file loaded round every app test. */
const SETTINGS =
  /(^|\/)(\.[^/]+|package(-lock)?\.json|[jt]sconfig[^/]*|[^/]+\.config\.\w+|[^/]+\.(sh|toml))$|^docs\/.*\.[cm]?[jt]s$|^cloudflare\/test\/limit\.ts$/;
const trusted = (file) => PRODUCT.test(file) && !SETTINGS.test(file);

const jobsOf = (part) => Object.values(PARTS[part]).flatMap(Object.values);

/** The checks of ready.js that must all have passed whole for the record to name `part`. */
const checksFor = (part) => [
  ...new Set(
    jobsOf(part)
      .flatMap((job) => Object.values(job.steps).flat())
      .filter(Boolean)
  )
];

/** The names GitHub gives the jobs of `workflow` that `parts` leave out. */
const leftOut = (parts, workflow) =>
  parts.flatMap((part) =>
    Object.values(PARTS[part][workflow] || {}).map((job) => job.name)
  );

/** The status's words: GitHub allows 140 characters. */
const describe = ({ tree, main, parts }) =>
  `${FORMAT} ${tree} ${main}: ${parts.join(" ")}`;

/** What a status's words say, or null when they aren't exactly this format's. */
function parse(text) {
  const found = /^(\w+) ([0-9a-f]{40}) ([0-9a-f]{40}): ([a-z -]+)$/.exec(
    text || ""
  );
  if (!found || found[1] !== FORMAT) return null;
  const parts = found[4].split(" ");
  if (parts.some((part) => !Object.hasOwn(PARTS, part))) return null;
  return { tree: found[2], main: found[3], parts };
}

module.exports = {
  CONTEXT,
  FOUND,
  PARTS,
  STAYS,
  trusted,
  checksFor,
  leftOut,
  describe,
  parse
};
