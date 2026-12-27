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
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { remember } from "../app/keep-last.ts";
import { CAMPS, makeBuild } from "./keep-build.ts";

const REPO = path.resolve(import.meta.dirname, "../..");
const SCRIPT = path.join(REPO, "skills/put-trial-online/deploy-preview.sh");
const OURS =
  '<html><head><meta name="preview-of" content="open-preview" /></head><body></body></html>';
const HOST = "try.example.org";
const MAIN = "example.org";
const WORDS = "Example Camp";
const HOME = `<html><body>${WORDS} home</body></html>`;
let newId: string;

/** What dig prints with +noall +comments +answer, as a name server answers. */
const reply = (status: string, answer = ""): string =>
  `;; Got answer:\n;; ->>HEADER<<- opcode: QUERY, status: ${status}, id: 1\n;; flags: qr rd ra; QUERY: 1, ANSWER: ${answer === "" ? "0" : "1"}\n\n${answer}`;
const NXDOMAIN = reply("NXDOMAIN");
const HAS_A = reply("NOERROR", "try.example.org.\t300\tIN\tA\t192.0.2.1\n");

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
/** What a stand-in is to say, by a file of its own in the folder. */
const says = (what: string, text: string): void => {
  writeFileSync(path.join(dir, what), text);
};
/** What DNS says to a kind of question (A, AAAA or CNAME): all kinds unless one is given. */
const dns = (text: string, kind = "*"): void => {
  for (const one of kind === "*" ? ["A", "AAAA", "CNAME"] : [kind]) {
    says(`dig-${one}`, text);
  }
};
/** What a host answers over https, and how the request ends (as curl does) when it isn't said. */
const serves = (host: string, page: string, ends?: number): void => {
  says(`${host}.page`, page);
  if (ends !== undefined) {
    says(`${host}.exit`, String(ends));
  }
};
interface Result {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}
/**
 * Every run of the script goes through here, and none can reach a live service whatever is broken in it:
 * an empty home of its own (no Wrangler sign-in), none of the machine's environment (no CLOUDFLARE_*), and a
 * PATH whose first folder holds stand-in npx, wrangler, curl and dig that write the call down and fail.
 * (2026-12-26: a planted mistake let a run reach the real Wrangler with the real sign-in and make a real upload.)
 */
const launch = (
  args: readonly string[],
  vars: Record<string, string>
): Result => {
  const done = spawnSync("sh", [SCRIPT, ...args], {
    encoding: "utf8",
    timeout: 30_000,
    env: {
      PATH: `${path.join(dir, "bin")}:/usr/bin:/bin`,
      HOME: path.join(dir, "home"),
      ...vars
    }
  });
  return { code: done.status ?? -1, out: done.stdout, err: done.stderr };
};
/** What reached a stand-in of a live program: nothing, unless a test says it should. */
const reachedLive = (): string[] => {
  const file = path.join(dir, "live-calls.log");
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
};
const run = (
  args: readonly string[],
  env: Record<string, string> = {},
  stand = true
): Result =>
  launch(args, {
    PREVIEW_DEPLOY_REPO: repo,
    ...(stand && { PREVIEW_DEPLOY_WRANGLER: path.join(dir, "wrangler") }),
    PREVIEW_DEPLOY_DIG: path.join(dir, "dig"),
    PREVIEW_DEPLOY_FETCH: path.join(dir, "fetch"),
    PREVIEW_DEPLOY_NODE: process.execPath,
    PREVIEW_KEEP: path.join(dir, "kept"),
    ...env
  });
/** The signed-in account has the preview's Worker already. */
const online = (): void => {
  says("worker-exists", "");
};
const wrangled = (): string | null => {
  const file = path.join(dir, "wrangler.log");
  return existsSync(file) ? readFileSync(file, "utf8").trim() : null;
};
/** Refused, with a sentence that says why, and Wrangler never started. */
const refused = (why: RegExp, ...args: string[]): void => {
  const { code, err } = run(args);
  assert.equal(code, 1, err);
  assert.match(err, why);
  assert.equal(wrangled(), null, "Wrangler must not start");
};
/** The folders of builds an upload or a kept copy holds. */
const builds = (root: string): string[] =>
  readdirSync(path.join(root, "v")).sort();
