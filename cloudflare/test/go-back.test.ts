/**
 * Putting a camp back to how it was (src/requests/go-back.ts, src/storage/go-back.ts): through the real Worker and Durable
 * Object, with a stand-in for Cloudflare's history (local/history.ts), which this computer lacks.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { asSent } from "../../screens/records/sent.ts";
import { changeOf, put } from "../../screens/records/test/setup-cases.ts";
import type { LocalCamp } from "../local/camp.ts";
import { benchCamp } from "../local/made-up.ts";
import { OWNER, SCHEDULER } from "../local/server.ts";
import { generated } from "./engine.ts";
import { startPlace, weekOf, type Place } from "./place.ts";

const ADMIN = "admin@camp.example";
const LATER = "later@camp.example";
const DAY = 24 * 60 * 60 * 1000;
const camp = benchCamp("small");
const week = weekOf(camp);

let place: Place;
before(async () => {
  place = await startPlace(undefined, { GO_BACK: "on" });
});
after(() => place.stop());

async function ask(
  local: LocalCamp,
  email: string,
  address: string,
  body: object | null,
  headers: Record<string, string> = {}
): Promise<{ status: number; says: string; text: string }> {
  const response = await local.send(`${place.server().url}${address}`, {
    headers: {
      "cf-access-jwt-assertion": place.server().access.signIn(email),
      ...headers
    },
    ...(body !== null && { method: "POST", body: JSON.stringify(body) })
  });
  const text = await response.text();
  return {
    status: response.status,
    says: /"says":"(\w+)"/.exec(text)?.[1] ?? "",
    text
  };
}

const goBack = (
  local: LocalCamp,
  body: object,
  email = OWNER
): ReturnType<typeof ask> => ask(local, email, "/camp/go-back", body);

async function door(local: LocalCamp, action: string): Promise<string> {
  const response = await local.send(`${place.server().url}/local/${action}`, {
    method: "POST"
  });
  assert.ok(response.ok, action);
  return response.text();
}
const askedOfHistory = async (local: LocalCamp): Promise<string[]> =>
  JSON.parse(await door(local, "history")) as string[];

/** Keeps the camp as it is, and gives a time to go back to it by. */
async function keptNow(local: LocalCamp): Promise<string> {
  await door(local, "keep-now");
  await wait(5);
  const then = new Date().toISOString();
  await wait(5);
  return then;
}

/** A save of one camper's row, made from this revision of the whole camp. */
const camper = (from: number, saveId: string): object => ({
  from,
  saveId,
  camp: null,
  rows: [
    {
      format: 1,
      kind: "campers",
      id: saveId,
      bundle: null,
      row: { id: saveId }
    }
  ]
});

async function whole(
  local: LocalCamp
): Promise<{ revision: number; campers: string[] }> {
  const got = await ask(local, OWNER, "/camp/read", { what: "camp" });
  assert.equal(got.status, 200, got.text);
  const { answer } = JSON.parse(got.text) as {
    answer: { revision: number; rows: { id: string }[] };
  };
  return {
    revision: answer.revision,
    campers: answer.rows.map(({ id }) => id)
  };
}

async function save(local: LocalCamp, saveId: string): Promise<void> {
  const { revision } = await whole(local);
  const got = await ask(local, OWNER, "/camp/save", camper(revision, saveId));
  assert.equal(got.status, 200, got.text);
}

/** A camp with an admin and a scheduler on its list and one camper, and a time it was like that. */
async function made(): Promise<{ local: LocalCamp; then: string }> {
  const local = place.camp();
  await local.put(camp);
  await local.run(
    ...[
      [ADMIN, "admin"],
      [SCHEDULER, "scheduler"]
    ].map((values) => ({
      query: `INSERT INTO "person" ("email", "role") VALUES (?, ?)`,
      values
    }))
  );
  await save(local, "one");
  return { local, then: await keptNow(local) };
}

const reverseOf = (got: { status: number; text: string }): object => {
  assert.equal(got.status, 200, got.text);
  const { answer } = JSON.parse(got.text) as {
    answer: { reverse: object };
  };
  return answer.reverse;
};

async function fails(local: LocalCamp, how: string): Promise<void> {
  const response = await local.send(`${place.server().url}/local/fail`, {
    method: "POST",
    body: how
  });
  assert.ok(response.ok, how);
}

