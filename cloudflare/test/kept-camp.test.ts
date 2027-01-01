/**
 * A whole camp kept by its own object (src/storage/kept-camp.ts), through the real Worker: its
 * seasons, its weeks and every family's rows, saved and read back. Who may ask is who-may.test.ts's.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { LIST_KINDS } from "../../screens/records/setup.ts";
import type { LocalCamp } from "../local/camp.ts";
import { benchCamp } from "../local/made-up.ts";
import { workerdsOf } from "../local/processes.ts";
import { OWNER, SCHEDULER } from "../local/server.ts";
import { MOST_SAVE_BYTES } from "../../screens/records/kept-camp.ts";
import { startPlace, type Place } from "./place.ts";

let place: Place;
before(async () => {
  place = await startPlace();
});
after(() => place.stop());

const made = benchCamp("small");
const [day] = made.schedule.days;
assert.ok(day);

const season = {
  setup: {
    ...Object.fromEntries(LIST_KINDS.map((kind) => [kind, []])),
    season: made.season,
    programs: [{ ...made.program, sortOrder: null }],
    weeks: [{ ...made.week, sortOrder: null }]
  },
  revision: "r1"
};
const which = {
  season: made.season.id,
  program: made.program.id,
  week: made.week.id
};
const week = { ...which, rev: 1, option: 1, notes: null, days: [day] };
/** A second season. Its program and week have the first's ids, so only the season tells them apart. */
const later = {
  setup: { ...season.setup, season: { ...made.season, id: "later" } },
  revision: "r1"
};
const laterWeek = { ...week, season: "later" };

/** A row as the page sends it. A seat or a choice says its run, which is its bundle. */
const row = (
  kind: string,
  id: string,
  more: object | null = {},
  bundle: string | null = null
): object => ({
  format: 1,
  kind,
  id,
  bundle,
  row:
    more === null
      ? null
      : { id, ...(bundle === null ? {} : { run: bundle }), ...more }
});

const version = row("schedules", "version-1", {
  program: which.program,
  week: which.week,
  status: "Version",
  origin: "Generated",
  name: "Before Rebuild",
  revision: 1,
  option: 1,
  notes: null,
  days: [day]
});

const camp = (more: object = {}): object => ({
  format: 1,
  campWords: [],
  saves: [],
  seasons: [],
  schedules: [],
  goneSeasons: [],
  goneSchedules: [],
  ...more
});

interface Replied {
  readonly status: number;
  readonly answer?: {
    readonly revision: number;
    readonly camp: Record<string, unknown[]> | null;
    readonly rows: { kind: string; id: string; row: unknown }[];
    /** Where the next piece starts, of a camp too big for one reply. */
    readonly next?: object;
    readonly places?: readonly number[];
  };
  readonly failure?: { kind: string; problem?: Record<string, string> };
}

async function ask(
  local: LocalCamp,
  address: "read" | "save",
  body: object
): Promise<Replied> {
  const response = await local.send(`${place.server().url}/camp/${address}`, {
    method: "POST",
    body: JSON.stringify(body)
  });
  const reply = (await response.json()) as Omit<Replied, "status">;
  return { status: response.status, ...reply };
}

async function read(local: LocalCamp): Promise<NonNullable<Replied["answer"]>> {
  const { answer } = await ask(local, "read", { what: "camp" });
  assert.ok(answer);
  return answer;
}

let saves = 0;
const saveOf = (
  from: number,
  rows: object[],
  part: object | null = null,
  saveId = `save-${String(++saves)}`
): object => ({ from, saveId, camp: part, rows });

async function saved(local: LocalCamp, body: object): Promise<number> {
  const reply = await ask(local, "save", body);
  assert.ok(reply.answer, JSON.stringify(reply));
  assert.equal(reply.status, 200);
  return reply.answer.revision;
}

/** Everything its tables hold, as they hold it. */
async function tables(local: LocalCamp): Promise<unknown> {
  const ran = await local.run(
    ...["keptCamp", "keptSeason", "keptWeek", "keptRow"].map((table) => ({
      query: `SELECT * FROM "${table}"`,
      values: []
    }))
  );
  return ran.map(({ rows }) => rows);
}

