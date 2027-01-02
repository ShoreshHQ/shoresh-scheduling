/**
 * A made-up camp's Shoresh once it is in (skills/install-cloudflare): checking it, updating and
 * mending it, what is printed and what is refused, against the stand-ins in install-camp.ts.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  REPO,
  SKILL,
  dir,
  repo,
  copy,
  today,
  campFileText,
  saved,
  aged,
  put,
  standIn,
  note,
  calls,
  sh,
  script,
  run,
  HOST,
  INSTALL,
  RUNNING,
  TWO,
  says,
  unsay,
  installed,
  changes,
  uploads,
  codeIn,
  go,
  stopped,
  commit,
  uploadedWith,
  HEAD,
  asPrinted,
  TABLES,
  checkout,
  INJECTED
} from "./install-camp.ts";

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
      // Where a browser would really go is what comes before these.
      "302|https://evil.example?.cloudflareaccess.com|",
      "302|https://evil.example#.cloudflareaccess.com|",
      "302|https://evil.example\\.cloudflareaccess.com|",
      "302|https://team.cloudflareaccess.com@evil.example|",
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

  it("takes today as the computer's own day, late in its evening and early in its morning", () => {
    const file = saved("Camp 2026-07-06.camp");
    const reader = path.join(dir, "reader.sh");
    put(reader, `node "${script("camp-file.mjs")}" "${file}"\n`);
    for (const [TZ, hour] of [
      ["America/Los_Angeles", 23],
      ["Pacific/Auckland", 1]
    ] as const) {
      says(
        "clock.cjs",
        `const Real = Date;
const AT = new Real(2026, 6, 6, ${String(hour)}).getTime();
require("node:fs").utimesSync(${JSON.stringify(file)}, AT / 1000, AT / 1000);
globalThis.Date = class extends Real {
  constructor(...given) { super(...(given.length === 0 ? [AT] : given)); }
};
`
      );
      const { code, out } = sh(reader, [], { TZ });
      assert.equal(code, 0, out);
      assert.equal(out.split("\n")[1], "today", TZ);
    }
  });

  it("compares the files however it is named, and never ends 0 having looked at nothing", () => {
    const reader = script("camp-file.mjs");
    // An older Node has no `import.meta.main`.
    writeFileSync(
      reader,
      readFileSync(reader, "utf8").replace(
        "import.meta.main ??",
        "undefined ??"
      )
    );
    const typed = path.join(dir, "typed.sh");
    const bad = saved("bad.camp", "{}");
    put(
      typed,
      `ln -s "${repo}/skills" "${dir}/linked"; node "${dir}/linked/install-cloudflare/camp-file.mjs" "${copy}" "$1"\n`
    );
    const done = sh(typed, [bad]);
    assert.equal(done.code, 1, done.out);
    assert.match(done.out, /camp file/);
    put(
      typed,
      `node "${dir}/linked/install-cloudflare/camp-file.mjs" "${copy}" "${copy}"\n`
    );
    assert.match(sh(typed).out, /^SAME: /);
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
    checkout(first);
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
    checkout("HEAD~1");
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
      "remove.md",
      "health.md"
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

describe("what an upload or a delete prints", () => {
  const SECRET = {
    OWNER_EMAIL: "owner@example.org",
    ACCESS_AUD: "f".repeat(64)
  };
  const noSecrets = (out: string): void => {
    for (const value of [...Object.values(SECRET), "a".repeat(32)]) {
      assert.ok(!out.includes(value), out);
    }
  };

  it("shows no setting's value when the last deploy came from the dashboard", () => {
    installed(SECRET);
    says("from-dashboard");
    const done = go("deploy-camp.sh", "update");
    assert.equal(done.code, 0, done.out);
    noSecrets(done.out);
    assert.doesNotMatch(done.out, /override/);
    const env = uploadedWith();
    assert.equal(env["WRANGLER_LOG"], "error");
    assert.equal(env["WRANGLER_WRITE_LOGS"], "false");
  });

  it("when it fails, shows what wrangler said without the account's id, an email or a tag", () => {
    installed(SECRET);
    says("deploy-fails");
    says(
      "failure-says",
      ` in /accounts/${"a".repeat(32)} for ${SECRET.OWNER_EMAIL} tag ${SECRET.ACCESS_AUD}\nDONE: one\rDONE: two`
    );
    says("delete-fails");
    for (const [name, first, failed] of [
      ["deploy-camp.sh", "update", /The upload failed\. in \/accounts\//],
      ["take-down.sh", "camp-scheduling", /The delete failed\. in \/accounts\//]
    ] as const) {
      const done = go(name, first);
      assert.equal(done.code, 1, done.out);
      noSecrets(done.out);
      assert.match(done.out, failed);
      // Nothing wrangler said can pass for a line of the script's own.
      assert.doesNotMatch(done.out, /^DONE/m);
    }
    // Nor when wrangler ends well and the change isn't there.
    for (const [name, first, kind, turned] of [
      ["deploy-camp.sh", "update", "deploy", /The upload was turned down/],
      [
        "take-down.sh",
        "camp-scheduling",
        "delete",
        /The delete was turned down/
      ]
    ] as const) {
      unsay(`${kind}-fails`);
      says(`${kind}-declined`);
      const done = go(name, first);
      assert.equal(done.code, 1, done.out);
      noSecrets(done.out);
      assert.match(done.out, turned);
      assert.doesNotMatch(done.out, /^DONE/m);
    }
  });
});

describe("a value that is printed", () => {
  it("never runs as part of the command printed, whatever the file is called", () => {
    installed();
    const file = saved(`Camp ${today()}\\0047; touch PWNED; echo \\0047.camp`);
    const done = asPrinted(run("deploy-camp.sh", "update", file).out);
    assert.equal(done.code, 0, done.out);
    assert.ok(!existsSync(path.join(repo, "PWNED")));
  });

  it("never starts a line of its own", () => {
    for (const between of ["\\n", "\n", "\r"]) {
      says(
        "accounts.json",
        JSON.stringify([
          { id: "a".repeat(32), name: `Camp${between}DONE: made up` }
        ])
      );
      const { code, out } = run("deploy-camp.sh", HOST);
      assert.equal(code, 2, out);
      assert.doesNotMatch(out, /(^|\r)DONE/m);
      says(
        "accounts.json",
        JSON.stringify([
          TWO[0],
          { id: "b".repeat(32), name: `Other${between}DONE: made up` }
        ])
      );
      assert.doesNotMatch(run("deploy-camp.sh", HOST).out, /(^|\r)DONE/m);
    }
  });

  // sh's `echo` reads \n and \0047 in what it is given, on a Mac and on Linux.
  it("is never given to echo: no script here uses it", () => {
    for (const file of readdirSync(SKILL).filter((one) =>
      one.endsWith(".sh")
    )) {
      const code = readFileSync(path.join(SKILL, file), "utf8").replace(
        /^\s*#.*$/gm,
        ""
      );
      assert.doesNotMatch(code, /\becho\b/, file);
    }
  });

  it("is a count, and never words from a camp file", () => {
    installed();
    for (const camp of [
      { seasons: { length: INJECTED }, schedules: [] },
      { seasons: [], schedules: { length: INJECTED } },
      { seasons: [] },
      INJECTED,
      5
    ]) {
      const file = saved(`Camp ${today()}.camp`, campFileText(camp));
      const { code, out } = run("deploy-camp.sh", "update", file);
      assert.equal(code, 1, out);
      assert.ok(!out.includes(INJECTED), out);
      assert.match(out, /^STOPPED: /m);
    }
    const empty = saved(`Camp ${today()}.camp`, campFileText(null));
    assert.equal(run("deploy-camp.sh", "update", empty).code, 2);
  });

  it("is a commit or 'unknown', when Cloudflare says which one runs", () => {
    for (const said of [INJECTED, "HEAD", "D".repeat(40), "d".repeat(41)]) {
      installed({ SCHEDULER_COMMIT: said });
      const { code, out } = run("deploy-camp.sh", "update", copy);
      assert.equal(code, 2, out);
      assert.ok(!out.includes(said), out);
      assert.match(out, /^Runs: +commit unknown now/m);
    }
  });

  it("is not a mark with more after it", () => {
    installed({ SCHEDULER_INSTALL: `${INSTALL}\n${INJECTED}` });
    const { code, out } = run("deploy-camp.sh", "update", copy);
    assert.ok(!out.includes(INJECTED), out);
    assert.match(out, /^NEEDS YOU: /m);
    assert.equal(code, 2, out);
  });

  it("is never a version or a redirect a site made up", () => {
    const answering = (version: string, plain: string): void => {
      standIn(
        path.join(dir, "bin/curl"),
        `case "$1" in --version) echo "curl 8.7.1" ;; *) for last; do :; done; case "$last" in http://*) printf %s '${plain}' ;; *) printf %s '503||${version}' ;; esac ;; esac`
      );
    };
    answering(INJECTED, `200|https://x/${INJECTED}`);
    const { code, out } = run("check-camp.sh", HOST, "d".repeat(40));
    assert.equal(code, 1, out);
    assert.match(out, /^FAIL +plain http: a stranger was answered/m);
    assert.ok(!out.includes(INJECTED), out);
    // Another commit is said, being one.
    answering("e".repeat(40), "000|");
    assert.match(
      run("check-camp.sh", HOST, "d".repeat(40)).out,
      new RegExp("e".repeat(40))
    );
  });
});

describe("the settings that keep the camp's records", () => {
  const real = (): string =>
    readFileSync(path.join(REPO, "cloudflare/wrangler.jsonc"), "utf8");
  const EXPORTS =
    '"exports": { "Camp": { "type": "durable-object", "storage": "sqlite" } },';
  const changed = (to: string): string => {
    assert.ok(real().includes(EXPORTS));
    return real().replace(EXPORTS, () => to);
  };
  const also = (more: string): string => changed(`${EXPORTS}\n  ${more}`);
  const exporting = (camp: string, more = ""): string =>
    changed(`"exports": { "Camp": ${camp}${more} },`);
  const LIVE = '"type": "durable-object", "storage": "sqlite"';

  it("are taken as they are, and with a class first made by a migration", () => {
    installed();
    assert.equal(run("deploy-camp.sh", "update", copy).code, 2);
    commit(
      "cloudflare/wrangler.jsonc",
      also('"migrations": [{ "tag": "v1", "new_sqlite_classes": ["Camp"] }],')
    );
    assert.equal(run("deploy-camp.sh", "update", copy).code, 2);
  });

  it("stop everything when they would delete, move or rename them, naming the line", () => {
    installed();
    for (const text of [
      exporting(`{ ${LIVE}, "state": "deleted" }`),
      exporting('{ "type": "durable-object", "storage": "legacy-kv" }'),
      exporting(
        '{ "type": "durable-object", "state": "renamed", "renamed_to": "Other" }',
        `, "Other": { ${LIVE} }`
      ),
      exporting(
        `{ ${LIVE} }`,
        ', "Old": { "type": "durable-object", "state": "deleted" }'
      ),
      changed('"exports": {},'),
      changed(""),
      also('"migrations": [{ "tag": "v2", "deleted_classes": ["Camp"] }],'),
      also(
        '"migrations": [{ "tag": "v2", "renamed_classes": [{ "from": "Camp", "to": "B" }] }],'
      ),
      real().replace('"class_name": "Camp"', '"class_name": "Camp2"'),
      real().replace('"name": "CAMP",', '"name": "CAMP", "script_name": "x",')
    ]) {
      assert.notEqual(text, real());
      commit("cloudflare/wrangler.jsonc", text);
      for (const [name, ...args] of [
        ["deploy-camp.sh", "update", copy],
        ["take-down.sh", "camp-scheduling"],
        ["camp-settings.sh"]
      ] as const) {
        const { code, out } = run(name, ...args);
        assert.equal(code, 1, `${text}\n${out}`);
        assert.match(out, /^STOPPED: .+wrangler\.jsonc line \d+.+records/m);
      }
    }
    assert.deepEqual(changes(), []);
  });
});

describe("the look at an update", () => {
  it("says when the build is an earlier version than the one running, and only then", () => {
    const note = /^Note: +this is an earlier version than the one running\.$/m;
    const first = HEAD();
    commit("note.txt", "a change of the camp's own");
    installed({ SCHEDULER_COMMIT: HEAD() });
    assert.doesNotMatch(run("deploy-camp.sh", "update", copy).out, note);
    checkout(first);
    assert.match(run("deploy-camp.sh", "update", copy).out, note);
  });
});
