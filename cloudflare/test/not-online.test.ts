/**
 * The Worker can't go online by accident (README.md). Never run a command
 * that uploads without `--dry-run` here: with it, wrangler builds the upload and stops, with no
 * account and no sign-in. Never run `--remote` at all: it may sign in.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";
import { QUIET_ENV, startLocal, WRANGLER } from "../local/server.ts";

const FOLDER = path.resolve(import.meta.dirname, "..");

/** Whether something answers at this address and port. */
function answers(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port, timeout: 1000 });
    const done = (answered: boolean) => (): void => {
      socket.destroy();
      resolve(answered);
    };
    socket.once("connect", done(true));
    socket.once("error", done(false));
    socket.once("timeout", done(false));
  });
}

describe("not online by accident", () => {
  // The Worker's settings can't be uploaded. The open trial's (trial/wrangler.jsonc) may be, by
  // Greg's decision (trial-build.test.ts holds that it has no guard and the Worker's has).
  const SETTINGS = [[]];
  for (const [command, settings] of [
    ["deploy"],
    ["versions", "upload"]
  ].flatMap((command) =>
    SETTINGS.map((settings) => [command, settings] as const)
  )) {
    it(`"wrangler ${command.join(" ")}"${settings.length > 0 ? " for the open trial" : ""} stops before it builds anything`, () => {
      const out = mkdtempSync(path.join(tmpdir(), "not-online-"));
      try {
        const run = spawnSync(
          process.execPath,
          [WRANGLER, ...command, ...settings, "--dry-run", "--outdir", out],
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

  it("the door to the tables is not in what would be uploaded", () => {
    const settings = readFileSync(path.join(FOLDER, "wrangler.jsonc"), "utf8");
    assert.match(settings, /"main": "src\/worker\.ts"/);
    const src = path.join(FOLDER, "src");
    for (const file of readdirSync(src, {
      recursive: true,
      encoding: "utf8"
    })) {
      if (!file.endsWith(".ts")) continue;
      const text = readFileSync(path.join(src, file), "utf8");
      assert.doesNotMatch(text, /["'](\.\.\/)+local\//, file);
    }
  });

  it('"wrangler dev" not started by the local tools stops too', async () => {
    // With --local, so nothing is contacted even if the stop were gone. The stop can't tell this
    // from --remote, so what stops one stops the other.
    const child = spawn(process.execPath, [WRANGLER, "dev", "--local"], {
      cwd: FOLDER,
      env: QUIET_ENV,
      stdio: ["ignore", "pipe", "pipe"]
    });
    const ended = new Promise((resolve) => child.once("exit", resolve));
    let said = "";
    const heard = new Promise<void>((resolve) => {
      const hear = (text: string): void => {
        said += text;
        if (/Stopped:|Ready on/.test(said)) {
          resolve();
        }
      };
      child.stdout.setEncoding("utf8").on("data", hear);
      child.stderr.setEncoding("utf8").on("data", hear);
    });
    const limit = setTimeout(() => child.kill("SIGTERM"), 30_000);
    await Promise.race([heard, ended]);
    clearTimeout(limit);
    child.kill("SIGTERM");
    await ended;
    assert.match(said, /Stopped: "wrangler dev" is not allowed/);
    assert.doesNotMatch(said, /Ready on/);
  });

  it("its build goes on for the two starters' own commands and no other", () => {
    const script = "skills/install-cloudflare/deploy-camp.sh";
    for (const [command, by, goes] of [
      ["dev", "local/server.ts", true],
      ["deploy", script, true],
      ["deploy", undefined, false],
      ["deploy", "local/server.ts", false],
      ["deploy", "looking", false],
      ["versions upload", script, false],
      ["dev", script, false],
      ["dev", undefined, false],
      [undefined, script, false]
    ] as const) {
      const env = {
        ...(command !== undefined && { WRANGLER_COMMAND: command }),
        ...(by !== undefined && { STARTED_BY: by })
      };
      const run = spawnSync(
        process.execPath,
        [path.join(FOLDER, "local/only-local.ts")],
        { env, encoding: "utf8", timeout: 60_000 }
      );
      assert.equal(
        run.status === 0,
        goes,
        `${String(command)} by ${String(by)}`
      );
    }
  });

  it("put online, it still lets nobody in while a sign-in setting is missing", async () => {
    for (const [runsOn, says] of [
      ["cloudflare", "signInNotSetUp"],
      ["somewhere else", "notOnlineYet"]
    ] as const) {
      const server = await startLocal({
        minutes: 2,
        asUploaded: true,
        settings: {
          RUNS_ON: runsOn,
          OWNER_EMAIL: undefined,
          SCHEDULER_COMMIT: "d".repeat(40)
        }
      });
      try {
        const response = await fetch(`${server.url}/records/read`, {
          method: "POST",
          headers: server.headers,
          body: "{}"
        });
        assert.equal(response.status, 503);
        assert.match(await response.text(), new RegExp(says));
        assert.equal(
          response.headers.get("camp-scheduling-version"),
          "d".repeat(40)
        );
      } finally {
        await server.stop();
      }
    }
  });

  it("keeps its name, and no record of each request in Cloudflare's logs", () => {
    const text = readFileSync(path.join(FOLDER, "wrangler.jsonc"), "utf8");
    const { config } = ts.parseConfigFileTextToJson("wrangler.jsonc", text) as {
      config?: Record<string, unknown>;
    };
    assert.ok(config);
    assert.equal(config["name"], "camp-scheduling");
    assert.deepEqual(config["observability"], {
      enabled: true,
      logs: { invocation_logs: false },
      traces: { enabled: false }
    });
  });

  it("the settings give it no web address and nothing remote", () => {
    const text = readFileSync(path.join(FOLDER, "wrangler.jsonc"), "utf8");
    const { config } = ts.parseConfigFileTextToJson("wrangler.jsonc", text) as {
      config?: Record<string, unknown>;
    };
    assert.ok(config);
    assert.equal(config["workers_dev"], false);
    assert.equal(config["preview_urls"], false);
    // A named environment could set any of these again. "remote", at any depth, makes local runs
    // use the account.
    const names: string[] = [];
    JSON.stringify(config, (name, value: unknown) => {
      names.push(name);
      return value;
    });
    for (const never of ["route", "routes", "env", "remote"]) {
      assert.ok(!names.includes(never), `wrangler.jsonc sets "${never}"`);
    }
  });

  it("the local tools find no Cloudflare login on this computer", () => {
    const home = path.join(FOLDER, ".wrangler/home");
    for (const name of ["HOME", "USERPROFILE", "XDG_CONFIG_HOME"]) {
      assert.equal(QUIET_ENV[name], home, name);
    }
    assert.deepEqual(
      Object.keys(QUIET_ENV).filter((name) => /^(CLOUDFLARE|CF)_/.test(name)),
      ["CLOUDFLARE_CF_FETCH_ENABLED"]
    );
  });

  it("listens on this computer only", async () => {
    const server = await startLocal({ minutes: 2 });
    try {
      const elsewhere = Object.values(networkInterfaces())
        .flatMap((addresses) => addresses ?? [])
        .filter(({ internal, family }) => !internal && family === "IPv4")
        .map(({ address }) => address);
      for (const port of [
        Number(new URL(server.url).port),
        server.inspectorPort
      ]) {
        assert.ok(await answers("127.0.0.1", port));
        for (const host of ["::1", ...elsewhere]) {
          assert.ok(!(await answers(host, port)), `${host}:${String(port)}`);
        }
      }
    } finally {
      await server.stop();
    }
  });

  it("a Worker not told it runs on this computer refuses everything", async () => {
    const server = await startLocal({
      minutes: 2,
      asUploaded: true,
      saysWhereItRuns: false
    });
    try {
      for (const address of [
        "/week",
        "/records/read",
        "/records/save",
        "/local/run",
        "/"
      ]) {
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
