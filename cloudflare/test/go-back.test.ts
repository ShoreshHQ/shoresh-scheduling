/**
 * Putting a camp back to how it was (src/requests/go-back.ts, src/storage/go-back.ts): through the real Worker and Durable
 * Object, with a stand-in for Cloudflare's history (local/history.ts), which this computer lacks.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import type { LocalCamp } from "../local/camp.ts";
import { OWNER, SCHEDULER } from "../local/server.ts";
import { onTheList } from "../local/tables.ts";
import {
  keepReverse,
  keptReverses,
  type Shelf
} from "../src/storage/go-back.ts";
import { LATEST } from "../src/storage/migrations.ts";
import { startPlace, type Place } from "./place.ts";

const ADMIN = "admin@camp.example";
const LATER = "later@camp.example";
const DAY = 24 * 60 * 60 * 1000;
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

/** Who the camp's own row says saved it last. */
async function savedBy(local: LocalCamp): Promise<unknown> {
  const [ran] = await local.run({
    query: `SELECT "savedBy" FROM "keptCamp"`,
    values: []
  });
  return ran?.rows[0]?.["savedBy"];
}

/** A camp with an admin and a scheduler on its list and one camper, and a time it was like that. */
async function made(): Promise<{ local: LocalCamp; then: string }> {
  const local = place.camp();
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
    const then = await keptNow(local);
    await save(local, "one");
    const loaded = (await whole(local)).revision;
    reverseOf(await goBack(local, { to: then }));
    const now = await whole(local);
    assert.deepEqual(now.campers, []);
    assert.ok(now.revision > loaded);
  });

  it("marks the camp anew each time, so a page opened before can tell", async () => {
    const { local, then } = await made();
    const mark = async (): Promise<string | undefined> => {
      const got = await ask(local, OWNER, "/camp/read", { what: "camp" });
      return (JSON.parse(got.text) as { answer: { putBack?: string } }).answer
        .putBack;
    };
    assert.equal(await mark(), undefined);
    reverseOf(await goBack(local, { to: then }));
    const first = await mark();
    assert.ok(first);
    // A save keeps it.
    await save(local, "two");
    assert.equal(await mark(), first);
    reverseOf(await goBack(local, { to: then }));
    assert.notEqual(await mark(), first);
  });

  it("answers a page that says what it has with the whole camp once it was put back", async () => {
    const { local, then } = await made();
    const read = async (held?: object): Promise<Record<string, unknown>> => {
      const got = await ask(local, OWNER, "/camp/read", {
        what: "camp",
        ...(held && { held })
      });
      assert.equal(got.status, 200, got.text);
      return (JSON.parse(got.text) as { answer: Record<string, unknown> })
        .answer;
    };
    const { revision } = await read();
    assert.deepEqual(await read({ revision, putBack: null }), { same: true });
    reverseOf(await goBack(local, { to: then }));
    const now = await read({ revision, putBack: null });
    assert.ok(now["rows"]);
    const held = { revision: now["revision"], putBack: now["putBack"] };
    assert.deepEqual(await read(held), { same: true });
    // Either one alone isn't enough.
    assert.ok((await read({ ...held, putBack: null }))["rows"]);
    assert.ok((await read({ ...held, putBack: "another" }))["rows"]);
    assert.ok((await read({ ...held, revision }))["rows"]);
  });

  it("answers no read or save until it can tell whether it was put back", async () => {
    const local = place.campNamed("untold");
    await save(local, "one");
    const { revision } = await whole(local);
    const wayBack = place.campNamed("untold.way-back");
    await fails(wayBack, "listing");
    await local.restart();
    const read = await ask(local, OWNER, "/camp/read", { what: "camp" });
    assert.equal(read.status, 502, read.text);
    const two = camper(revision, "two");
    assert.equal((await ask(local, OWNER, "/camp/save", two)).status, 502);
    await wayBack.run({ query: `DELETE FROM "standInFails"`, values: [] });
    assert.deepEqual((await whole(local)).campers, ["one"]);
    await save(local, "three");
  });

  for (const camp of ["restarted", "still running"]) {
    it(`stops a page opened after the asking and before the restore, the camp ${camp}`, async () => {
      const name = `gap-${camp.replace(" ", "-")}`;
      const local = place.campNamed(name);
      await save(local, "one");
      const then = await keptNow(local);
      await save(local, "two");
      await fails(place.campNamed(`${name}.way-back`), "slow-keeping");
      const going = goBack(local, { to: then });
      await wait(500);
      if (camp === "restarted") {
        await local.restart();
      }
      const read = async (held?: object): Promise<Record<string, unknown>> => {
        const got = await ask(local, OWNER, "/camp/read", {
          what: "camp",
          ...(held && { held })
        });
        assert.equal(got.status, 200, got.text);
        return (JSON.parse(got.text) as { answer: Record<string, unknown> })
          .answer;
      };
      const page = await read();
      const revision = page["revision"] as number;
      // In the gap: the way back is kept and nothing is restored yet.
      assert.equal((page["rows"] as unknown[]).length, 2);
      assert.deepEqual(
        (await askedOfHistory(local)).filter((a) => a.startsWith("restore")),
        []
      );
      reverseOf(await going);
      const now = await read({ revision, putBack: page["putBack"] ?? null });
      assert.equal((now["rows"] as unknown[]).length, 1);
      assert.ok(now["putBack"]);
      assert.notEqual(now["putBack"], page["putBack"]);
      const late = await ask(
        local,
        OWNER,
        "/camp/save",
        camper(revision, "late")
      );
      assert.equal(late.status, 409, late.text);
      assert.equal(late.says, "campChangedSince");
    });
  }

  it("reads and saves after a way back kept without its asker's name, and names nobody", async () => {
    const local = place.campNamed("unnamed");
    await save(local, "one");
    const response = await place
      .campNamed("unnamed.way-back")
      .send(`${place.server().url}/local/keep-way-back`, {
        method: "POST",
        body: JSON.stringify({
          id: "from-before",
          at: new Date().toISOString(),
          undo: "a"
        })
      });
    assert.ok(response.ok);
    await local.restart();
    assert.deepEqual((await whole(local)).campers, ["one"]);
    assert.equal(await savedBy(local), "");
    await local.restart();
    await save(local, "two");
    assert.equal(await savedBy(local), OWNER);
  });

  it("answers nothing unchecked when its tables come up to date only at the third try", async () => {
    const local = place.campNamed("third-try");
    await local.startAt(LATEST - 1);
    await fails(local, "updating-twice");
    const wayBack = place.campNamed("third-try.way-back");
    await fails(wayBack, "listing");
    await local.restart();
    const read = (): ReturnType<typeof ask> =>
      ask(local, OWNER, "/camp/read", { what: "camp" });
    const first = await read();
    assert.doesNotMatch(first.text, /"answer"/);
    // The tables are up to date now, and the ways back still can't be read.
    assert.equal((await read()).status, 502);
    await wayBack.run({ query: `DELETE FROM "standInFails"`, values: [] });
    assert.deepEqual((await whole(local)).campers, []);
  });

  it("answers and changes nothing of the list of people until it can tell", async () => {
    const local = place.campNamed("untold-people");
    await local.run(onTheList(ADMIN, "admin"));
    const wayBack = place.campNamed("untold-people.way-back");
    await fails(wayBack, "listing");
    await local.restart();
    for (const email of [OWNER, ADMIN]) {
      for (const [address, body] of [
        ["/people", null],
        ["/people/add", { email: LATER, role: "admin" }],
        ["/people/role", { email: ADMIN, role: "scheduler" }],
        ["/people/remove", { email: ADMIN }]
      ] as const) {
        const got = await ask(local, email, address, body);
        assert.equal(got.status, 500, `${email} ${address} ${got.text}`);
      }
    }
    const [listed] = await local.run({
      query: `SELECT "email", "role" FROM "person"`,
      values: []
    });
    assert.deepEqual(listed?.rows, [{ email: ADMIN, role: "admin" }]);
    await wayBack.run({ query: `DELETE FROM "standInFails"`, values: [] });
    assert.equal((await ask(local, ADMIN, "/people", null)).status, 200);
  });

  it("tries the tables again before saying the camp put back can't be read, and marks it first", async () => {
    const local = place.campNamed("twice-after");
    await local.startAt(LATEST - 1);
    const then = await keptNow(local);
    await fails(local, "updating-twice");
    reverseOf(await goBack(local, { to: then }));
    // Marked by the time it answered: looked at here before any other request reaches the camp.
    assert.equal(await savedBy(local), OWNER);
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
  await keepReverse(shelf, { id: "first", at, by: OWNER, undo: "a" });
  await keepReverse(shelf, { id: "second", at, by: OWNER, undo: "b" });
  assert.deepEqual(
    (await keptReverses(shelf)).map(({ undo }) => undo),
    ["b", "a"]
  );
});
