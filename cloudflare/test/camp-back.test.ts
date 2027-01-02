/**
 * A made-up camp's version from before, put back on request (`deploy-camp.sh back`,
 * skills/install-cloudflare), against the stand-ins in install-camp.ts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  dir,
  copy,
  put,
  sh,
  run,
  go,
  script,
  HOST,
  says,
  unsay,
  installed,
  changes,
  uploads,
  standIn,
  commit,
  HEAD,
  asPrinted,
  TABLES,
  SIGN_IN,
  outside,
  rollbacks,
  live,
  INSTALL,
  repo,
  checkout,
  SKILL
} from "./install-camp.ts";

// The sign-in hides a broken Shoresh from the automatic return, so a person can ask for it.
describe("the version from before, put back on request", () => {
  const SETTINGS = {
    SCHEDULER_INSTALL: INSTALL,
    SCHEDULER_ADDRESS: HOST,
    ACCESS_TEAM_DOMAIN: "https://made-up.cloudflareaccess.com",
    ACCESS_AUD: "f".repeat(64),
    OWNER_EMAIL: "owner@example.org"
  };
  type Vars = Record<string, string>;
  const without = (name: string): Vars =>
    Object.fromEntries(
      Object.entries(SETTINGS).filter(([one]) => one !== name)
    );
  /** Versions that ran, oldest first; the last is live. */
  const ran = (...all: Vars[]): void => {
    const versions = all.map((vars, at) => ({
      version: `v${String(at)}`,
      // As the upload marks a good update: with its own commit.
      vars: { SCHEDULER_BACK: vars["SCHEDULER_COMMIT"] ?? "", ...vars }
    }));
    says(
      "kept.json",
      JSON.stringify(
        Object.fromEntries(versions.map((one) => [one.version, one]))
      )
    );
    says("history.json", JSON.stringify(versions.map((one) => one.version)));
    says("worker.json", JSON.stringify(versions.at(-1)));
  };
  /** An earlier commit and the one that broke it, which changed `file`. */
  const broke = (
    file = "note.txt",
    earlier: Vars = {},
    now: Vars = {}
  ): { was: string; is: string } => {
    const was = HEAD();
    commit(file, "the update that broke it");
    const is = HEAD();
    ran(
      { ...SETTINGS, SCHEDULER_COMMIT: was, ...earlier },
      { ...SETTINGS, SCHEDULER_COMMIT: is, ...now }
    );
    return { was, is };
  };
  const look = (): { code: number; out: string } =>
    run("deploy-camp.sh", "back");
  const refuses = (why: RegExp): void => {
    const { code, out } = look();
    assert.equal(code, 1, out);
    assert.match(out, why);
    assert.doesNotMatch(out, / go [0-9a-f]{8}/);
    assert.deepEqual(changes(), [], out);
  };

  /** As `refuses`, once other changes have been made. */
  const refuses2 = (why: RegExp): void => {
    const before = changes();
    const { code, out } = look();
    assert.equal(code, 1, out);
    assert.match(out, why);
    assert.deepEqual(changes(), before, out);
  };

  it("looks, then on the person's yes goes back and checks from outside", () => {
    const { was, is } = broke();
    outside(SIGN_IN, SIGN_IN);
    // It needs no camp file, and no clean tree: nothing is uploaded from here.
    put(path.join(repo, "half-fixed.txt"), "x");
    const seen = look();
    assert.equal(seen.code, 2, seen.out);
    assert.match(seen.out, new RegExp(`^Runs: .*${is}`, "m"));
    assert.match(seen.out, new RegExp(`^Back to: .*${was}`, "m"));
    assert.match(seen.out, /records .*stay/);
    assert.match(seen.out, /camp file/);
    assert.deepEqual(changes(), []);
    const done = asPrinted(seen.out);
    assert.equal(done.code, 0, done.out);
    assert.equal(live(), "v0");
    assert.equal(changes().length, 1, done.out);
    assert.match(rollbacks()[0] ?? "", /^wrangler rollback v0 .*immediate/);
    assert.match(
      done.out,
      /^ +check: ok +the app: sent to Cloudflare's sign-in/m
    );
    assert.deepEqual(done.out.match(/^(DONE|STOPPED|NEEDS YOU):/gm), ["DONE:"]);
    for (const value of [SETTINGS.OWNER_EMAIL, SETTINGS.ACCESS_AUD]) {
      assert.ok(!(seen.out + done.out).includes(value));
    }
  });

  it("refuses over a change of the camp's tables, or when they can't be compared", () => {
    broke(TABLES);
    refuses(/tables changed/);
    broke("a.txt", { SCHEDULER_COMMIT: "e".repeat(40) });
    refuses(/can't be compared/);
    broke("b.txt", {}, { SCHEDULER_COMMIT: "e".repeat(40) });
    refuses(/can't be compared/);
  });

  it("refuses with nothing earlier, two versions live, or the same code before", () => {
    ran({ ...SETTINGS, SCHEDULER_COMMIT: HEAD() });
    refuses(/no earlier version/);
    broke();
    says("two-live");
    refuses(/2 versions/);
    unsay("two-live");
    const same = { ...SETTINGS, SCHEDULER_COMMIT: HEAD() };
    ran(same, same);
    refuses(/same code/);
  });

  it("refuses to go over a setting the person changed, such as a shut site", () => {
    // Shut by deleting the owner: the version before still has it.
    const { is } = broke();
    const shut = without("OWNER_EMAIL");
    ran(
      { ...SETTINGS, SCHEDULER_COMMIT: HEAD() },
      { ...shut, SCHEDULER_COMMIT: is }
    );
    refuses(/setting.* changed/);
    broke("a.txt", {}, { GO_BACK: "on" });
    refuses(/setting.* changed/);
    broke("b.txt", {}, { SCHEDULER_ADDRESS: "new.example.org" });
    refuses(/setting.* changed/);
  });

  it("refuses a version before that lacks the sign-in settings, or isn't this Shoresh's", () => {
    const was = HEAD();
    commit("note.txt", "x");
    const now = { ...SETTINGS, SCHEDULER_COMMIT: HEAD() };
    for (const name of ["OWNER_EMAIL", "ACCESS_AUD", "ACCESS_TEAM_DOMAIN"]) {
      ran({ ...without(name), SCHEDULER_COMMIT: was }, now);
      refuses(/lacks the sign-in settings/);
    }
    ran(
      {
        ...SETTINGS,
        SCHEDULER_INSTALL: "a".repeat(32),
        SCHEDULER_COMMIT: was
      },
      now
    );
    refuses(/version before isn't this/);
  });

  it("takes no go-ahead once another version is live, or one made for an update", () => {
    const { was, is } = broke();
    const seen = look();
    commit("another.txt", "x");
    ran(
      { ...SETTINGS, SCHEDULER_COMMIT: was },
      { ...SETTINGS, SCHEDULER_COMMIT: is },
      { ...SETTINGS, SCHEDULER_COMMIT: HEAD() }
    );
    const done = asPrinted(seen.out);
    assert.equal(done.code, 1, done.out);
    assert.match(done.out, /doesn't fit/);
    const update = /go ([0-9a-f]{8})/.exec(
      run("deploy-camp.sh", "update", copy).out
    )?.[1];
    assert.ok(update);
    const crossed = run("deploy-camp.sh", "back", "go", update);
    assert.match(crossed.out, /doesn't fit/);
    assert.deepEqual(rollbacks(), []);
  });

  it("refuses the go-ahead when a setting was changed since the look", () => {
    const { was, is } = broke();
    const seen = look();
    // A change in the dashboard makes a version of its own.
    ran(
      { ...SETTINGS, SCHEDULER_COMMIT: was },
      { ...SETTINGS, SCHEDULER_COMMIT: is },
      { ...SETTINGS, SCHEDULER_COMMIT: is, OWNER_EMAIL: "other@example.org" }
    );
    const done = asPrinted(seen.out);
    assert.equal(done.code, 1, done.out);
    assert.deepEqual(rollbacks(), []);
  });

  // The older commit runs its own scripts, which may not know today's words.
  it("can still mend from an older commit, as update.md writes it", () => {
    commit("skills/install-cloudflare/deploy-camp.sh", "exit 1\n");
    const old = HEAD();
    checkout("HEAD~1");
    const today = HEAD();
    installed({ SCHEDULER_COMMIT: today });
    checkout(old);
    const line = /`(git checkout <[^`]+)`/.exec(
      readFileSync(path.join(SKILL, "update.md"), "utf8")
    )?.[1];
    assert.ok(line);
    const typed = path.join(dir, "typed.sh");
    put(
      typed,
      `git config user.name t; git config user.email t@example.org; ${line.replace("<the commit you came from>", today)}\n`
    );
    assert.equal(sh(typed).code, 0);
    const seen = run("deploy-camp.sh", "mend", copy);
    assert.equal(seen.code, 2, seen.out);
  });

  it("is never a plain success when the check fails, it can't be asked, or going back didn't happen", () => {
    for (const [how, answer, code, said] of [
      ["", "200||", 1, /^STOPPED: .*check fails.*stranger/m],
      ["", "500||", 1, /^STOPPED: .*check fails/m],
      ["", "403||", 2, /^NEEDS YOU: .*sign-in/m],
      ["rollback-fails", SIGN_IN, 1, /check-camp\.sh camp\.example\.org' now/],
      [
        "rollback-declined",
        SIGN_IN,
        1,
        /check-camp\.sh camp\.example\.org' now/
      ],
      [
        "rolled-then-account-fails",
        SIGN_IN,
        1,
        /check-camp\.sh camp\.example\.org' now/
      ]
    ] as const) {
      broke(`${how}${String(Math.random())}.txt`);
      outside(answer, answer);
      if (how !== "") {
        says(how);
      }
      const done = asPrinted(look().out);
      assert.equal(done.code, code, done.out);
      assert.match(done.out, said);
      assert.doesNotMatch(done.out, /^DONE/m);
      unsay(how === "" ? "account-fails" : how);
      unsay("account-fails");
    }
  });

  it("refuses with no Shoresh there, or a version it can't read", () => {
    refuses(/no Shoresh\./);
    broke();
    const file = path.join(dir, "worker.json");
    put(file, readFileSync(file, "utf8").replace('"v1"', `"v1'x"`));
    refuses(/couldn't be asked/);
  });

  it("never says done when it couldn't check afterwards", () => {
    const none = { SCHEDULER_ADDRESS: "" };
    broke("a.txt", none, none);
    outside(SIGN_IN, SIGN_IN);
    const unrecorded = asPrinted(look().out);
    assert.equal(unrecorded.code, 2, unrecorded.out);
    assert.match(unrecorded.out, /^NEEDS YOU: .*no address is recorded/m);

    broke("b.txt");
    const seen = look();
    put(script("check-camp.sh"), "kill -9 $$\n");
    const cut = asPrinted(seen.out);
    assert.equal(cut.code, 1, cut.out);
    assert.match(cut.out, /^STOPPED: .*didn't finish/m);
  });

  /** The version at `open` answers strangers; every other one sends them to the sign-in. */
  const openAt = (open: string): void => {
    outside(SIGN_IN, SIGN_IN);
    standIn(
      path.join(dir, "bin/curl"),
      `case "$*" in *http_code*) if grep -q ${open} "${dir}/worker.json"; then printf '200||'; else printf '${SIGN_IN}'; fi ;; *) exit 6 ;; esac`
    );
  };

  for (const way of ["mend", "update"]) {
    it(`never offers an open version after ${way} put a fix over it`, () => {
      const was = HEAD();
      commit("note.txt", "opens the site");
      const open = HEAD();
      commit("note.txt", "fixed");
      ran(
        { ...SETTINGS, SCHEDULER_COMMIT: was },
        { ...SETTINGS, SCHEDULER_COMMIT: open }
      );
      openAt(open);
      const fixed = asPrinted(run("deploy-camp.sh", way, copy).out);
      refuses2(/check failed or never ran/);
      assert.match(uploads()[0] ?? "", / SCHEDULER_BACK:no /, fixed.out);
    });
  }

  it("never offers an open version after a mend by scripts from before the mark", () => {
    const name = "skills/install-cloudflare/deploy-camp.sh";
    const now = readFileSync(script("deploy-camp.sh"), "utf8");
    const marking = 'set -- "$@" --var "SCHEDULER_BACK:$can_back"\n';
    assert.ok(now.includes(marking));
    commit(name, now.replace(marking, ""));
    const old = HEAD();
    commit(name, now);
    const was = HEAD();
    commit("note.txt", "opens the site");
    const open = HEAD();
    ran(
      { ...SETTINGS, SCHEDULER_COMMIT: was },
      { ...SETTINGS, SCHEDULER_COMMIT: open }
    );
    openAt(open);
    checkout(old);
    asPrinted(run("deploy-camp.sh", "mend", copy).out);
    assert.equal(uploads().length, 1);
    checkout(open);
    refuses2(/^STOPPED: /m);
  });

  it("never offers the update that was taken back, though it was an older commit", () => {
    const old = HEAD();
    commit("note.txt", "what runs");
    const now = HEAD();
    ran({ ...SETTINGS, SCHEDULER_COMMIT: now });
    openAt(old);
    checkout(old);
    assert.match(go("deploy-camp.sh", "update").out, /^WENT BACK/m);
    checkout(now);
    refuses2(/was itself put back/);
  });

  it("takes an update that is broken behind the sign-in back once, not twice", () => {
    for (const before of [SIGN_IN, "403||"]) {
      const was = HEAD();
      ran({ ...SETTINGS, SCHEDULER_COMMIT: was });
      commit(`${String(before.length)}.txt`, "broken behind the sign-in");
      outside(before, SIGN_IN);
      go("deploy-camp.sh", "update");
      assert.ok(uploads().at(-1)?.includes(` SCHEDULER_BACK:${HEAD()} `));
      const done = asPrinted(look().out);
      assert.equal(done.code, before === SIGN_IN ? 0 : 2, done.out);
      assert.equal(live(), "v0");
      refuses2(/^STOPPED: /m);
    }
  });

  /** Four versions of four commits, each made from the one before. */
  const four = (): string[] =>
    ["a", "b", "c", "d"].map((name) => {
      commit(`${name}.txt`, name);
      return HEAD();
    });

  it("puts back the latest of the earlier versions", () => {
    const commits = four();
    ran(...commits.map((one) => ({ ...SETTINGS, SCHEDULER_COMMIT: one })));
    const seen = look();
    assert.match(
      seen.out,
      new RegExp(`^Back to: .*${commits[2] ?? ""}`, "m"),
      seen.out
    );
    outside(SIGN_IN, SIGN_IN);
    asPrinted(seen.out);
    assert.match(rollbacks()[0] ?? "", /^wrangler rollback v2 /);
  });

  it("passes over an earlier one that hadn't all the traffic", () => {
    const commits = four();
    ran(...commits.map((one) => ({ ...SETTINGS, SCHEDULER_COMMIT: one })));
    says("history.json", JSON.stringify(["v0", "v1", ["v2", "v0"], "v3"]));
    assert.match(
      look().out,
      new RegExp(`^Back to: .*${commits[1] ?? ""}`, "m")
    );
  });

  it("refuses when a sign-in setting is hidden, so can't be compared", () => {
    for (const name of ["OWNER_EMAIL", "ACCESS_AUD", "ACCESS_TEAM_DOMAIN"]) {
      const was = HEAD();
      commit(`${name}.txt`, "x");
      const hidden = (one: string): Vars => ({
        ...without(name),
        SCHEDULER_COMMIT: one
      });
      ran(hidden(was), hidden(HEAD()));
      for (const file of ["kept.json", "worker.json"]) {
        const at = path.join(dir, file);
        put(
          at,
          readFileSync(at, "utf8").replaceAll(
            '"vars":',
            `"secrets":["${name}"],"vars":`
          )
        );
      }
      refuses(/hidden/);
    }
  });

  it("looks again right before it goes back", () => {
    broke();
    outside(SIGN_IN, SIGN_IN);
    const seen = look();
    says("shut-now");
    const done = asPrinted(seen.out);
    assert.equal(done.code, 1, done.out);
    assert.match(done.out, /^STOPPED: .*changed in Cloudflare/m);
    assert.deepEqual(rollbacks(), []);
  });

  it("says a stranger was being answered, though going back shut them out", () => {
    broke();
    outside(SIGN_IN, "200||");
    // The version that runs is open; the one before is not.
    const done = asPrinted(look().out);
    assert.equal(done.code, 2, done.out);
    assert.match(done.out, /^WARNING: .*stranger/m);
    assert.match(done.out.trim().split("\n").at(-1) ?? "", /stranger/);
    assert.doesNotMatch(done.out, /^DONE/m);
  });
});
