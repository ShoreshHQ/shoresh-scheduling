/**
 * A sealed place for a test to start a script in, so a mistake in the script (or a planted one)
 * can never reach a real account (2026-12-26: a planted mistake let a test start the real Wrangler
 * with this Mac's real sign-in, and it uploaded to a live account).
 *
 * What the script sees:
 *  - HOME is an empty folder of its own, so no stored sign-in (sf, gh, wrangler, git, ssh) is there.
 *  - Its environment holds only a few plain variables copied from this Mac (COPIED) and the test's
 *    own switches, which must be named in PASSED: no SF_*, SFDX_*, GH_*, GITHUB_TOKEN, CLOUDFLARE_*.
 *    A test that passes any other name fails.
 *  - Its PATH is two folders: first one of stand-ins for every program that can reach an account or
 *    the network (sf, gh, git, curl, npx, wrangler, ...), then one of plain tools (bash, jq, grep,
 *    node, ...) linked from this Mac. Nothing else on this Mac's PATH is found.
 *
 * A stand-in writes down its call. Without a script from the test (`expect`) it fails with 99 and
 * the call counts as unexpected; `finish()` throws if there was one, so the test fails even when
 * the script swallowed the failure. A script given to `expect` may also exit 99 to say "unexpected".
 * `expectLocalGit()` lets git run only the short list LOCAL_GIT (and `remote get-url`); every other
 * git command, global option or `-c` setting is unexpected.
 * A script that calls a program by its full path (/opt/homebrew/bin/sf), or starts a login shell
 * (bash -l), would skip the stand-ins; sealed-run.test.js reads every script for both.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

/** Programs that can reach an account, the network or the keychain: each gets a stand-in. */
const STAND_INS = [
  ...["sf", "sfdx", "gh", "git", "curl", "wget", "npx", "npm", "pnpm", "yarn"],
  ...[
    "wrangler",
    "cargo",
    "rustup",
    "wasm-pack",
    "ssh",
    "scp",
    "sftp",
    "rsync"
  ],
  ...["nc", "open", "osascript", "security", "brew", "docker", "aws", "gcloud"],
  ...["az", "op", "pip", "pip3", "claude", "codex", "pkill", "killall"]
];
/** Plain tools linked in from this Mac, when it has them. */
const PLAIN = (
  "bash sh env cat grep egrep fgrep sed awk tr head tail sort uniq wc dirname basename mkdir rm " +
  "rmdir cp mv ls date sleep jq mktemp tee tar printf cut xargs ps pgrep touch chmod ln readlink " +
  "realpath find expr true false id uname stat diff cmp seq node tput gzip gunzip nice nohup " +
  "which test mkfifo shasum md5 base64 hostname paste comm join fold rev od xxd install du df pwd kill lsof whoami tty sysctl vm_stat sw_vers split unlink cksum sum nl expand unexpand column printenv uuidgen stty tac"
).split(" ");
/** The only variables copied from this Mac: where to put temporary files, and plain locale. */
const COPIED = ["TMPDIR", "LANG", "LC_ALL", "TZ"];
/**
 * The only variables a test may pass to `env()`: its own switches for its stand-ins and scripts,
 * never a sign-in. Anything else throws, so a new name is a decision made here.
 */
const PASSED = new RegExp(
  "^(STATE|FAKE|LOG|INSIDE|PORT|TMPDIR|DELETE_REMOVES|LINKED|NEW_NAMESPACE|REGISTRY_FAILS|" +
    "NAMESPACE|NAMESPACE_FAILS|ORG_MISSING|STALE_FIRST|ALLOW_UNTRIED|BASE_REF|HEAD_REF|" +
    "RUNNER_TEMP|GITHUB_ACTIONS|GITHUB_REPOSITORY|GITHUB_EVENT_NAME|GITHUB_OUTPUT|GITHUB_REF|GITHUB_SHA|GITHUB_RUN_ATTEMPT|" +
    "GITHUB_STEP_SUMMARY|SEAT_BOARDS|RESULT_(BOARDS|DIFF|MUTANTS)|(WAIT|PROOF|MISTAKES|STANDIN)_[A-Z_]+)$"
);
/** The first places a plain tool is looked for, so a wrapper early on this Mac's PATH is not linked. */
const SYSTEM_DIRS = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];
/** The only git commands a test may run: they read or write the local folder and nothing else. */
const LOCAL_GIT =
  "init add commit status diff rev-parse ls-files log show archive apply update-ref switch mv rm";

