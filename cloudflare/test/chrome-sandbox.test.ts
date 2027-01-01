// CI-15: the cloud machine runs as root, where Chrome starts only without its sandbox. Nowhere
// else: not on the Mac, not on GitHub's runners (Linux, not root).
import assert from "node:assert/strict";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const folder = mkdtempSync(path.join(tmpdir(), "chrome-sandbox-"));
const said = path.join(folder, "args");
const standIn = path.join(folder, "chrome");
// Writes down what it was given, and points at a port nobody answers.
writeFileSync(
  standIn,
  `#!/bin/sh
printf '%s\\n' "$@" > '${said}'
for one in "$@"; do case $one in --user-data-dir=*) printf '1\\n/x' > "\${one#*=}/DevToolsActivePort" ;; esac; done
exec sleep 30
`
);
chmodSync(standIn, 0o755);
process.env["CHROME_PATH"] = standIn;
const { startBrowser } = await import("../local/browser.ts");
test.after(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** What Chrome is started with on a computer of this kind, as this person. */
async function startedWith(platform: string, uid: number): Promise<string[]> {
  const { platform: real } = Object.getOwnPropertyDescriptors(process);
  const getuid = process.getuid;
  rmSync(said, { force: true });
  Object.defineProperty(process, "platform", { value: platform });
  process.getuid = () => uid;
  // Chrome is started before the first wait, so this computer is itself again at once.
  const starting = startBrowser();
  Object.defineProperty(process, "platform", real);
  Object.assign(process, { getuid });
  await assert.rejects(starting, /Chrome did not answer/);
  return readFileSync(said, "utf8").split("\n");
}

for (const [name, platform, uid, isBare] of [
  ["the Mac", "darwin", 501, false],
  ["the Mac, even as root", "darwin", 0, false],
  ["Linux, not root (GitHub's runners)", "linux", 1001, false],
  ["Linux as root (the cloud machine)", "linux", 0, true]
] as const) {
  void test(`CI-15: Chrome's sandbox on ${name}`, async () => {
    const args = await startedWith(platform, uid);
    assert.ok(args.includes("--headless=new"));
    assert.equal(args.includes("--no-sandbox"), isBare);
  });
}
