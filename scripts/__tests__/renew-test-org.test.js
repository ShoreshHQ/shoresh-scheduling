const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createSeal } = require("./data/sealed-run");

const SCRIPT = path.join(__dirname, "..", "renew-test-org.sh");

// A stand-in sf whose Dev Hub lists the orgs in $STATE/active and the namespaces in $LINKED.
// Deleting removes the org from the Dev Hub and then fails, as sf did on 2026-11-18 over a stored
// sign-in it no longer had. The new org's namespace is $NEW_NAMESPACE.
const FAKE_SF = `#!/usr/bin/env bash
case "$1 $2" in
  "org display") echo '{"result":{"username":"old@example.com"}}' ;;
  "data query")
    case "$*" in
      *NamespaceRegistry*)
        if [ -n "$REGISTRY_FAILS" ]; then echo '{"status":1,"message":"no access"}'; exit 1; fi
        jq -cn --arg l "$LINKED" '{status:0,result:{records:($l|split(" ")|map(select(.!=""))|map({NamespacePrefix:.}))}}' ;;
      *Organization*)
        jq -cn --arg n "$NEW_NAMESPACE" '{status:0,result:{records:[{NamespacePrefix:(if $n == "" then null else $n end)}]}}' ;;
      *)
        jq -cn --rawfile a "$STATE/active" '{status:0,result:{records:($a|split("\\n")|map(select(.!=""))|map({SignupUsername:.}))}}' ;;
    esac ;;
  "limits api") echo '{"result":[{"name":"DailyScratchOrgs","remaining":5}]}' ;;
  "org delete")
    if [ "$DELETE_REMOVES" = 1 ]; then : > "$STATE/active"; fi
    echo "Error (NamedOrgNotFoundError): No authorization information found" >&2; exit 1 ;;
  "org create") echo new@example.com > "$STATE/active"; echo created >> "$STATE/log"; echo "$*" > "$STATE/create" ;;
  "org auth") echo '{"result":{"sfdxAuthUrl":"force://fake"}}' ;;
  "org list") echo '{"result":{"scratchOrgs":[{"alias":"shoresh-test","expirationDate":"2026-12-19"}]}}' ;;
  *) echo "unexpected sf $*" >&2; exit 99 ;;
esac
`;
const FAKE_GH = `#!/usr/bin/env bash
cat > /dev/null; echo secret >> "$STATE/log"
`;

function renew({
  deleteRemoves,
  linked = "OtherSpace HereComesThe",
  newNamespace = "HereComesThe",
  registryFails = false
}) {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), "renew-"));
  // Only these two stand-ins are expected; any other program the script starts fails the test.
  const seal = createSeal();
  seal.expect("sf", FAKE_SF);
  seal.expect("gh", FAKE_GH);
  fs.writeFileSync(path.join(state, "active"), "old@example.com\n");
  fs.writeFileSync(path.join(state, "log"), "");
  try {
    const run = spawnSync("bash", [SCRIPT], {
      encoding: "utf8",
      env: seal.env({
        STATE: state,
        DELETE_REMOVES: deleteRemoves ? "1" : "0",
        LINKED: linked,
        NEW_NAMESPACE: newNamespace,
        REGISTRY_FAILS: registryFails ? "1" : ""
      })
    });
    const log = fs.readFileSync(path.join(state, "log"), "utf8");
    const createFile = path.join(state, "create");
    const create = fs.existsSync(createFile)
      ? fs.readFileSync(createFile, "utf8")
      : null;
    const active = fs.readFileSync(path.join(state, "active"), "utf8");
    return { status: run.status, out: run.stdout, log, create, active };
  } finally {
    fs.rmSync(state, { recursive: true, force: true });
    seal.finish();
  }
}

describe("renew-test-org.sh", () => {
  it("goes on to make the new org when sf fails but the Dev Hub shows the old one gone", () => {
    const r = renew({ deleteRemoves: true });
    expect(r.status).toBe(0);
    expect(r.log).toBe("created\nsecret\n");
    expect(r.out).toContain("expires on 2026-12-19");
  });

  it("stops without making a second org when the old one is still there", () => {
    const r = renew({ deleteRemoves: false });
    expect(r.status).toBe(1);
    expect(r.log).toBe("");
    expect(r.out).toContain("still there after deleting it");
  });

  // Greg, 2026-12-06: the test org runs Shoresh with its namespace, as it is named once installed.
  it("makes the new org with the project's namespace, and says so", () => {
    const r = renew({ deleteRemoves: true });
    expect(r.status).toBe(0);
    expect(r.create).toContain(
      "--definition-file config/project-scratch-def.json"
    );
    expect(r.create).not.toContain("--no-namespace");
    expect(r.out).toContain("with the namespace HereComesThe");
    expect(r.out).toContain("(namespace HereComesThe) expires on 2026-12-19");
    expect(r.out).not.toContain("Note:");
  });

  it("stops before deleting anything when the Dev Hub hasn't the namespace linked", () => {
    const r = renew({ deleteRemoves: true, linked: "OtherSpace" });
    expect(r.status).toBe(1);
    expect(r.log).toBe("");
    expect(r.active).toBe("old@example.com\n");
    expect(r.out).toContain("Stopping before anything is deleted");
    expect(r.out).toContain("HereComesThe");
  });

  it("stops before deleting anything, saying so, when the Dev Hub can't be asked about the namespace", () => {
    const r = renew({ deleteRemoves: true, registryFails: true });
    expect(r.status).toBe(1);
    expect(r.log).toBe("");
    expect(r.active).toBe("old@example.com\n");
    expect(r.out).toContain(
      "could not ask the Dev Hub whether the namespace HereComesThe is linked"
    );
  });

  it("says plainly when the new org came without the namespace, and still gives GitHub its login", () => {
    const r = renew({ deleteRemoves: true, newNamespace: "" });
    expect(r.status).toBe(0);
    expect(r.log).toBe("created\nsecret\n");
    expect(r.out).toContain('namespace reads as "none", not HereComesThe');
  });
});