function find(name) {
  const dirs = [...SYSTEM_DIRS, ...(process.env.PATH || "").split(":")];
  for (const dir of dirs) {
    const file = path.join(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {
      // not here
    }
  }
  return null;
}

function createSeal() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sealed-"));
  const home = path.join(root, "home");
  const standIns = path.join(root, "standins");
  const handlers = path.join(root, "handlers");
  const plain = path.join(root, "plain");
  for (const dir of [home, standIns, handlers, plain]) fs.mkdirSync(dir);
  const calls = path.join(root, "calls");
  const unexpected = path.join(root, "unexpected");
  fs.writeFileSync(calls, "");
  fs.writeFileSync(unexpected, "");

  for (const name of STAND_INS) {
    // The folder is written into the script: the test's environment cannot lose it.
    fs.writeFileSync(
      path.join(standIns, name),
      `#!/bin/bash
echo ${JSON.stringify(name)} "$*" >> ${JSON.stringify(calls)}
if [ -x ${JSON.stringify(path.join(handlers, name))} ]; then
  ${JSON.stringify(path.join(handlers, name))} "$@"; rc=$?
  [ "$rc" = 99 ] && echo ${JSON.stringify(name)} "$*" >> ${JSON.stringify(unexpected)}
  exit "$rc"
fi
echo ${JSON.stringify(name)} "$*" >> ${JSON.stringify(unexpected)}
echo "sealed test: nobody expected a call to ${name} $*" >&2
exit 99
`,
      { mode: 0o755 }
    );
  }
  for (const name of PLAIN) {
    const real = find(name);
    if (real) fs.symlinkSync(real, path.join(plain, name));
  }

  const lines = (file) =>
    fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
  const seal = {
    root,
    home,
    /** The stand-in for `name` runs this script (with a #! line). It may exit 99: "unexpected". */
    expect(name, script) {
      if (!STAND_INS.includes(name)) throw new Error(`no stand-in for ${name}`);
      fs.writeFileSync(path.join(handlers, name), script, { mode: 0o755 });
    },
    /** A plain tool (sleep, date) replaced by this script, for a test that must control it. */
    replace(name, script) {
      fs.rmSync(path.join(plain, name), { force: true });
      fs.writeFileSync(path.join(plain, name), script, { mode: 0o755 });
    },
    /** git on local folders only: the short list LOCAL_GIT (and `remote get-url`); all else is unexpected. */
    expectLocalGit() {
      const git = find("git");
      seal.expect(
        "git",
        `#!/bin/bash
no() { echo "sealed test: git $*" >&2; exit 99; }
for a in "$@"; do case "$a" in --remote*|--upload-pack*|--exec*) no "$@" ;; esac; done
args=("$@")
while [ $# -gt 0 ]; do
  case "$1" in
    -C) shift 2 ;;
    -c) case "$2" in user.name=*|user.email=*|core.hooksPath=*|core.quotePath=*) shift 2 ;; *) no "\${args[@]}" ;; esac ;;
    -*) no "\${args[@]}" ;;
    remote) [ "$2" = get-url ] || no "\${args[@]}"; break ;;
    ${LOCAL_GIT.split(" ").join("|")}) break ;;
    *) no "\${args[@]}" ;;
  esac
done
[ $# -gt 0 ] || no "\${args[@]}"
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND=false
exec ${JSON.stringify(git)} "\${args[@]}"
`
      );
    },
    /** The environment for the script: the sealed one, plus `extra` (only names in PASSED). */
    env(extra = {}) {
      const env = {};
      for (const k of COPIED) if (process.env[k]) env[k] = process.env[k];
      for (const [k, v] of Object.entries(extra)) {
        if (v === undefined) continue;
        if (!PASSED.test(k)) throw new Error(`a sealed test may not pass ${k}`);
        env[k] = v;
      }
      return {
        ...env,
        HOME: home,
        PATH: `${standIns}:${plain}`
      };
    },
    calls: () => lines(calls),
    unexpected: () => lines(unexpected),
    /** Throws if any call was unexpected; always removes the folder. Call after the script ended. */
    finish() {
      const bad = lines(unexpected);
      fs.rmSync(root, { recursive: true, force: true });
      if (bad.length) {
        throw new Error(`calls nobody expected:\n${bad.join("\n")}`);
      }
    }
  };
  return seal;
}

module.exports = { createSeal, STAND_INS };
