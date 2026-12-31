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
const SCRIPTS = ["lib.sh", "deploy-camp.sh", "take-down.sh", "check-camp.sh"];

let dir: string;
let repo: string;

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
  HOME: path.join(dir, "home")
});
const sh = (
  script: string,
  args: readonly string[] = []
): { code: number; out: string } => {
  const done = spawnSync("sh", [script, ...args], {
    cwd: repo,
    env: environment(),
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
 * Wrangler, at the only place the scripts look for it: inside the made-up repository. It answers
 * the question about the account from files and writes every call down.
 */
const fakeWrangler = (): string => `
const { appendFileSync, existsSync, readFileSync } = require("node:fs");
const args = process.argv.slice(2);
const dir = ${JSON.stringify(dir)};
appendFileSync(dir + "/calls.log", "wrangler " + args.join(" ") + "\\n");
const there = (name) => existsSync(dir + "/" + name);
if (args[0] === "whoami") {
  console.log(there("signed-out") ? "You are not authenticated." : "Account: made-up");
  if (there("other-account")) console.log("Account: another");
}
const ID = "c".repeat(32);
if (args[0] === "versions") {
  const vars = [{ name: "SHORESH_COMMIT", text: "d".repeat(40), type: "plain_text" }];
  if (!there("not-ours")) vars.push({ name: "SHORESH_INSTALL", text: ID, type: "plain_text" });
  console.log(JSON.stringify({ id: args[2], resources: { bindings: vars } }, null, 2));
}
if (args[0] === "deployments") {
  if (there("account-fails")) {
    console.log("Authentication error [code: 10000]");
    process.exit(1);
  }
  if (!there("worker-exists")) {
    console.log("This Worker does not exist on your account. [code: 10007]");
    process.exit(1);
  }
  console.log(JSON.stringify({ versions: [{ version_id: "v1", percentage: 100 }] }, null, 2));
}
if (args[0] === "deploy") {
  appendFileSync(dir + "/deploy-env.log", JSON.stringify(process.env) + "\\n");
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
  standIn(path.join(bin, "npm"), note("npm"));
  // dig: NXDOMAIN, or what a test put in `dns`.
  standIn(
    path.join(bin, "dig"),
    `[ -e "${dir}/dig-fails" ] && exit 9; if [ -e "${dir}/dns" ]; then cat "${dir}/dns"; else echo ";; ->>HEADER<<- opcode: QUERY, status: NXDOMAIN, id: 1"; fi`
  );
  // curl: nothing answers, unless a test put an answer in `answer` ("<code> <redirect>").
  standIn(
    path.join(bin, "curl"),
    `${note("curl")}; [ -e "${dir}/answer" ] || exit 6; cat "${dir}/answer"`
  );
  symlinkSync(process.execPath, path.join(bin, "node"));
  put(
    path.join(repo, "cloudflare/node_modules/wrangler/bin/wrangler.js"),
    fakeWrangler()
  );
  standIn(path.join(repo, "core/build-wasm.sh"), note("build-wasm"));
  put(
    path.join(repo, "cloudflare/wrangler.jsonc"),
    readFileSync(path.join(REPO, "cloudflare/wrangler.jsonc"), "utf8")
  );
  for (const name of SCRIPTS) {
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
    assert.deepEqual(Object.keys(env), ["PATH", "HOME"]);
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
const says = (name: string, text = ""): void => {
  writeFileSync(path.join(dir, name), text);
};
const unsay = (name: string): void => {
  rmSync(path.join(dir, name), { force: true });
};
/** The calls that change something: the build and wrangler's upload or delete. */
const changes = (): string[] =>
  calls().filter((call) =>
    /^(build-wasm|npm|wrangler deploy|wrangler delete)( |$)/.test(call)
  );
const codeIn = (out: string): string =>
  / go ([0-9a-f]{8})'/.exec(out)?.[1] ?? assert.fail(`no code in:\n${out}`);
/** The look, then the same with the code it printed, as after the person's yes. */
const go = (name: string, first: string): { code: number; out: string } => {
  const look = run(name, first);
  assert.equal(look.code, 2, look.out);
  return run(name, first, "go", codeIn(look.out));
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
  JSON.parse(
    readFileSync(path.join(dir, "deploy-env.log"), "utf8").trim()
  ) as Record<string, string>;

describe("the deploy script stops", () => {
  it("at a first install over a Worker this skill didn't put there", () => {
    says("worker-exists");
    says("not-ours");
    stopped(/this skill did not put there/, HOST);
    stopped(/this skill did not put there/, "update");
    stopped(/this skill did not put there/, HOST, "go", "00000000");
  });

  it("at a Worker named shoresh however it got there, without the mark", () => {
    says("worker-exists");
    says("not-ours");
    stopped(/did not put there/, "update", "go", "00000000");
  });

  it("after looking, needing the person, with nothing built or uploaded", () => {
    const { code, out } = run("deploy-camp.sh", HOST);
    assert.equal(code, 2, out);
    assert.match(out, /Account: made-up/);
    assert.match(out, /no Worker called shoresh/);
    assert.match(
      out,
      /upload a new Worker, shoresh, at https:\/\/camp\.example\.org/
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
    says("other-account");
    stopped(fits, HOST, "go", code);
    unsay("other-account");
    code = look();
    says("worker-exists");
    stopped(fits, HOST, "go", code);
    unsay("worker-exists");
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
    assert.match(run("deploy-camp.sh", HOST, "go", code).out, fits);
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
    commit("cloudflare/wrangler.jsonc", '{\n  "name": "shoresh"\n}\n');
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
    says("answer", "200||");
    stopped(/something already answers/, HOST);
    unsay("answer");
    standIn(path.join(dir, "bin/curl"), "exit 35");
    stopped(/doesn't say nothing is there/, HOST);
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
    stopped(/no Shoresh to update/, "update");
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
    assert.ok(!calls().some((call) => call.startsWith("wrangler deploy ")));
  });
});

describe("the deploy script uploads", () => {
  const uploadLine = (): string =>
    changes().find((call) => call.startsWith("wrangler deploy ")) ?? "";

  it("a first install at the address, built first, saying it is online and who started it", () => {
    const done = go("deploy-camp.sh", HOST);
    assert.equal(done.code, 0, done.out);
    assert.match(done.out, /^DONE: uploaded\. Next: /m);
    assert.deepEqual(changes().slice(0, 3), [
      "build-wasm ",
      "build-wasm --features live --target-dir target/live",
      "npm run page"
    ]);
    assert.match(
      uploadLine(),
      new RegExp(
        `^wrangler deploy --config wrangler\\.jsonc --var RUNS_ON:cloudflare --var SHORESH_INSTALL:[0-9a-f]{32} --var SHORESH_COMMIT:[0-9a-f]{40} --message Shoresh [0-9a-f]{40} --durable-objects-code-update-mode immediate --domain ${HOST}$`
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
    says("worker-exists");
    const look = run("deploy-camp.sh", HOST);
    assert.match(look.out, /finish an install/);
    assert.equal(run("deploy-camp.sh", HOST, "go", codeIn(look.out)).code, 0);
    assert.match(uploadLine(), new RegExp(`--domain ${HOST}$`));
  });

  it("an update naming no address, so it can take none over", () => {
    says("worker-exists");
    const done = go("deploy-camp.sh", "update");
    assert.equal(done.code, 0, done.out);
    // The mark it found is the mark it keeps, and the new code takes over at once.
    assert.match(
      uploadLine(),
      new RegExp(`SHORESH_INSTALL:${"c".repeat(32)} `)
    );
    assert.match(uploadLine(), /--durable-objects-code-update-mode immediate$/);
  });

  it("with none of the computer's other settings", () => {
    const code = codeIn(run("deploy-camp.sh", HOST).out);
    const done = spawnSync("sh", [script("deploy-camp.sh"), HOST, "go", code], {
      env: { ...environment(), WRANGLER_LOG: "debug", STARTED_BY: "x" },
      encoding: "utf8",
      timeout: 30_000
    });
    assert.equal(done.status, 0, done.stderr);
    assert.equal(uploadedWith()["WRANGLER_LOG"], undefined);
    assert.equal(uploadedWith()["STARTED_BY"], SCRIPT_NAME);
  });

  it("and says so when the upload fails", () => {
    put(
      path.join(repo, "cloudflare/node_modules/wrangler/bin/wrangler.js"),
      fakeWrangler() + 'if (args[0] === "deploy") process.exit(1);\n'
    );
    const { code, out } = go("deploy-camp.sh", HOST);
    assert.equal(code, 1, out);
    assert.match(out, /the upload failed/);
  });
});

describe("taking it down", () => {
  it("deletes nothing without the Worker's name and the code from the look", () => {
    says("worker-exists");
    for (const args of [
      [],
      ["go"],
      ["other"],
      ["shoresh", "go"],
      ["shoresh", "yes", "1"],
      ["shoresh", "go", "00000000"]
    ]) {
      const { code, out } = run("take-down.sh", ...args);
      assert.equal(code, 1, out);
    }
    const { code, out } = run("take-down.sh", "shoresh");
    assert.equal(code, 2, out);
    assert.match(out, /cannot be undone[\s\S]*Nothing was deleted/);
    assert.deepEqual(changes(), []);
  });

  it("never takes a go-ahead for an upload as one to delete", () => {
    says("worker-exists");
    const code = codeIn(run("deploy-camp.sh", "update").out);
    assert.equal(run("take-down.sh", "shoresh", "go", code).code, 1);
    assert.deepEqual(changes(), []);
  });

  it("deletes the Worker when told to with the code", () => {
    says("worker-exists");
    const done = go("take-down.sh", "shoresh");
    assert.equal(done.code, 0, done.out);
    assert.deepEqual(changes(), ["wrangler delete --name shoresh"]);
  });

  it("leaves alone what it didn't put there, and is done when there is nothing", () => {
    const none = run("take-down.sh", "shoresh");
    assert.equal(none.code, 0, none.out);
    assert.match(none.out, /nothing to take down/);
    says("worker-exists");
    says("not-ours");
    assert.match(run("take-down.sh", "shoresh").out, /did not put there/);
    says("account-fails");
    const { code, out } = run("take-down.sh", "shoresh");
    assert.equal(code, 1, out);
    assert.match(out, /couldn't be asked/);
    assert.deepEqual(changes(), []);
  });
});

describe("checking it from outside", () => {
  const SIGN_IN =
    "302|https://team.cloudflareaccess.com/cdn-cgi/access/login/x|";
  /** Plain http sends on to https, unless a test says otherwise. */
  const answers = (https: string, http = "301|https://x/|"): void => {
    standIn(
      path.join(dir, "bin/curl"),
      `${note("curl")}; for last; do :; done; case "$last" in http://*) printf %s "${http.split("|")[0] ?? ""}" ;; *) printf %s '${https}' ;; esac`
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
    assert.ok(
      calls().some((call) => call.endsWith(`https://${HOST}/app/`)),
      out
    );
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
    says("worker-exists");
    run("take-down.sh", "anything", "go", "made-up");
    assert.ok(calls().some((call) => call.startsWith("wrangler deploy ")));
    assert.ok(calls().includes("wrangler delete --name shoresh"));
  });
});
