/**
 * A test file that never ends, in a test or in its clean-up, is stopped by `npm test`'s time limit
 * and named, with its Chrome and its Worker ended and their files gone.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { stillRunning } from "../local/processes.ts";
import { startProgram, temporaryFolder } from "../local/program.ts";

const FOLDER = path.resolve(import.meta.dirname, "..");
const at = (file: string): string =>
  JSON.stringify(pathToFileURL(path.join(FOLDER, file)).href);

/** Long enough for both programs to start on a slow machine. */
const SECONDS = 30;

const HANGS = {
  "hangs-in-a-test": 'it("never ends", () => never);',
  "hangs-in-its-clean-up": 'after(() => never); it("passes", () => {});',
  // Both programs left running by a test that itself passed.
  "leaves-them-running": 'it("passes", () => {});'
};

function hanging(name: string, how: string): string {
  return `
    import { writeFileSync } from "node:fs";
    import { after, before, it } from "node:test";
    import { startBrowser } from ${at("local/browser.ts")};
    import { workerdsOf } from ${at("local/processes.ts")};
    import { startPlace } from ${at("test/place.ts")};
    const never = new Promise(() => { setInterval(() => {}, 1000); });
    before(async () => {
      const place = await startPlace();
      await startBrowser();
      const { pid } = place.server();
      writeFileSync(process.env.TMPDIR + "/${name}.json", JSON.stringify([pid, ...workerdsOf(pid)]));
    });
    ${how}`;
}

/**
 * Not one that has ended and that the system hasn't cleared away yet: signalling it would still
 * work, for the moment that takes once whoever started it has ended too.
 */
const runs = (pid: number): boolean => stillRunning([pid]).length > 0;

/** Chromes whose profile is in this folder. */
function chromesIn(folder: string): string[] {
  return spawnSync("ps", ["-axww", "-o", "args="], { encoding: "utf8" })
    .stdout.split("\n")
    .filter((line) => line.includes(`--user-data-dir=${folder}`));
}

describe("a test file that never ends", () => {
  it("npm test gives every file the limit", () => {
    const { scripts } = JSON.parse(
      readFileSync(path.join(FOLDER, "package.json"), "utf8")
    ) as { scripts: Record<string, string> };
    assert.equal(
      scripts["test"],
      'node --test --require ../skills/helper-brief/in-turn.js --import ./test/limit.ts --test-concurrency=1 "test/*.test.ts"'
    );
  });

  it("is stopped and named, and leaves nothing running", async () => {
    const folder = mkdtempSync(path.join(tmpdir(), "time-limit-"));
    const temporary = path.join(folder, "temporary");
    mkdirSync(temporary);
    try {
      const files = Object.entries(HANGS).map(([name, how]) => {
        const file = path.join(folder, `${name}.test.ts`);
        writeFileSync(file, hanging(name, how));
        return file;
      });
      // This test is itself run by the test runner, which won't start inside another.
      const env = Object.fromEntries(
        Object.entries(process.env).filter(
          ([name]) => name !== "NODE_TEST_CONTEXT"
        )
      );
      const run = spawnSync(
        process.execPath,
        [
          "--test",
          "--import",
          "./test/limit.ts",
          "--test-reporter=tap",
          `--test-concurrency=${String(files.length)}`,
          ...files
        ],
        {
          cwd: FOLDER,
          env: {
            ...env,
            TMPDIR: temporary,
            TEST_FILE_SECONDS: String(SECONDS)
          },
          encoding: "utf8",
          timeout: SECONDS * 3000,
          killSignal: "SIGKILL"
        }
      );
      assert.equal(run.error, undefined, run.stdout + run.stderr);
      assert.equal(run.status, 1, run.stdout);
      for (const [name, file] of Object.keys(HANGS).map(
        (one, i) => [one, files[i] ?? ""] as const
      )) {
        assert.match(
          run.stdout,
          new RegExp(`^not ok \\d+ - .*${path.basename(file)}`, "m"),
          run.stdout
        );
        assert.ok(
          run.stdout.includes(`${path.basename(file)} did not end in`),
          run.stdout
        );
        const started = path.join(temporary, `${name}.json`);
        assert.ok(existsSync(started), `${name} never started its programs`);
        const pids = JSON.parse(readFileSync(started, "utf8")) as number[];
        assert.ok(pids.length > 1, name);
        // Wrangler is told, and ends its own.
        for (let i = 0; i < 100 && pids.some(runs); i++) {
          await wait(100);
        }
        assert.deepEqual(pids.filter(runs), [], name);
      }
      assert.deepEqual(chromesIn(temporary), []);
      assert.deepEqual(
        readdirSync(temporary).filter((one) =>
          /^(first-screen|camp-records)-/.test(one)
        ),
        []
      );
    } finally {
      rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
    }
  });
});

