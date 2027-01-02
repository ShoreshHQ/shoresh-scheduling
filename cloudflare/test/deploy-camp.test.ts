/**
 * Putting a made-up camp's Shoresh online, checking it and taking it down
 * (skills/install-cloudflare). Cloudflare, DNS and the address are stand-ins: nothing here touches
 * the network or an account.
 *
 * The scripts take no setting that says where the repository or wrangler is. Each test copies them
 * into a made-up repository and runs the copy, so every path they can work out ends inside that
 * folder, whatever is taken out of them. (2025-12-25: a test of the preview's script, with one
 * guard taken out, ran the real wrangler and made a real Worker.)
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

const REPO = path.resolve(import.meta.dirname, "../..");
const SKILL = path.join(REPO, "skills/install-cloudflare");
const SCRIPTS = [
  "lib.sh",
  "deploy-camp.sh",
  "take-down.sh",
  "check-camp.sh",
  "camp-settings.sh"
];
const READERS = ["camp-file.mjs", "camp-settings.mjs"];

let dir: string;
let repo: string;
/** A camp file saved today, outside the code: what an update is given. */
let copy: string;

/**
 * This computer's day, as Save Camp File puts it in a file's name. Asked outside this process, whose
 * zone may not be the computer's.
 */
const today = (): string =>
  spawnSync("date", ["+%Y-%m-%d"], {
    env: environment(),
    encoding: "utf8",
    timeout: 30_000
  }).stdout.trim();
const MADE_UP_CAMP = {
  seasons: [{ setup: { season: { name: "Made-up Summer" } } }],
  schedules: [{}, {}]
};
/** A camp file as Shoresh prints one (camp-file.test.ts holds the reader to a real one). */
const campFileText = (camp: unknown = MADE_UP_CAMP): string => {
  const rows = [
    { kind: "campers", id: "1", row: { name: "Made-up Child" } },
    { kind: "campers", id: "2", row: { name: "Other Child" } },
    { kind: "campNamed", id: "n", row: { name: "Made-up Camp Name" } }
  ];
  const print = createHash("sha256")
    .update(JSON.stringify([1, camp, rows]))
    .digest("hex");
  return JSON.stringify({ format: "camp-file", form: 1, print, camp, rows });
};
const saved = (name: string, text = campFileText()): string => {
  const file = path.join(dir, name);
  writeFileSync(file, text);
  return file;
};
const aged = (file: string): string => {
  const then = new Date(Date.now() - 50 * 60 * 60_000);
  utimesSync(file, then, then);
  return file;
};

const put = (file: string, text: string, runs = false): void => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  if (runs) {
    chmodSync(file, 0o755);
  }
};
/** A program that only writes down how it was called. */
const standIn = (file: string, body: string): void => {
  put(file, `#!/bin/sh\n${body}\n`, true);
};
const note = (name: string): string =>
  `echo "${name} $*" >> "${dir}/calls.log"`;
const calls = (): string[] => {
  const file = path.join(dir, "calls.log");
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
};
/** The only environment any script gets: no sign-in, no Cloudflare setting, stand-ins first. */
const environment = (): Record<string, string> => ({
  PATH: `${path.join(dir, "bin")}:/usr/bin:/bin`,
  HOME: path.join(dir, "home"),
  // The real turn-taking script, with a lock of the test's own: never this Mac's.
  HEAVY_LOCK: path.join(dir, "heavy"),
  HEAVY_POLL: "0.1"
});
const sh = (
  script: string,
  args: readonly string[] = [],
  /** What a person may have set: a made-up account id or API token, never a real one. */
  also: Readonly<Record<string, string>> = {}
): { code: number; out: string } => {
  const done = spawnSync("sh", [script, ...args], {
    cwd: repo,
    env: { ...environment(), ...also },
    encoding: "utf8",
    timeout: 30_000
  });
  return { code: done.status ?? -1, out: done.stdout + done.stderr };
};
const script = (name: string): string =>
  path.join(repo, "skills/install-cloudflare", name);
const run = (name: string, ...args: string[]): { code: number; out: string } =>
  sh(script(name), args);

/**
 * Wrangler, at the only place the scripts look for it: inside the made-up repository. It behaves as
 * wrangler 4.177.0's source does where the scripts depend on it: an error goes to stderr and ends
 * with the path of a log file that is new each time; `whoami --json` ends 1 when signed out; several
 * accounts and none named is an error; an upload keeps the settings made before (`keep_vars`); and
 * a question it asks with no keyboard is answered for it. What it holds is in `worker.json`.
 */
