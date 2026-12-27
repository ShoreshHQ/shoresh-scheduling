/**
 * What `skills/put-trial-online/check-live.sh` does right after an update: it looks again until the site has
 * settled (several clean looks in a row, within a limit), and a real fault still ends as WRONG. The site is the
 * app's own server (app/serve.ts) on this computer giving out a small build with every file the check asks for
 * (keep-build.ts), with a stand-in in front that breaks it on purpose; nothing but localhost is asked.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import {
  createServer,
  request,
  type IncomingHttpHeaders,
  type Server
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { serveApp } from "../app/serve.ts";
import { headersFor } from "../build/trial.ts";
import { FULL, makeBuild } from "./keep-build.ts";

const SCRIPT = path.resolve(
  import.meta.dirname,
  "../../skills/put-trial-online/check-live.sh"
);

let folder: string;
let id: string;
/** A second build, whose files are there beside the first's (the one an update keeps beside the live one). */
let other: string;
let site: Awaited<ReturnType<typeof serveApp>>;
let front: Server;
let host: string;
/** What the stand-in does: it answers 404 to everything until a moment, and/or takes a header off. */
const fault = {
  brokenUntil: 0,
  strip: "",
  /** The header is taken off only for addresses that contain this. */
  stripOn: "",
  breakLook: 0,
  /** Addresses that contain this never answer. */
  hang: ""
};
/** Which look the requests belong to: a new one starts after a quiet moment (the script waits between looks). */
const looks = { count: 0, last: 0 };

before(async () => {
  folder = mkdtempSync(path.join(tmpdir(), "check-live-"));
  id = makeBuild(folder, "live", { camps: FULL.camps, more: FULL.files });
  const beside = mkdtempSync(path.join(tmpdir(), "check-live-other-"));
  other = makeBuild(beside, "other", { camps: FULL.camps, more: FULL.files });
  cpSync(path.join(beside, "v", other), path.join(folder, "v", other), {
    recursive: true
  });
  writeFileSync(
    path.join(folder, "_headers"),
    headersFor("", FULL.camps, [id, other])
  );
  rmSync(beside, { recursive: true, force: true });
  site = await serveApp(0, folder);
  const behind = new URL(site.url);
  front = createServer((req, res) => {
    if (Date.now() - looks.last > 600) {
      looks.count++;
    }
    looks.last = Date.now();
    if (fault.hang !== "" && (req.url ?? "").includes(fault.hang)) {
      return;
    }
    if (Date.now() < fault.brokenUntil || looks.count === fault.breakLook) {
      res.writeHead(404).end("not here yet");
      return;
    }
    const onward = request(
      {
        host: behind.hostname,
        port: behind.port,
        path: req.url,
        method: req.method,
        headers: req.headers
      },
      (reply) => {
        const headers: IncomingHttpHeaders = Object.fromEntries(
          Object.entries(reply.headers).filter(
            ([name]) =>
              name !== fault.strip || !(req.url ?? "").includes(fault.stripOn)
          )
        );
        res.writeHead(reply.statusCode ?? 502, headers);
        reply.pipe(res);
      }
    );
    req.pipe(onward);
  });
  await new Promise<void>((done) => front.listen(0, "127.0.0.1", done));
  host = `127.0.0.1:${String((front.address() as AddressInfo).port)}`;
});
after(async () => {
  front.closeAllConnections();
  front.close();
  await site.stop();
  rmSync(folder, { recursive: true, force: true });
});

const look = (
  env: Record<string, string>
): Promise<{ code: number; out: string }> =>
  new Promise((done) => {
    const child = spawn("sh", [SCRIPT, host], {
      env: {
        PATH: process.env["PATH"] ?? "/usr/bin:/bin",
        HOME: folder,
        SCHEME: "http",
        SETTLE_PAUSE: "1",
        ...env
      }
    });
    let out = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
    const timer = setTimeout(() => child.kill(), 120_000);
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code: code ?? -1, out });
    });
  });

