/**
 * Putting a camp back to how it was (src/requests/go-back.ts, src/storage/go-back.ts): through the real Worker and Durable
 * Object, with a stand-in for Cloudflare's history (local/history.ts), which this computer lacks.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { asSent } from "../../screens/records/sent.ts";
import { LIST_KINDS } from "../../screens/records/setup.ts";
import { changeOf, put } from "../../screens/records/test/setup-cases.ts";
import type { LocalCamp } from "../local/camp.ts";
import { benchCamp } from "../local/made-up.ts";
import { OWNER, SCHEDULER } from "../local/server.ts";
import {
  keepReverse,
  keptReverses,
  type Shelf
} from "../src/storage/go-back.ts";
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
  email = OWNER,
  headers: Record<string, string> = {}
): ReturnType<typeof ask> => ask(local, email, "/camp/go-back", body, headers);

/** The connection to the camp is lost, before or after it is asked to go back (local/worker.ts). */
const cut = (
  local: LocalCamp,
  body: object,
  where: "before-arming" | "after-arming" | "the-ask"
): ReturnType<typeof ask> =>
  goBack(local, body, OWNER, { "x-local-cut": where });

/** What was undone, as each answer that may have undone it says. */
function saysWhatWasUndone(text: string): void {
  assert.match(text, /[Ee]verything saved since that time is gone/);
  assert.match(text, /anyone removed since then can get in again/);
  assert.match(text, /anyone added since then can't/);
}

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
async function kept(
  local: LocalCamp
): Promise<{ undo: string; done: boolean }[]> {
  const got = await goBack(local, { list: true });
  assert.equal(got.status, 200, got.text);
  const { answer } = JSON.parse(got.text) as {
    answer: { reverses: { undo: string; done: boolean }[] };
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
    saysWhatWasUndone(got.text);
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

  const unset: [string, Record<string, string>][] = [
    ["isn't set", {}],
    ["says off", { GO_BACK: "off" }]
  ];
  for (const [what, settings] of unset) {
    it(`isn't there while the setting ${what}, for the owner too`, async () => {
      await refusedToEveryone(settings);
    });
  }

  async function refusedToEveryone(
    settings: Record<string, string>
  ): Promise<void> {
    const off = await startPlace(undefined, settings);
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
  }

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
    saysWhatWasUndone(got.text);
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
    assert.deepEqual(
      ways.map(({ done }) => done),
      [true, true]
    );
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

  it("cut off right after asking, loses nothing saved afterwards", async () => {
    const { local, then } = await made();
    await save(local, "two");
    const got = await cut(local, { to: then }, "after-arming");
    assert.equal(got.status, 500, got.text);
    await save(local, "three");
    await local.restart();
    assert.deepEqual((await whole(local)).campers, ["one", "three"]);
    saysWhatWasUndone(got.text);
  });

  it("never answers a save while going back and then loses it", async () => {
    const { local, then } = await made();
    await save(local, "two");
    const { revision } = await whole(local);
    await fails(local, "slow");
    const going = goBack(local, { to: then });
    await wait(500);
    const during = await ask(
      local,
      OWNER,
      "/camp/save",
      camper(revision, "during")
    );
    await going;
    await local.restart();
    const { campers } = await whole(local);
    assert.ok(
      during.status !== 200 || campers.includes("during"),
      `${String(during.status)} ${campers.join()}`
    );
  });

  it("refuses a second while one is under way", async () => {
    const { local, then } = await made();
    await save(local, "two");
    await fails(local, "slow");
    const both = await Promise.all([
      goBack(local, { to: then }),
      goBack(local, { to: then })
    ]);
    assert.deepEqual(both.map(({ status }) => status).toSorted(), [200, 409]);
    assert.ok(both.some(({ says }) => says === "goingBackNow"));
    assert.equal((await kept(local)).length, 1);
  });

  it("isn't blocked for ever by one that died", async () => {
    const local = place.campNamed("died");
    await local.put(camp);
    await save(local, "one");
    const then = await keptNow(local);
    await fails(place.campNamed("died.way-back"), "releasing");
    reverseOf(await goBack(local, { to: then }));
    assert.equal((await goBack(local, { to: then })).says, "goingBackNow");
    reverseOf(
      await goBack(local, { to: then }, OWNER, {
        "x-local-seconds-later": "121"
      })
    );
  });

  it("keeps no way back from one the history refused, and doesn't say it was done", async () => {
    const { local } = await made();
    const got = await goBack(local, { undo: "no such bookmark" });
    assert.equal(got.says, "cantGoBackThere", got.text);
    assert.match(got.text, /Nothing was changed/);
    assert.deepEqual(await kept(local), []);
    await save(local, "two");
    await local.restart();
    assert.deepEqual((await whole(local)).campers, ["one", "two"]);
  });

  it("kept the way back to where the camp left, should the answer never come", async () => {
    const { local, then } = await made();
    await save(local, "two");
    assert.equal((await cut(local, { to: then }, "before-arming")).status, 500);
    const [way] = await kept(local);
    assert.ok(way);
    assert.equal(way.done, false);
    await save(local, "three");
    reverseOf(await goBack(local, { undo: way.undo }));
    assert.deepEqual((await whole(local)).campers, ["one", "two"]);
  });

  it("says it can't tell when the asking gets no answer, though the camp answers", async () => {
    const { local, then } = await made();
    await save(local, "two");
    const got = await cut(local, { to: then }, "the-ask");
    assert.equal(got.status, 500, got.text);
    assert.match(got.text, /can't tell/);
    assert.match(got.text, /"reverse":\{"undo":"/);
    saysWhatWasUndone(got.text);
    assert.deepEqual((await whole(local)).campers, ["one", "two"]);
    assert.equal((await kept(local))[0]?.done, false);
  });

  it("never moves a camp's revision back, whatever the clock says", async () => {
    const { local } = await made();
    const ahead = Date.now() + 365 * DAY;
    await local.run({
      query: `UPDATE "keptCamp" SET "revision" = ?`,
      values: [ahead]
    });
    const then = await keptNow(local);
    reverseOf(await goBack(local, { to: then }));
    assert.ok((await whole(local)).revision > ahead);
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

  it("numbers every count in the camp's own records anew, so one seen before is never one again", async () => {
    const local = place.camp();
    await local.put(camp);
    const ids = {
      season: camp.season.id,
      program: camp.program.id,
      week: camp.week.id
    };
    const plan = (revision: number) => ({
      revision,
      blocks: [],
      groups: [],
      items: [],
      rows: []
    });
    const special = { notes: null, sortOrder: null };
    const row = (kind: string, id: string) => ({
      format: 1,
      kind,
      id,
      bundle: null,
      row: { id, revision: 2 }
    });
    const season = {
      setup: {
        ...Object.fromEntries(LIST_KINDS.map((kind) => [kind, []])),
        specialDays: [
          { ...special, id: "day", name: "Field Day", plan: plan(2) },
          { ...special, id: "bare", name: "Quiet Day", plan: null }
        ],
        specialEvents: [
          {
            ...special,
            id: "fair",
            name: "Fair",
            location: null,
            plan: plan(3)
          }
        ],
        season: camp.season,
        programs: [{ ...camp.program, sortOrder: null }],
        weeks: [{ ...camp.week, sortOrder: null }]
      },
      revision: "r1"
    };
    const made = await ask(local, OWNER, "/camp/save", {
      from: 0,
      saveId: "whole",
      rows: [row("schedules", "draft"), row("electiveRuns", "run")],
      camp: {
        format: 1,
        campWords: [],
        saves: [],
        seasons: [season],
        schedules: [{ ...ids, rev: 3, option: null, notes: null, days: [] }],
        goneSeasons: [],
        goneSchedules: []
      }
    });
    assert.equal(made.status, 200, made.text);
    interface Held {
      readonly answer: {
        readonly camp: {
          readonly seasons: [
            {
              revision: string;
              setup: Record<
                "specialDays" | "specialEvents",
                { plan: { revision: number } | null }[]
              >;
            }
          ];
          readonly schedules: [{ rev: number }];
        };
        readonly rows: { row: { revision: number } }[];
      };
    }
    /** The season's own revision, and every count a page is held to. */
    const held = async () => {
      const got = await ask(local, OWNER, "/camp/read", { what: "camp" });
      const { answer } = JSON.parse(got.text) as Held;
      const [{ revision, setup }] = answer.camp.seasons;
      const plans = [...setup.specialDays, ...setup.specialEvents].flatMap(
        ({ plan: one }) => (one === null ? [] : [one.revision])
      );
      return {
        revision,
        counts: [
          answer.camp.schedules[0].rev,
          ...plans,
          ...answer.rows.map((one) => one.row.revision)
        ]
      };
    };
    const then = await keptNow(local);
    reverseOf(await goBack(local, { to: then }));
    const first = await held();
    assert.notEqual(first.revision, "r1");
    // Past any count a page could have reached by saving on from what it saw.
    assert.equal(first.counts.length, 5);
    assert.ok(
      first.counts.every((count) => count > 1_000_000),
      String(first.counts)
    );
    // Twice over: the second restore never gives a number again either.
    reverseOf(await goBack(local, { to: then }));
    const second = await held();
    assert.ok(
      second.counts.every((count, at) => count >= (first.counts[at] ?? 0))
    );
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
    saysWhatWasUndone(got.text);
    assert.match(got.text, /"reverse":\{"undo":"/);
  });
});

it("puts an object's key-value records back too, as Cloudflare does (the stand-in)", async () => {
  const local = place.camp();
  await local.put(camp);
  const put = async (value: string): Promise<void> => {
    const response = await local.send(`${place.server().url}/local/kv-put`, {
      method: "POST",
      body: value
    });
    assert.ok(response.ok);
  };
  await put("then");
  const then = await keptNow(local);
  await put("after");
  reverseOf(await goBack(local, { to: then }));
  assert.equal(await door(local, "kv-get"), "then");
});

it("never writes one way back over another, asked for at the same moment", async () => {
  const held = new Map<string, unknown>();
  const shelf: Shelf = {
    get: <T>(key: string) => Promise.resolve(held.get(key) as T | undefined),
    put: (key, value) => {
      held.set(key, value);
      return Promise.resolve();
    }
  };
  const at = new Date().toISOString();
  await keepReverse(shelf, { id: "first", at, undo: "a" });
  await keepReverse(shelf, { id: "second", at, undo: "b" });
  assert.deepEqual(
    (await keptReverses(shelf)).map(({ undo }) => undo),
    ["b", "a"]
  );
});
