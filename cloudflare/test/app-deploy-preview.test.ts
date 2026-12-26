/**
 * The one way the preview is put on an address (skills/put-trial-online/deploy-preview.sh): what it
 * refuses before Wrangler starts, and what it does when nothing is wrong. Wrangler, the DNS lookup and
 * the request to the host are stand-ins here, so nothing touches the network or an account.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

const REPO = path.resolve(import.meta.dirname, "../..");
const SCRIPT = path.join(REPO, "skills/put-trial-online/deploy-preview.sh");
const OURS =
  '<html><head><meta name="shoresh-preview" content="open-preview" /></head></html>';
const HOST = "try.example.org";
const MAIN = "example.org";

let dir: string;
let repo: string;
let commit: string;
const git = (...args: string[]): string => {
  const done = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    timeout: 30_000
  });
  assert.equal(done.status, 0, done.stderr);
  return done.stdout.trim();
};
const standIn = (name: string, body: string): string => {
  const file = path.join(dir, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
};
/** What each stand-in is to say, by a file of its own: nothing there is "free", a `fail` file is "can't tell". */
const says = (what: string, text: string): void => {
  writeFileSync(path.join(dir, what), text);
};
const run = (...args: string[]): { code: number; out: string; err: string } => {
  const done = spawnSync("sh", [SCRIPT, ...args], {
    encoding: "utf8",
    timeout: 30_000,
    env: {
      PATH: process.env["PATH"] ?? "",
      PREVIEW_DEPLOY_REPO: repo,
      PREVIEW_DEPLOY_WRANGLER: path.join(dir, "wrangler"),
      PREVIEW_DEPLOY_LOOKUP: path.join(dir, "lookup"),
      PREVIEW_DEPLOY_FETCH: path.join(dir, "fetch")
    }
  });
  return { code: done.status ?? -1, out: done.stdout, err: done.stderr };
};
const wrangled = (): string | null => {
  const file = path.join(dir, "wrangler.log");
  return existsSync(file) ? readFileSync(file, "utf8").trim() : null;
};
/** Refused, with a sentence that says why, and Wrangler never started. */
const refused = (why: RegExp, ...args: string[]): void => {
  const { code, err } = run(...args);
  assert.equal(code, 1, err);
  assert.match(err, why);
  assert.equal(wrangled(), null, "Wrangler must not start");
};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "deploy-preview-"));
  repo = path.join(dir, "repo");
  mkdirSync(path.join(repo, "cloudflare/trial/built-app"), { recursive: true });
  copyFileSync(
    path.join(REPO, "cloudflare/trial/wrangler.app.jsonc"),
    path.join(repo, "cloudflare/trial/wrangler.app.jsonc")
  );
  writeFileSync(path.join(repo, "cloudflare/trial/built-app/index.html"), "x");
  writeFileSync(path.join(repo, ".gitignore"), "cloudflare/trial/built-app*\n");
  git("init", "-q");
  git("add", "-A");
  git(
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@example.org",
    "commit",
    "-qm",
    "c"
  );
  commit = git("rev-parse", "HEAD");
  writeFileSync(path.join(repo, "cloudflare/trial/built-app.commit"), commit);
  standIn("wrangler", `echo "$@" >> "${dir}/wrangler.log"`);
  standIn(
    "lookup",
    `[ -e "${dir}/lookup-fails" ] && exit 1; [ -e "${dir}/records" ] && cat "${dir}/records"; exit 0`
  );
  standIn(
    "fetch",
    `[ -e "${dir}/fetch-fails" ] && exit 1; cat "${dir}/page" 2>/dev/null; exit 0`
  );
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the preview's deploy, before Wrangler starts", () => {
  it("refuses a host that is empty or not a plain lower-case name", () => {
    for (const host of [
      "",
      "Try.example.org",
      "https://try.example.org",
      "try.example.org:443",
      "try.example.org/",
      "try.example.org.",
      "try_.example.org",
      "-try.example.org",
      "try",
      "try example.org"
    ]) {
      refused(/empty or not a plain lower-case name/, host, MAIN);
    }
    refused(/main host '' is empty/, HOST, "");
    refused(/give the preview host and the main host/, HOST);
  });

  it("refuses the main site and its www", () => {
    refused(/is the main site itself/, MAIN, MAIN);
    refused(/main site's www/, `www.${MAIN}`, MAIN);
  });

  it("refuses anything but one name directly under the main site", () => {
    refused(/more than one name under/, `a.b.${MAIN}`, MAIN);
    refused(/not under/, "try.example.com", MAIN);
    refused(/not under/, `try.${MAIN}.evil.org`, MAIN);
    refused(/not under/, "extry.org", MAIN);
  });

  it("refuses a word it doesn't know", () => {
    refused(/not a word this knows/, HOST, MAIN, "yes");
  });

  it("refuses a working tree with changes, and a build not made from this commit", () => {
    writeFileSync(path.join(repo, "changed.txt"), "x");
    refused(/working tree has changes/, HOST, MAIN);
    rmSync(path.join(repo, "changed.txt"));
    writeFileSync(
      path.join(repo, "cloudflare/trial/built-app.commit"),
      "0".repeat(40)
    );
    refused(/weren't built from/, HOST, MAIN);
    rmSync(path.join(repo, "cloudflare/trial/built-app.commit"));
    refused(/built from 'nothing'/, HOST, MAIN);
  });

  it("refuses when the DNS can't be read: it can't be told whether the host is free", () => {
    says("lookup-fails", "");
    refused(/couldn't be read/, HOST, MAIN);
  });

  it("refuses a host that has a record and doesn't answer: it can't be told what is there", () => {
    says("records", "192.0.2.1\n");
    says("fetch-fails", "");
    refused(/asking it what it serves failed/, HOST, MAIN);
  });

  it("refuses a host that has a record and serves something else, 'update' or not", () => {
    says("records", "192.0.2.1\n");
    says("page", "<html>the main site's own</html>");
    refused(/does not serve this preview: it is somebody's/, HOST, MAIN);
    refused(
      /does not serve this preview: it is somebody's/,
      HOST,
      MAIN,
      "update"
    );
    refused(
      /does not serve this preview: it is somebody's/,
      HOST,
      MAIN,
      "update",
      "go"
    );
  });

  it("refuses a host that already serves this preview unless 'update' is said", () => {
    says("records", "192.0.2.1\n");
    says("page", OURS);
    refused(
      /already serves this preview: to put a new version there, say 'update'/,
      HOST,
      MAIN
    );
    refused(/already serves this preview/, HOST, MAIN, "go");
  });

  it("refuses 'update' for a host with no record", () => {
    refused(/nothing to update/, HOST, MAIN, "update");
  });
});

describe("the preview's deploy, when nothing is wrong", () => {
  it("makes a dry run unless it is told to go, and says the host, the Worker and the commit", () => {
    const { code, out } = run(HOST, MAIN);
    assert.equal(code, 0);
    assert.ok(out.includes(`Host:    ${HOST} (under ${MAIN})`));
    assert.ok(out.includes("Worker:  open-preview"));
    assert.ok(out.includes(`Commit:  ${commit}`));
    assert.equal(
      wrangled(),
      `deploy --config trial/wrangler.app.jsonc --domain ${HOST} --dry-run`
    );
  });

  it("deploys only when told to go", () => {
    assert.equal(run(HOST, MAIN, "go").code, 0);
    assert.equal(
      wrangled(),
      `deploy --config trial/wrangler.app.jsonc --domain ${HOST}`
    );
  });

  it("puts a new version where this preview already is, when told to update and go", () => {
    says("records", "192.0.2.1\n");
    says("page", OURS);
    assert.equal(run(HOST, MAIN, "update", "go").code, 0);
    assert.equal(
      wrangled(),
      `deploy --config trial/wrangler.app.jsonc --domain ${HOST}`
    );
  });
});
