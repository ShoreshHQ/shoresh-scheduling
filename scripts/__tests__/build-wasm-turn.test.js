/** core/build-wasm.sh starts a Rust build only inside a turn on the Mac's lock (2026-12-25). */
const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "../..");

/** Runs the script with stand-ins for rustc and cargo, and a lock folder of the test's own. */
function build(env) {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), "wasm-turn-"));
  try {
    fs.writeFileSync(path.join(at, "rustc"), "#!/bin/sh\necho /sysroot\n");
    fs.writeFileSync(path.join(at, "cargo"), "#!/bin/sh\necho built\n");
    fs.chmodSync(path.join(at, "rustc"), 0o755);
    fs.chmodSync(path.join(at, "cargo"), 0o755);
    return spawnSync("sh", [path.join(ROOT, "core/build-wasm.sh")], {
      encoding: "utf8",
      env: {
        PATH: `${at}:/usr/bin:/bin`,
        HOME: at,
        HEAVY_LOCK: path.join(at, "heavy"),
        ...env
      }
    });
  } finally {
    fs.rmSync(at, { recursive: true, force: true });
  }
}

describe("build-wasm.sh", () => {
  it("builds nothing outside a turn", () => {
    const out = build({});
    expect(out.status).toBe(1);
    expect(out.stdout).not.toContain("built");
    expect(out.stderr).toContain("heavy-lock.sh run");
  });

  it("builds on GitHub", () => {
    expect(build({ CI: "true" }).stdout).toContain("built");
  });
});
