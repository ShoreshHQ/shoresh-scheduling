/**
 * A made-up camp's update checking itself, the health check, and two camp files side by side
 * (skills/install-cloudflare), against the stand-ins in install-camp.ts.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  dir,
  copy,
  campFileText,
  saved,
  put,
  standIn,
  note,
  calls,
  sh,
  script,
  run,
  HOST,
  says,
  unsay,
  installed,
  changes,
  uploads,
  go,
  commit,
  HEAD,
  asPrinted,
  TABLES
} from "./install-camp.ts";

describe("an update checks itself", () => {
  const SIGN_IN = "302|https://made-up.cloudflareaccess.com/x|";
  /**
   * What a stranger gets: `before` while the version that was there is live, `after` once another is.
   */
  const outside = (before: string, after: string): void => {
    standIn(
      path.join(dir, "bin/curl"),
      `case "$*" in *http_code*) ${note("curl")}; if grep -q '"version":"v0"' "${dir}/worker.json"; then printf '${before}'; else printf '${after}'; fi ;; *) exit 6 ;; esac`
    );
    standIn(
      path.join(dir, "bin/sleep"),
      `[ "$1" != 20 ] || { ${note("sleep")}; exit 0; }; exec /bin/sleep "$@"`
    );
  };
  const rollbacks = (): string[] =>
    calls().filter((call) => call.startsWith("wrangler rollback "));
  const live = (): string =>
    (
      JSON.parse(readFileSync(path.join(dir, "worker.json"), "utf8")) as {
        version: string;
      }
    ).version;
  /** A camp running this code, and a change of its own to upload. */
  const changed = (file = "note.txt"): string => {
    const was = HEAD();
    installed({ SCHEDULER_COMMIT: was });
    commit(file, "a change of the camp's own");
    return was;
  };

  it("goes back by itself when the check fails afterwards, and says so", () => {
    const was = changed();
    outside(SIGN_IN, "500||");
    const { code, out } = go("deploy-camp.sh", "update");
    assert.equal(code, 1, out);
    assert.equal(uploads().length, 1);
    assert.equal(rollbacks().length, 1, out);
    assert.equal(live(), "v0");
    assert.match(out, /^FAIL /m);
    assert.match(out, new RegExp(`WENT BACK.*${was}`));
    assert.match(out, /update is not online/);
  });

  it("stays, and says what it saw, when the check passes", () => {
    changed();
    outside(SIGN_IN, SIGN_IN);
    const { code, out } = go("deploy-camp.sh", "update");
    assert.equal(code, 0, out);
    assert.deepEqual(rollbacks(), []);
    assert.match(out, /^DONE: uploaded/m);
    assert.match(out, /^ok +the app: sent to Cloudflare's sign-in/m);
    assert.match(out, /Not checked: .*signed-in/);
  });

  it("asks again before going back, since a new version can be slow to answer", () => {
    changed();
    outside(SIGN_IN, SIGN_IN);
    standIn(
      path.join(dir, "bin/curl"),
      `case "$*" in *http_code*) if ! grep -q '"version":"v0"' "${dir}/worker.json" && [ ! -e "${dir}/slept" ]; then exit 6; fi; printf '${SIGN_IN}' ;; *) exit 6 ;; esac`
    );
    standIn(
      path.join(dir, "bin/sleep"),
      `[ "$1" != 20 ] || { : > "${dir}/slept"; exit 0; }; exec /bin/sleep "$@"`
    );
    const { code, out } = go("deploy-camp.sh", "update");
    assert.equal(code, 0, out);
    assert.deepEqual(rollbacks(), []);
  });

  it("never goes back over a change of the camp's tables: it says so and stops", () => {
    changed(TABLES);
    outside(SIGN_IN, "500||");
    assert.match(
      run("deploy-camp.sh", "update", copy).out,
      /^If it fails: .*tables/m
    );
    const { code, out } = go("deploy-camp.sh", "update");
    assert.equal(code, 1, out);
    assert.deepEqual(rollbacks(), []);
    assert.notEqual(live(), "v0");
    assert.match(out, /STOPPED: .*tables/);
    assert.doesNotMatch(out, /WENT BACK/);
  });

  it("doesn't go back when it can't compare the tables, or it failed before the update too", () => {
    installed();
    outside(SIGN_IN, "500||");
    const unknown = go("deploy-camp.sh", "update");
    assert.equal(unknown.code, 1, unknown.out);
    assert.deepEqual(rollbacks(), []);

    changed();
    outside("500||", "500||");
    const already = go("deploy-camp.sh", "update");
    assert.equal(already.code, 1, already.out);
    assert.match(already.out, /before this update too/);
    assert.deepEqual(rollbacks(), []);
  });

  it("is never taken back when it mends: what was there before is what's broken", () => {
    changed();
    outside(SIGN_IN, "500||");
    const look = run("deploy-camp.sh", "mend", copy);
    const { code, out } = asPrinted(look.out);
    assert.equal(code, 1, out);
    assert.deepEqual(rollbacks(), []);
  });

  it("says the new version is still there when going back fails", () => {
    for (const how of ["rollback-fails", "rollback-declined"]) {
      changed(`${how}.txt`);
      outside(SIGN_IN, "500||");
      says(how);
      const { code, out } = go("deploy-camp.sh", "update");
      assert.equal(code, 1, out);
      assert.doesNotMatch(out, /WENT BACK/);
      assert.match(out, /STOPPED: .*still/);
      unsay(how);
    }
  });
});