it("a program's files are deleted only once it has ended", async () => {
  const folder = temporaryFolder("ends-slowly");
  // Told to end, it goes on for a moment, then writes in its folder: Chrome did just that.
  const slowly = `
    const { mkdirSync, writeFileSync } = require("node:fs");
    const folder = ${JSON.stringify(folder)};
    process.on("SIGTERM", () => setTimeout(() => {
      mkdirSync(folder, { recursive: true });
      writeFileSync(folder + "/last", "");
      process.exit(0);
    }, 500));
    writeFileSync(folder + "/started", "");
    setInterval(() => {}, 1000);`;
  const { child, stop } = startProgram(
    process.execPath,
    ["-e", slowly],
    { stdio: "ignore" },
    "SIGTERM",
    folder
  );
  while (!existsSync(path.join(folder, "started"))) {
    await wait(20);
  }
  await stop();
  assert.equal(child.exitCode, 0);
  assert.equal(existsSync(folder), false);
});

it("a program that won't end when asked is made to, with a program of its own", async () => {
  const folder = temporaryFolder("never-ends");
  const helper = `
    process.on("SIGTERM", () => {});
    setInterval(() => {}, 1000);`;
  const stubborn = `
    const { spawn } = require("node:child_process");
    const { renameSync, writeFileSync } = require("node:fs");
    process.on("SIGTERM", () => {});
    const { pid } = spawn(process.execPath, ["-e", ${JSON.stringify(helper)}], { stdio: "ignore" });
    const folder = ${JSON.stringify(folder)};
    writeFileSync(folder + "/writing", String(pid));
    renameSync(folder + "/writing", folder + "/started");
    setInterval(() => {}, 1000);`;
  const { child, stop } = startProgram(
    process.execPath,
    ["-e", stubborn],
    { stdio: "ignore" },
    "SIGTERM",
    folder
  );
  const started = path.join(folder, "started");
  while (!existsSync(started)) {
    await wait(20);
  }
  const helperPid = Number(readFileSync(started, "utf8"));
  await wait(200);
  await stop();
  assert.equal(child.signalCode, "SIGKILL");
  for (let i = 0; i < 20 && runs(helperPid); i++) {
    await wait(50);
  }
  assert.equal(runs(helperPid), false);
  assert.equal(existsSync(folder), false);
});

it("what can't be deleted keeps no program running, nor any other folder", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "at-the-end-"));
  try {
    // Two programs, the first with a folder that can't be deleted, left for the end to stop. The
    // deleting itself fails: a read-only folder stops nobody who runs the tests as root.
    const file = path.join(folder, "leaves-two.mjs");
    writeFileSync(
      file,
      `
      import fs, { writeFileSync } from "node:fs";
      import { syncBuiltinESMExports } from "node:module";
      const { rmSync } = fs;
      fs.rmSync = (folder, options) => {
        if (String(folder).includes("kept-")) throw new Error("it can't be deleted");
        rmSync(folder, options);
      };
      syncBuiltinESMExports();
      const { startProgram, temporaryFolder } = await import(${at("local/program.ts")});
      const started = ["kept", "goes"].map((name) => {
        const own = temporaryFolder(name);
        writeFileSync(own + "/file", "");
        const { child } = startProgram(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }, "SIGTERM", own);
        return { own, pid: child.pid };
      });
      writeFileSync(${JSON.stringify(path.join(folder, "started.json"))}, JSON.stringify(started));
      process.exit(0);`
    );
    spawnSync(process.execPath, [file], {
      env: { ...process.env, TMPDIR: folder },
      timeout: 60_000
    });
    const [kept, goes] = JSON.parse(
      readFileSync(path.join(folder, "started.json"), "utf8")
    ) as { own: string; pid: number }[];
    assert.ok(kept && goes);
    assert.deepEqual([kept.pid, goes.pid].filter(runs), []);
    assert.equal(existsSync(kept.own), true, "it was to be undeletable");
    assert.equal(existsSync(goes.own), false);
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
  }
});

