/**
 * The Worker can't go online by accident (README.md). Never run without
 * `--dry-run` here: with it, wrangler builds the upload and stops, with no account and no sign-in.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { QUIET_ENV, startLocal, WRANGLER } from "../local/server.ts";

const FOLDER = path.resolve(import.meta.dirname, "..");

describe("not online by accident", () => {
  for (const command of [["deploy"], ["versions", "upload"]]) {
    it(`"wrangler ${command.join(" ")}" stops before it builds anything`, () => {
      const out = mkdtempSync(path.join(tmpdir(), "not-online-"));
      try {
        const run = spawnSync(
          process.execPath,
          [WRANGLER, ...command, "--dry-run", "--outdir", out],
          { cwd: FOLDER, env: QUIET_ENV, encoding: "utf8", timeout: 60_000 }
        );
        assert.notEqual(run.status, 0);
        assert.match(
          run.stdout + run.stderr,
          new RegExp(`Stopped: "wrangler ${command.join(" ")}" is not allowed`)
        );
        assert.deepEqual(readdirSync(out), []);
      } finally {
        rmSync(out, { recursive: true });
      }
    });
  }

  it("a Worker not told it runs on this computer refuses everything", async () => {
    const server = await startLocal({
      minutes: 2,
      asUploaded: true,
      saysWhereItRuns: false
    });
    try {
      for (const address of ["/week", "/"]) {
        const response = await fetch(`${server.url}${address}`, {
          method: "POST",
          headers: server.headers,
          body: '{"call":"generate","camp":{}}'
        });
        assert.equal(response.status, 503);
        assert.equal(
          await response.text(),
          '{"failure":{"kind":"refused","problem":{"says":"notOnlineYet"}}}'
        );
      }
    } finally {
      await server.stop();
    }
  });
});