const kept = (): string => path.join(dir, "kept");
/**
 * A build is live at the host: its pages are what the host serves, and it is the build kept from the
 * upload that put it there. Returns its name.
 */
const live = (label: string, newFilesLive = true): string => {
  const was = path.join(dir, `was-${label}`);
  const id = makeBuild(was, label);
  remember(was, kept());
  dns(HAS_A, "A");
  serves(HOST, readFileSync(path.join(was, "index.html"), "utf8"));
  for (const camp of CAMPS) {
    serves(
      `${HOST}_${camp}`,
      readFileSync(path.join(was, camp, "index.html"), "utf8")
    );
  }
  online();
  if (newFilesLive) {
    filesOnline();
  }
  return id;
};
/** The build in the built files has its files online at the host (the first step of an update put them there). */
const filesOnline = (): void => {
  const built = path.join(repo, "cloudflare/trial/built-app");
  const [id = ""] = readdirSync(path.join(built, "v"));
  serves(
    `${HOST}_v_${id}_app.js`,
    readFileSync(path.join(built, "v", id, "app.js"), "utf8")
  );
};
const ask = (...more: string[]): string[] => [HOST, MAIN, WORDS, ...more];

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "deploy-preview-"));
  mkdirSync(path.join(dir, "home"));
  mkdirSync(path.join(dir, "bin"));
  for (const name of ["npx", "wrangler", "curl", "dig"]) {
    standIn(
      `bin/${name}`,
      `echo "${name} $*" >> "${dir}/live-calls.log"; echo "a stand-in: ${name} must not run in a test" >&2; exit 1`
    );
  }
  repo = path.join(dir, "repo");
  mkdirSync(path.join(repo, "cloudflare/trial/built-app"), { recursive: true });
  copyFileSync(
    path.join(REPO, "cloudflare/trial/wrangler.app.jsonc"),
    path.join(repo, "cloudflare/trial/wrangler.app.jsonc")
  );
  newId = makeBuild(path.join(repo, "cloudflare/trial/built-app"), "new");
  writeFileSync(
    path.join(repo, ".gitignore"),
    "cloudflare/trial/built-app*\ncloudflare/.env*\ncloudflare/.dev.vars*\ncloudflare/trial/.env*\ncloudflare/trial/.dev.vars*\n"
  );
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
  writeFileSync(
    path.join(repo, "cloudflare/trial/built-app.commit"),
    `${commit}\nclean\n`
  );
  // Wrangler: its read of the account's Worker (deployments) is answered from files; the rest is logged.
  standIn(
    "wrangler",
    `if [ "$1" = deployments ]; then if [ -e "${dir}/wrangler-says" ]; then cat "${dir}/wrangler-says"; exit "$(cat "${dir}/wrangler-says.exit" 2>/dev/null || echo 1)"; fi; if [ -e "${dir}/wrangler-fails" ]; then echo "Authentication error [code: 10000]"; exit 1; fi; if [ -e "${dir}/worker-exists" ]; then echo deployed; exit 0; fi; echo "This Worker does not exist on your account. [code: 10007]"; exit 1; fi; echo "$@" >> "${dir}/wrangler.log"; env > "${dir}/wrangler.env"; n=$(wc -l < "${dir}/wrangler.log" | tr -d ' '); cfg=""; while [ $# -gt 0 ]; do [ "$1" = --config ] && cfg="$2"; shift; done; d="$(sed -n 's/.*"directory": *"\\([^"]*\\)".*/\\1/p' "$cfg")"; case "$d" in /*) ;; *) d="$(dirname "$cfg")/$d" ;; esac; cp -R "$d" "${dir}/uploaded-$n"; cp "$cfg" "${dir}/config-$n"`
  );
  // dig, as it is called: its last word is the kind of record asked for.
  standIn(
    "dig",
    `for last; do :; done; [ -e "${dir}/dig-fails" ] && exit 1; cat "${dir}/dig-$last" 2>/dev/null`
  );
  standIn(
    "fetch",
    `h="\${1#https://}"; h="\${h%/}"; h="$(printf %s "$h" | tr / _)"; if [ -e "${dir}/$h.exit" ]; then c="$(cat "${dir}/$h.exit")"; elif [ -e "${dir}/$h.page" ]; then c=0; else c=7; fi; [ "$c" = 0 ] && cat "${dir}/$h.page"; exit "$c"`
  );
  // A free host, and a main site that answers with its own words.
  dns(NXDOMAIN);
  serves(MAIN, HOME);
});
afterEach(() => {
  // Whatever a test did, no live program was called: the stand-ins first on the PATH took none.
  const reached = reachedLive();
  rmSync(dir, { recursive: true, force: true });
  assert.deepEqual(reached, [], "a live program was reached");
});