it("a program that closes when asked leaves none of its own running", async () => {
  const folder = temporaryFolder("closes-politely");
  const started = path.join(folder, "started");
  const polite = `
    const { spawn } = require("node:child_process");
    const { renameSync, writeFileSync } = require("node:fs");
    const { pid } = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    process.on("SIGUSR2", () => process.exit(0));
    writeFileSync(${JSON.stringify(`${started}-`)}, String(pid));
    renameSync(${JSON.stringify(`${started}-`)}, ${JSON.stringify(started)});
    setInterval(() => {}, 1000);`;
  const { child, stop } = startProgram(
    process.execPath,
    ["-e", polite],
    { stdio: "ignore" },
    "SIGTERM",
    folder
  );
  while (!existsSync(started)) {
    await wait(20);
  }
  const helper = Number(readFileSync(started, "utf8"));
  await stop(() => Promise.resolve(child.kill("SIGUSR2")));
  assert.equal(child.exitCode, 0, "it closed by itself");
  for (let i = 0; i < 20 && runs(helper); i++) {
    await wait(50);
  }
  assert.equal(runs(helper), false);
});

it("when the system can't list what runs, a program is still ended", async () => {
  const forever = ["-e", "setInterval(() => {}, 1000)"];
  const { PATH } = process.env;
  const { child, stop } = startProgram(
    process.execPath,
    forever,
    { stdio: "ignore" },
    "SIGTERM"
  );
  // Nowhere to find `ps`.
  process.env["PATH"] = "/nowhere";
  try {
    await stop();
  } finally {
    process.env["PATH"] = PATH;
  }
  assert.equal(child.signalCode, "SIGTERM");
  // And at the end of whoever started it.
  const { stdout } = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import { startProgram } from ${at("local/program.ts")};
      const { child } = startProgram(process.execPath, ${JSON.stringify(forever)}, { stdio: "ignore" }, "SIGTERM");
      console.log(child.pid);
      process.env.PATH = "/nowhere";
      process.exit(0);`
    ],
    { encoding: "utf8", timeout: 60_000 }
  );
  const pid = Number(stdout);
  assert.ok(pid > 0, stdout);
  assert.equal(runs(pid), false);
});

for (const [how, script] of [
  ["fails", "exit 1"],
  ["lists nothing", "exit 0"]
] as const) {
  it(`when ps ${how}, a program that runs still counts, and one that ended doesn't`, async () => {
    const folder = temporaryFolder("no-list");
    writeFileSync(path.join(folder, "ps"), `#!/bin/sh\n${script}\n`, {
      mode: 0o755
    });
    const { child, stop } = startProgram(
      process.execPath,
      ["-e", "setInterval(() => {}, 1000)"],
      { stdio: "ignore" },
      "SIGTERM",
      folder
    );
    const { pid } = child;
    assert.ok(pid !== undefined);
    const { PATH } = process.env;
    process.env["PATH"] = folder;
    try {
      assert.deepEqual(stillRunning([pid]), [pid]);
      child.kill("SIGKILL");
      await once(child, "exit");
      assert.deepEqual(stillRunning([pid]), []);
    } finally {
      process.env["PATH"] = PATH;
      await stop();
    }
  });
}
