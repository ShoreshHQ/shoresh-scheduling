const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const yaml = require("js-yaml");
const split = require("../ci-split.js");

// CI-13 (docs/ci-setup.md): the online app's Worker and walk tests run only for a change their CI
// filter matches, so the filter names every repository path they read. Found here from their own
// sources: the tests, what those import, and every string that names a file or folder.

const ROOT = path.join(__dirname, "../..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const files = execFileSync("git", ["ls-files"], {
  cwd: ROOT,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024
})
  .split("\n")
  .filter(Boolean);
const tracked = new Set(files);
const folders = new Set(
  files.flatMap((f) =>
    f
      .split("/")
      .slice(0, -1)
      .map((_, i, parts) => parts.slice(0, i + 1).join("/"))
  )
);

const CODE = /\.(ts|js|mjs|cjs)$/;
/** A word that is also a folder's name, in a file that means the word or skips that folder. */
const WORDS = new Set([
  "cloudflare/test/not-online.test.ts connect",
  // Its own module, connect/skills.js; connect/ is on the list.
  "connect/mcp.js skills",
  // The connector's own name to an AI app, not the command at the top (docs/adr/0037).
  "connect/mcp.js shoresh",
  "scripts/build-connect.js scripts/apex",
  "scripts/style-drift.js scripts/__tests__",
  // Listed only for the modules that are all style; each one a test loads is followed by its name.
  "jest.config.js force-app/main/default/lwc"
]);

/**
 * Every repository path named by `entries` or by a file of the online app they import; `leaves` are
 * named and not read.
 */
function reads(entries, source = read, leaves = []) {
  const seen = new Set(leaves);
  const named = new Map();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    const text = source(file).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
    // One pass per kind of quote, so an apostrophe inside one can't swallow another.
    for (const quote of ['"', "'", "`"]) {
      const strings = new RegExp(`${quote}([^${quote}\\n]+)${quote}`, "g");
      for (const [, raw] of text.matchAll(strings)) {
        // A leading variable is taken for the repository; the path is what follows it.
        const literal = raw
          .replace(/^(\$\{[^}]*\}|<rootDir>)\//, "")
          // A screen's module and a shared test helper, as Jest finds them.
          .replace(/^c\/(\w+)$/, "force-app/main/default/lwc/$1/$1.js")
          .replace(/^test-support\/([\w-]+)$/, "jest/$1.js")
          .replace(/\$\{.*$/, "");
        // Only dots and slashes names the file's own folder or one above, as words do.
        if (/^[./]*$/.test(literal)) continue;
        for (const base of [path.posix.dirname(file), ".", "cloudflare"]) {
          const found = path.posix.join(base, literal).replace(/(?<=.)\/$/, "");
          if (!tracked.has(found) && !folders.has(found)) continue;
          if (found === ".") continue;
          named.set(found, file);
          if (tracked.has(found) && CODE.test(found)) queue.push(found);
          break;
        }
        // An import may leave the ending off.
        const module = `${path.posix.join(path.posix.dirname(file), literal)}.js`;
        if (literal.startsWith(".") && tracked.has(module)) {
          named.set(module, file);
          queue.push(module);
        }
      }
    }
  }
  return [...named].filter(([found, by]) => !WORDS.has(`${by} ${found}`));
}

const CI = yaml.load(read(".github/workflows/ci.yml"));
const filterOf = (job) =>
  new RegExp(
    /grep -qE '([^']+)'/.exec(
      CI.jobs[job].steps.map((s) => s.run || "").join("\n")
    )?.[1] ?? "(?!)"
  );
const core = filterOf("core-changes");

/** What the jobs gated by `job` run for: the core's list, and that job's own. */
const unmatched = (job, entries) => {
  const own = filterOf(job);
  return reads(entries)
    .map(([found, by]) => [folders.has(found) ? `${found}/` : found, by])
    .filter(([found]) => !core.test(found) && !own.test(found))
    .map(([found, by]) => `${found} (read by ${by})`)
    .sort();
};

