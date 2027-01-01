/**
 * The core can't be asked, or refuses what it is asked, part way through a save: nothing is kept, the
 * answer says so, and the same save works once the core does. In the camp's own tables (its classes
 * over SQLite here, with a core that can be broken) and in both of a tab's stores.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { campInThisBrowser } from "../../screens/records/camp-in-browser.ts";
import type { Answer } from "../../screens/records/failure.ts";
import {
  recordsInThisBrowser,
  type AskCore
} from "../../screens/records/in-browser.ts";
import type {
  BuiltWeekSave,
  CampWeek,
  Change,
  OpenedWeek,
  Saved
} from "../../screens/records/records.ts";
import type { SetupChange, SetupSaved } from "../../screens/records/setup.ts";
import { SetupStore } from "../../screens/records/setup-store.ts";
import {
  setupWordsIn,
  setupWordsRequest,
  type SetupWordsAnswer
} from "../../screens/records/setup-words.ts";
import { marksIn, slotsIn } from "../../screens/records/slots.ts";
import {
  add,
  aSeason,
  changeOf,
  EVERY_KIND,
  open,
  put
} from "../../screens/records/test/setup-cases.ts";
import { statementsFor } from "../local/tables.ts";
import {
  askIn,
  CampSetupRows,
  campWordsNow,
  forOtherPrograms
} from "../src/storage/camp-setup.ts";
import { CampWeeks } from "../src/storage/camp-week.ts";
import { Core, startEngine } from "../src/core/core.ts";
import { migrate } from "../src/storage/migrations.ts";
import { answerTo, generated, replyTo, wasm } from "./engine.ts";
import { handCamp } from "./by-hand.ts";
import { weekOf } from "./place.ts";

const PERSON = { email: "someone@camp.example", role: "scheduler" } as const;
const { words } = setupWordsIn(
  [],
  answerTo(setupWordsRequest([])) as SetupWordsAnswer,
  () => assert.fail("no word is saved here")
);

type Broken = "works" | "stops" | "refuses";
/** Which call of the core's is broken, and how. */
interface Breaks {
  call: string;
  how: Broken;
}
const REFUSED = '{"failure":{"kind":"refused","problem":{"says":"wrong"}}}';

/** The core's reply, unless this call is broken now. */
function replyOr(breaks: Breaks, request: string): string {
  const { call } = JSON.parse(request) as { call: string };
  if (call !== breaks.call || breaks.how === "works") {
    return replyTo(request);
  }
  if (breaks.how === "stops") {
    throw new Error("the core stopped");
  }
  return REFUSED;
}

/** The Worker's own core, unless this call is broken now. */
class BreakableCore extends Core {
  readonly #breaks: Breaks;

  constructor(breaks: Breaks) {
    super(() => startEngine(wasm()));
    this.#breaks = breaks;
  }