describe("the preview's deploy, before Wrangler starts", () => {
  it("refuses a host that is empty or not a plain lower-case name, a newline or a control character in it too", () => {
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
      "try example.org",
      "x\ntry.example.org",
      "try.example.org\n",
      "try.example.org\tx",
      "try.example.org\u0007",
      "..example.org",
      "try..example.org"
    ]) {
      refused(/character that is not|empty or not a plain/, host, MAIN, WORDS);
    }
    refused(
      /character that is not|empty or not a plain/,
      HOST,
      "x\nexample.org",
      WORDS
    );
    refused(/main host '' is empty/, HOST, "", WORDS);
    refused(/give the preview host, the main host and words/, HOST, MAIN);
    refused(/words only the main site's page has are empty/, HOST, MAIN, "");
  });

  it("refuses the main site and its www", () => {
    refused(/is the main site itself/, MAIN, MAIN, WORDS);
    refused(/main site's www/, `www.${MAIN}`, MAIN, WORDS);
  });

  it("refuses anything but one name directly under the main site", () => {
    refused(/more than one name under/, `a.b.${MAIN}`, MAIN, WORDS);
    refused(/not under/, "try.example.com", MAIN, WORDS);
    refused(/not under/, `try.${MAIN}.example.net`, MAIN, WORDS);
    refused(/not under/, "tryexample.org", MAIN, WORDS);
  });

  it("refuses a word it doesn't know", () => {
    refused(/not a word this knows/, HOST, MAIN, WORDS, "yes");
  });

  it("refuses a main host that doesn't answer, or answers without the main site's own words (a public suffix such as co.uk)", () => {
    serves("co.uk", "<html>a registry</html>");
    refused(
      /not with the words only the site's own page has/,
      "example.co.uk",
      "co.uk",
      WORDS
    );
    rmSync(path.join(dir, `${MAIN}.page`));
    refused(/didn't answer/, ...ask());
    serves(MAIN, "<html>somebody else's</html>");
    refused(/not with the words/, ...ask());
  });

  it("refuses a working tree with changes, and a build not made from this commit or from a tree with changes", () => {
    writeFileSync(path.join(repo, "changed.txt"), "x");
    refused(/working tree has changes: deploy/, ...ask());
    rmSync(path.join(repo, "changed.txt"));
    const stamp = path.join(repo, "cloudflare/trial/built-app.commit");
    writeFileSync(stamp, `${"0".repeat(40)}\nclean\n`);
    refused(/weren't built from/, ...ask());
    writeFileSync(stamp, `${commit}\ndirty\n`);
    refused(/built from a working tree that had changes/, ...ask());
    writeFileSync(stamp, `${commit}\n`);
    refused(/built from a working tree that had changes/, ...ask());
    rmSync(stamp);
    refused(/built from 'nothing'/, ...ask());
  });
});

describe("the preview's deploy, what DNS and the host say", () => {
  it("refuses when dig itself fails, or says nothing it can be read by", () => {
    says("dig-fails", "");
    refused(/couldn't be read/, ...ask());
    rmSync(path.join(dir, "dig-fails"));
    dns("no status here\n");
    refused(/answered 'nothing readable'/, ...ask());
  });

  it("refuses a DNS fault: server failure and refused are not 'free'", () => {
    for (const status of ["SERVFAIL", "REFUSED", "FORMERR", "NOTIMP"]) {
      dns(reply(status));
      refused(new RegExp(`answered '${status}'`), ...ask());
    }
    // One kind unanswered is enough.
    dns(NXDOMAIN);
    dns(reply("SERVFAIL"), "CNAME");
    refused(/answered 'SERVFAIL' for CNAME/, ...ask());
  });

  it("takes NXDOMAIN, and NOERROR with nothing of A, AAAA or CNAME, as free", () => {
    dns(reply("NOERROR"));
    const { code, out } = run(ask());
    assert.equal(code, 0);
    assert.ok(out.includes("Dry run only"));
    dns(NXDOMAIN);
    assert.equal(run(ask()).code, 0);
  });

  it("refuses a free-looking host that answers over https, or fails in a way that isn't 'nothing is there'", () => {
    serves(HOST, "<html>somebody's</html>");
    refused(/no DNS record, yet answers over https/, ...ask());
    serves(HOST, "", 35);
    refused(/failed in a way that doesn't say nothing is there/, ...ask());
    serves(HOST, "", 6);
    assert.equal(run(ask()).code, 0);
  });

  it("refuses a host that has a record and doesn't answer: it can't be told what is there", () => {
    dns(HAS_A, "A");
    serves(HOST, "", 7);
    refused(/asking it what it serves failed/, ...ask("update"));
  });

  it("refuses a host that has a record and serves something else, 'update' or not", () => {
    dns(HAS_A, "A");
    serves(HOST, "<html>the main site's own</html>");
    refused(/does not serve this preview: it is somebody's/, ...ask());
    refused(/does not serve this preview: it is somebody's/, ...ask("update"));
    refused(
      /does not serve this preview: it is somebody's/,
      ...ask("update", "go")
    );
  });

  it("reads the real tag: one in a comment, or below the head, is not it", () => {
    dns(HAS_A, "A");
    const tag = '<meta name="preview-of" content="open-preview" />';
    for (const page of [
      `<html><head><!-- ${tag} --></head></html>`,
      `<html><head><!--\n${tag}\n--></head></html>`,
      `<html><head></head><body>${tag}</body></html>`,
      `<html><head><!-- a > b -->`
    ]) {
      serves(HOST, page);
      refused(/does not serve this preview/, ...ask("update"));
    }
    // A comment before the real tag in the head is fine (the kept copy holds the same page).
    const id = live("old");
    const html = `<html><head><!-- x -->${tag}<script src="v/${id}/app.js"></script></head></html>`;
    serves(HOST, html);
    writeFileSync(path.join(kept(), "index.html"), html);
    assert.equal(run(ask("update")).code, 0);
  });

  it("refuses a host that already serves this preview unless 'update' is said, and 'update' for a host with no record", () => {
    dns(HAS_A, "A");
    serves(HOST, OURS);
    refused(
      /already serves this preview: to put a new version there, say 'update'/,
      ...ask()
    );
    refused(/already serves this preview/, ...ask("go"));
    dns(NXDOMAIN);
    rmSync(path.join(dir, `${HOST}.page`));
    refused(/nothing to update/, ...ask("update"));
  });
});

describe("the preview's deploy, what the files and the account say", () => {
  it("refuses words with an empty or blank line, which would match any page", () => {
    for (const words of [
      "Example\n\nCamp",
      "Example\n \nCamp",
      "  ",
      "\nExample",
      "Example\n\t"
    ]) {
      refused(/empty or blank line|are empty/, HOST, MAIN, words);
    }
  });

  it("refuses a Worker that isn't named exactly open-preview", () => {
    const config = path.join(repo, "cloudflare/trial/wrangler.app.jsonc");
    for (const name of ["open-trial", "open-preview-2", "Open-Preview"]) {
      writeFileSync(
        config,
        readFileSync(config, "utf8").replace(
          /"name": "[^"]*"/,
          `"name": "${name}"`
        )
      );
      git("add", "-A");
      git(
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.org",
        "commit",
        "-qm",
        name
      );
      writeFileSync(
        path.join(repo, "cloudflare/trial/built-app.commit"),
        `${git("rev-parse", "HEAD")}\nclean\n`
      );
      refused(/not open-preview/, ...ask());
    }
  });

  it("refuses when Wrangler would read a .env or .dev.vars file, which git ignores", () => {
    for (const file of [
      "cloudflare/.env",
      "cloudflare/.env.production",
      "cloudflare/.dev.vars",
      "cloudflare/.dev.vars.staging",
      "cloudflare/trial/.env",
      "cloudflare/trial/.dev.vars"
    ]) {
      writeFileSync(path.join(repo, file), "X=1\n");
      refused(/Wrangler would read it/, ...ask());
      rmSync(path.join(repo, file));
    }
    assert.equal(run(ask()).code, 0);
  });

  it("refuses a first deploy when the signed-in account already has the Worker, online somewhere", () => {
    online();
    refused(/already has a Worker called open-preview/, ...ask());
    refused(/already has a Worker called open-preview/, ...ask("go"));
  });

  it("refuses 'update' when the account has no such Worker", () => {
    dns(HAS_A, "A");
    serves(HOST, OURS);
    refused(
      /has no Worker called open-preview: there is nothing to update/,
      ...ask("update")
    );
  });

  it("refuses when Wrangler can't say whether the Worker is there (not signed in, offline)", () => {
    says("wrangler-fails", "");
    refused(/couldn't say whether/, ...ask());
    refused(/couldn't say whether/, ...ask("go"));
  });

  it("takes only the real 'does not exist' line as the Worker being absent: no other not-found, nothing holding 10007", () => {
    const wrong: [string, number][] = [
      ["wrangler: command not found", 127],
      ["Account not found. [code: 10007]", 1],
      ["A zone does not exist. [code: 7003]", 1],
      ["Request failed, request id 1000710007 [code: 10000]", 1],
      ["This Worker does not exist on your account. [code: 100071]", 1],
      ["", 1]
    ];
    for (const [text, ends] of wrong) {
      says("wrangler-says", `${text}\n`);
      says("wrangler-says.exit", String(ends));
      refused(/couldn't say whether/, ...ask());
      refused(/couldn't say whether/, ...ask("go"));
      dns(HAS_A, "A");
      serves(HOST, OURS);
      refused(/couldn't say whether/, ...ask("update"));
      dns(NXDOMAIN);
      rmSync(path.join(dir, `${HOST}.page`));
    }
    says(
      "wrangler-says",
      "This Worker does not exist on your account. [code: 10007]\n"
    );
    assert.equal(run(ask()).code, 0);
  });

  it("refuses 'update' to a host that isn't the one the preview is on now", () => {
    online();
    // The preview is on HOST; another name has no record, so there is nothing there to update.
    refused(/nothing to update/, "other.example.org", MAIN, WORDS, "update");
    dns(HAS_A, "A");
    serves("other.example.org", "<html>somebody's</html>");
    refused(
      /does not serve this preview/,
      "other.example.org",
      MAIN,
      WORDS,
      "update"
    );
  });
});

describe("the preview's deploy, when nothing is wrong", () => {
  it("makes a dry run unless it is told to go, and says the host, the Worker and the commit", () => {
    const { code, out } = run(ask());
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
    assert.equal(run(ask("go")).code, 0);
    assert.equal(
      wrangled(),
      `deploy --config trial/wrangler.app.jsonc --domain ${HOST}`
    );
  });

  it("puts a new version where this preview already is, when told to update and go", () => {
    live("old");
    assert.equal(run(ask("update", "go")).code, 0);
    assert.match(
      wrangled() ?? "",
      new RegExp(`^deploy --config \\S+/wrangler\\.jsonc --domain ${HOST}$`)
    );
  });

  it("deploys a first time with nothing live and nothing kept, as the built files are, and keeps that build", () => {
    const { code, out } = run(ask("go"));
    assert.equal(code, 0);
    assert.ok(out.includes("Keeps:   nothing before"));
    assert.equal(
      wrangled(),
      `deploy --config trial/wrangler.app.jsonc --domain ${HOST}`
    );
    assert.deepEqual(builds(path.join(dir, "uploaded-1")), [newId]);
    assert.deepEqual(builds(path.join(dir, "kept")), [newId]);
  });

  it("starts Wrangler with its sign-in and nothing else of the environment", () => {
    assert.equal(
      run(ask("go"), {
        CLOUDFLARE_ENV: "staging",
        WRANGLER_LOG: "debug",
        CF_PAGES: "1",
        CLOUDFLARE_API_TOKEN: "token-for-a-test",
        CLOUDFLARE_ACCOUNT_ID: "account-for-a-test"
      }).code,
      0
    );
    const seen = readFileSync(path.join(dir, "wrangler.env"), "utf8");
    assert.match(seen, /^CLOUDFLARE_API_TOKEN=token-for-a-test$/m);
    assert.match(seen, /^CLOUDFLARE_ACCOUNT_ID=account-for-a-test$/m);
    assert.doesNotMatch(
      seen,
      /CLOUDFLARE_ENV|WRANGLER_|CF_PAGES|PREVIEW_DEPLOY/
    );
  });

  it("refuses to go with a leftover PREVIEW_DEPLOY_REPO and a real Wrangler, 'update go' too, and npx is never called", () => {
    for (const args of [ask("go"), ask("update", "go")]) {
      const done = launch(args, { PREVIEW_DEPLOY_REPO: repo });
      assert.equal(done.code, 1);
      assert.match(
        done.err,
        /stand-in for the repository, the DNS or the request/
      );
      assert.deepEqual(reachedLive(), [], "the stand-in npx was called");
    }
    assert.equal(wrangled(), null);
  });

  it("refuses to go with a stand-in for the DNS or the request and a real Wrangler", () => {
    const { code, err } = run(ask("go"), {}, false);
    assert.equal(code, 1);
    assert.match(
      err,
      /stand-in for the repository, the DNS or the request, and a real Wrangler/
    );
    assert.equal(wrangled(), null);
    assert.deepEqual(reachedLive(), [], "the stand-in npx was called");
  });
});

describe("the preview's update keeps the build that is live beside the new one", () => {
  const upload = (n: number): string => path.join(dir, `uploaded-${String(n)}`);
  const all = (root: string, from = root): Record<string, string> =>
    Object.fromEntries(
      readdirSync(root, { withFileTypes: true }).flatMap((one) =>
        one.isDirectory()
          ? Object.entries(all(path.join(root, one.name), from))
          : [
              [
                path.relative(from, path.join(root, one.name)),
                readFileSync(path.join(root, one.name)).toString("base64")
              ]
            ]
      )
    );
  const pageOf = (n: number): string =>
    readFileSync(path.join(upload(n), "small/index.html"), "utf8");

  it("uploads a folder with both builds, the old build's files the same bytes as were kept, and the new pages", () => {
    const oldId = live("old");
    const before = all(path.join(kept(), "v", oldId));
    const { code, out } = run(ask("update", "go"));
    assert.equal(code, 0);
    assert.match(
      out,
      new RegExp(`Keeps:   build ${oldId} beside the new build ${newId}`)
    );
    assert.deepEqual(builds(upload(1)), [newId, oldId].sort());
    assert.deepEqual(all(path.join(upload(1), "v", oldId)), before);
    assert.deepEqual(
      all(path.join(upload(1), "v", newId)),
      all(path.join(repo, "cloudflare/trial/built-app/v", newId))
    );
    assert.ok(pageOf(1).includes(`v/${newId}/`));
    assert.ok(!pageOf(1).includes(oldId));
    const rules = readFileSync(path.join(upload(1), "_headers"), "utf8");
    assert.ok(
      rules.includes(`/v/${newId}/*`) && rules.includes(`/v/${oldId}/*`)
    );
    // The Worker's own settings are used with only the folder swapped.
    const settings = readFileSync(path.join(dir, "config-1"), "utf8");
    const real = readFileSync(
      path.join(REPO, "cloudflare/trial/wrangler.app.jsonc"),
      "utf8"
    );
    assert.equal(
      settings.replace(/"directory": "[^"]+"/, '"directory": "./built-app"'),
      real
    );
    // And what is kept for the next update is the new build alone.
    assert.deepEqual(builds(kept()), [newId]);
  });

  it("makes a dry run of the same, and keeps nothing new", () => {
    const oldId = live("old");
    assert.equal(run(ask("update")).code, 0);
    assert.deepEqual(builds(upload(1)), [newId, oldId].sort());
    assert.match(wrangled() ?? "", /--dry-run$/);
    assert.deepEqual(builds(kept()), [oldId]);
  });

  it("in two steps: first the old pages with both builds, and the old build stays kept; then the new pages", () => {
    const oldId = live("old");
    const first = run(ask("update", "stage", "go"));
    assert.equal(first.code, 0, first.err);
    assert.deepEqual(builds(upload(1)), [newId, oldId].sort());
    assert.ok(pageOf(1).includes(`v/${oldId}/`) && !pageOf(1).includes(newId));
    assert.deepEqual(
      builds(kept()),
      [oldId],
      "the pages are still the old ones, so the old build is still the live one"
    );
    assert.match(first.out, /First step done/);
    const second = run(ask("update", "go"));
    assert.equal(second.code, 0, second.err);
    assert.deepEqual(builds(upload(2)), [newId, oldId].sort());
    assert.ok(pageOf(2).includes(`v/${newId}/`) && !pageOf(2).includes(oldId));
    assert.deepEqual(builds(kept()), [newId]);
  });

  it("drops the oldest build at the third update", () => {
    const first = live("first");
    assert.equal(run(ask("update", "go")).code, 0);
    assert.deepEqual(builds(upload(1)), [newId, first].sort());
    // The second build is live now: its pages are what the host serves.
    const built = path.join(repo, "cloudflare/trial/built-app");
    const second = newId;
    serves(HOST, readFileSync(path.join(built, "index.html"), "utf8"));
    for (const camp of CAMPS) {
      serves(
        `${HOST}_${camp}`,
        readFileSync(path.join(built, camp, "index.html"), "utf8")
      );
    }
    const third = makeBuild(built, "third");
    filesOnline();
    assert.equal(run(ask("update", "go")).code, 0);
    assert.deepEqual(builds(upload(2)), [third, second].sort());
    assert.ok(!builds(upload(2)).includes(first));
    assert.deepEqual(builds(kept()), [third]);
  });

  it("stops with a sentence when the kept copy is missing, and Wrangler never starts", () => {
    live("old");
    rmSync(kept(), { recursive: true });
    refused(
      /There is no kept copy of the build that is live/,
      ...ask("update", "go")
    );
    refused(
      /There is no kept copy of the build that is live/,
      ...ask("update")
    );
  });

  it("stops with a sentence when a file of the kept copy was altered, or is missing, or is one more", () => {
    const oldId = live("old");
    const file = path.join(kept(), "v", oldId, "engine.wasm");
    const was = readFileSync(file);
    writeFileSync(file, "tampered");
    refused(/not the files that build was made of/, ...ask("update", "go"));
    writeFileSync(file, was);
    rmSync(file);
    refused(/not the files that build was made of/, ...ask("update", "go"));
    writeFileSync(file, was);
    writeFileSync(path.join(kept(), "v", oldId, "more.js"), "x");
    refused(/not the files that build was made of/, ...ask("update", "go"));
  });

  it("stops when the kept copy is not what is live: another build, or a page that differs", () => {
    const oldId = live("old");
    // Somebody put another build online since: the live page names it.
    const other = path.join(dir, "other");
    makeBuild(other, "somebody else's");
    serves(HOST, readFileSync(path.join(other, "index.html"), "utf8"));
    refused(
      new RegExp(
        `the live first page names build '[0-9a-f]{12}', and the kept copy is build ${oldId}`
      ),
      ...ask("update", "go")
    );
    // The same build is named, but a page is not the bytes that were kept.
    live("old");
    const page = path.join(kept(), "small/index.html");
    writeFileSync(page, `${readFileSync(page, "utf8")}<!-- changed -->`);
    refused(/not what the kept copy holds/, ...ask("update", "go"));
    assert.ok(oldId.length === 12);
  });

  it("refuses 'stage' on its own and on a first deploy, which has no old pages to stay", () => {
    refused(/'update stage'/, ...ask("stage", "go"));
    live("old");
    rmSync(kept(), { recursive: true });
    refused(/There is no kept copy/, ...ask("update", "stage", "go"));
  });

  it("puts the new pages online only when the new build's files answer there, unless 'onestep' is said", () => {
    live("old", false);
    refused(/new build's files are not online yet/, ...ask("update", "go"));
    refused(/new build's files are not online yet/, ...ask("update"));
    refused(/'update onestep'/, ...ask("onestep", "go"));
    refused(/two different ways/, ...ask("update", "stage", "onestep", "go"));
    // Said on purpose, the one-step update goes ahead, and the first step needs nothing online.
    assert.equal(run(ask("update", "stage")).code, 0);
    assert.equal(run(ask("update", "onestep", "go")).code, 0);
    assert.ok(pageOf(2).includes(`v/${newId}/`));
  });

  it("refuses a second update to the build that is already live", () => {
    live("old");
    assert.equal(run(ask("update", "stage", "go")).code, 0);
    assert.equal(run(ask("update", "go")).code, 0);
    // The new pages are what the host serves now, and the kept copy is the new build.
    const built = path.join(repo, "cloudflare/trial/built-app");
    serves(HOST, readFileSync(path.join(built, "index.html"), "utf8"));
    for (const camp of CAMPS) {
      serves(
        `${HOST}_${camp}`,
        readFileSync(path.join(built, camp, "index.html"), "utf8")
      );
    }
    const calls = wrangled();
    const again = run(ask("update", "go"));
    assert.equal(again.code, 1);
    assert.match(again.err, /already live/);
    assert.equal(wrangled(), calls, "Wrangler was not started again");
    assert.deepEqual(builds(kept()), [newId]);
  });
});

describe("the folder of the kept copy, judged before Wrangler starts, on every run", () => {
  const precious = (): string => {
    const folder = path.join(dir, "precious");
    mkdirSync(folder);
    writeFileSync(path.join(folder, "precious.txt"), "keep me");
    return folder;
  };
  const refusedWith = (keep: string, why: RegExp, ...args: string[]): void => {
    const { code, err } = run(args, { PREVIEW_KEEP: keep });
    assert.equal(code, 1, err);
    assert.match(err, why);
    assert.equal(wrangled(), null, "Wrangler must not start");
  };

  it("is never wiped by a first deploy, an update or a dry run when it holds something else", () => {
    const folder = precious();
    for (const args of [
      ask(),
      ask("go"),
      ask("update", "go"),
      ask("update", "stage")
    ]) {
      refusedWith(
        folder,
        /precious\.txt.*which is not part of a kept copy/,
        ...args
      );
      assert.equal(
        readFileSync(path.join(folder, "precious.txt"), "utf8"),
        "keep me"
      );
    }
  });

  it("refuses a relative path, the root, the home folder, a folder inside the repository, and a link to any", () => {
    const why = /must be a full path|root, the home folder or a repository/;
    refusedWith("kept", /must be a full path/, ...ask("go"));
    refusedWith("/", why, ...ask("go"));
    refusedWith(path.join(dir, "home"), why, ...ask("go"));
    refusedWith(path.join(repo, "cloudflare/trial/kept"), why, ...ask("go"));
    const link = path.join(dir, "link");
    symlinkSync(path.join(dir, "home"), link);
    refusedWith(link, why, ...ask("go"));
    refusedWith(`${link}/`, why, ...ask("go"));
  });

  it("refuses a link that leads nowhere, with nothing uploaded", () => {
    const link = path.join(dir, "hanging");
    symlinkSync(path.join(dir, "not-there"), link);
    refusedWith(link, /link that leads nowhere/, ...ask("go"));
    assert.equal(existsSync(path.join(dir, "not-there")), false);
  });

  it("takes a folder with a last slash and leaves one whole copy", () => {
    assert.equal(run(ask("go"), { PREVIEW_KEEP: `${kept()}/` }).code, 0);
    assert.deepEqual(builds(kept()), [newId]);
    assert.deepEqual(
      readdirSync(dir).filter((one) => one.startsWith("kept")),
      ["kept"]
    );
  });

  it("is judged also when keep-last.ts is run through a link to it", () => {
    const link = path.join(dir, "keep-last-link.ts");
    symlinkSync(path.join(REPO, "cloudflare/app/keep-last.ts"), link);
    const done = spawnSync(process.execPath, [link, "safe", "/"], {
      encoding: "utf8",
      timeout: 30_000,
      env: { PATH: "/usr/bin:/bin", HOME: path.join(dir, "home") }
    });
    assert.equal(done.status, 1, done.stderr);
    assert.match(done.stderr, /root, the home folder or a repository/);
  });
});