describe("check-live right after an update", () => {
  it("says it is settled after several clean looks in a row, and nothing is WRONG", async () => {
    fault.brokenUntil = 0;
    fault.strip = "";
    const { code, out } = await look({ SETTLE_LIMIT: "60" });
    assert.equal(code, 0, out);
    assert.match(out, /Settled: 3 clean looks in a row/);
    assert.doesNotMatch(out, /WRONG/);
  });

  it("does not report a WRONG for what is about to be right: it looks again", async () => {
    fault.brokenUntil = Date.now() + 2500;
    const { code, out } = await look({ SETTLE_LIMIT: "90" });
    assert.equal(code, 0, out);
    assert.match(out, /not clean yet/);
    assert.match(out, /Settled: 3 clean looks in a row/);
    assert.match(out.split("Settled")[0] ?? "", /look 1: not clean yet/);
    assert.doesNotMatch(
      out
        .split("\n")
        .filter((line) => !line.startsWith("look "))
        .join("\n"),
      /WRONG/
    );
  });

  it("needs the clean looks in a row: one that is wrong between them starts the count again", async () => {
    fault.brokenUntil = 0;
    fault.strip = "";
    looks.count = 0;
    looks.last = 0;
    fault.breakLook = 2;
    try {
      const { code, out } = await look({ SETTLE_LIMIT: "90" });
      assert.equal(code, 0, out);
      assert.match(out, /look 2: not clean yet/);
      assert.match(out, /Settled: 3 clean looks in a row \(look 5\)/);
    } finally {
      fault.breakLook = 0;
    }
  });

  it("ends as WRONG, with what it saw, when the fault stays", async () => {
    fault.brokenUntil = 0;
    fault.strip = "x-content-type-options";
    const { code, out } = await look({ SETTLE_LIMIT: "4" });
    assert.equal(code, 1, out);
    assert.match(out, /WRONG {2}.*nosniff: missing/);
    assert.match(out, /Not settled after look \d+/);
    assert.doesNotMatch(out, /Settled: /);
  });

  it("is one look, as before, when asked for one", async () => {
    const { code, out } = await look({ SETTLE_LOOKS: "1", SETTLE_LIMIT: "0" });
    assert.equal(code, 1, out);
    assert.doesNotMatch(out, /not clean yet/);
    fault.strip = "";
    const clean = await look({ SETTLE_LOOKS: "1", SETTLE_LIMIT: "0" });
    assert.equal(clean.code, 0, clean.out);
  });

  it("looks that a build kept beside the live one answers, with its policy, and is WRONG when it does not", async () => {
    fault.strip = "";
    const same = await look({
      SETTLE_LOOKS: "1",
      SETTLE_LIMIT: "0",
      ALSO_BUILD: other
    });
    assert.equal(same.code, 0, same.out);
    assert.match(same.out, new RegExp(`app\\.js of build ${other} answers`));
    const gone = await look({
      SETTLE_LOOKS: "1",
      SETTLE_LIMIT: "0",
      ALSO_BUILD: "000000000000"
    });
    assert.equal(gone.code, 1, gone.out);
    assert.match(gone.out, /WRONG {2}app\.js of build 000000000000 answers/);
    // Its files must have the strict policy and nosniff too, as the live build's do.
    fault.strip = "x-content-type-options";
    fault.stripOn = `/v/${other}/`;
    try {
      const bare = await look({
        SETTLE_LOOKS: "1",
        SETTLE_LIMIT: "0",
        ALSO_BUILD: other
      });
      assert.equal(bare.code, 1, bare.out);
      assert.match(
        bare.out,
        /WRONG {2}app\.js of build \w+ has the strict policy and nosniff/
      );
    } finally {
      fault.strip = "";
      fault.stripOn = "";
    }
  });

  it("is WRONG while a page still names the build that is meant to be kept beside, a machine that has not switched", async () => {
    // The pages name the live build; saying that this is the old one means a machine still serves old pages.
    const { code, out } = await look({
      SETTLE_LOOKS: "1",
      SETTLE_LIMIT: "0",
      ALSO_BUILD: id
    });
    assert.equal(code, 1, out);
    assert.match(
      out,
      /WRONG {2}the pages name the new build: they still name build/
    );
  });

  it("takes whole numbers of seconds only, and at least one look", async () => {
    for (const bad of [
      { SETTLE_LIMIT: "2s" },
      { SETTLE_LIMIT: "-1" },
      { SETTLE_PAUSE: "1.5" },
      { CHECK_MAX_TIME: "x" },
      { SETTLE_LOOKS: "0" }
    ]) {
      const { code, out } = await look(bad);
      assert.equal(code, 2, out);
      assert.match(out, /must be (a whole number of seconds|at least 1)/);
      assert.doesNotMatch(out, /Settled/);
    }
  });

  it("ends as WRONG, and does not hang, when a machine does not answer for a file", async () => {
    fault.hang = "app.js";
    try {
      const { code, out } = await look({
        CHECK_MAX_TIME: "1",
        SETTLE_LIMIT: "3"
      });
      assert.equal(code, 1, out);
      assert.match(out, /WRONG {2}app\.js answers/);
      assert.match(out, /Not settled after look/);
    } finally {
      fault.hang = "";
    }
  });
});
