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
    // At once, as the upload is: else the camp's storage runs the bad code for minutes more.
    assert.match(
      rollbacks()[0] ?? "",
      /--durable-objects-code-update-mode immediate/
    );
  });

  it("promises no return it can't give: behind the sign-in a broken camp looks well", () => {
    changed();
    outside(SIGN_IN, SIGN_IN);
    const look = run("deploy-camp.sh", "update", copy).out;
    assert.match(look, /^If it fails:.* NOT /m);
  });

  it("never ends as a success when it couldn't be checked, or the sign-in is gone", () => {
    installed({ SCHEDULER_ADDRESS: "" });
    outside(SIGN_IN, SIGN_IN);
    const unasked = go("deploy-camp.sh", "update");
    assert.equal(unasked.code, 2, unasked.out);
    assert.match(unasked.out, /NOT checked from outside/);

    changed();
    outside(SIGN_IN, "403||");
    const shut = go("deploy-camp.sh", "update");
    assert.equal(shut.code, 2, shut.out);
    assert.doesNotMatch(shut.out, /^DONE: uploaded/m);
    assert.deepEqual(rollbacks(), []);
  });

  it("never ends as a success when the check itself is cut off", () => {
    commit(
      "skills/install-cloudflare/check-camp.sh",
      `grep -q '"version":"v0"' "${dir}/worker.json" && exit 0\nkill -9 $$\n`
    );
    changed();
    const { code, out } = go("deploy-camp.sh", "update");
    assert.equal(code, 1, out);
    assert.doesNotMatch(out, /^DONE: uploaded/m);
    assert.deepEqual(rollbacks(), []);
  });

  it("never puts a version back over a setting someone changed meanwhile", () => {
    for (const when of ["before", "after"]) {
      changed(`${when}.txt`);
      outside(SIGN_IN, SIGN_IN);
      const isOld = `grep -q '"version":"v0"' "${dir}/worker.json"`;
      const edit = `sed 's/"version":"[^"]*"/"version":"theirs-${when}"/' "${dir}/worker.json" > "${dir}/edited"; cp "${dir}/edited" "${dir}/worker.json"`;
      standIn(
        path.join(dir, "bin/curl"),
        `case "$*" in *http_code*) if ${isOld}; then ${when === "before" ? `${edit}; ` : ""}printf '${SIGN_IN}'; elif grep -q theirs-before "${dir}/worker.json"; then printf '${SIGN_IN}'; else ${when === "after" ? `${edit}; ` : ""}printf '500||'; fi ;; *) exit 6 ;; esac`
      );
      const { code, out } = go("deploy-camp.sh", "update");
      assert.equal(code, 1, out);
      assert.ok(!rollbacks().some((call) => call.includes(" v0 ")), out);
      assert.doesNotMatch(out, /WENT BACK/);
    }
  });

  it("puts shutting the site first when a stranger is answered", () => {
    changed();
    outside("500||", "200||");
    const { code, out } = go("deploy-camp.sh", "update");
    assert.equal(code, 1, out);
    assert.match(out, /^STOPPED: .*Next: shut the site first \(remove\.md\)/m);
    assert.doesNotMatch(out, /as it did before/);
  });

  it("still says what failed, and to shut the site, when Cloudflare can't be asked again", () => {
    // Between the check and the going back, or just after it.
    for (const how of [
      "signed-out",
      "account-fails",
      "rolled-then-account-fails"
    ]) {
      changed(`${how}.txt`);
      if (how.startsWith("rolled")) {
        says(how);
        outside(SIGN_IN, "200||");
      } else {
        outside(SIGN_IN, `200||'; : > "${dir}/${how}"; printf '`);
      }
      const { code, out } = go("deploy-camp.sh", "update");
      assert.equal(code, 1, out);
      const last = out.trim().split("\n").at(-1) ?? "";
      assert.match(last, new RegExp(`^STOPPED: .*${HEAD()}`), out);
      assert.match(
        last,
        /remove\.md.*camp-health|camp-health.*remove\.md/,
        out
      );
      assert.doesNotMatch(out, /WENT BACK/);
      unsay(how);
      unsay("account-fails");
    }
  });

  it("warns, before and after going back, when the two save in different forms", () => {
    const format = "screens/records/kept-camp.ts";
    commit(format, "export const KEPT_FORMAT = 1 as number;\n");
    const was = HEAD();
    installed({ SCHEDULER_COMMIT: was });
    commit(format, "export const KEPT_FORMAT = 2 as number;\n");
    outside(SIGN_IN, "500||");
    const look = run("deploy-camp.sh", "update", copy).out;
    assert.match(look, /newer Shoresh saved/);
    const { out } = go("deploy-camp.sh", "update");
    assert.match(out, /^WENT BACK.*newer Shoresh saved/m);
  });

  it("says so when it still fails after going back", () => {
    changed();
    const sent = `[ -e "${dir}/sent" ]`;
    outside(SIGN_IN, "500||");
    standIn(
      path.join(dir, "bin/curl"),
      `case "$*" in *http_code*) if ! grep -q '"version":"v0"' "${dir}/worker.json"; then : > "${dir}/sent"; printf '500||'; elif ${sent}; then printf '500||'; else printf '${SIGN_IN}'; fi ;; *) exit 6 ;; esac`
    );
    const { out } = go("deploy-camp.sh", "update");
    assert.equal(rollbacks().length, 1, out);
    assert.match(out, /still FAILS after going back/);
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
    assert.match(out, /^Runs: .*the one this copy of the code is at/m);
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

    // The sign-in isn't in front: the person's to set up.
    outside("403||");
    const bare = health();
    assert.equal(bare.code, 2, bare.out);
    assert.match(bare.out, /^NOT WELL: +.*outside/m);

    // Settings that can't be read are never a pass.
    commit("skills/install-cloudflare/camp-settings.mjs", "process.exit(1);\n");
    outside(fine);
    const unread = health();
    assert.equal(unread.code, 1, unread.out);
    assert.match(unread.out, /^NOT WELL: +.*settings/m);
    assert.doesNotMatch(unread.out, /^Runs: .*the one this copy/m);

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
  const withRows = (
    name: string,
    change: (rows: Row[]) => Row[],
    also: { form?: number; camp?: unknown } = {}
  ): string => {
    const file = JSON.parse(campFileText()) as {
      form: number;
      camp: unknown;
      rows: Row[];
      print: string;
    };
    file.rows = change(file.rows);
    Object.assign(file, also);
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
    assert.doesNotMatch(out, /Child|Made-up|order/);

    const turned = compare(
      copy,
      withRows("turned.camp", (rows) => rows.toReversed())
    );
    assert.equal(turned.code, 1);
    assert.match(turned.out, /order/);
    assert.equal(compare(copy, saved("cut.camp", "{")).code, 1);
  });

  it("tells a record from another of the same id, and a changed season or schedule", () => {
    const moved = compare(
      copy,
      withRows("moved.camp", ([first, ...rest]) => [
        { ...(first ?? assert.fail("no row")), kind: "groups" },
        ...rest
      ])
    );
    assert.match(
      moved.out,
      /0 records changed, 1 only in the first, 1 only in the second/
    );
    assert.match(moved.out, /seasons and schedules are the same/);

    const camp = { seasons: [], schedules: [] };
    const other = compare(
      copy,
      withRows("camp.camp", (rows) => rows, { camp })
    );
    assert.equal(other.code, 1, other.out);
    assert.match(other.out, /seasons and schedules are different/);
  });

  it("names a record held twice", () => {
    const { code, out } = compare(
      copy,
      withRows("twice.camp", (rows) => [...rows, ...rows.slice(0, 1)])
    );
    assert.equal(code, 1, out);
    assert.match(out, /1 record is held twice/);
  });

  it("doesn't count records as changed between two forms of Shoresh", () => {
    const { code, out } = compare(
      copy,
      withRows(
        "newer.camp",
        (rows) => rows.map((one) => ({ ...one, row: { name: "Reshaped" } })),
        { form: 2 }
      )
    );
    assert.equal(code, 1, out);
    assert.match(out, /by two forms of/);
    assert.doesNotMatch(out, /records? changed/);
  });
});
