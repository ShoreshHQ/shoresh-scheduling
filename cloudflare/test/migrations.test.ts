/**
 * A camp's tables brought up to date (src/storage/migrations.ts), from each earlier step and with a camp in
 * them, in the real Durable Object: nothing is lost, twice is the same as once, a step that fails is
 * put back whole, and an older Shoresh leaves a newer one's tables alone.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { CampSetupRows } from "../src/storage/camp-setup.ts";
import type { LocalCamp } from "../local/camp.ts";
import { benchCamp } from "../local/made-up.ts";
import { SCHEDULER } from "../local/server.ts";
import { statementsFor, type Statement } from "../local/tables.ts";
import { generated } from "./engine.ts";
import { startPlace, weekOf, type Place } from "./place.ts";

const camp = benchCamp("medium");
const week = weekOf(camp);
const query = (text: string): Statement => ({ query: text, values: [] });

/**
 * Every table as each step leaves it. A step a camp may already have run is never edited: when one
 * of these changes, put the step back and add another.
 */
const AS_RELEASED = [
  "de573fdb7085f959cb7777b4bf5ba8c678c3583c398274d3c06ebb63b5d54807",
  "23b889697a944a62fccd390f095c7a3e8f5deceaf37f950066ec4ecf35447014",
  "96adbce3f88f71960dde153eaaf80a77d1561452353fb8b55b909602f04f522f",
  "fe9fb9c581172ec0f855be70e915e52264fa8c9da3fcb192623e806a579fb7e6",
  "bf6cdfcd74319c95ace7b23d9e0b0c3a54d0005edaa8e17c5324217baac45283",
  "c17a28b588176e00de79ccbbb327b2f76fabdb374eb2a77666a91e187db91b73",
  "8a457d47e75eb0314dacfc3ed149cd321bc54a669a0092ba2070385a4ae5ff6a",
  "48be8e1a5055b661e441736f09d75de541d3311af8c22626996c4e7985c5de74",
  "faea1e6e50b35374da7e2a42202cb309a0c283002d14faaddb48e242e03e9989"
];
const EVERY_STEP = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const SCHEDULE = /"schedule(?:Day)?"/;
const setup = statementsFor(camp).filter((one) => !SCHEDULE.test(one.query));
const schedule = statementsFor(camp).filter((one) => SCHEDULE.test(one.query));

const everyTable = [
  ...["season", "program", "week", "division", "group", "timeBlock"],
  ...["location", "activity", "eligibility", "offTime", "staffMember"],
  ...["leader", "fixedActivity", "recurringActivity", "electiveSet"],
  ...["offering", "weekException", "campWord", "schedule", "scheduleDay"]
];
/** What each table has gained since step 5, as a row kept from before has it. */
const NO_TIME = { timeBlock: null, lastTimeBlock: null };
const GAINED: Readonly<Record<string, object>> = {
  program: { sortOrder: null },
  week: { sortOrder: null },
  fixedActivity: {
    ...NO_TIME,
    length: null,
    earlyBlocks: null,
    earlyDay: null
  },
  recurringActivity: { ...NO_TIME, length: null, days: "[]" },
  electiveSet: { ...NO_TIME, days: "[]" },
  offering: { minimumToRun: null }
};

let place: Place;
before(async () => {
  place = await startPlace();
});
after(() => place.stop());

async function stepsDone(local: LocalCamp): Promise<unknown[]> {
  const [done] = await local.run(query(`SELECT "step" FROM "migration"`));
  return done?.rows.map(({ step }) => step) ?? [];
}

async function says(local: LocalCamp): Promise<unknown> {
  const read = await local.records.read(week);
  assert.ok("failure" in read);
  return read.failure.kind === "refused"
    ? read.failure.problem.says
    : read.failure.kind;
}

describe("a week started", () => {
  it("is kept as an older Shoresh knows it, unless a cell in it was changed by hand", () => {
    const written: unknown[] = [];
    const rows = new CampSetupRows(
      {
        sql: {
          exec: (text: string, ...values: unknown[]) => {
            if (text.includes(`INTO "scheduleDay"`)) {
              written.push(values[4]);
            }
            return { toArray: () => [] };
          }
        }
      } as unknown as DurableObjectStorage,
      { email: SCHEDULER, role: "scheduler" }
    );
    const [day] = camp.schedule.days;
    assert.ok(day);
    const which = {
      what: "startWeek",
      season: "s1",
      program: "p1",
      week: "w1"
    } as const;
    rows.start(
      which,
      [[], [",1"], [",2"], [",", "3,"]].map((locks) => ({ ...day, locks }))
    );
    assert.deepEqual(written, [1, 1, 2, 2]);
  });
});