const fakeWrangler = (): string => `
const { appendFileSync, existsSync, fstatSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const args = process.argv.slice(2);
const dir = ${JSON.stringify(dir)};
appendFileSync(dir + "/calls.log", "wrangler " + args.join(" ") + "\\n");
const there = (name) => existsSync(dir + "/" + name);
const read = (name) => JSON.parse(readFileSync(dir + "/" + name, "utf8"));
const fail = (message) => {
  const stamp = new Date().toISOString().replaceAll(":", "-") + "-" + process.pid;
  process.stderr.write("\\n[ERROR] " + message + "\\n\\nLogs were written to \\"" + dir + "/logs/wrangler-" + stamp + ".log\\"\\n");
  process.exit(1);
};
const accounts = there("accounts.json") ? read("accounts.json") : [{ id: "a".repeat(32), name: "Made-up Camp" }];
appendFileSync(dir + "/keyboard.log", (fstatSync(0).isCharacterDevice() ? "none" : "there") + "\\n");
// The account, in wrangler's order: the settings file, the variable, the one it remembers.
const config = args.includes("--config") ? args[args.indexOf("--config") + 1] : "wrangler.jsonc";
const inFile = existsSync(config) ? /^\\s*"account_id"\\s*:\\s*"([^"]*)"/m.exec(readFileSync(config, "utf8")) : null;
const remembered = there("remembered") ? readFileSync(dir + "/remembered", "utf8") : undefined;
const named = (inFile && inFile[1]) || process.env.CLOUDFLARE_ACCOUNT_ID || remembered;
if (args[0] === "whoami") {
  if (args.includes("--json")) {
    if (there("signed-out")) {
      console.log(JSON.stringify({ loggedIn: false }));
      process.exit(1);
    }
    console.log(JSON.stringify({ loggedIn: true, authType: "OAuth Token", email: "someone@example.org", accounts }, null, 2));
  } else {
    console.log(there("signed-out") ? "You are not authenticated." : accounts.map((one) => one.name + " " + one.id).join("\\n"));
  }
  process.exit(0);
}
appendFileSync(dir + "/accounts-used.log", args[0] + " " + (named || "none") + "\\n");
if (there("account-fails")) fail("Authentication error [code: 10000]");
if (accounts.length > 1 && !named) fail("More than one account available but unable to select one in non-interactive mode.");
const worker = there("worker.json") ? read("worker.json") : null;
const absent = () => fail("A request to the Cloudflare API failed.\\n\\n  This Worker does not exist on your account. [code: 10007]");
if (args[0] === "deployments") {
  if (!worker) absent();
  console.log(JSON.stringify({ versions: [{ version_id: worker.version, percentage: 100 }] }, null, 2));
}
if (args[0] === "versions") {
  if (!worker) absent();
  const bindings = Object.entries(worker.vars).map(([name, text]) => ({ name, text, type: "plain_text" }));
  for (const name of worker.secrets || []) bindings.push({ name, type: "secret_text" });
  console.log(JSON.stringify({ id: args[2], resources: { bindings } }, null, 2));
}
if (args[0] === "deploy") {
  appendFileSync(dir + "/deploy-env.log", JSON.stringify(process.env) + "\\n");
  if (there("deploy-fails")) fail("The upload failed.");
  if (there("deploy-declined")) process.exit(0);
  const vars = { ...(worker ? worker.vars : {}) };
  args.forEach((arg, at) => {
    if (args[at - 1] === "--var") vars[arg.slice(0, arg.indexOf(":"))] = arg.slice(arg.indexOf(":") + 1);
  });
  writeFileSync(dir + "/worker.json", JSON.stringify({ version: "v" + Date.now() + "-" + process.pid, vars }));
}
// What can happen between an upload or a delete and the look after it.
if (args[0] === "deploy" || args[0] === "delete") {
  if (there("then-signed-out")) writeFileSync(dir + "/signed-out", "");
  if (there("then-account-fails")) writeFileSync(dir + "/account-fails", "");
}
if (args[0] === "delete") {
  if (there("delete-fails")) fail("The delete failed.");
  if (there("delete-declined")) process.exit(0);
  rmSync(dir + "/worker.json", { force: true });
}
`;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(path.join(tmpdir(), "deploy-camp-")));
  repo = path.join(dir, "repo");
  mkdirSync(path.join(dir, "home"));
  const bin = path.join(dir, "bin");
  for (const name of ["npx", "wrangler"]) {
    standIn(path.join(bin, name), `${note(name)}; exit 1`);
  }
  standIn(
    path.join(bin, "npm"),
    `${note("npm")}; env > "${dir}/build-env.log"; [ ! -e "${dir}/during-build" ] || . "${dir}/during-build"`
  );
  // Whatever a script hands to `env` on its command line is what others could read in `ps`.
  standIn(
    path.join(bin, "env"),
    `echo "$*" >> "${dir}/env-args.log"; exec /usr/bin/env "$@"`
  );
  // dig: NXDOMAIN, or what a test put in `dns`.
  standIn(
    path.join(bin, "dig"),
    `${note("dig")}; [ -e "${dir}/dig-fails" ] && exit 9; if [ -e "${dir}/dns" ]; then cat "${dir}/dns"; else echo ";; ->>HEADER<<- opcode: QUERY, status: NXDOMAIN, id: 1"; fi`
  );
  // curl: nothing answers, unless a test put an answer in `answer` ("<code> <redirect>").
  standIn(
    path.join(bin, "curl"),
    `${note("curl")}; case "$*" in *https://one.one.one.one/) [ ! -e "${dir}/doh-fails" ] || exit 6; exit 0 ;; esac; [ -e "${dir}/answer" ] || exit 6; cat "${dir}/answer"`
  );
  symlinkSync(process.execPath, path.join(bin, "node"));
  put(
    path.join(repo, "cloudflare/node_modules/wrangler/bin/wrangler.js"),
    fakeWrangler()
  );
  // The build and the turn it needs are the real scripts: only the compiler is a stand-in.
  for (const file of [
    "core/build-wasm.sh",
    "skills/helper-brief/heavy-lock.sh"
  ]) {
    put(
      path.join(repo, file),
      readFileSync(path.join(REPO, file), "utf8"),
      true
    );
  }
  standIn(path.join(bin, "cargo"), note("cargo"));
  standIn(path.join(bin, "rustc"), `echo "${dir}/sysroot"`);
  put(
    path.join(repo, "cloudflare/wrangler.jsonc"),
    readFileSync(path.join(REPO, "cloudflare/wrangler.jsonc"), "utf8")
  );
  copy = saved(`Camp ${today()}.camp`);
  for (const name of [...SCRIPTS, ...READERS]) {
    const from = path.join(SKILL, name);
    if (existsSync(from)) {
      put(script(name), readFileSync(from, "utf8"));
    }
  }
  put(
    path.join(repo, ".gitignore"),
    "cloudflare/node_modules\ncloudflare/.wrangler\n.env*\n.dev.vars*\n"
  );
  for (const args of [
    ["init", "-q"],
    ["add", "-A"],
    [
      ...["-c", "user.name=t", "-c", "user.email=t@example.org"],
      ...["commit", "-qm", "c"]
    ]
  ]) {
    const done = spawnSync("git", ["-C", repo, ...args], {
      env: environment(),
      encoding: "utf8",
      timeout: 30_000
    });
    assert.equal(done.status, 0, done.stderr);
  }
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("a test can't reach the real wrangler", () => {
  it("has no sign-in, no Cloudflare setting and no wrangler or npx but the stand-ins", () => {
    const env = environment();
    assert.deepEqual(Object.keys(env), [
      "PATH",
      "HOME",
      "HEAVY_LOCK",
      "HEAVY_POLL"
    ]);
    assert.ok(env["HEAVY_LOCK"]?.startsWith(dir));
    assert.deepEqual(readdirSync(env["HOME"] ?? ""), []);
    for (const folder of (env["PATH"] ?? "").split(":")) {
      for (const name of ["wrangler", "npx"]) {
        if (folder !== path.join(dir, "bin")) {
          assert.ok(!existsSync(path.join(folder, name)), `${folder}/${name}`);
        }
      }
    }
  });

  it("every way a script could name wrangler ends at a stand-in", () => {
    const probe = script("probe.sh");
    put(
      probe,
      'repo="$(cd "$(dirname "$0")/../.." && pwd -P)"\necho "repo $repo"\nwrangler a\nnpx wrangler b\nnode "$repo/cloudflare/node_modules/wrangler/bin/wrangler.js" c\n'
    );
    const { out } = sh(probe);
    assert.ok(out.includes(`repo ${repo}\n`), out);
    assert.deepEqual(calls(), ["wrangler a", "npx wrangler b", "wrangler c"]);
  });
});

const HOST = "camp.example.org";
const SCRIPT_NAME = "skills/install-cloudflare/deploy-camp.sh";
const INSTALL = "c".repeat(32);
const RUNNING = "d".repeat(40);
const TWO = [
  { id: "a".repeat(32), name: "Made-up Camp" },
  { id: "b".repeat(32), name: "Somebody Else" }
];
const says = (name: string, text = ""): void => {
  writeFileSync(path.join(dir, name), text);
};
const unsay = (name: string): void => {
  rmSync(path.join(dir, name), { force: true });
};
const logged = (name: string): string[] => {
  const file = path.join(dir, name);
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
};
/** A Shoresh already in the account, as an earlier run left it. */
const installed = (vars: Record<string, string> = {}): void => {
  says(
    "worker.json",
    JSON.stringify({
      version: "v0",
      vars: {
        SCHEDULER_INSTALL: INSTALL,
        SCHEDULER_COMMIT: RUNNING,
        SCHEDULER_ADDRESS: HOST,
        ...vars
      }
    })
  );
};
/** A Worker of the same name that somebody else put there. */
const somebodys = (): void => {
  says("worker.json", JSON.stringify({ version: "v0", vars: {} }));
};
/** The calls that change something: the build and wrangler's upload or delete. */
const changes = (): string[] =>
  calls().filter((call) =>
    /^(cargo|npm|wrangler deploy|wrangler delete)( |$)/.test(call)
  );
const uploads = (): string[] =>
  calls().filter((call) => call.startsWith("wrangler deploy "));
const codeIn = (out: string): string =>
  / go ([0-9a-f]{8})'/.exec(out)?.[1] ?? assert.fail(`no code in:\n${out}`);
/** The look, then the same with the code it printed, as after the person's yes. */
const go = (
  name: string,
  first: string,
  also: Readonly<Record<string, string>> = {}
): { code: number; out: string } => {
  const words =
    name === "deploy-camp.sh" && first === "update" ? [first, copy] : [first];
  const look = sh(script(name), words, also);
  assert.equal(look.code, 2, look.out);
  return sh(script(name), [...words, "go", codeIn(look.out)], also);
};
const stopped = (why: RegExp, ...args: string[]): void => {
  const { code, out } = run("deploy-camp.sh", ...args);
  assert.equal(code, 1, out);
  assert.match(out, /^STOPPED: .+ Next: .+/m);
  assert.match(out, why);
  assert.deepEqual(changes(), [], out);
};
const commit = (file: string, text: string): void => {
  put(path.join(repo, file), text);
  for (const args of [
    ["add", "-A"],
    [
      ...["-c", "user.name=t", "-c", "user.email=t@example.org"],
      ...["commit", "-qm", "d"]
    ]
  ]) {
    const done = spawnSync("git", ["-C", repo, ...args], {
      env: environment(),
      timeout: 30_000
    });
    assert.equal(done.status, 0);
  }
};
const uploadedWith = (): Record<string, string> =>
  JSON.parse(logged("deploy-env.log").at(-1) ?? "{}") as Record<string, string>;