  override ask(request: Uint8Array): ReturnType<Core["ask"]> {
    const reply = replyOr(this.#breaks, new TextDecoder().decode(request));
    return {
      kind: reply === REFUSED ? "refused" : "answer",
      json: new TextEncoder().encode(reply)
    };
  }
}

/** A Durable Object's storage, as far as the camp's classes use it. */
function storage(): DurableObjectStorage {
  const db = new DatabaseSync(":memory:");
  const rowsOf = (query: string, values: SqlStorageValue[]): object[] => {
    if (values.length === 0 && /;\s*\S/.test(query)) {
      db.exec(query);
      return [];
    }
    return db
      .prepare(query)
      .all(
        ...values.map((value) => (value instanceof ArrayBuffer ? null : value))
      )
      .map((row) => ({ ...row }));
  };
  return {
    sql: {
      exec: <T extends Record<string, SqlStorageValue>>(
        query: string,
        ...values: SqlStorageValue[]
      ) => {
        const rows = rowsOf(query, values) as T[];
        return {
          toArray: () => rows,
          one: () => {
            const [row] = rows;
            assert.ok(row);
            return row;
          }
        };
      }
    },
    // Only putting a camp back writes by key (go-back.ts), which no test here does.
    kv: {
      put: () => assert.fail("nothing here is kept by key")
    },
    transactionSync: (work) => {
      db.exec("SAVEPOINT s");
      try {
        const done = work();
        db.exec("RELEASE s");
        return done;
      } catch (error) {
        db.exec("ROLLBACK TO s; RELEASE s");
        throw error;
      }
    }
  };
}

interface WeekPlace {
  readonly read: () => Promise<OpenedWeek>;
  readonly save: (change: Change) => Promise<Answer<Saved>>;
  /** What a save comes to when the core fails it. */
  readonly failed: "noAnswer" | "throws";
}

function answered<T>(reply: Answer<T>): T {
  assert.ok("answer" in reply, JSON.stringify(reply));
  return reply.answer;
}

/** Bunk 1's first cell on Monday locked, as someone left it. */
function lockedCamp(): CampWeek {
  const camp = handCamp();
  const [day, ...others] = camp.schedule.days;
  assert.ok(day);
  const locks = day.groups.map((_, g) =>
    day.blocks.map((_b, b) => (g === 0 && b === 0 ? "1" : "")).join(",")
  );
  return {
    ...camp,
    schedule: {
      ...camp.schedule,
      option: 1,
      days: [{ ...day, locks }, ...others]
    }
  };
}

const weekPlaces: Record<string, (breaks: Breaks) => WeekPlace> = {
  "the camp's own tables": (breaks) => {
    const camp = lockedCamp();
    const kept = storage();
    assert.ok(migrate(kept));
    for (const { query, values } of statementsFor(camp)) {
      kept.sql.exec(query, ...values);
    }
    const weeks = new CampWeeks(
      kept,
      new BreakableCore(breaks),
      forOtherPrograms(kept)
    );
    return {
      read: () =>
        Promise.resolve(answered(weeks.read(weekOf(camp))) as OpenedWeek),
      save: (change) =>
        new Promise((done) => {
          done(weeks.save(change, PERSON));
        }),
      // camp.ts logs it and answers `unexplained` (records.test.ts).
      failed: "throws"
    };
  },
  "a camp from a file, in the tab": (breaks) => {
    const camp = lockedCamp();
    let text: string | null = null;
    const records = recordsInThisBrowser(
      () => Promise.resolve(camp),
      {
        read: () => text,
        write: (kept) => {
          text = kept;
        }
      },
      inTab(breaks)
    );
    return {
      read: async () => answered(await records.read(weekOf(camp))),
      save: (change) => records.save(change),
      failed: "noAnswer"
    };
  }
};

function inTab(breaks: Breaks): AskCore {
  return (request) =>
    new Promise((done) => {
      done(replyOr(breaks, request));
    });
}

/** A change over the locked cell, naming no lock: the core is asked whether it may be. */
function byHand(opened: OpenedWeek): Change {
  const { season, program, week, seen, schedule } = opened;
  const [day] = schedule.days;
  assert.ok(day);
  return {
    what: "handEdit",
    season: season.id,
    program: program.id,
    week: week.id,
    seen,
    runs: [
      {
        date: day.date,
        group: day.groups[0]?.id ?? "",
        timeBlocks: day.blocks.map(({ id }) => id),
        before: slotsIn(day, 0),
        // Its second cell only: the locked one stays as it is, so it is saved once the core works.
        after: slotsIn(day, 0).map((slot, b) => (b === 1 ? "A:art" : slot)),
        locked: marksIn(day, 0),
        leaves: null
      }
    ],
    items: [{ kind: "A", id: "art", name: "Art" }]
  };
}

const builtAgain = (opened: OpenedWeek): BuiltWeekSave => generated(opened, 2);

describe("the core fails the lock question: nothing is saved, and the same save works later", () => {
  for (const [name, place] of Object.entries(weekPlaces)) {
    for (const how of ["stops", "refuses"] as const) {
      for (const [what, make] of [
        ["by hand", byHand],
        ["a built week", builtAgain]
      ] as const) {
        it(`${name}: ${what}, the core ${how}`, async () => {
          const breaks: Breaks = { call: "lockGate", how: "works" };
          const { read, save, failed } = place(breaks);
          const before = await read();
          const change = make(before);
          breaks.how = how;
          if (failed === "throws") {
            await assert.rejects(save(change), /the core/);
          } else {
            assert.deepEqual(await save(change), {
              failure: { kind: failed }
            });
          }
          assert.deepEqual(await read(), before);
          breaks.how = "works";
          answered(await save(change));
          assert.notDeepEqual(await read(), before);
        });
      }
    }
  }
});

describe("the core fails the question about the other programs: the week isn't opened as if they had nothing", () => {
  const TWO_PROGRAMS: CampWeek = {
    ...handCamp(),
    otherPrograms: [
      {
        date: handCamp().schedule.days[0]?.date ?? "",
        startTime: "08:30",
        endTime: "09:15",
        locationId: handCamp().locations[0]?.id ?? "",
        activityId: null,
        groups: 3,
        names: ["Teen Swim"]
      }
    ]
  };
  for (const how of ["stops", "refuses"] as const) {
    it(`the camp's own tables: the core ${how}`, () => {
      const breaks: Breaks = { call: "otherProgramsUse", how };
      const kept = storage();
      assert.ok(migrate(kept));
      for (const { query, values } of statementsFor(TWO_PROGRAMS)) {
        kept.sql.exec(query, ...values);
      }
      const weeks = new CampWeeks(
        kept,
        new BreakableCore(breaks),
        forOtherPrograms(kept)
      );
      const read = () => weeks.read(weekOf(TWO_PROGRAMS));
      assert.throws(read, /the core/);
      breaks.how = "works";
      assert.deepEqual(
        (answered(read()) as OpenedWeek).otherPrograms,
        TWO_PROGRAMS.otherPrograms
      );
    });

    it(`a whole camp in the tab: the core ${how}`, async () => {
      const breaks: Breaks = { call: "otherProgramsUse", how: "works" };
      const { setup, records } = campInThisBrowser(
        { read: () => null, write: () => undefined },
        inTab(breaks)
      );
      answered(await setup.save(aSeason(words)));
      const [program] = (await open(setup)).programs;
      assert.ok(program);
      answered(
        await setup.save(
          changeOf(
            await open(setup),
            add("programs", { ...program, id: "teens", name: "Teens" }),
            ...EVERY_KIND.filter(({ kind }) =>
              /^(?:divisions|groups|timeBlocks|locations|activities)$/.test(
                kind
              )
            )
          )
        )
      );
      const now = await open(setup);
      const week = {
        what: "week",
        season: now.season.id,
        program: program.id,
        week: now.weeks[0]?.id ?? ""
      } as const;
      answered(await setup.startWeek({ ...week, what: "startWeek" }));
      answered(await records.read(week));
      breaks.how = how;
      await (how === "stops"
        ? records.read(week).then((reply) => {
            assert.deepEqual(reply, { failure: { kind: "noAnswer" } });
          })
        : assert.rejects(records.read(week), /the core/));
    });
  }
});

interface SetupPlace {
  readonly save: (change: SetupChange) => Promise<Answer<SetupSaved>>;
  readonly read: () => ReturnType<typeof open>;
  readonly failed: "unexplained" | "throws";
}
const reading = { what: "setup", season: "season-2026" } as const;

const setupPlaces: Record<string, (breaks: Breaks) => SetupPlace> = {
  "the camp's own tables": (breaks) => {
    const kept = storage();
    assert.ok(migrate(kept));
    const ask = askIn(new BreakableCore(breaks));
    const store = new SetupStore(new CampSetupRows(kept, PERSON), (campWords) =>
      campWordsNow(ask, campWords)
    );
    return {
      save: (change) =>
        new Promise((done) => {
          done(store.save(change, JSON.stringify(change), ask));
        }),
      read: () => Promise.resolve(answered(store.read(reading))),
      failed: "throws"
    };
  },
  "a whole camp in the tab": (breaks) => {
    const { setup } = campInThisBrowser(
      { read: () => null, write: () => undefined },
      inTab(breaks)
    );
    return {
      save: (change) => setup.save(change),
      read: () => open(setup),
      failed: "unexplained"
    };
  }
};

describe("the core fails the clash question: nothing is saved, and the same save works later", () => {
  for (const [name, place] of Object.entries(setupPlaces)) {
    for (const how of ["stops", "refuses"] as const) {
      it(`${name}: the core ${how}`, async () => {
        const breaks: Breaks = { call: "setTimeClash", how: "works" };
        const { save, read, failed } = place(breaks);
        answered(await save(aSeason(words)));
        breaks.how = how;
        // Nothing here can clash yet, so a core that can't say doesn't stop it.
        const plain = EVERY_KIND.filter(
          ({ kind }) => !/^(?:fixed|recurring|who|weekEx)/.test(kind)
        );
        answered(await save(changeOf(await read(), ...plain)));
        const before = await read();
        const change = changeOf(
          before,
          ...EVERY_KIND.filter((row) => row.kind === "fixedActivities")
        );
        if (failed === "throws") {
          await assert.rejects(save(change), /the core/);
        } else {
          assert.deepEqual(await save(change), { failure: { kind: failed } });
        }
        assert.deepEqual(await read(), before);
        // What can't make a clash isn't asked about, though there is one now that could.
        breaks.how = "works";
        answered(await save(change));
        breaks.how = how;
        const now = await read();
        const [art] = now.activities;
        const [hall] = now.locations;
        assert.ok(art && hall);
        answered(
          await save(
            changeOf(
              now,
              put("activities", { ...art, priority: "High" }),
              put("locations", { ...hall, groupsThatFit: 99 }),
              add("staffMembers", { id: "lee", name: "Lee", sortOrder: null })
            )
          )
        );
      });
    }
  }
});