const idsOf = async (local: LocalCamp): Promise<string[]> =>
  (await read(local)).rows.map(({ id }) => id);

/** The revision to save from now. */
const at = async (local: LocalCamp): Promise<number> =>
  (await read(local)).revision;

describe("a whole camp kept", () => {
  it("a season, a built week and its Before Rebuild version, saved at once, are all there after a restart", async () => {
    const local = place.camp();
    const part = camp({
      campWords: [{ term: "Group", singular: "Bunk", plural: "Bunks" }],
      seasons: [season],
      schedules: [week]
    });
    const revision = await saved(local, saveOf(0, [version], part));
    await place.crash(() => {
      workerdsOf(place.server().pid).forEach((pid) => {
        process.kill(pid, "SIGKILL");
      });
    });
    assert.deepEqual(await read(local), {
      revision,
      camp: {
        format: 1,
        campWords: [{ term: "Group", singular: "Bunk", plural: "Bunks" }],
        seasons: [season],
        schedules: [week],
        saves: []
      },
      rows: [version]
    });
  });

  it("gives each save a revision the camp never had: past the time, and past the last whatever the clock says", async () => {
    const local = place.camp();
    const before = Date.now();
    const first = await saved(local, saveOf(0, []));
    assert.ok(first >= before, String(first));
    // As after a clock that went backwards, or a save in the same millisecond as the last.
    const ahead = first + 1_000_000_000;
    await local.run({
      query: `UPDATE "keptCamp" SET "revision" = ?`,
      values: [ahead]
    });
    assert.equal(await saved(local, saveOf(ahead, [])), ahead + 1);
    assert.equal(await saved(local, saveOf(ahead + 1, [])), ahead + 2);
  });

  it("starts with nothing: no camp and no rows", async () => {
    assert.deepEqual(await read(place.camp()), {
      revision: 0,
      camp: null,
      rows: []
    });
  });

  it("a save of rows alone leaves the camp as it was", async () => {
    const local = place.camp();
    await saved(local, saveOf(0, [], camp({ seasons: [season] })));
    const before = (await read(local)).camp;
    await saved(local, saveOf(await at(local), [version]));
    assert.deepEqual((await read(local)).camp, before);
  });

  it("keeps rows and seasons in the order first kept, through changes to them", async () => {
    const local = place.camp();
    const seat = (id: string, locked: boolean): object =>
      row("seats", id, { locked }, "run-1");
    await saved(
      local,
      saveOf(
        0,
        [seat("z", false), row("campers", "b"), seat("a", false)],
        camp({ seasons: [season, later] })
      )
    );
    await saved(
      local,
      saveOf(
        await at(local),
        [row("campers", "c"), seat("z", true), row("campers", "b", { n: 2 })],
        camp({ seasons: [{ ...season, revision: "r2" }] })
      )
    );
    const now = await read(local);
    assert.deepEqual(now.rows, [
      seat("z", true),
      row("campers", "b", { n: 2 }),
      seat("a", false),
      row("campers", "c")
    ]);
    assert.deepEqual(now.camp?.["seasons"], [
      { ...season, revision: "r2" },
      later
    ]);
  });

  it("a week saved again is the new one, in the place it had", async () => {
    const local = place.camp();
    const second = { ...week, week: "another" };
    await saved(local, saveOf(0, [], camp({ schedules: [week] })));
    const changed = {
      ...week,
      rev: 2,
      days: [{ ...day, date: "2026-07-20" }]
    };
    await saved(
      local,
      saveOf(await at(local), [], camp({ schedules: [second, changed] }))
    );
    assert.deepEqual((await read(local)).camp?.["schedules"], [
      changed,
      second
    ]);
  });

  it("taking away one program's week leaves the same week of another program and of another season", async () => {
    const local = place.camp();
    const theirs = { ...week, program: "other-program" };
    await saved(
      local,
      saveOf(0, [], camp({ schedules: [week, theirs, laterWeek] }))
    );
    await saved(
      local,
      saveOf(await at(local), [], camp({ goneSchedules: [which] }))
    );
    assert.deepEqual((await read(local)).camp?.["schedules"], [
      theirs,
      laterWeek
    ]);
  });

  it("a seat is taken away only from the run it is kept in", async () => {
    const local = place.camp();
    await saved(local, saveOf(0, [row("seats", "s1", {}, "run-1")]));
    const before = await tables(local);
    const reply = await ask(
      local,
      "save",
      saveOf(await at(local), [row("seats", "s1", null, "run-2")])
    );
    assert.equal(reply.failure?.problem?.["says"], "requestMissing");
    assert.deepEqual(await tables(local), before);
  });

  it("takes away a deleted row, a week, and a season with its weeks", async () => {
    const local = place.camp();
    const rows = [
      row("campers", "one"),
      row("seats", "s1", {}, "run-1"),
      row("seats", "s2", {}, "run-1"),
      row("seats", "s3", {}, "run-2")
    ];
    const other = { ...week, week: "another" };
    await saved(
      local,
      saveOf(
        0,
        rows,
        camp({
          seasons: [season, later],
          schedules: [week, other, laterWeek]
        })
      )
    );
    await saved(
      local,
      saveOf(
        await at(local),
        [
          row("campers", "one", null),
          row("seats", "s1", null, "run-1"),
          row("seats", "s3", null, "run-2")
        ],
        camp({ goneSchedules: [{ ...which, week: "another" }] })
      )
    );
    assert.deepEqual(await idsOf(local), ["s2"]);
    assert.deepEqual((await read(local)).camp?.["schedules"], [
      week,
      laterWeek
    ]);
    await saved(
      local,
      saveOf(await at(local), [], camp({ goneSeasons: [which.season] }))
    );
    const kept = (await read(local)).camp;
    assert.deepEqual(
      [kept?.["seasons"], kept?.["schedules"]],
      [[later], [laterWeek]]
    );
    const [left] = await local.run({
      query: `SELECT "name" FROM "keptRow"`,
      values: []
    });
    assert.deepEqual(left?.rows, [{ name: "run-1" }]);
  });

  it("a save cut off part way leaves nothing of it", async () => {
    const local = place.camp();
    await saved(local, saveOf(0, [row("campers", "there")]));
    await local.run({
      query: `CREATE TRIGGER "cut" BEFORE INSERT ON "keptRow" WHEN NEW."name" = 'last'
              BEGIN SELECT RAISE(ABORT, 'cut off'); END`,
      values: []
    });
    const before = await tables(local);
    const body = saveOf(
      await at(local),
      [row("campers", "first"), row("campers", "last")],
      camp({ seasons: [season], schedules: [week] })
    );
    const cut = await ask(local, "save", body);
    assert.deepEqual(cut, { status: 500, failure: { kind: "unexplained" } });
    // The log comes a moment after the reply. It says what kind of failure, never its text.
    await wait(500);
    const log = place.server().log();
    assert.match(log, /A camp records request failed \(\w*Error\)\./);
    assert.doesNotMatch(log, /cut off|"first"/);
    assert.deepEqual(await tables(local), before);
    // Sent again once it can be written, it is done whole.
    await local.run({ query: `DROP TRIGGER "cut"`, values: [] });
    await saved(local, body);
    assert.deepEqual(await idsOf(local), ["there", "first", "last"]);
  });

  it("a save made from an older revision is refused and changes nothing", async () => {
    const local = place.camp();
    await saved(local, saveOf(0, [row("campers", "one")]));
    const before = await tables(local);
    for (const from of [0, (await at(local)) + 1]) {
      const reply = await ask(
        local,
        "save",
        saveOf(from, [row("campers", "two")], camp({ seasons: [season] }))
      );
      assert.equal(reply.status, 409);
      assert.deepEqual(reply.failure, {
        kind: "changedSince",
        problem: { says: "campChangedSince" }
      });
    }
    assert.deepEqual(await tables(local), before);
  });

  it("the same save sent again is done once and answered the same, later saves or not", async () => {
    const local = place.camp();
    const body = saveOf(0, [row("campers", "one")], null, "mine");
    const first = await saved(local, body);
    await saved(
      local,
      saveOf(await at(local), [row("campers", "one", { n: 2 })])
    );
    const before = await tables(local);
    await place.crash(() => {
      workerdsOf(place.server().pid).forEach((pid) => {
        process.kill(pid, "SIGKILL");
      });
    });
    assert.equal(await saved(local, body), first);
    assert.deepEqual(await tables(local), before);
    const other = await ask(
      local,
      "save",
      saveOf(await at(local), [row("campers", "two")], null, "mine")
    );
    assert.equal(other.failure?.problem?.["says"], "saveIdUsed");
    assert.deepEqual(await tables(local), before);
  });

  it("forgets an old save id, and then refuses that save rather than doing it twice", async () => {
    const local = place.camp();
    const first = saveOf(0, [row("campers", "one")]);
    await saved(local, first);
    let last = 0;
    for (let n = 1; n <= 50; n += 1) {
      last = await saved(local, saveOf(await at(local), []));
    }
    const again = await ask(local, "save", first);
    assert.equal(again.failure?.kind, "changedSince");
    assert.equal((await read(local)).revision, last);
  });

  it("records who saved last, from the sign-in", async () => {
    const local = place.camp();
    await local.run({
      query: `INSERT INTO "person" ("email", "role") VALUES (?, 'scheduler')`,
      values: [SCHEDULER]
    });
    const who = async (): Promise<unknown> => {
      const ran = await local.run(
        ...["keptCamp", "keptSeason", "keptWeek", "keptRow"].map((table) => ({
          query: `SELECT "savedBy" FROM "${table}"`,
          values: []
        }))
      );
      return ran.map(({ rows }) => rows);
    };
    const all = (email: string): unknown =>
      Array.from({ length: 4 }, () => [{ savedBy: email }]);
    await saved(
      local,
      saveOf(
        0,
        [row("campers", "one")],
        camp({ seasons: [season], schedules: [week] })
      )
    );
    assert.deepEqual(await who(), all(OWNER));
    const { url, access } = place.server();
    const response = await local.send(`${url}/camp/save`, {
      method: "POST",
      headers: { "cf-access-jwt-assertion": access.signIn(SCHEDULER) },
      body: JSON.stringify(
        saveOf(
          await at(local),
          [row("campers", "one", { n: 2 })],
          camp({
            seasons: [{ ...season, revision: "r2" }],
            schedules: [{ ...week, rev: 2 }]
          })
        )
      )
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await who(), all(SCHEDULER));
    assert.notEqual(SCHEDULER, OWNER);
  });
});

describe("what a save may not hold", () => {
  const refused: [string, object, string, number?][] = [
    ["a row of an unknown kind", row("payments", "x"), "requestMissing"],
    [
      "a row in a newer form",
      { ...row("campers", "x"), format: 2 },
      "savedByNewerVersion"
    ],
    [
      "a row with no form number",
      { ...row("campers", "x"), format: null },
      "savedByNewerVersion"
    ],
    ["a row with no id", row("campers", " "), "requestMissing"],
    [
      "a row whose object has another id",
      { ...row("campers", "x"), row: { id: "y" } },
      "requestMissing"
    ],
    [
      "a list in place of one object",
      { ...row("campers", "x"), row: [{ id: "x" }] },
      "requestMissing"
    ],
    [
      "a row too big to store",
      row("campers", "x", { note: "é".repeat(800_000) }),
      "requestTooBig"
    ],
    ["a seat with no bundle", row("seats", "x"), "requestMissing"],
    [
      "a seat in another run's bundle",
      row("seats", "x", { run: "run-2" }, "run-1"),
      "requestMissing"
    ],
    [
      "a camper in a bundle",
      row("campers", "x", {}, "run-1"),
      "requestMissing"
    ],
    [
      "a field of its own beside the row",
      { ...row("campers", "x"), savedBy: OWNER },
      "unknownField"
    ],
    ["the same row twice", row("campers", "first"), "sentTwice"]
  ];
  for (const [name, one, says] of refused) {
    it(`${name}: refused, and nothing of the save is kept`, async () => {
      const local = place.camp();
      const reply = await ask(
        local,
        "save",
        saveOf(0, [row("campers", "first"), one], camp({ seasons: [season] }))
      );
      assert.equal(reply.failure?.problem?.["says"], says);
      assert.deepEqual(await tables(local), [[], [], [], []]);
    });
  }

  /** Enough names to pass what one season, week or the words may come to, under a request's 2 MB. */
  const many = Array.from({ length: 3000 }, (_, n) => ({
    id: `many-${String(n)}`,
    name: "é".repeat(250)
  }));

  /** A word is shorter than a named thing, so more of them pass it. */
  const words = Array.from({ length: 4500 }, (_, n) => ({
    term: `many-${String(n)}`,
    singular: "é".repeat(80),
    plural: "é".repeat(80)
  }));

  const parts: [string, object, string][] = [
    [
      "a season too big to store",
      camp({
        seasons: [
          {
            ...season,
            setup: {
              ...season.setup,
              divisions: many.map((one) => ({
                ...one,
                program: made.program.id,
                noDivision: false,
                sortOrder: null
              }))
            }
          }
        ]
      }),
      "requestTooBig"
    ],
    [
      "a week too big to store",
      camp({ schedules: [{ ...week, days: [{ ...day, groups: many }] }] }),
      "requestTooBig"
    ],
    [
      "camp words too big to store",
      camp({ campWords: words }),
      "requestTooBig"
    ],
    [
      "a week of a season the same save takes away",
      camp({ schedules: [week], goneSeasons: [which.season] }),
      "sentTwice"
    ],
    [
      "a season that isn't a season's setup",
      camp({ seasons: [{ setup: { season: made.season }, revision: "r" }] }),
      "requestMissing"
    ],
    [
      "a week with a day that isn't a day",
      camp({ schedules: [{ ...week, days: [{ date: "tomorrow" }] }] }),
      "requestMissing"
    ],
    [
      "a week with a day no calendar has",
      camp({
        schedules: [{ ...week, days: [{ ...day, date: "2026-02-30" }] }]
      }),
      "requestMissing"
    ],
    ...["|", "\0"].map((joint): (typeof parts)[number] => [
      `an id with ${JSON.stringify(joint)} in it, which the core joins ids with`,
      camp({ schedules: [{ ...week, week: `week${joint}1` }] }),
      "requestMissing"
    ]),
    ["a camp in a newer form", { ...camp(), format: 2 }, "savedByNewerVersion"],
    ["a season twice", camp({ seasons: [season, season] }), "sentTwice"],
    [
      "a season both saved and taken away",
      camp({ seasons: [season], goneSeasons: [which.season] }),
      "sentTwice"
    ],
    [
      "a week both saved and taken away",
      camp({ schedules: [week], goneSchedules: [which] }),
      "sentTwice"
    ]
  ];
  for (const [name, part, says] of parts) {
    it(`${name}: refused, and nothing is kept`, async () => {
      const local = place.camp();
      const reply = await ask(local, "save", saveOf(0, [version], part));
      assert.equal(reply.failure?.problem?.["says"], says);
      assert.deepEqual(await tables(local), [[], [], [], []]);
    });
  }

  it("over a save's limit as it arrives: refused", async () => {
    const note = "a".repeat(1_400_000);
    const rows = Array.from({ length: 12 }, (_, n) =>
      row("campers", `big-${String(n)}`, { note })
    );
    const body = saveOf(0, rows);
    assert.ok(JSON.stringify(body).length > MOST_SAVE_BYTES);
    const reply = await ask(place.camp(), "save", body);
    assert.equal(reply.status, 413);
  });

  it("what a newer Shoresh kept is refused, read and save, and left as it is", async () => {
    for (const change of [
      `UPDATE "keptCamp" SET "format" = 2`,
      `UPDATE "keptRow" SET "entries" = replace("entries", '"format":1', '"format":2')`,
      `UPDATE "keptRow" SET "kind" = 'payments'`
    ]) {
      const local = place.camp();
      const revision = await saved(local, saveOf(0, [row("campers", "one")]));
      await local.run({ query: change, values: [] });
      const before = await tables(local);
      const got = await ask(local, "read", { what: "camp" });
      assert.equal(got.failure?.problem?.["says"], "savedByNewerVersion");
      // A kind this one doesn't know can't be sent to it, so only a read meets that one.
      if (!change.includes("payments")) {
        const reply = await ask(
          local,
          "save",
          saveOf(revision, [row("campers", "one", { n: 2 })])
        );
        assert.equal(reply.failure?.problem?.["says"], "savedByNewerVersion");
      }
      assert.deepEqual(await tables(local), before);
    }
  });
});

describe("a large camp's Assign", () => {
  const CAMPERS = 600;
  /** The most rows one may write: the run, the camp's head, and the bundle's parts. */
  const MOST_ROWS_WRITTEN = 5;

  const id = (): string => crypto.randomUUID();
  const run = id();
  const offering = id();
  const timeBlock = id();
  const group = id();
  const seats = Array.from({ length: CAMPERS }, () => id()).flatMap((camper) =>
    made.program.days.slice(0, 5).map((_, d) => {
      const seat = id();
      return row(
        "seats",
        seat,
        {
          run,
          camper,
          group,
          date: `2026-07-0${String(6 + d)}`,
          timeBlock,
          offering,
          linkedChoice: null,
          locked: false,
          byHand: false,
          activityName: null,
          locationName: null,
          groupName: null
        },
        run
      );
    })
  );
  const info = row("electiveRuns", run, { revision: 2 });

  it(`of ${String(CAMPERS)} campers writes no more than ${String(MOST_ROWS_WRITTEN)} rows, and reads back whole`, async () => {
    assert.equal(seats.length, 3000);
    const local = place.camp();
    const first = await local.count("keep", saveOf(0, [info, ...seats]));
    assert.ok(first.reply.answer, JSON.stringify(first.reply));
    assert.ok(
      first.rowsWritten <= MOST_ROWS_WRITTEN,
      `${String(first.rowsWritten)} rows written`
    );
    assert.deepEqual((await read(local)).rows, [info, ...seats]);
    // More than one stored row's worth, and none near the most Cloudflare stores in one.
    const [parts] = await local.run({
      query: `SELECT length(CAST("entries" AS BLOB)) AS "bytes" FROM "keptRow" WHERE "kind" = 'seats'`,
      values: []
    });
    const sizes = parts?.rows.map(({ bytes }) => Number(bytes)) ?? [];
    assert.ok(sizes.length > 1, String(sizes));
    assert.ok(Math.max(...sizes) <= 1_000_000, String(sizes));

    // Assigned again, and then one camper moved.
    const again = await local.count(
      "keep",
      saveOf(await at(local), [info, ...seats])
    );
    assert.ok(again.rowsWritten <= MOST_ROWS_WRITTEN);
    const [seat] = seats as [{ row: object }];
    // Another group's id is as long, so no part's edge moves.
    const moved = { ...seat, row: { ...seat.row, group: id() } };
    const one = await local.count("keep", saveOf(await at(local), [moved]));
    assert.ok(one.rowsWritten <= 2, `${String(one.rowsWritten)} rows written`);
    assert.deepEqual((await read(local)).rows, [
      info,
      moved,
      ...seats.slice(1)
    ]);
  });
});

describe("a camp that has saved a lot", () => {
  it("over 33 MB, past what one call's answer may be, opens whole, in pieces", async () => {
    const local = place.camp();
    const note = "a".repeat(1_400_000);
    const ids = Array.from({ length: 25 }, (_, n) => `big-${String(n)}`);
    let last = 0;
    for (const id of ids) {
      last = await saved(local, saveOf(last, [row("campers", id, { note })]));
    }
    /** Each row with where it comes among all of them. */
    const rows: [number, unknown][] = [];
    let next: object | undefined;
    do {
      const { status, answer } = await ask(local, "read", {
        what: "camp",
        ...(next !== undefined && { next })
      });
      assert.equal(status, 200);
      assert.equal(answer?.revision, last);
      answer.rows.forEach((one, i) => {
        rows.push([answer.places?.[i] ?? 0, one]);
      });
      next = answer.next;
    } while (next !== undefined);
    assert.deepEqual(
      rows.sort(([a], [b]) => a - b).map(([, one]) => one),
      ids.map((id) => row("campers", id, { note }))
    );
  });
});