describe("CI-13: the online app's tests run when anything they read changes", () => {
  it("the Worker's", () => {
    const tests = split.universe("cloudflare", ROOT);
    expect(tests.length).toBeGreaterThan(50);
    expect(unmatched("worker-changes", tests)).toEqual([]);
  });

  it("the real screens' walk, its own workflow among them", () => {
    const walks = files.filter((f) =>
      /^cloudflare\/app\/test\/[\w-]+\.test\.ts$/.test(f)
    );
    expect(walks.length).toBeGreaterThan(10);
    expect(unmatched("screens-changes", walks)).toEqual([]);
    expect(
      filterOf("screens-changes").test(".github/workflows/walk-screens.yml")
    ).toBe(true);
  });

  it("builds both cores before the walk: one walk starts the Worker, which needs the plain one", () => {
    const { steps } = yaml.load(read(".github/workflows/walk-screens.yml")).jobs
      .walk;
    const walk = steps.findIndex((s) => /node --test/.test(s.run || ""));
    expect(walk).toBeGreaterThan(0);
    const builds = steps
      .slice(0, walk)
      .flatMap((s) => (s.run || "").split("\n"))
      .map((line) => line.trim())
      .filter((line) => line.startsWith("core/build-wasm.sh"));
    expect(builds).toEqual([
      "core/build-wasm.sh",
      "core/build-wasm.sh --features live --target-dir target/live"
    ]);
  });

  it("a path that starts with a variable is still found", () => {
    const entry = "cloudflare/test/x.test.ts";
    const found = reads(
      [entry],
      () => "readFileSync(`${REPO}/docs/ci-setup.md`)"
    );
    expect(found).toEqual([["docs/ci-setup.md", entry]]);
  });

  it("the ones a plain list misses", () => {
    const worker = filterOf("worker-changes");
    for (const file of [
      "force-app/main/default/objects/Activity__c/fields/Area__c.field-meta.xml",
      "force-app/main/default/classes/A.cls",
      "force-app/main/default/staticresources/SheetJS.js",
      "NOTICE",
      "scripts/wording-rule.js",
      "skills/put-trial-online/SKILL.md"
    ]) {
      expect([file, worker.test(file)]).toEqual([file, true]);
    }
    expect(core.test("force-app/main/default/classes/A.cls")).toBe(false);
  });

  it("the long comparison's, in the core's own list", () => {
    const compared = files.filter((f) =>
      /^rulebook\/differential\/__tests__\/.*\.test\.js$/.test(f)
    );
    expect(compared.length).toBeGreaterThan(5);
    // jest/build-connector.js only makes the connector's copy, which the comparison never loads.
    const missed = reads([...compared, "jest.differential.config.js"], read, [
      "jest/build-connector.js"
    ])
      .map(([found, by]) => [folders.has(found) ? `${found}/` : found, by])
      .filter(([found]) => !core.test(found))
      .map(([found, by]) => `${found} (read by ${by})`)
      .sort();
    expect(missed).toEqual([]);
  });

  it("cargo's settings, which the Rust tests run under", () => {
    expect(core.test(".cargo/config.toml")).toBe(true);
    const mac = yaml.load(read(".github/workflows/ci-mac.yml"));
    const run = mac.jobs["core-changes"].steps.map((s) => s.run || "").join();
    expect(
      new RegExp(/grep -qE '([^']+)'/.exec(run)[1]).test(".cargo/config.toml")
    ).toBe(true);
  });

  it("and the check everything looks for waits for them", () => {
    for (const job of ["cloudflare-build", "cloudflare-checks", "cloudflare"]) {
      expect(CI.jobs[job].if).toContain("needs.worker-changes.outputs.run");
    }
    expect(CI.jobs.static.needs).toContain("worker-changes");
    const run = CI.jobs.static.steps[0].run;
    expect(run).toContain('"$WORKER_RESULT" "$WORKER_RUN" app');
  });
});