describe("the health check", () => {
  const GOOD = {
    ACCESS_TEAM_DOMAIN: "https://made-up.cloudflareaccess.com",
    ACCESS_AUD: "f".repeat(64),
    OWNER_EMAIL: "owner@example.org"
  };
  const outside = (answer: string): void => {
    standIn(
      path.join(dir, "bin/curl"),
      `case "$1" in --version) echo "curl 8.7.1" ;; *) for last; do :; done; case "$last" in http://*) printf '301|https://${HOST}/' ;; *) printf '${answer}' ;; esac ;; esac`
    );
  };
  const fine = "302|https://made-up.cloudflareaccess.com/x||max-age=600";
  const health = (): { code: number; out: string } => run("camp-health.sh");

  it("says well, in words, and changes nothing", () => {
    installed({ ...GOOD, SCHEDULER_COMMIT: HEAD() });
    outside(fine);
    const before = readFileSync(path.join(dir, "worker.json"), "utf8");
    const { code, out } = health();
    assert.equal(code, 0, out);
    assert.match(out, /^WELL:/m);
    assert.doesNotMatch(out, /^NOT WELL:/m);
    assert.match(out, /Not checked: /);
    assert.deepEqual(changes(), []);
    assert.equal(readFileSync(path.join(dir, "worker.json"), "utf8"), before);
    for (const value of Object.values(GOOD)) {
      assert.ok(!out.includes(value), out);
    }
  });

  it("says what isn't well, and who must act", () => {
    installed({ ...GOOD, GO_BACK: "on" });
    outside(fine);
    const left = health();
    assert.equal(left.code, 2, left.out);
    assert.match(left.out, /^NOT WELL: +.*settings/m);
    assert.match(left.out, /^WELL: +.*outside/m);

    installed(GOOD);
    outside("200||");
    const open = health();
    assert.equal(open.code, 1, open.out);
    assert.match(open.out, /^NOT WELL: +.*outside/m);
    assert.match(open.out, /^WELL: +.*settings/m);

    // No address to ask: never a pass.
    installed({ ...GOOD, SCHEDULER_ADDRESS: "" });
    const unknown = health();
    assert.equal(unknown.code, 1, unknown.out);
    assert.match(unknown.out, /^NOT WELL: .*address/m);

    unsay("worker.json");
    const none = health();
    assert.equal(none.code, 1, none.out);
    assert.deepEqual(changes(), []);
  });
});

describe("two camp files, before an update and after", () => {
  const compare = (a: string, b: string): { code: number; out: string } => {
    const typed = path.join(dir, "typed.sh");
    put(typed, `node "${script("camp-file.mjs")}" "${a}" "${b}"\n`);
    return sh(typed);
  };
  /** The made-up file with other rows, printed as Shoresh would. */
  const withRows = (name: string, change: (rows: Row[]) => Row[]): string => {
    const file = JSON.parse(campFileText()) as {
      form: number;
      camp: unknown;
      rows: Row[];
      print: string;
    };
    file.rows = change(file.rows);
    file.print = createHash("sha256")
      .update(JSON.stringify([file.form, file.camp, file.rows]))
      .digest("hex");
    return saved(name, JSON.stringify(file));
  };
  interface Row {
    kind: string;
    id: string;
    row: Record<string, string>;
  }

  it("says every record is the same only when it is, in counts alone", () => {
    const same = compare(
      copy,
      withRows("same.camp", (rows) => rows)
    );
    assert.equal(same.code, 0, same.out);
    assert.match(same.out, /^SAME: .*3 records/m);

    const other = withRows("other.camp", ([first, , ...rest]) => [
      { ...(first ?? assert.fail("no row")), row: { name: "Changed Child" } },
      ...rest,
      { kind: "campers", id: "9", row: { name: "New Child" } }
    ]);
    const { code, out } = compare(copy, other);
    assert.equal(code, 1, out);
    assert.match(
      out,
      /^NOT THE SAME: 1 record changed, 1 only in the first, 1 only in the second/m
    );
    assert.doesNotMatch(out, /Child|Made-up/);

    const turned = withRows("turned.camp", (rows) => rows.toReversed());
    assert.equal(compare(copy, turned).code, 1);
    assert.equal(compare(copy, saved("cut.camp", "{")).code, 1);
  });
});