/** The ways back Shoresh has kept, the newest first. */
async function kept(local: LocalCamp): Promise<{ undo: string }[]> {
  const got = await goBack(local, { list: true });
  assert.equal(got.status, 200, got.text);
  const { answer } = JSON.parse(got.text) as {
    answer: { reverses: { undo: string }[] };
  };
  return answer.reverses;
}

describe("putting a camp back to how it was", () => {
  it("the owner's request asks for the restore at that time, and the camp is as it was", async () => {
    const { local, then } = await made();
    await save(local, "two");
    const got = await goBack(local, { to: then });
    assert.equal(got.status, 200, got.text);
    const asked = await askedOfHistory(local);
    assert.equal(asked.length, 2);
    assert.equal(asked[0], `time ${then}`);
    assert.match(asked[1] ?? "", /^restore /);
    assert.deepEqual((await whole(local)).campers, ["one"]);
  });

  it("only the owner may: a listed admin, a scheduler, a stranger, someone signed out and another site are refused, and nothing is asked", async () => {
    const { local, then } = await made();
    await save(local, "two");
    const to = { to: then };
    for (const [who, says] of [
      [ADMIN, "ownerOnly"],
      [SCHEDULER, "notAllowed"],
      ["stranger@camp.example", "notOnTheList"]
    ] as const) {
      assert.equal((await goBack(local, to, who)).says, says, who);
      assert.equal((await goBack(local, { list: true }, who)).says, says, who);
    }
    const out = await ask(local, OWNER, "/camp/go-back", to, {
      "cf-access-jwt-assertion": ""
    });
    assert.equal(out.says, "signInNeeded");
    const other = await ask(local, OWNER, "/camp/go-back", to, {
      origin: "https://elsewhere.example"
    });
    assert.equal(other.says, "fromAnotherSite");
    assert.deepEqual(await askedOfHistory(local), []);
    assert.deepEqual((await whole(local)).campers, ["one", "two"]);
  });

  it("isn't there until the setting turns it on, for the owner too", async () => {
    const off = await startPlace();
    try {
      const local = off.camp();
      await local.run({
        query: `INSERT INTO "person" ("email", "role") VALUES (?, 'admin')`,
        values: [ADMIN]
      });
      for (const email of [OWNER, ADMIN]) {
        const got = await local.send(`${off.server().url}/camp/go-back`, {
          method: "POST",
          headers: {
            "cf-access-jwt-assertion": off.server().access.signIn(email)
          },
          body: JSON.stringify({
            to: new Date(Date.now() - 1000).toISOString()
          })
        });
        const text = await got.text();
        assert.equal(got.status, 403, text);
        assert.match(text, /"says":"goBackOff"/);
        assert.match(text, /isn't turned on/);
      }
      const asked = await local.send(`${off.server().url}/local/history`, {
        method: "POST"
      });
      assert.deepEqual(await asked.json(), []);
    } finally {
      await off.stop();
    }
  });

  it("refuses a time over 30 days ago, one still to come, and anything it can't read", async () => {
    const { local } = await made();
    const at = (from: number): string =>
      new Date(Date.now() + from).toISOString();
    for (const [body, says] of [
      [{ to: at(-30 * DAY - 60_000) }, "tooLongAgo"],
      [{ to: at(60_000) }, "notYet"],
      // A time with no zone would be read as some other hour.
      [{ to: at(-DAY).replace("Z", "") }, "requestMissing"],
      [{ to: "2026-02-30T10:00:00Z" }, "requestMissing"],
      [{ to: "yesterday" }, "requestMissing"],
      [{}, "requestMissing"],
      [{ to: at(-DAY), undo: "x" }, "unknownField"]
    ] as const) {
      const got = await goBack(local, body);
      assert.equal(got.says, says, JSON.stringify(body));
      assert.equal(got.status, 400);
    }
    assert.deepEqual(await askedOfHistory(local), []);
  });

  it("says so when the history has nothing then, and changes nothing", async () => {
    const { local } = await made();
    const before = await whole(local);
    const got = await goBack(local, {
      to: new Date(Date.now() - 29 * DAY).toISOString()
    });
    assert.equal(got.says, "cantGoBackThere");
    assert.match(got.text, /Nothing was changed/);
    assert.deepEqual(await whole(local), before);
  });

  it("answers how to reverse it, and that puts back what was taken away", async () => {
    const { local, then } = await made();
    await save(local, "two");
    const reverse = reverseOf(await goBack(local, { to: then }));
    const between = (await whole(local)).revision;
    reverseOf(await goBack(local, reverse));
    const now = await whole(local);
    assert.deepEqual(now.campers, ["one", "two"]);
    assert.ok(now.revision > between);
  });

  it("refuses an old page's save, also once the camp has been saved as often as that page saw", async () => {
    const { local, then } = await made();
    const loadedThen = (await whole(local)).revision;
    await save(local, "two");
    await save(local, "three");
    const loadedLater = (await whole(local)).revision;
    reverseOf(await goBack(local, { to: then }));
    const old = async (from: number): Promise<void> => {
      const got = await ask(local, OWNER, "/camp/save", camper(from, "old"));
      assert.equal(got.says, "campChangedSince", `from ${String(from)}`);
    };
    for (const next of ["a", "b", "c", "d"]) {
      await old(loadedThen);
      await old(loadedLater);
      await save(local, next);
    }
    assert.deepEqual((await whole(local)).campers, ["one", "a", "b", "c", "d"]);
  });

  it("refuses an old page's save when the camp stops answering after its restart", async () => {
    const { local, then } = await made();
    await save(local, "two");
    await save(local, "three");
    const loadedLater = (await whole(local)).revision;
    await fails(local, "after-restore");
    const got = await goBack(local, { to: then });
    assert.equal(got.status, 500, got.text);
    assert.deepEqual((await whole(local)).campers, ["one"]);
    for (const next of ["a", "b", "c", "d"]) {
      await save(local, next);
      const old = await ask(
        local,
        OWNER,
        "/camp/save",
        camper(loadedLater, `old-${next}`)
      );
      assert.equal(old.says, "campChangedSince", `after ${next}`);
    }
  });

  it("keeps the way back where the restore can't take it, so a lost answer loses nothing", async () => {
    const { local, then } = await made();
    await save(local, "two");
    // The answer is never read.
    await goBack(local, { to: then });
    assert.deepEqual((await whole(local)).campers, ["one"]);
    // And the same request sent again, as someone who heard nothing would.
    await goBack(local, { to: then });
    const ways = await kept(local);
    assert.equal(ways.length, 2);
    const first = ways.at(-1);
    assert.ok(first);
    reverseOf(await goBack(local, { undo: first.undo }));
    assert.deepEqual((await whole(local)).campers, ["one", "two"]);
  });

  it("changes nothing when the way back can't be kept", async () => {
    const local = place.campNamed("unkept");
    await local.put(camp);
    await save(local, "one");
    const then = await keptNow(local);
    await save(local, "two");
    await fails(place.campNamed("unkept.way-back"), "keeping");
    const got = await goBack(local, { to: then });
    assert.equal(got.says, "cantKeepWayBack", got.text);
    assert.deepEqual(await askedOfHistory(local), [`time ${then}`]);
    await local.restart();
    assert.deepEqual((await whole(local)).campers, ["one", "two"]);
  });

  it("does not do again a save it took back, when that save is sent again", async () => {
    const { local, then } = await made();
    const { revision } = await whole(local);
    const two = camper(revision, "two");
    assert.equal((await ask(local, OWNER, "/camp/save", two)).status, 200);
    reverseOf(await goBack(local, { to: then }));
    const again = await ask(local, OWNER, "/camp/save", two);
    assert.equal(again.says, "campChangedSince");
    assert.deepEqual((await whole(local)).campers, ["one"]);
  });

  it("counts for a camp never saved whole, too", async () => {
    const local = place.camp();
    await local.put(camp);
    const then = await keptNow(local);
    await save(local, "one");
    const loaded = (await whole(local)).revision;
    reverseOf(await goBack(local, { to: then }));
    const now = await whole(local);
    assert.deepEqual(now.campers, []);
    assert.ok(now.revision > loaded);
  });

  it("refuses a week's save made from before, though the week is as it was", async () => {
    const { local, then } = await made();
    const read = await local.records.read(week);
    assert.ok("answer" in read);
    const change = asSent(generated(read.answer, 1));
    reverseOf(await goBack(local, { to: then }));
    const got = await ask(local, OWNER, "/records/save", change);
    assert.equal(got.says, "weekChangedSince", got.text);
    const again = await local.records.read(week);
    assert.ok("answer" in again);
    assert.notEqual(again.answer.seen, read.answer.seen);
    const fresh = asSent(generated(again.answer, 1));
    const saved = await ask(local, OWNER, "/records/save", fresh);
    assert.equal(saved.status, 200, saved.text);
  });

  it("refuses a setup save made from before, though the setup is as it was", async () => {
    const { local, then } = await made();
    const open = { what: "setup", season: camp.season.id } as const;
    const read = await local.setup.read(open);
    assert.ok("answer" in read);
    const [activity] = read.answer.activities;
    assert.ok(activity);
    const renamed = changeOf(
      read.answer,
      put("activities", { ...activity, name: "Renamed" })
    );
    reverseOf(await goBack(local, { to: then }));
    const got = await local.setup.save(renamed);
    assert.ok("failure" in got, JSON.stringify(got));
    assert.equal(got.failure.kind, "changedSince");
    const again = await local.setup.read(open);
    assert.ok("answer" in again);
    const fresh = changeOf(
      again.answer,
      put("activities", { ...activity, name: "Renamed" })
    );
    assert.ok("answer" in (await local.setup.save(fresh)));
  });

  it("puts the list of people back too, and the owner still gets in", async () => {
    const { local, then } = await made();
    await local.run({
      query: `INSERT INTO "person" ("email", "role") VALUES (?, 'admin')`,
      values: [LATER]
    });
    reverseOf(await goBack(local, { to: then }));
    const me = (email: string): ReturnType<typeof ask> =>
      ask(local, email, "/me", null);
    assert.equal((await me(LATER)).says, "notOnTheList");
    assert.equal((await me(ADMIN)).status, 200);
    assert.match((await me(OWNER)).text, /"role":"admin"/);
  });

  it("lets the owner in to a camp whose list went back to empty", async () => {
    const local = place.camp();
    const then = await keptNow(local);
    await local.run({
      query: `INSERT INTO "person" ("email", "role") VALUES (?, 'admin')`,
      values: [ADMIN]
    });
    reverseOf(await goBack(local, { to: then }));
    assert.equal((await ask(local, ADMIN, "/me", null)).says, "notOnTheList");
    assert.equal((await ask(local, OWNER, "/me", null)).status, 200);
  });
});

describe("putting back a camp that can't be read", () => {
  const unread: [string, string][] = [
    [
      "whose records a newer Shoresh made",
      `INSERT INTO "migration" ("step", "doneAt") VALUES (99, 'later')`
    ],
    [
      "whose tables can't be brought up to date",
      `ALTER TABLE "migration" RENAME TO "away"`
    ]
  ];
  for (const [what, breaks] of unread) {
    it(`${what}: the owner can, a listed admin and someone signed out can't`, async () => {
      const { local, then } = await made();
      await local.run({ query: breaks, values: [] });
      await local.restart();
      assert.notEqual(
        (await ask(local, OWNER, "/camp/read", { what: "camp" })).status,
        200
      );
      const to = { to: then };
      assert.notEqual((await goBack(local, to, ADMIN)).status, 200);
      const out = await ask(local, OWNER, "/camp/go-back", to, {
        "cf-access-jwt-assertion": ""
      });
      assert.equal(out.says, "signInNeeded");
      assert.deepEqual(await askedOfHistory(local), []);
      reverseOf(await goBack(local, to));
      assert.deepEqual((await whole(local)).campers, ["one"]);
      await save(local, "two");
    });
  }

  it("whose list of people can't be read: the owner can, a listed admin can't", async () => {
    const { local, then } = await made();
    await local.run({
      query: `ALTER TABLE "person" RENAME TO "away"`,
      values: []
    });
    const to = { to: then };
    const listed = await goBack(local, to, ADMIN);
    assert.equal(listed.status, 500, listed.text);
    assert.deepEqual(await askedOfHistory(local), []);
    reverseOf(await goBack(local, to));
    assert.equal((await ask(local, ADMIN, "/me", null)).status, 200);
  });

  it("says so when the time gone back to is as new", async () => {
    const { local } = await made();
    await local.run({
      query: `INSERT INTO "migration" ("step", "doneAt") VALUES (99, 'later')`,
      values: []
    });
    await local.restart();
    const got = await goBack(local, { to: await keptNow(local) });
    assert.equal(got.says, "stillCantRead", got.text);
    assert.match(got.text, /"reverse":\{"undo":"/);
  });
});
