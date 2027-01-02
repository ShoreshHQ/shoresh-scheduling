/**
 * Putting a made-up camp's Shoresh online and taking it down (skills/install-cloudflare), against
 * the stand-ins in install-camp.ts.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, utimesSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  REPO,
  dir,
  repo,
  copy,
  put,
  standIn,
  calls,
  environment,
  sh,
  script,
  run,
  HOST,
  SCRIPT_NAME,
  INSTALL,
  TWO,
  says,
  unsay,
  logged,
  installed,
  somebodys,
  changes,
  uploads,
  codeIn,
  go,
  stopped,
  commit,
  uploadedWith,
  own,
  cleared,
  NAMES,
  namesTheUnlooked
} from "./install-camp.ts";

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
  it("at a Worker named camp-scheduling that this skill didn't put there, needing the person", () => {
    somebodys();
    for (const args of [
      [HOST],
      ["update", copy],
      ["update", copy, "go", "00000000"]
    ]) {
      const { code, out } = run("deploy-camp.sh", ...args);
      assert.equal(code, 2, out);
      assert.match(out, /^NEEDS YOU: .+ Next: .+/m);
      assert.deepEqual(changes(), [], out);
    }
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
    // It does ask the address, as a stranger (camp-update.test.ts), never whether it is free.
    assert.deepEqual(
      calls().filter((call) => /^dig |^curl .*--doh-url/.test(call)),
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
        `^wrangler deploy --var RUNS_ON:cloudflare --var SCHEDULER_INSTALL:[0-9a-f]{32} --var SCHEDULER_COMMIT:[0-9a-f]{40} --var SCHEDULER_ADDRESS:${HOST} --var SCHEDULER_BACK:no --message Shoresh [0-9a-f]{40} --durable-objects-code-update-mode immediate --domain ${HOST} --config wrangler\\.jsonc$`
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
      WRANGLER_LOG_PATH: "made-up",
      STARTED_BY: "x",
      CLOUDFLARE_API_TOKEN: "made-up-token"
    });
    assert.equal(done.code, 0, done.out);
    assert.equal(uploadedWith()["WRANGLER_LOG"], "error");
    assert.equal(uploadedWith()["WRANGLER_LOG_PATH"], undefined);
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