describe("a whole first install, against wrangler as it behaves", () => {
  it("looks, goes on the person's yes, uploads and checks", () => {
    const look = run("deploy-camp.sh", HOST);
    assert.equal(look.code, 2, look.out);
    assert.match(look.out, /no Worker called camp-scheduling/);
    const done = run("deploy-camp.sh", HOST, "go", codeIn(look.out));
    assert.equal(done.code, 0, done.out);
    assert.match(
      done.out,
      /^DONE: uploaded to https:\/\/camp\.example\.org\./m
    );
    assert.equal(uploads().length, 1);
    const sent = /check-camp\.sh camp\.example\.org ([0-9a-f]{40})'/.exec(
      done.out
    );
    assert.ok(sent, done.out);
    standIn(
      path.join(dir, "bin/curl"),
      `case "$1" in --version) echo "curl 8.7.1" ;; *) for last; do :; done; case "$last" in http://*) printf 000 ;; *) printf '503||${sent[1] ?? ""}' ;; esac ;; esac`
    );
    const checked = run("check-camp.sh", HOST, sent[1] ?? "");
    assert.equal(checked.code, 2, checked.out);
    assert.match(checked.out, /version: commit [0-9a-f]{40} answered/);
  });
});

describe("the account it works in", () => {
  it("is named to the person, and named to every call", () => {
    const done = go("deploy-camp.sh", HOST);
    assert.equal(done.code, 0, done.out);
    const look = run("deploy-camp.sh", "update", copy);
    assert.match(look.out, /^Account: Made-up Camp/m);
    assert.doesNotMatch(look.out, /someone@example\.org/);
    for (const used of logged("accounts-used.log")) {
      assert.ok(used.endsWith(` ${"a".repeat(32)}`), used);
    }
  });

  it("needs the person when there are several and none is chosen, or stops at one that isn't theirs", () => {
    says("accounts.json", JSON.stringify(TWO));
    const { code, out } = run("deploy-camp.sh", HOST);
    assert.equal(code, 2, out);
    assert.match(out, /several accounts/);
    assert.match(out, new RegExp(`${"b".repeat(32)} Somebody Else`));
    assert.deepEqual(changes(), []);
    const wrong = sh(script("deploy-camp.sh"), [HOST], {
      CLOUDFLARE_ACCOUNT_ID: "e".repeat(32)
    });
    assert.equal(wrong.code, 1, wrong.out);
    assert.match(wrong.out, /isn't one this sign-in can use/);
    const chosen = sh(script("deploy-camp.sh"), [HOST], {
      CLOUDFLARE_ACCOUNT_ID: "b".repeat(32)
    });
    assert.match(chosen.out, /^Account: Somebody Else/m);
  });

  it("is what the go-ahead is for: another account takes a new look", () => {
    says("accounts.json", JSON.stringify(TWO));
    const [first, second] = TWO.map((one) => ({
      CLOUDFLARE_ACCOUNT_ID: one.id
    }));
    const look = sh(script("deploy-camp.sh"), [HOST], first);
    const done = sh(
      script("deploy-camp.sh"),
      [HOST, "go", codeIn(look.out)],
      second
    );
    assert.equal(done.code, 1, done.out);
    assert.match(done.out, /doesn't fit/);
    assert.deepEqual(changes(), []);
  });
});

/** Every name a script gives a value of its own: none may be the person's to fill. */
const own = (file: string): string[] => {
  const text = readFileSync(path.join(SKILL, file), "utf8").replace(
    /^\s*#.*$/gm,
    ""
  );
  return [
    ...text.matchAll(
      /(?:^|;|&&|\|\||\{|\)|\bthen|\belse)[ \t]*([a-z_][a-z0-9_]*)=/gm
    ),
    ...text.matchAll(/\bfor ([a-z_][a-z0-9_]*) in\b/g)
  ].map((found) => found[1] ?? "");
};
const cleared = (file: string): string[] =>
  [
    ...readFileSync(path.join(SKILL, file), "utf8")
      .replace(/\\\n/g, " ")
      .matchAll(/^unset ([a-z_ 0-9]+)$/gm)
  ].flatMap((found) => (found[1] ?? "").trim().split(/\s+/));
const NAMES = [...new Set(SCRIPTS.flatMap(own))];

describe("a name already set in the person's shell", () => {
  it("is cleared by each script before it uses it", () => {
    for (const file of [
      "deploy-camp.sh",
      "take-down.sh",
      "lib.sh",
      "camp-settings.sh"
    ]) {
      const lib = cleared("lib.sh");
      assert.deepEqual(
        own(file).filter((name) => !lib.includes(name)),
        [],
        file
      );
    }
    const check = cleared("check-camp.sh");
    assert.deepEqual(
      own("check-camp.sh").filter((name) => !check.includes(name)),
      []
    );
    assert.ok(NAMES.includes("account_id") && NAMES.includes("cf_token"));
  });

  it("changes nothing: the right account, and the token only with wrangler", () => {
    const also = {
      ...Object.fromEntries(NAMES.map((name) => [name, "b".repeat(32)])),
      CLOUDFLARE_API_TOKEN: "made-up-token"
    };
    const done = go("deploy-camp.sh", HOST, also);
    assert.equal(done.code, 0, done.out);
    assert.equal(uploadedWith()["CLOUDFLARE_API_TOKEN"], "made-up-token");
    assert.ok(!logged("build-env.log").join("\n").includes("made-up-token"));
    for (const used of logged("accounts-used.log")) {
      assert.ok(used.endsWith(` ${"a".repeat(32)}`), used);
    }
  });
});

describe("what wrangler is run with", () => {
  it("is one settings file, named on every call, and no keyboard", () => {
    installed();
    assert.equal(go("deploy-camp.sh", "update").code, 0);
    assert.equal(go("take-down.sh", "camp-scheduling").code, 0);
    for (const call of calls().filter((one) => one.startsWith("wrangler "))) {
      assert.match(call, / --config wrangler\.jsonc$/);
    }
    assert.deepEqual([...new Set(logged("keyboard.log"))], ["none"]);
  });
});

describe("the deploy script stops", () => {
  it("at a Worker named camp-scheduling that this skill didn't put there", () => {
    somebodys();
    stopped(/this skill did not put there/, HOST);
    stopped(/this skill did not put there/, "update", copy);
    stopped(/this skill did not put there/, "update", copy, "go", "00000000");
  });

  it("after looking, needing the person, with nothing built or uploaded", () => {
    const { code, out } = run("deploy-camp.sh", HOST);
    assert.equal(code, 2, out);
    assert.match(
      out,
      /upload a new Worker, camp-scheduling, at https:\/\/camp\.example\.org/
    );
    assert.match(out, /Build: +commit [0-9a-f]{40}/);
    assert.match(out, /Nothing was uploaded/);
    assert.match(out, /^NEEDS YOU: .+ Next: .+ go [0-9a-f]{8}'/m);
    assert.deepEqual(changes(), []);
  });

  it("when the go-ahead code is made up, used, old, or for something else", () => {
    const fits = /doesn't fit what is here now/;
    stopped(fits, HOST, "go", "00000000");
    const look = (address = HOST): string =>
      codeIn(run("deploy-camp.sh", address).out);
    let code = look();
    stopped(fits, HOST, "go", "00000000");
    // A wrong guess uses it up.
    stopped(fits, HOST, "go", code);
    code = look();
    stopped(fits, "other.example.org", "go", code);
    code = look();
    installed();
    stopped(fits, HOST, "go", code);
    unsay("worker.json");
    code = look();
    commit("note.txt", "another build");
    stopped(fits, HOST, "go", code);
    code = look();
    const kept = path.join(repo, "cloudflare/.wrangler/go-ahead");
    const old = new Date(Date.now() - 61 * 60_000);
    utimesSync(kept, old, old);
    stopped(fits, HOST, "go", code);
    code = look();
    assert.equal(run("deploy-camp.sh", HOST, "go", code).code, 0);
    assert.match(run("deploy-camp.sh", HOST, "go", code).out, /STOPPED/);
    assert.equal(uploads().length, 1);
  });

  for (const [what, change, why] of [
    [
      "the address got a DNS record",
      `echo ";; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1" > "$D/dns"; echo "x. 300 IN A 192.0.2.1" >> "$D/dns"`,
      /already has a DNS record/
    ],
    [
      "something began answering",
      `echo "200 " > "$D/answer"`,
      /already answers/
    ],
    ["the sign-in ended", `: > "$D/signed-out"`, /isn't signed in/],
    [
      "another account appeared",
      `echo '[{"id":"${"e".repeat(32)}","name":"Another"}]' > "$D/accounts.json"`,
      /changed while it was building/
    ],
    [
      "a Worker appeared that isn't ours",
      `echo '{"version":"v9","vars":{}}' > "$D/worker.json"`,
      /did not put there/
    ],
    [
      "a Shoresh appeared",
      `echo '{"version":"v9","vars":{"SCHEDULER_INSTALL":"${"c".repeat(32)}","SCHEDULER_ADDRESS":"${HOST}"}}' > "$D/worker.json"`,
      /changed while it was building/
    ],
    ["the code got a change", `: > "$R/stray.txt"`, /changes of its own/],
    [
      "another commit was checked out",
      `git -C "$R" -c user.name=t -c user.email=t@example.org commit -qm e --allow-empty`,
      /changed while it was building/
    ]
  ] as const) {
    it(`right before the upload, when ${what} while it was building`, () => {
      says("during-build", `D="${dir}"\nR="${repo}"\n${change}\n`);
      const done = go("deploy-camp.sh", HOST);
      assert.notEqual(done.code, 0, done.out);
      assert.match(done.out, why);
      assert.deepEqual(uploads(), [], done.out);
    });
  }

  it("at a new address for a Shoresh that has one", () => {
    installed();
    // It may hold a camp's records: a refusal of its own (3), whose way on keeps them.
    const { code, out } = run("deploy-camp.sh", "new.example.org");
    assert.equal(code, 3, out);
    assert.match(out, /^STOPPED: .+ Next: .+/m);
    assert.match(out, /already has the address https:\/\/camp\.example\.org/);
    assert.match(out, /SCHEDULER_ADDRESS in Cloudflare's dashboard/);
    assert.deepEqual(changes(), [], out);
    assert.doesNotMatch(out, /taken? (it )?down|take-down|remove\.md|delet/i);
  });

  it("when the version live changed after the look", () => {
    installed();
    const code = codeIn(run("deploy-camp.sh", "update", copy).out);
    const worker = path.join(dir, "worker.json");
    put(worker, readFileSync(worker, "utf8").replace('"v0"', '"v1"'));
    stopped(/doesn't fit what is here now/, "update", copy, "go", code);
  });

  it("for an account named in the settings file, which wrangler puts first", () => {
    installed();
    commit(
      "cloudflare/wrangler.jsonc",
      `{\n  "name": "camp-scheduling",\n  "account_id": "${"b".repeat(32)}"\n}\n`
    );
    stopped(/account_id/, "update", copy);
    stopped(/account_id/, HOST);
  });

  it("for words it doesn't know, and anything but a name under a domain", () => {
    stopped(/aren't words this knows/);
    stopped(/aren't words this knows/, HOST, "go");
    stopped(/aren't words this knows/, HOST, "yes", "1");
    stopped(/aren't words this knows/, HOST, "go", "");
    for (const address of [
      "Camp.example.org",
      "https://camp.example.org",
      "camp.example.org/",
      "camp.example.org\nx",
      "camp example.org"
    ]) {
      stopped(/character that is not/, address);
    }
    for (const address of ["", "go", "example.org", "camp..example.org"]) {
      stopped(/not a name under a domain/, address);
    }
    stopped(/site's www/, "www.example.org");
    stopped(/workers\.dev/, "camp.someone.workers.dev");
  });

  it("for a tree with changes, a settings file wrangler would read, another name or no wrangler", () => {
    put(path.join(repo, "stray.txt"), "x");
    stopped(/changes of its own/, HOST);
    unsay("repo/stray.txt");
    for (const file of [".env", ".env.other", ".dev.vars"]) {
      put(path.join(repo, "cloudflare", file), "A=b");
      stopped(/wrangler would read it/, HOST);
      unsay(`repo/cloudflare/${file}`);
    }
    commit("cloudflare/wrangler.jsonc", '{\n  "name": "week-builder"\n}\n');
    stopped(/name in cloudflare\/wrangler\.jsonc is 'week-builder'/, HOST);
    commit("cloudflare/wrangler.jsonc", '{\n  "name": "camp-scheduling"\n}\n');
    unsay("repo/cloudflare/node_modules/wrangler/bin/wrangler.js");
    stopped(/wrangler isn't installed/, HOST);
  });

  it("for a first install where the address is in use, or that can't be told", () => {
    const status = (name: string, answer = ""): void => {
      says(
        "dns",
        `;; ->>HEADER<<- opcode: QUERY, status: ${name}, id: 1\n${answer}`
      );
    };
    status("NOERROR", "camp.example.org. 300 IN A 192.0.2.1\n");
    stopped(/already has a DNS record/, HOST);
    status("SERVFAIL");
    stopped(/answered 'SERVFAIL'/, HOST);
    says("dns", "nothing readable\n");
    stopped(/answered 'nothing readable'/, HOST);
    unsay("dns");
    says("dig-fails");
    stopped(/couldn't be read/, HOST);
    unsay("dig-fails");
    says("answer", "200 ");
    stopped(/something already answers/, HOST);
    unsay("answer");
    standIn(
      path.join(dir, "bin/curl"),
      `case "$*" in *https://one.one.one.one/) exit 0 ;; esac; exit 35`
    );
    stopped(/doesn't say nothing is there/, HOST);
  });

  // This computer's resolver would remember "not there" for a name that is about to exist.
  it("having asked about a new name only of an outside resolver, and stops when that can't be asked", () => {
    assert.equal(go("deploy-camp.sh", HOST).code, 0);
    const asked = calls().filter((call) => /^(dig|curl) /.test(call));
    const digs = asked.filter((call) => call.startsWith("dig "));
    assert.equal(digs.length, 9);
    for (const call of digs) {
      assert.match(call, /^dig @1\.1\.1\.1 /);
    }
    const curls = asked.filter((call) => call.endsWith(`https://${HOST}/`));
    assert.equal(curls.length, 3);
    for (const call of curls) {
      assert.match(call, / --doh-url https:\/\/1\.1\.1\.1\/dns-query /);
    }
    // The probe that the outside resolver can be reached goes the same way.
    const probes = (): string[] =>
      calls().filter((call) => call.endsWith("https://one.one.one.one/"));
    assert.equal(probes().length, 3);
    for (const call of probes()) {
      assert.match(call, / --doh-url https:\/\/1\.1\.1\.1\/dns-query /);
    }
    // Without this, curl says "no such name" for a resolver it can't reach.
    unsay("worker.json");
    unsay("calls.log");
    says("doh-fails");
    const { code, out } = run("deploy-camp.sh", HOST);
    assert.equal(code, 1, out);
    assert.equal(probes().length, 1);
    assert.deepEqual(
      calls().filter((call) => call.startsWith("dig ")),
      []
    );
    assert.deepEqual(changes(), [], out);
  });

  it("without asking whether the address is free, on an update", () => {
    installed();
    assert.equal(go("deploy-camp.sh", "update").code, 0);
    assert.deepEqual(
      calls().filter((call) => /^(dig|curl) /.test(call)),
      []
    );
  });

  it("when the account can't be asked, nobody is signed in, or an update has nothing to go over", () => {
    says("account-fails");
    stopped(/couldn't be asked/, HOST);
    says("signed-out");
    const { code, out } = run("deploy-camp.sh", HOST);
    assert.equal(code, 2, out);
    assert.match(out, /^NEEDS YOU: wrangler isn't signed in/m);
    unsay("signed-out");
    unsay("account-fails");
    stopped(/no Shoresh to update/, "update", copy);
  });

  it("when the build fails: nothing is uploaded", () => {
    standIn(path.join(dir, "bin/npm"), "exit 1");
    let done = go("deploy-camp.sh", HOST);
    assert.equal(done.code, 1, done.out);
    assert.match(done.out, /pages didn't build/);
    standIn(path.join(repo, "core/build-wasm.sh"), "exit 1");
    commit("note.txt", "x");
    done = go("deploy-camp.sh", HOST);
    assert.match(done.out, /core didn't build/);
    assert.deepEqual(uploads(), []);
  });
});

describe("the deploy script uploads", () => {
  it("a first install at the address, built first, saying it is online and who started it", () => {
    const done = go("deploy-camp.sh", HOST);
    assert.equal(done.code, 0, done.out);
    const built =
      "cargo build -j 2 --locked --release --lib -p engine --target wasm32-unknown-unknown";
    assert.deepEqual(changes().slice(0, 3), [
      built,
      `${built} --features live --target-dir target/live`,
      "npm run page"
    ]);
    assert.match(
      uploads()[0] ?? "",
      new RegExp(
        `^wrangler deploy --var RUNS_ON:cloudflare --var SCHEDULER_INSTALL:[0-9a-f]{32} --var SCHEDULER_COMMIT:[0-9a-f]{40} --var SCHEDULER_ADDRESS:${HOST} --message Shoresh [0-9a-f]{40} --durable-objects-code-update-mode immediate --domain ${HOST} --config wrangler\\.jsonc$`
      )
    );
    const env = uploadedWith();
    assert.equal(env["STARTED_BY"], SCRIPT_NAME);
    // The stop in front of wrangler's build lets that one through.
    const gate = spawnSync(
      process.execPath,
      [path.join(REPO, "cloudflare/local/only-local.ts")],
      {
        env: { WRANGLER_COMMAND: "deploy", STARTED_BY: env["STARTED_BY"] },
        timeout: 30_000
      }
    );
    assert.equal(gate.status, 0);
  });

  it("again after a first install was cut off before the address was on", () => {
    installed();
    const look = run("deploy-camp.sh", HOST);
    assert.match(look.out, /finish an install/);
    assert.equal(run("deploy-camp.sh", HOST, "go", codeIn(look.out)).code, 0);
    assert.match(
      uploads()[0] ?? "",
      new RegExp(`--domain ${HOST} --config wrangler\\.jsonc$`)
    );
  });

  it("an update naming no address to take over, keeping the mark and showing the camp's address", () => {
    installed();
    const look = run("deploy-camp.sh", "update", copy);
    assert.match(look.out, /^Address: https:\/\/camp\.example\.org/m);
    const done = run("deploy-camp.sh", "update", copy, "go", codeIn(look.out));
    assert.equal(done.code, 0, done.out);
    assert.match(
      uploads()[0] ?? "",
      new RegExp(`SCHEDULER_INSTALL:${INSTALL} `)
    );
    assert.match(
      uploads()[0] ?? "",
      /--durable-objects-code-update-mode immediate --config wrangler\.jsonc$/
    );
  });

  it("over settings made in the dashboard, which stay", () => {
    installed({ OWNER_EMAIL: "owner@example.org" });
    assert.equal(go("deploy-camp.sh", "update").code, 0);
    const config = readFileSync(
      path.join(repo, "cloudflare/wrangler.jsonc"),
      "utf8"
    );
    // What keeps them on Cloudflare: without it an upload takes the sign-in settings away.
    assert.match(config, /^ {2}"keep_vars": true,$/m);
  });

  it("with none of the computer's other settings, and a token only in wrangler's own", () => {
    const done = go("deploy-camp.sh", HOST, {
      WRANGLER_LOG: "debug",
      STARTED_BY: "x",
      CLOUDFLARE_API_TOKEN: "made-up-token"
    });
    assert.equal(done.code, 0, done.out);
    assert.equal(uploadedWith()["WRANGLER_LOG"], undefined);
    assert.equal(uploadedWith()["STARTED_BY"], SCRIPT_NAME);
    assert.equal(uploadedWith()["CLOUDFLARE_API_TOKEN"], "made-up-token");
    // Not on a command line, where `ps` shows it, and not in what the build runs with.
    assert.ok(!logged("env-args.log").join("\n").includes("made-up-token"));
    assert.ok(!logged("build-env.log").join("\n").includes("made-up-token"));
    assert.ok(!done.out.includes("made-up-token"));
  });

  it("and says so when the upload fails", () => {
    says("deploy-fails");
    const { code, out } = go("deploy-camp.sh", HOST);
    assert.equal(code, 1, out);
    assert.match(out, /the upload failed/);
  });

  it("never says done when wrangler ends well without uploading, or the account can't be asked after", () => {
    says("deploy-declined");
    let done = go("deploy-camp.sh", HOST);
    assert.equal(done.code, 1, done.out);
    assert.match(done.out, /can't be told/);
    assert.doesNotMatch(done.out, /^DONE/m);
    installed();
    done = go("deploy-camp.sh", "update");
    assert.equal(done.code, 1, done.out);
    assert.doesNotMatch(done.out, /^DONE/m);
    unsay("deploy-declined");
    says("then-account-fails");
    done = go("deploy-camp.sh", "update");
    assert.equal(done.code, 1, done.out);
    assert.match(done.out, /can't be told/);
    assert.doesNotMatch(done.out, /^DONE/m);
  });
});

describe("after an upload", () => {
  it("never says done when the same build was there and nothing was uploaded", () => {
    const head = spawnSync("git", ["-C", repo, "rev-parse", "HEAD"], {
      env: environment(),
      encoding: "utf8",
      timeout: 30_000
    }).stdout.trim();
    installed({ SCHEDULER_COMMIT: head });
    says("deploy-declined");
    const done = go("deploy-camp.sh", "update");
    assert.equal(done.code, 1, done.out);
    assert.doesNotMatch(done.out, /^DONE/m);
  });

  it("an update doesn't claim the address recorded is the one in use", () => {
    installed();
    const done = go("deploy-camp.sh", "update");
    assert.equal(done.code, 0, done.out);
    assert.match(done.out, /^DONE: uploaded\. /m);
    assert.match(done.out, /the one recorded is https:\/\/camp\.example\.org/);
  });

  it("says the result isn't known when the sign-in has ended", () => {
    installed();
    says("then-signed-out");
    for (const [name, first] of [
      ["deploy-camp.sh", "update"],
      ["take-down.sh", "camp-scheduling"]
    ] as const) {
      unsay("signed-out");
      const done = go(name, first);
      assert.equal(done.code, 2, done.out);
      assert.match(done.out, /isn't known/);
      assert.doesNotMatch(done.out, /^DONE/m);
    }
  });
});

const namesTheUnlooked = (out: string): void => {
  for (const item of [/Durable Objects/, /\bDNS\b/, /sign-in/]) {
    assert.match(out, item);
  }
};

describe("taking it down", () => {
  it("deletes nothing without the Worker's name and the code from the look", () => {
    installed();
    for (const args of [
      [],
      ["go"],
      ["other"],
      ["camp-scheduling", "go"],
      ["camp-scheduling", "yes", "1"],
      ["camp-scheduling", "go", "00000000"]
    ]) {
      const { code, out } = run("take-down.sh", ...args);
      assert.equal(code, 1, out);
    }
    assert.deepEqual(changes(), []);
  });

  it("says first what goes with it, where it is, what may depend on it and how to keep the records", () => {
    installed();
    const { code, out } = run("take-down.sh", "camp-scheduling");
    assert.equal(code, 2, out);
    assert.match(out, /^Account: Made-up Camp/m);
    assert.match(out, /^Address: https:\/\/camp\.example\.org/m);
    assert.match(out, /every camp record it holds\. This cannot be undone/);
    assert.match(out, /Other Workers that use this one would stop working/);
    assert.match(out, /keep the records[^\n]*OWNER_EMAIL/);
    assert.match(out, /Nothing was deleted/);
    assert.deepEqual(changes(), []);
  });

  it("never takes a go-ahead for an upload as one to delete", () => {
    installed();
    const code = codeIn(run("deploy-camp.sh", "update", copy).out);
    assert.equal(run("take-down.sh", "camp-scheduling", "go", code).code, 1);
    assert.deepEqual(changes(), []);
  });

  it("deletes the Worker when told to with the code", () => {
    installed();
    const done = go("take-down.sh", "camp-scheduling");
    assert.equal(done.code, 0, done.out);
    assert.match(done.out, /^DONE: deleted\./m);
    // The Worker is all it looked at: what is left to look at is named.
    namesTheUnlooked(done.out);
    assert.deepEqual(changes(), [
      "wrangler delete --name camp-scheduling --config wrangler.jsonc"
    ]);
  });

  it("never says done when the delete fails or is turned down", () => {
    for (const flag of ["delete-fails", "delete-declined"]) {
      installed();
      says(flag);
      const done = go("take-down.sh", "camp-scheduling");
      assert.equal(done.code, 1, done.out);
      assert.match(done.out, /still there/);
      assert.doesNotMatch(done.out, /^DONE/m);
      unsay(flag);
    }
  });

  it("says it can't tell when the account can't be asked after the delete", () => {
    installed();
    says("then-account-fails");
    const done = go("take-down.sh", "camp-scheduling");
    assert.equal(done.code, 1, done.out);
    assert.match(done.out, /can't be told whether the delete happened/);
    assert.doesNotMatch(done.out, /^DONE/m);
  });

  it("stops for settings that could point it at another account", () => {
    installed();
    const config = path.join(repo, "cloudflare/wrangler.jsonc");
    const before = readFileSync(config, "utf8");
    put(config, before.replace("{", `{\n  "account_id": "${"b".repeat(32)}",`));
    let { code, out } = run("take-down.sh", "camp-scheduling");
    assert.equal(code, 1, out);
    assert.match(out, /account_id/);
    put(config, before);
    for (const file of [".env", ".dev.vars"]) {
      put(path.join(repo, "cloudflare", file), "A=b");
      ({ code, out } = run("take-down.sh", "camp-scheduling"));
      assert.equal(code, 1, out);
      assert.match(out, /wrangler would read it/);
      unsay(`repo/cloudflare/${file}`);
    }
    assert.deepEqual(changes(), []);
  });

  it("leaves alone what it didn't put there, and is done when there is nothing", () => {
    const none = run("take-down.sh", "camp-scheduling");
    assert.equal(none.code, 0, none.out);
    namesTheUnlooked(none.out);
    somebodys();
    assert.match(
      run("take-down.sh", "camp-scheduling").out,
      /did not put there/
    );
    says("account-fails");
    const { code, out } = run("take-down.sh", "camp-scheduling");
    assert.equal(code, 1, out);
    assert.match(out, /couldn't be asked/);
    assert.deepEqual(changes(), []);
  });
});

describe("checking it from outside", () => {
  const SIGN_IN =
    "302|https://team.cloudflareaccess.com/cdn-cgi/access/login/x|";
  /** Plain http sends on to https, unless a test says otherwise. */
  const answers = (
    https: string,
    http = "301|https://x/|",
    version = "8.7.1"
  ): void => {
    standIn(
      path.join(dir, "bin/curl"),
      `[ "$1" != --version ] || { echo "curl ${version} (made-up)"; exit 0; }; ${note("curl")}; for last; do :; done; case "$last" in http://*) printf %s "${http.split("|")[0] ?? ""}" ;; *) printf %s '${https}' ;; esac`
    );
  };
  const check = (): { code: number; out: string } => run("check-camp.sh", HOST);

  it("says which version answered, and never passes another", () => {
    const commit = "d".repeat(40);
    const about = (): { code: number; out: string } =>
      run("check-camp.sh", HOST, commit);
    answers(`503||${commit}`);
    assert.match(about().out, new RegExp(`ok {4}version: commit ${commit}`));
    assert.equal(about().code, 2);
    for (const said of ["e".repeat(40), ""]) {
      answers(`503||${said}`);
      const { code, out } = about();
      assert.equal(code, 1, out);
      assert.match(out, /not the one asked about/);
    }
    answers(SIGN_IN);
    const behind = about();
    assert.equal(behind.code, 2, behind.out);
    assert.match(behind.out, /can't be seen from outside/);
    assert.equal(run("check-camp.sh", HOST, "abc").code, 1);
  });

  it("passes only when a stranger is sent to Cloudflare's sign-in, the app among what is asked", () => {
    answers(SIGN_IN);
    const { code, out } = check();
    assert.equal(code, 0, out);
    // Access in front says nothing about what is behind it.
    for (const item of [/settings/, new RegExp(`https://${HOST}/`)]) {
      assert.match(out, item);
    }
    assert.ok(
      calls().some((call) => call.endsWith(`https://${HOST}/`)),
      out
    );
  });

  it("asks for the camp's records and tries a made-up sign-in", () => {
    answers(SIGN_IN);
    assert.equal(check().code, 0);
    assert.ok(
      calls().some((call) =>
        new RegExp(`-X POST .*https://${HOST}/camp/read$`).test(call)
      )
    );
    assert.ok(
      calls().some((call) =>
        call.includes("Cf-Access-Jwt-Assertion: made.up.token")
      )
    );
  });

  it("with a curl too old to read the version, says it can't tell", () => {
    for (const version of ["7.81.0", "7.83.1"]) {
      answers("503||", undefined, version);
      const { code, out } = run("check-camp.sh", HOST, "d".repeat(40));
      assert.equal(code, 2, out);
      assert.match(out, /too old to read which version answered/);
      assert.doesNotMatch(out, /^FAIL/m);
    }
  });

  it("says shut, not set up, when Shoresh itself refuses", () => {
    answers("503||");
    const { code, out } = check();
    assert.equal(code, 2, out);
    assert.match(out, /^NEEDS YOU: .+ Next: /m);
    assert.match(out, /SHUT {2}the app/);
  });

  it("fails when a stranger is answered, sent elsewhere, or it can't be told", () => {
    for (const answer of [
      "200||",
      "302|https://example.net/team.cloudflareaccess.com/|",
      "302|https://team.cloudflareaccess.com.example.net/|",
      "404||",
      "500||"
    ]) {
      answers(answer);
      assert.equal(check().code, 1, answer);
    }
    answers(SIGN_IN, "200||");
    assert.equal(check().code, 1, "plain http");
    standIn(path.join(dir, "bin/curl"), "exit 6");
    assert.match(check().out, /can't be told/);
    assert.equal(check().code, 1);
    assert.equal(run("check-camp.sh", "https://x").code, 1);
    assert.equal(run("check-camp.sh").code, 1);
  });
});

describe("with every stop taken out of the scripts", () => {
  it("an upload and a delete still reach only the stand-in", () => {
    for (const name of ["lib.sh", "check-camp.sh"]) {
      const text = readFileSync(script(name), "utf8");
      const bare = text.replace(
        /^(stop|needs_you)\(\) \{.*\}$/gm,
        "$1() { :; }"
      );
      assert.notEqual(bare, text, name);
      writeFileSync(script(name), bare);
    }
    run("deploy-camp.sh", "Anything At All", "go", "made-up");
    installed();
    run("take-down.sh", "anything", "go", "made-up");
    assert.ok(calls().some((call) => call.startsWith("wrangler deploy ")));
    assert.ok(
      calls().includes(
        "wrangler delete --name camp-scheduling --config wrangler.jsonc"
      )
    );
  });
});

const HEAD = (): string =>
  spawnSync("git", ["-C", repo, "rev-parse", "HEAD"], {
    env: environment(),
    encoding: "utf8",
    timeout: 30_000
  }).stdout.trim();

/** Runs the command a look printed, typed as it stands. */
const asPrinted = (look: string): { code: number; out: string } => {
  const command = /run '(sh .+ go [0-9a-f]{8})'\.$/m.exec(look)?.[1];
  assert.ok(command, look);
  const typed = path.join(dir, "typed.sh");
  put(typed, `${command}\n`);
  return sh(typed);
};
const TABLES = "cloudflare/src/storage/migrations.ts";
const checkout = (ref: string): void => {
  const done = spawnSync("git", ["-C", repo, "checkout", "-q", ref], {
    env: environment(),
    timeout: 30_000
  });
  assert.equal(done.status, 0);
};

describe("an update", () => {
  it("stops until a camp file saved that day is named", () => {
    installed();
    const stops = (why: RegExp, ...args: string[]): void => {
      stopped(why, "update", ...args);
      assert.deepEqual(uploads(), []);
    };
    stops(/camp file saved today, and none is named/);
    stops(/no file there/, path.join(dir, `none ${today()}.camp`));
    stops(/wasn't saved today/, aged(saved(`Old ${today()}.camp`)));
    // A copy made today of an older file.
    stops(/wasn't saved today/, saved("Camp 2020-07-01.camp"));
    const whole = campFileText();
    const name = `Bad ${today()}.camp`;
    stops(/cut off, or isn't/, saved(name, whole.slice(0, -20)));
    stops(/has been changed/, saved(name, whole.replace("Other", "Another")));
    stops(/isn't a camp file/, saved(name, '{"format":"something"}'));
    stops(/no file there/, saved(name, whole) + ".gone");
  });

  it("takes today as this computer's, whatever zone the shell is set to", () => {
    installed();
    for (const TZ of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
      const { code, out } = sh(script("deploy-camp.sh"), ["update", copy], {
        TZ
      });
      assert.equal(code, 2, out);
    }
  });

  it("says what the file holds, in counts and none of the camp's own names", () => {
    installed();
    const { code, out } = run("deploy-camp.sh", "update", copy);
    assert.equal(code, 2, out);
    assert.match(
      out,
      /^Copy: .+ 1 season, 2 weeks of schedules, 2 campers, saved today$/m
    );
    assert.doesNotMatch(out, /Made-up (Summer|Child|Camp Name)/);
    assert.match(out, new RegExp(`^Runs: +commit ${RUNNING}`, "m"));
    // That commit is nowhere in this copy of the code, and the person hears so.
    assert.match(out, /^Note: /m);
    installed({ SCHEDULER_COMMIT: HEAD() });
    assert.doesNotMatch(run("deploy-camp.sh", "update", copy).out, /^Note: /m);
    assert.deepEqual(changes(), []);
  });

  it("has a go-ahead for that file alone, looked at again right before the upload", () => {
    installed();
    const code = codeIn(run("deploy-camp.sh", "update", copy).out);
    saved(path.basename(copy), campFileText({ seasons: [], schedules: [] }));
    stopped(/doesn't fit/, "update", copy, "go", code);
    for (const [change, why] of [
      [`touch -t 202007010000 "${copy}"`, /wasn't saved today/],
      [`cp "${saved("other.camp")}" "${copy}"`, /^STOPPED: /m]
    ] as const) {
      saved(path.basename(copy), campFileText({ seasons: [], schedules: [] }));
      says("during-build", `${change}\n`);
      const { code: ended, out } = go("deploy-camp.sh", "update");
      assert.equal(ended, 1, out);
      assert.match(out, why);
      assert.deepEqual(uploads(), [], out);
    }
    says("during-build", `rm "${copy}"\n`);
    const done = go("deploy-camp.sh", "update");
    assert.equal(done.code, 1, done.out);
    assert.match(done.out, /no file there/);
    assert.deepEqual(uploads(), []);
  });

  it("prints a command that runs as printed, whatever the camp is called", () => {
    installed();
    const file = saved(`Camp O'Brien $HOME \`id\` ${today()}.camp`);
    const look = run("deploy-camp.sh", "update", file);
    const done = asPrinted(look.out);
    assert.equal(done.code, 0, done.out);
    assert.equal(uploads().length, 1);
  });

  it("goes back to an earlier commit with the copy of an earlier day, unless the tables changed", () => {
    const first = HEAD();
    commit("note.txt", "a change of the camp's own");
    const later = HEAD();
    installed({ SCHEDULER_COMMIT: later });
    const old = aged(saved("Camp 2020-07-01.camp"));
    // Forward to what runs, or past it, still takes today's.
    stopped(/wasn't saved today/, "update", old);
    spawnSync("git", ["-C", repo, "checkout", "-q", first], {
      env: environment(),
      timeout: 30_000
    });
    const look = run("deploy-camp.sh", "update", old);
    assert.equal(look.code, 2, look.out);
    assert.match(look.out, /NOT saved today/);
    const done = run("deploy-camp.sh", "update", old, "go", codeIn(look.out));
    assert.equal(done.code, 0, done.out);
    assert.match(done.out, new RegExp(`check out commit ${later}`));

    // The script names the file by path: moved, its stop would quietly pass everything.
    assert.ok(existsSync(path.join(REPO, TABLES)), TABLES);
    commit(TABLES, "a new step");
    installed({ SCHEDULER_COMMIT: HEAD() });
    spawnSync("git", ["-C", repo, "checkout", "-q", "HEAD~1"], {
      env: environment(),
      timeout: 30_000
    });
    const { code, out } = run("deploy-camp.sh", "update", copy);
    assert.equal(code, 1, out);
    assert.match(out, /tables changed/);
    assert.equal(uploads().length, 1);
  });

  it("is the only way over a camp that is set up: a first install is refused there", () => {
    // A camp shut by taking out its owner still has the others, and its records.
    for (const name of ["OWNER_EMAIL", "ACCESS_AUD", "ACCESS_TEAM_DOMAIN"]) {
      installed({ [name]: "made-up" });
      stopped(/already set up/, HOST);
    }
  });
});

// An update broke it: nothing can be saved from Shoresh, so no file of today can be had.
describe("a camp that won't open", () => {
  for (const [what, broke] of [
    ["changed the camp's tables", TABLES],
    ["left the tables alone", "note.txt"]
  ] as const) {
    it(`is mended with an older file, after an update that ${what}`, () => {
      commit(broke, "the update that broke it");
      installed({ SCHEDULER_COMMIT: HEAD() });
      commit("fix.txt", "the fix");
      const old = aged(saved("Camp 2020-07-01.camp"));
      stopped(/wasn't saved today/, "update", old);
      const look = run("deploy-camp.sh", "mend", old);
      assert.equal(look.code, 2, look.out);
      assert.match(
        look.out,
        /NOT saved today: use this only because Shoresh won't open/
      );
      assert.deepEqual(changes(), []);
      const done = asPrinted(look.out);
      assert.equal(done.code, 0, done.out);
      assert.equal(uploads().length, 1);
    });
  }

  it("takes only a sound file, and a go-ahead of its own", () => {
    installed();
    stopped(/camp file, and none is named/, "mend");
    stopped(/no file there/, "mend", path.join(dir, "none.camp"));
    const whole = campFileText();
    stopped(
      /has been changed/,
      "mend",
      saved("Camp 2020-07-01.camp", whole.replace("Other", "Another"))
    );
    const { out } = run("deploy-camp.sh", "mend", saved("cut.camp", "{"));
    assert.doesNotMatch(out, /Save Camp File/);
    const fits = /doesn't fit what is here now/;
    let code = codeIn(run("deploy-camp.sh", "update", copy).out);
    stopped(fits, "mend", copy, "go", code);
    code = codeIn(run("deploy-camp.sh", "mend", copy).out);
    stopped(fits, "update", copy, "go", code);
  });

  it("is still not taken back over a change of its tables", () => {
    const first = HEAD();
    commit(TABLES, "a new step");
    installed({ SCHEDULER_COMMIT: HEAD() });
    checkout(first);
    stopped(/tables changed/, "mend", copy);
    // Nor with a fix made on the code from before the change.
    commit("fix.txt", "a fix on the old code");
    stopped(/tables changed/, "mend", copy);
    stopped(/tables changed/, "update", copy);
  });

  it("takes newer code that leaves out the camp's own change, whatever it does to the tables", () => {
    const given = HEAD();
    commit("note.txt", "a change of the camp's own");
    installed({ SCHEDULER_COMMIT: HEAD() });
    checkout(given);
    commit(TABLES, "a newer step");
    for (const way of ["mend", "update"]) {
      const { code, out } = run("deploy-camp.sh", way, copy);
      assert.equal(code, 2, out);
    }
    // It isn't a way back, so an update still needs today's file.
    stopped(
      /wasn't saved today/,
      "update",
      aged(saved("Camp 2020-07-01.camp"))
    );
  });
});

describe("the build takes its turn", () => {
  it("also when the whole run is already inside one", () => {
    installed();
    const code = codeIn(run("deploy-camp.sh", "update", copy).out);
    const typed = path.join(dir, "typed.sh");
    put(
      typed,
      `bash skills/helper-brief/heavy-lock.sh run made-up "t" -- sh '${script("deploy-camp.sh")}' update '${copy}' go ${code}\n`
    );
    const done = sh(typed);
    assert.equal(done.code, 0, done.out);
    assert.equal(uploads().length, 1);
  });

  // update.md's own command, with a stand-in for npm that refuses outside a turn as the tests do.
  it("and so do the checks before an update, as update.md writes them", () => {
    const command =
      /^ +(bash \.\.\/skills\/helper-brief\/heavy-lock\.sh run .+)$/m.exec(
        readFileSync(path.join(SKILL, "update.md"), "utf8")
      )?.[1];
    assert.ok(command);
    standIn(
      path.join(dir, "bin/npm"),
      `bash "${repo}/skills/helper-brief/heavy-lock.sh" mine || exit 1; ${note("npm")}`
    );
    const typed = path.join(dir, "typed.sh");
    put(typed, `cd cloudflare && ${command}\n`);
    const done = sh(typed);
    assert.equal(done.code, 0, done.out);
    assert.equal(calls().filter((call) => call.startsWith("cargo ")).length, 2);
    assert.ok(calls().includes("npm test"), done.out);
  });
});

describe("the settings that let anyone in", () => {
  const GOOD = {
    ACCESS_TEAM_DOMAIN: "https://made-up.cloudflareaccess.com",
    ACCESS_AUD: "f".repeat(64),
    OWNER_EMAIL: "owner@example.org"
  };
  /** The Worker's own reading of them; not a literal, which would bring its types into Node's. */
  const workerTakes = async (
    vars: Record<string, string>
  ): Promise<boolean> => {
    const its = new URL("../src/settings.ts", import.meta.url).href;
    const { settingsOf } = (await import(its)) as {
      settingsOf: (env: Record<string, string>) => unknown;
    };
    return settingsOf(vars) !== null;
  };
  const asked = (
    vars: Record<string, string>
  ): { code: number; out: string } => {
    installed(vars);
    const said = run("camp-settings.sh");
    for (const value of Object.values(vars)) {
      assert.ok(value === "on" || !said.out.includes(value), said.out);
    }
    return said;
  };

  it("are said to be there, with no value shown and nothing changed", () => {
    const { code, out } = asked(GOOD);
    assert.equal(code, 0, out);
    assert.deepEqual(changes(), []);
  });

  it("need the person when one is missing or misshapen, as the Worker would refuse it", async () => {
    const wrong: Record<string, string>[] = [
      { ACCESS_TEAM_DOMAIN: "https://made-up.cloudflareaccess.com/" },
      { ACCESS_TEAM_DOMAIN: "made-up.cloudflareaccess.com" },
      { ACCESS_AUD: "f".repeat(63) },
      { ACCESS_AUD: "f".repeat(65) },
      { OWNER_EMAIL: "a@example.org,b@example.org" },
      { OWNER_EMAIL: "@example.org" }
    ];
    for (const one of wrong) {
      const vars = { ...GOOD, ...one };
      assert.equal(await workerTakes(vars), false);
      const { code, out } = asked(vars);
      assert.equal(code, 2, out);
      assert.match(
        out,
        new RegExp(`^WRONG +${Object.keys(one)[0] ?? ""}`, "m")
      );
    }
    for (const name of Object.keys(GOOD)) {
      const vars = Object.fromEntries(
        Object.entries(GOOD).filter(([one]) => one !== name)
      );
      const { code, out } = asked(vars);
      assert.equal(code, 2, out);
      assert.match(out, new RegExp(`^MISSING +${name}`, "m"));
    }
    assert.equal(await workerTakes(GOOD), true);
  });

  it("need the person when one was added as a secret, whose value can't be read", () => {
    for (const [secret, said] of [
      ["OWNER_EMAIL", /^HIDDEN +OWNER_EMAIL/m],
      ["GO_BACK", /^ON +GO_BACK/m]
    ] as const) {
      installed(GOOD);
      const file = path.join(dir, "worker.json");
      const worker = JSON.parse(readFileSync(file, "utf8")) as {
        vars: Record<string, string>;
      };
      const vars = Object.fromEntries(
        Object.entries(worker.vars).filter(([name]) => name !== secret)
      );
      put(file, JSON.stringify({ ...worker, vars, secrets: [secret] }));
      const { code, out } = run("camp-settings.sh");
      assert.equal(code, 2, out);
      assert.match(out, said);
    }
  });

  it("need the person while going back is left on", () => {
    const { code, out } = asked({ ...GOOD, GO_BACK: "on" });
    assert.equal(code, 2, out);
    assert.match(out, /^ON +GO_BACK/m);
  });
});

describe("the secure address", () => {
  const answering = (plain: string, hsts: string): void => {
    standIn(
      path.join(dir, "bin/curl"),
      `case "$1" in --version) echo "curl 8.7.1" ;; *) for last; do :; done; case "$last" in http://*) printf '${plain}' ;; *) printf '302|https://made-up.cloudflareaccess.com/x||${hsts}' ;; esac ;; esac`
    );
  };

  it("is read from the app's own page, not another answer", () => {
    standIn(
      path.join(dir, "bin/curl"),
      `case "$1" in --version) echo "curl 8.7.1" ;; *) for last; do :; done; case "$last" in http://*) printf '301|https://${HOST}/' ;; */me) printf '302|https://made-up.cloudflareaccess.com/x||max-age=600' ;; *) printf '302|https://made-up.cloudflareaccess.com/x||' ;; esac ;; esac`
    );
    const { out } = run("check-camp.sh", HOST);
    assert.match(out, /^NOTE +secure address: browsers aren't told/m);
  });

  it("is said to be seen only when both settings are", () => {
    answering(`301|https://${HOST}/`, "max-age=31536000");
    const { code, out } = run("check-camp.sh", HOST);
    assert.equal(code, 0, out);
    assert.doesNotMatch(out, /^NOTE/m);
    assert.equal(out.match(/^ok +secure address/gm)?.length, 1);
    for (const [plain, hsts, notes] of [
      ["000", "max-age=31536000", 1],
      ["302|https://made-up.cloudflareaccess.com/x", "max-age=600", 1],
      [`301|https://${HOST}/`, "", 1],
      [`301|https://${HOST}/`, "max-age=0", 1],
      ["301|https://elsewhere.example.net/", "max-age=600", 1],
      ["000", "", 2]
    ] as const) {
      answering(plain, hsts);
      const said = run("check-camp.sh", HOST);
      assert.equal(said.out.match(/^NOTE/gm)?.length, notes, said.out);
    }
  });
});

describe("the skill's pages", () => {
  const pages = readdirSync(SKILL).filter((file) => file.endsWith(".md"));
  const text = (file: string): string =>
    readFileSync(path.join(SKILL, file), "utf8");

  it("link only to files that are there, and name only scripts that are", () => {
    for (const page of pages) {
      for (const [, to] of text(page).matchAll(/\]\(((?!https?:)[^)#]+)/g)) {
        assert.ok(
          existsSync(path.join(SKILL, to ?? "")),
          `${page}: ${to ?? ""}`
        );
      }
      for (const [, name] of text(page).matchAll(
        /skills\/install-cloudflare\/([\w-]+\.(?:sh|mjs|md))/g
      )) {
        assert.ok(
          existsSync(path.join(SKILL, name ?? "")),
          `${page}: ${name ?? ""}`
        );
      }
    }
  });

  // A dashboard step no one has seen on screen says so, until a rehearsal has.
  it("mark every dashboard step seen on a date or not seen", () => {
    let steps = 0;
    const marked = (step: string, page: string): void => {
      steps += 1;
      assert.match(
        step,
        /\[(not seen|seen \d{4}-\d\d-\d\d)\]/,
        `${page}: ${step}`
      );
    };
    // The pages a person clicks through.
    for (const page of [
      "account.md",
      "sign-in.md",
      "go-back.md",
      "remove.md"
    ]) {
      // Each numbered step with the lines indented under it, and each table row.
      for (const [step] of text(page).matchAll(
        /^(?:\d+\. .*(?:\n {2,}.*)*|\|.*\|)$/gm
      )) {
        // A screen's name is in bold; a step may name only the dashboard.
        if (step.includes("**") || /dashboard/i.test(step)) {
          marked(step, page);
        }
      }
    }
    // The account's table is all the person's own clicks, whether or not a screen is named.
    const [table] = /(?:^\|.*\|\n)+/m.exec(text("account.md")) ?? [""];
    for (const row of table.trim().split("\n").slice(2)) {
      marked(row, "account.md");
    }
    assert.ok(steps >= 15, String(steps));
  });
});
