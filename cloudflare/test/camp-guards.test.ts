/**
 * What a made-up camp's update will not do, and what it says however it stops
 * (skills/install-cloudflare), against the stand-ins in install-camp.ts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  dir,
  copy,
  put,
  standIn,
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
  SIGN_IN,
  isOld,
  outside,
  rollbacks,
  changed,
  endings
} from "./install-camp.ts";

describe("an update that stops", () => {
  it("says a stranger was answered before the upload, then and at the end", () => {
    changed();
    outside("200||", SIGN_IN);
    const { code, out } = go("deploy-camp.sh", "update");
    assert.equal(code, 2, out);
    assert.match(out, /^WARNING: .*stranger[\s\S]*^Uploading\./m);
    assert.match(out.trim().split("\n").at(-1) ?? "", /^NEEDS YOU: .*stranger/);
    assert.deepEqual(endings(out), ["NEEDS YOU"]);
  });

  it("never asks a second time once a stranger has been answered", () => {
    changed();
    standIn(
      path.join(dir, "bin/curl"),
      `case "$*" in *http_code*) if ! ${isOld()} && [ ! -e "${dir}/slept" ]; then printf '200||'; else printf '${SIGN_IN}'; fi ;; *) exit 6 ;; esac`
    );
    standIn(
      path.join(dir, "bin/sleep"),
      `[ "$1" != 20 ] || { : > "${dir}/slept"; exit 0; }; exec /bin/sleep "$@"`
    );
    const { code, out } = go("deploy-camp.sh", "update");
    assert.equal(code, 1, out);
    assert.deepEqual(endings(out), ["STOPPED"]);
    assert.match(out, /a stranger was answered/);
  });

  it("says nothing was checked from outside, whatever stops it after the upload", () => {
    for (const how of [
      "deploy-fails",
      "deploy-declined",
      "then-account-fails",
      "then-signed-out",
      "rollback-fails",
      "rolled-then-account-fails"
    ]) {
      changed(`${how}.txt`);
      outside(SIGN_IN, how.startsWith("roll") ? "500||" : SIGN_IN);
      says(how);
      const { code, out } = go("deploy-camp.sh", "update");
      assert.notEqual(code, 0, out);
      assert.match(
        out.trim().split("\n").at(-1) ?? "",
        new RegExp(`Nothing was checked from outside.*check-camp\\.sh ${HOST}`),
        out
      );
      for (const flag of [how, "account-fails", "signed-out"]) {
        unsay(flag);
      }
    }
  });

  it("never goes back over a setting a person changed while it uploaded", () => {
    const theirs = {
      ACCESS_TEAM_DOMAIN: "https://made-up.cloudflareaccess.com",
      ACCESS_AUD: "f".repeat(64),
      OWNER_EMAIL: "owner@example.org"
    };
    for (const change of [
      { OWNER_EMAIL: null },
      { ACCESS_AUD: null },
      { ACCESS_TEAM_DOMAIN: "https://other.cloudflareaccess.com" },
      { GO_BACK: "on" }
    ]) {
      const name = Object.keys(change)[0] ?? "";
      installed({ ...theirs, SCHEDULER_COMMIT: HEAD() });
      commit(`${name}.txt`, "x");
      says("meanwhile", JSON.stringify(change));
      outside(SIGN_IN, "500||");
      const { code, out } = go("deploy-camp.sh", "update");
      assert.equal(code, 1, out);
      assert.deepEqual(rollbacks(), [], out);
      assert.match(out, /^STOPPED: .*setting/m);
      for (const value of [...Object.values(theirs), "other.cloudflare"]) {
        assert.ok(!out.includes(value), out);
      }
      unsay("meanwhile");
    }
  });

  it("never goes back by itself when a sign-in setting is hidden", () => {
    installed({
      SCHEDULER_COMMIT: HEAD(),
      ACCESS_TEAM_DOMAIN: "https://made-up.cloudflareaccess.com",
      ACCESS_AUD: "f".repeat(64)
    });
    const file = path.join(dir, "worker.json");
    put(
      file,
      readFileSync(file, "utf8").replace(
        '"vars":',
        '"secrets":["OWNER_EMAIL"],"vars":'
      )
    );
    commit("note.txt", "x");
    outside(SIGN_IN, "500||");
    const { code, out } = go("deploy-camp.sh", "update");
    assert.equal(code, 1, out);
    assert.deepEqual(rollbacks(), []);
    assert.match(out, /^STOPPED: .*hidden/m);
  });

  it("prints the check's own advice only where the run ends on it", () => {
    const advice = /^ +check: (STOPPED|NEEDS YOU|DONE|Not seen)/m;
    changed("goes-back.txt");
    outside(SIGN_IN, "500||");
    const went = go("deploy-camp.sh", "update");
    assert.match(went.out, /^ +check: FAIL /m);
    assert.match(went.out, /^WENT BACK/m);
    assert.doesNotMatch(went.out, advice);

    changed("stays.txt");
    outside("500||", "500||");
    const stays = go("deploy-camp.sh", "update");
    assert.match(stays.out, /^ +check: STOPPED: /m);
  });

  it("doesn't go back when the check before it didn't finish", () => {
    outside(SIGN_IN, SIGN_IN);
    commit(
      "skills/install-cloudflare/check-camp.sh",
      `${isOld()} && kill -9 $$\nexit 1\n`
    );
    changed();
    const { code, out } = go("deploy-camp.sh", "update");
    assert.equal(code, 1, out);
    assert.deepEqual(rollbacks(), []);
    assert.match(out, /^STOPPED: .*didn't finish/m);
    assert.match(uploads()[0] ?? "", / SCHEDULER_BACK:no /);
  });

  it("stops while more than one version is live", () => {
    installed();
    says("two-live");
    for (const done of [
      run("deploy-camp.sh", "update", copy),
      run("camp-health.sh")
    ]) {
      assert.equal(done.code, 1, done.out);
      assert.match(done.out, /^STOPPED: .*2 versions/m);
    }
    assert.deepEqual(changes(), []);
  });
});
