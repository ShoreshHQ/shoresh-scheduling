const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createSeal } = require("./data/sealed-run");

const SCRIPT = path.join(__dirname, "..", "try-in-test-org.sh");

// A stand-in sf: deploys and assigns nothing, says the org's namespace ($NAMESPACE, or a refusal
// when $NAMESPACE_FAILS is set), and records where `org open` was asked to go.
const FAKE_SF = `#!/usr/bin/env bash
case "$1 $2" in
  "org display")
    if [ -n "$ORG_MISSING" ]; then echo "No authorization found" >&2; exit 1; fi
    echo '{"status":0}' ;;
  "project deploy"|"org assign") echo '{"status":0}' ;;
  "data query")
    if [ -n "$NAMESPACE_FAILS" ]; then echo '{"status":1,"message":"expired"}'; exit 1; fi
    jq -cn --arg n "$NAMESPACE" '{status:0,result:{records:[{NamespacePrefix:(if $n == "" then null else $n end)}]}}' ;;
  "org open") echo "$*" > "$STATE/open" ;;
  *) echo "unexpected sf $*" >&2; exit 99 ;;
esac
`;

// A stand-in gh: one queued run using the org when $STATE/busy is there, else no runs.
const FAKE_GH = `#!/usr/bin/env bash
if [ ! -e "$STATE/busy" ]; then echo '[]'; exit 0; fi
case "$1 $2" in
  "run list") echo '[{"databaseId":1,"createdAt":"2026-01-01T00:00:00Z"}]' ;;
  "run view") echo '{"jobs":[{"name":"Scratch org deploy and Apex tests","status":"in_progress"}]}' ;;
  *) exit 99 ;;
esac
`;

function tryIt(env, { ciBusy = false } = {}) {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "try-"));
  // Only sf is expected; any other program the script starts fails the test.
  const seal = createSeal();
  seal.expect("sf", FAKE_SF);
  seal.expect("gh", FAKE_GH);
  if (ciBusy) fs.writeFileSync(path.join(state, "busy"), "");
  try {
    const run = spawnSync("bash", [SCRIPT], {
      encoding: "utf8",
      env: seal.env({ STATE: state, ...env })
    });
    const openFile = path.join(state, "open");
    const opened = fs.existsSync(openFile)
      ? fs.readFileSync(openFile, "utf8").trim()
      : null;
    return { status: run.status, out: run.stdout, opened, calls: seal.calls() };
  } finally {
    fs.rmSync(state, { recursive: true, force: true });
    seal.finish();
  }
}

describe("try-in-test-org.sh", () => {
  it("opens the Shoresh Scheduling tab by its plain name in an org without a namespace", () => {
    const r = tryIt({ NAMESPACE: "" });
    expect(r.status).toBe(0);
    expect(r.opened).toMatch(/--path \/lightning\/n\/Camp_Setup$/);
  });

  // Greg, 2026-12-06: the test org is made with the package's namespace.
  it("opens it by the namespaced name in an org made with the namespace", () => {
    const r = tryIt({ NAMESPACE: "HereComesThe" });
    expect(r.status).toBe(0);
    expect(r.opened).toMatch(
      /--path \/lightning\/n\/HereComesThe__Camp_Setup$/
    );
  });

  it("stops with the renew instructions, deploying and opening nothing, when the test org is missing", () => {
    const r = tryIt({ ORG_MISSING: "1" });
    expect(r.status).toBe(1);
    expect(r.out).toContain("scripts/renew-test-org.sh");
    expect(r.opened).toBeNull();
    expect(r.calls.filter((c) => !c.startsWith("sf org display"))).toEqual([]);
  });

  it("puts nothing in the org while a CI run is using it", () => {
    const r = tryIt({ NAMESPACE: "" }, { ciBusy: true });
    expect(r.status).toBe(1);
    expect(r.out).toContain("CI run is using the test org");
    expect(r.calls.filter((c) => c.startsWith("sf project"))).toEqual([]);
    expect(r.opened).toBeNull();
  });

  it("says so, opening nothing, when the namespace can't be read", () => {
    const r = tryIt({ NAMESPACE_FAILS: "1" });
    expect(r.status).toBe(1);
    expect(r.opened).toBeNull();
    expect(r.out).toContain("namespace couldn't be read");
  });
});