describe("a camp's tables brought up to date", () => {
  it("each step makes the tables it was released with", async () => {
    for (const [i, released] of AS_RELEASED.entries()) {
      const local = place.camp();
      await local.startAt(i + 1);
      const [tables] = await local.run(
        query(`SELECT "sql" FROM sqlite_schema WHERE "sql" IS NOT NULL
               AND "name" NOT LIKE '\\_cf%' ESCAPE '\\' ORDER BY "name"`)
      );
      const made = createHash("sha256")
        .update(JSON.stringify(tables?.rows))
        .digest("hex");
      assert.equal(made, released, `step ${String(i + 1)}`);
      assert.deepEqual(
        await stepsDone(local),
        AS_RELEASED.slice(0, i + 1).map((_, step) => step + 1)
      );
    }
  });

  it("from step 4: an off time with only a day or a time block, which nothing here could write now, is left behind", async () => {
    const local = place.camp();
    await local.startAt(4);
    await local.run(...setup);
    const [activity] = camp.activities;
    const [block] = camp.timeBlocks;
    assert.ok(activity && block);
    for (const [id, day, timeBlock] of [
      ["whole", "Monday", block.id],
      ["day only", "Tuesday", null],
      ["block only", null, block.id]
    ] as const) {
      await local.run({
        query: `INSERT INTO "offTime" ("season", "id", "activity", "day", "timeBlock") VALUES (?, ?, ?, ?, ?)`,
        values: [camp.season.id, id, activity.id, day, timeBlock]
      });
    }
    await local.restart();
    const [rows] = await local.run(query(`SELECT "id" FROM "offTime"`));
    assert.deepEqual(rows?.rows, [{ id: "whole" }]);
  });

  it("from nothing: a camp just made", async () => {
    const local = place.camp();
    assert.equal(await says(local), "noSuchWeek");
    assert.deepEqual(await stepsDone(local), EVERY_STEP);
  });

  it("from step 1, with a camp's setup in it: every record is still there", async () => {
    const local = place.camp();
    await local.startAt(1);
    await local.run(...setup);
    await local.restart();
    assert.equal(await says(local), "weekNotStarted");
    assert.deepEqual(await stepsDone(local), EVERY_STEP);
    await local.run(...schedule);
    const read = await local.records.read(week);
    assert.ok("answer" in read);
    assert.deepEqual(read.answer, { ...camp, seen: read.answer.seen });
    const saved = await local.records.save(generated(read.answer, 1));
    assert.ok("answer" in saved);
  });

  it("from step 2, with a built week in it: the camp gains its list of people, and nothing else changes", async () => {
    const local = place.camp();
    await local.startAt(2);
    await local.run(...setup, ...schedule);
    const kept = query(`SELECT * FROM "scheduleDay"`);
    const before = await local.run(kept);
    await local.restart();
    const read = await local.records.read(week);
    assert.ok("answer" in read);
    assert.deepEqual(await stepsDone(local), EVERY_STEP);
    assert.deepEqual(read.answer, { ...camp, seen: read.answer.seen });
    assert.deepEqual(await local.run(kept), before);
    // Nobody but the owner, until someone is put on it.
    const [people] = await local.run(query(`SELECT * FROM "person"`));
    assert.deepEqual(people?.rows, []);
  });

  it("from step 3, with early-week counts in it: a 0 becomes empty, and nothing else changes", async () => {
    const local = place.camp();
    await local.startAt(3);
    await local.run(...setup, ...schedule);
    const [zero, one, most, ...others] = camp.activities;
    assert.ok(zero && one && most);
    const counted = [
      { ...zero, earlyWeekCount: 0 },
      { ...one, earlyWeekCount: 1 },
      { ...most, earlyWeekCount: 99 }
    ];
    await local.run(
      ...counted.map(({ id, earlyWeekCount }) => ({
        query: `UPDATE "activity" SET "earlyWeekCount" = ? WHERE "id" = ?`,
        values: [earlyWeekCount, id]
      }))
    );
    await local.restart();
    const read = await local.records.read(week);
    assert.ok("answer" in read, JSON.stringify(read));
    assert.deepEqual(await stepsDone(local), EVERY_STEP);
    const [, ...kept] = counted;
    assert.deepEqual(read.answer, {
      ...camp,
      activities: [{ ...zero, earlyWeekCount: null }, ...kept, ...others],
      seen: read.answer.seen
    });
  });

  it("from step 5, with a built week in it: programs and weeks gain an order, none yet, and setup can be saved", async () => {
    const local = place.camp();
    await local.startAt(5);
    await local.run(...setup, ...schedule);
    const everything = everyTable.map((table) =>
      query(`SELECT * FROM "${table}"`)
    );
    const before = await local.run(...everything);
    await local.restart();
    const what = { what: "setup", season: camp.season.id } as const;
    const read = await local.setup.read(what);
    assert.ok("answer" in read, JSON.stringify(read));
    assert.deepEqual(await stepsDone(local), EVERY_STEP);
    assert.deepEqual(
      (await local.run(...everything)).map(({ rows }) => rows),
      before.map(({ rows }, i) =>
        rows.map((row) => ({ ...row, ...GAINED[everyTable[i] ?? ""] }))
      )
    );
    const { seen, weeks } = read.answer;
    assert.deepEqual(weeks, [{ ...camp.week, sortOrder: null }]);
    const saved = await local.setup.save({
      ...what,
      seen,
      rows: weeks.map((row) => ({
        do: "change",
        kind: "weeks",
        row: { ...row, sortOrder: 7 }
      }))
    });
    assert.ok("answer" in saved, JSON.stringify(saved));
    await local.restart();
    const again = await local.setup.read(what);
    assert.ok("answer" in again);
    assert.equal(again.answer.weeks[0]?.sortOrder, 7);
  });

  it("from step 6, with set times and electives in it: none has a time yet, every link still holds, and one can be given", async () => {
    const local = place.camp();
    await local.startAt(6);
    await local.run(...setup, ...schedule);
    const season = camp.season.id;
    const [activity] = camp.activities;
    const [block] = camp.timeBlocks;
    assert.ok(activity && block);
    const put = (table: string, row: Record<string, unknown>): Statement => {
      const columns = Object.keys(row);
      return {
        query: `INSERT INTO "${table}" (${columns.map((one) => `"${one}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
        values: Object.values(row) as (string | number | null)[]
      };
    };
    const [location] = camp.locations;
    assert.ok(location);
    const timed = {
      season,
      program: camp.program.id,
      location: location.id,
      sortOrder: 1
    };
    await local.run(
      put("fixedActivity", { ...timed, id: "kept-lunch", name: "Lunch" }),
      put("recurringActivity", { ...timed, id: "kept-club", name: "Club" }),
      put("electiveSet", { season, id: "kept-set", name: "Chugim" }),
      put("offering", {
        season,
        id: "kept-offer",
        electiveSet: "kept-set",
        activity: activity.id,
        proposed: 0,
        seats: 9,
        noSeatLimit: 0
      }),
      ...(["fixedActivity", "recurringActivity"] as const).map((target) =>
        put("weekException", {
          season,
          week: camp.week.id,
          id: `off-${target}`,
          [target]: target === "fixedActivity" ? "kept-lunch" : "kept-club"
        })
      ),
      put("weekException", {
        season,
        week: camp.week.id,
        id: "off-other",
        fixedActivity: camp.fixedActivities[0]?.id ?? ""
      })
    );
    const everything = everyTable.map((table) =>
      query(`SELECT * FROM "${table}"`)
    );
    const before = await local.run(...everything);
    await local.restart();
    const what = { what: "setup", season } as const;
    const read = await local.setup.read(what);
    assert.ok("answer" in read, JSON.stringify(read));
    assert.deepEqual(await stepsDone(local), EVERY_STEP);
    // The order of a table's columns is no part of what a row says.
    assert.deepEqual(
      (await local.run(...everything)).map(({ rows }) => rows),
      before.map(({ rows }, i) => {
        const table = everyTable[i] ?? "";
        const gained = /^(?:program|week)$/.test(table) ? {} : GAINED[table];
        return rows.map((row) => ({ ...row, ...gained }));
      })
    );
    const left = await local.run(
      query(`SELECT "name" FROM sqlite_schema WHERE "name" LIKE '%Was%'
             OR "sql" LIKE '%Was"%'`),
      query("PRAGMA foreign_key_check")
    );
    assert.deepEqual(
      left.map(({ rows }) => rows),
      [[], []]
    );
    const lunch = read.answer.fixedActivities.find(
      ({ id }) => id === "kept-lunch"
    );
    assert.ok(lunch);
    const saved = await local.setup.save({
      ...what,
      seen: read.answer.seen,
      rows: [
        {
          do: "change",
          kind: "fixedActivities",
          row: { ...lunch, timeBlock: block.id, length: 1 }
        },
        // The others have no time still: they can't clash with it, whoever they are for.
        {
          do: "add",
          kind: "whoRows",
          row: {
            id: "club-for",
            recurringActivity: "kept-club",
            electiveSet: null,
            division: null,
            group: camp.groups[0]?.id ?? ""
          }
        }
      ]
    });
    assert.ok("answer" in saved, JSON.stringify(saved));
    const again = await local.setup.read(what);
    assert.ok("answer" in again);
    assert.deepEqual(
      again.answer.fixedActivities.find(({ id }) => id === "kept-lunch"),
      { ...lunch, timeBlock: block.id, lastTimeBlock: block.id, length: 1 }
    );
  });

  it("step 6 cut off half way: its columns are taken back with it, and it is run again whole", async () => {
    const local = place.camp();
    await local.startAt(5);
    await local.run(...setup, ...schedule);
    const columns = query(`SELECT "name" FROM pragma_table_info('program')`);
    const before = await local.run(columns);
    // In the way of its table, which it makes last.
    await local.run(query(`CREATE TABLE "setupSave" ("in the way" TEXT)`));
    await local.restart();
    assert.equal(await says(local), "unexplained");
    assert.deepEqual(
      (await local.run(columns)).map(({ rows }) => rows),
      before.map(({ rows }) => rows)
    );
    await local.run(query(`DROP TABLE "setupSave"`));
    const read = await local.records.read(week);
    assert.ok("answer" in read, JSON.stringify(read));
    assert.deepEqual(read.answer, { ...camp, seen: read.answer.seen });
    assert.deepEqual(await stepsDone(local), EVERY_STEP);
  });

  it("from the latest, with a built week in it: twice does nothing", async () => {
    const local = place.camp();
    await local.put(camp);
    const first = await local.records.read(week);
    assert.ok("answer" in first);
    await local.records.save(generated(first.answer, 1));
    const built = await local.records.read(week);
    const done = await local.run(query(`SELECT * FROM "migration"`));
    for (let i = 0; i < 2; i++) {
      await local.restart();
      assert.deepEqual(await local.records.read(week), built);
      assert.deepEqual(
        await local.run(query(`SELECT * FROM "migration"`)),
        done
      );
    }
  });

  it("a step that fails part way is put back whole, and the next request tries it again", async () => {
    const local = place.camp();
    await local.startAt(1);
    await local.run(...setup);
    // In the way of the step's second table, so its first is made and then taken back.
    await local.run(query(`CREATE TABLE "scheduleDay" ("in the way" TEXT)`));
    await local.restart();
    assert.equal(await says(local), "unexplained");
    assert.deepEqual(await stepsDone(local), [1]);
    const [made] = await local.run(
      query(`SELECT "name" FROM sqlite_schema WHERE "name" = 'schedule'`)
    );
    assert.deepEqual(made?.rows, []);
    // Still awake: it isn't told to start again.
    await local.run(query(`DROP TABLE "scheduleDay"`));
    assert.equal(await says(local), "weekNotStarted");
    assert.deepEqual(await stepsDone(local), EVERY_STEP);
  });

  it("tables a step couldn't finish are never read, even when they look right", async () => {
    const local = place.camp();
    await local.put(camp);
    // As if only the last six steps' numbers were lost: running them again fails.
    await local.run(query(`DELETE FROM "migration" WHERE "step" >= 3`));
    await local.restart();
    assert.equal(await says(local), "unexplained");
  });

  it("an older Shoresh put back refuses a newer one's tables, and changes nothing", async () => {
    const local = place.camp();
    await local.put(camp);
    await local.run({
      query: `INSERT INTO "person" VALUES (?, 'scheduler')`,
      values: [SCHEDULER]
    });
    const { url, access } = place.server();
    const headers = { "cf-access-jwt-assertion": access.signIn(SCHEDULER) };
    const asScheduler = async (): Promise<number> =>
      (await local.send(`${url}/me`, { headers })).status;
    const first = await local.records.read(week);
    assert.ok("answer" in first);
    assert.equal(await asScheduler(), 200);
    await local.run(query(`INSERT INTO "migration" VALUES (10, 'later')`));
    await local.restart();
    // A newer list isn't read either, so only the owner gets as far as the records' own no.
    assert.equal(await asScheduler(), 500);
    const failure = {
      kind: "refused",
      problem: { says: "savedByNewerVersion" }
    };
    assert.deepEqual(await local.records.read(week), { failure });
    assert.deepEqual(await local.records.save(generated(first.answer, 1)), {
      failure
    });
    await local.run(query(`DELETE FROM "migration" WHERE "step" = 10`));
    await local.restart();
    assert.deepEqual(await local.records.read(week), first);
  });

  it("a day kept in a newer way: refused, read and save, never misread", async () => {
    const local = place.camp();
    await local.put(camp);
    const first = await local.records.read(week);
    assert.ok("answer" in first);
    await local.run(query(`UPDATE "scheduleDay" SET "format" = 3`));
    assert.equal(await says(local), "savedByNewerVersion");
    const save = await local.records.save(generated(first.answer, 1));
    assert.ok("failure" in save && save.failure.kind === "refused");
    assert.equal(save.failure.problem.says, "savedByNewerVersion");
  });
});
