/**
 * Camp records kept in the visitor's own browser (screens/records/in-browser.ts): the same cases
 * every place that keeps records must pass (screens/records/test/cases.ts), which the camp's own
 * Worker passes too (records.test.ts), and what only this one does: what it keeps, and when it
 * can't keep anything.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { campInThisBrowser } from "../../screens/records/camp-in-browser.ts";
import {
  recordsInThisBrowser,
  type Keeping
} from "../../screens/records/in-browser.ts";
import {
  campWeek,
  type CampRecords,
  type CampWeek,
  type Day
} from "../../screens/records/records.ts";
import type { KeptCamp } from "../../screens/records/setup-in-memory.ts";
import { readAs } from "../../screens/records/shape.ts";
import {
  cases,
  open,
  type CampUnderTest
} from "../../screens/records/test/cases.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { generated } from "./engine.ts";
import { weekOf } from "./place.ts";

function never(): never {
  throw new Error("there are no trial camps");
}

/** What a browser's tab keeps, and what it forgets when the tab closes. */
function tab(): Keeping & { text: string | null } {
  const kept = { text: null as string | null };
  return {
    read: () => kept.text,
    write: (text) => {
      kept.text = text;
    },
    get text() {
      return kept.text;
    }
  };
}

/** The camp with one day of its week changed. */
function withDay(
  camp: CampWeek,
  d: number,
  change: (day: CampWeek["schedule"]["days"][number]) => object
): CampWeek {
  return {
    ...camp,
    schedule: {
      ...camp.schedule,
      days: camp.schedule.days.map((day, at) =>
        at === d ? { ...day, ...change(day) } : day
      )
    }
  };
}

/** The made-up camp as these records hold it; `change` is another person changing its setup. */
function made(keeping: Keeping = tab()): {
  camp: CampUnderTest;
  records: CampRecords;
  keeping: Keeping;
} {
  // The smallest of the trial's own camps: what these records keep is the week, not the engine's work.
  let setup: CampWeek = trialCamps()[0]?.camp ?? never();
  const records = recordsInThisBrowser(() => Promise.resolve(setup), keeping);
  const camp: CampUnderTest = {
    week: weekOf(setup),
    records,
    // The same records, with the reply lost on its way back, or the line never reaching them.
    repliesLost: {
      read: (what) => records.read(what),
      save: async (change) => {
        await records.save(change);
        return { failure: { kind: "noAnswer" } };
      }
    },
    unreachable: {
      read: () => Promise.resolve({ failure: { kind: "noAnswer" } }),
      save: () => Promise.resolve({ failure: { kind: "noAnswer" } })
    },
    built: generated,
    // What a person at the page's own screens can't do, done to the made-up camp's setup instead.
    lock: (d, group) => {
      setup = withDay(setup, d, (day) => ({
        locks: day.groups.map((_, g) =>
          day.blocks
            .map((_b, b) => (g === group && b === 0 ? "1" : ""))
            .join(",")
        )
      }));
      return Promise.resolve();
    },
    setLunch: (periods = 1) => {
      setup = {
        ...setup,
        fixedActivities: [
          { id: "lunch", name: "Lunch", location: null, sortOrder: null }
        ]
      };
      setup = withDay(setup, 0, (day) => ({
        items: [{ kind: "F", id: "lunch", name: "Lunch" }],
        rows: day.groups.map((_, g) =>
          day.blocks
            .map((_b, b) =>
              g === 0 && b === 1
                ? "1"
                : g === 0 && b > 1 && b < 1 + periods
                  ? "^"
                  : ""
            )
            .join(",")
        )
      }));
      return Promise.resolve();
    },
    changeSetup: () => {
      setup = {
        ...setup,
        activities: setup.activities.map((one) => ({
          ...one,
          name: `${one.name}!`
        }))
      };
      return Promise.resolve();
    }
  };
  return { camp, records, keeping };
}

/** The same made-up camp kept whole in the tab, its setup too (`campInThisBrowser`). */
function madeWhole(): CampUnderTest {
  const from: CampWeek = trialCamps()[0]?.camp ?? never();
  const week = weekOf(from);
  const program = { program: from.program.id };
  const noTime = { timeBlock: null, lastTimeBlock: null };
  let kept: KeptCamp = {
    format: 1,
    campWords: from.campWords,
    seasons: [
      {
        revision: "made-up",
        setup: {
          ...from,
          campWords: [],
          programs: [{ ...from.program, sortOrder: null }],
          weeks: [{ ...from.week, sortOrder: null }],
          divisions: from.divisions.map((row) => ({ ...row, ...program })),
          timeBlocks: from.timeBlocks.map((row) => ({ ...row, ...program })),
          fixedActivities: [],
          recurringActivities: [],
          electiveSets: from.electiveSets.map((row) => ({
            ...row,
            ...noTime,
            days: []
          })),
          offerings: from.offerings.map((row) => ({
            ...row,
            minimumToRun: null
          })),
          whoRows: [],
          weekExceptions: from.weekExceptions.map((row) => ({
            ...row,
            week: from.week.id
          }))
        }
      }
    ],
    schedules: [
      {
        season: from.season.id,
        ...program,
        week: from.week.id,
        rev: 0,
        ...from.schedule
      }
    ],
    saves: []
  };
  const opened = (): CampRecords =>
    campInThisBrowser(
      {
        read: () => JSON.stringify(kept),
        write: (text) => {
          kept = JSON.parse(text) as KeptCamp;
        }
      },
      () => assert.fail("a week asks the core nothing here")
    ).records;
  let records = opened();
  /** Another person's change, straight into what is kept. */
  const change = (
    setup: (now: KeptCamp["seasons"][number]) => object,
    day: (now: Day, d: number) => object = () => ({})
  ): Promise<void> => {
    kept = {
      ...kept,
      seasons: kept.seasons.map((one) => ({ ...one, ...setup(one) })),
      schedules: kept.schedules.map((one) => ({
        ...one,
        days: one.days.map((now, d) => ({ ...now, ...day(now, d) }))
      }))
    };
    records = opened();
    return Promise.resolve();
  };
  return {
    week,
    get records() {
      return records;
    },
    repliesLost: {
      read: (what) => records.read(what),
      save: async (sent) => {
        await records.save(sent);
        return { failure: { kind: "noAnswer" } };
      }
    },
    unreachable: {
      read: () => Promise.resolve({ failure: { kind: "noAnswer" } }),
      save: () => Promise.resolve({ failure: { kind: "noAnswer" } })
    },
    built: generated,
    lock: () => assert.fail("nothing here keeps a lock from being moved"),
    setLunch: (periods = 1) =>
      change(
        () => ({}),
        (day, d) =>
          d === 0
            ? {
                items: [{ kind: "F", id: "lunch", name: "Lunch" }],
                rows: day.rows.map((row, g) =>
                  g === 0
                    ? row
                        .split(",")
                        .map((cell, b) =>
                          b === 1 ? "1" : b > 1 && b < 1 + periods ? "^" : cell
                        )
                        .join(",")
                    : row
                )
              }
            : {}
      ),
    changeSetup: () =>
      change(({ setup, revision }) => ({
        revision: `${revision}-again`,
        setup: {
          ...setup,
          activities: setup.activities.map((one) => ({
            ...one,
            name: `${one.name}!`
          }))
        }
      }))
  };
}

/**
 * The one case these records skip. Which cell a lock holds, and what moving an item out of it
 * means, is the core's own lock gate (the camp's Worker asks it, CORE-4.8); this page has no
 * hand edits to a cell, only Generate, which the engine keeps locks through (trial-camps.test.ts
 * builds a camp with one). A set time that stays is checked here, and its case runs.
 */
const LOCK_GATE =
  "refused: a locked cell stays, whichever day and group it is in";

describe("what every place that keeps camp records does", () => {
  for (const [name, run] of Object.entries(cases)) {
    it(name, { skip: name === LOCK_GATE }, async () => {
      await run(made().camp);
    });
  }
  for (const [name, run] of Object.entries(cases)) {
    it(`a whole camp in the tab: ${name}`, { skip: name === LOCK_GATE }, () =>
      run(madeWhole())
    );
  }
  it("skips a case only if it is still one", () => {
    assert.ok(LOCK_GATE in cases);
  });
});

describe("what it refuses that the shared cases don't reach", () => {
  it("a camp with an off time that has only a day, or only a time block, isn't a camp", () => {
    const [first] = trialCamps();
    assert.ok(first);
    const [off] = first.camp.offTimes;
    assert.ok(off);
    for (const half of [
      { ...off, timeBlock: null },
      { ...off, day: null }
    ]) {
      const read = readAs(campWeek, {
        ...first.camp,
        offTimes: [half]
      });
      assert.ok("failure" in read);
    }
    assert.ok("answer" in readAs(campWeek, first.camp));
  });

  it("an item no cell uses, which only people and setup place, is not kept", async () => {
    const { camp, records } = made();
    const opened = await open(camp);
    const built = camp.built(opened, 1);
    const [first, ...rest] = built.days;
    assert.ok(first);
    const extra = { kind: "F", id: "unused", name: "Unused" } as const;
    const sent = {
      ...built,
      days: [{ ...first, items: [...first.items, extra] }, ...rest]
    };
    assert.deepEqual(await records.save(sent), {
      failure: {
        kind: "refused",
        problem: {
          says: "notThisWeek",
          field: `days[0].items[${String(first.items.length)}]`
        }
      }
    });
    assert.deepEqual(await open(camp), opened);
  });

  it("an activity is kept under the name setup gives it, whatever the save called it", async () => {
    const { camp, records } = made();
    const opened = await open(camp);
    const built = camp.built(opened, 1);
    const sent = {
      ...built,
      days: built.days.map((day) => ({
        ...day,
        items: day.items.map((item) =>
          item.kind === "A" ? { ...item, name: "Called Something Else" } : item
        )
      }))
    };
    assert.ok("answer" in (await records.save(sent)));
    const kept = await open(camp);
    const named = new Map(opened.activities.map(({ id, name }) => [id, name]));
    for (const { items } of kept.schedule.days) {
      for (const item of items.filter(({ kind }) => kind === "A")) {
        assert.equal(item.name, named.get(item.id ?? ""));
      }
    }
  });

  it("the same save sent again after an activity was renamed is still the same save", async () => {
    const { camp, records } = made();
    const built = camp.built(await open(camp), 1);
    const first = await records.save(built);
    assert.ok("answer" in first);
    await camp.changeSetup();
    const again = await records.save(built);
    assert.ok("answer" in again, JSON.stringify(again));
  });

  it("a week of another season, program or week is not here, to read or to save over, and nothing is kept", async () => {
    const { camp, records, keeping } = made();
    const opened = await open(camp);
    const built = camp.built(opened, 1);
    for (const [what, other] of [
      ["season", { season: "another" }],
      ["program", { program: "another" }],
      ["week", { week: "another" }]
    ] as const) {
      const gone = {
        failure: {
          kind: "refused",
          problem: {
            says: "noSuchWeek",
            program: other.program ?? camp.week.program,
            week: other.week ?? camp.week.week
          }
        }
      };
      assert.deepEqual(
        await records.read({ ...camp.week, ...other }),
        gone,
        `read, another ${what}`
      );
      assert.deepEqual(
        await records.save({ ...built, ...other }),
        gone,
        `save, another ${what}`
      );
    }
    assert.equal(keeping.read(), null, "nothing kept");
    assert.deepEqual(await open(camp), opened);
  });

  it("what it hands out is its own copy: changing a reply, or what was sent, changes nothing kept", async () => {
    const { camp, records } = made();
    const opened = await open(camp);
    const built = camp.built(opened, 1);
    assert.ok("answer" in (await records.save(built)));
    // A snapshot, not a reference: a copy shared with the records would change with them.
    const kept = JSON.parse(JSON.stringify(await open(camp))) as unknown;
    // A reply changed by whoever got it.
    const reply = await open(camp);
    reply.schedule.days[0]?.rows.push("spoilt");
    reply.schedule.days[0]?.items.push({ kind: "F", id: "x", name: "x" });
    assert.deepEqual(await open(camp), kept);
    // What was sent, changed by whoever sent it, after the save.
    built.days[0]?.rows.push("spoilt");
    built.days[0]?.items.push({ kind: "F", id: "x", name: "x" });
    assert.deepEqual(await open(camp), kept);
  });

  it("a save while the camp's file hasn't come is no answer, and nothing is kept", async () => {
    const { camp } = made();
    const built = camp.built(await open(camp), 1);
    const keeping = tab();
    const lost = recordsInThisBrowser(
      () => Promise.reject(new Error("the file didn't come")),
      keeping
    );
    assert.deepEqual(await lost.save(built), {
      failure: { kind: "noAnswer" }
    });
    assert.equal(keeping.text, null);
  });

  it("a save that isn't a save is refused whole, saying where", async () => {
    const { records } = made();
    const answer = await records.save({ nonsense: true } as never);
    assert.ok("failure" in answer);
    assert.equal(answer.failure.kind, "refused");
  });
});

describe("what it keeps in the tab", () => {
  it("a built week is there for a new copy of the records, as after a reload", async () => {
    const { camp, keeping } = made();
    const before = await open(camp);
    const saved = await camp.records.save(camp.built(before, 1));
    assert.ok("answer" in saved);
    const after = made(keeping).camp;
    const again = await open(after);
    assert.equal(again.seen, saved.answer.seen);
    assert.equal(again.schedule.option, 1);
    assert.deepEqual(
      again.schedule.days.map(({ items }) => items.length > 0),
      before.schedule.days.map(() => true)
    );
  });

  it("a week saved before is saved over again, with what the reload read", async () => {
    const { camp, keeping } = made();
    await camp.records.save(camp.built(await open(camp), 1));
    const reloaded = made(keeping).camp;
    const saved = await reloaded.records.save(
      reloaded.built(await open(reloaded), 2)
    );
    assert.ok("answer" in saved, JSON.stringify(saved));
  });

  it("what it can't read, or isn't this camp's, is ignored and the week starts unbuilt", async () => {
    for (const text of [
      "not json",
      "{}",
      '{"rev":1}',
      JSON.stringify({ rev: 3, option: 1, notes: null, days: [] })
    ]) {
      const { camp } = made({ read: () => text, write: () => undefined });
      const opened = await open(camp);
      assert.equal(opened.schedule.option, null, text);
    }
  });

  it("a week of the right shape for another camp's groups is ignored, and so is one whose notes name groups that aren't here", async () => {
    const [small, other] = trialCamps();
    assert.ok(small && other && trialCamps().length > 1);
    // The other camp's built week, kept by a tab, then read by the first camp's records.
    const keeping = tab();
    const there = recordsInThisBrowser(
      () => Promise.resolve(other.camp),
      keeping
    );
    const opened = await there.read(weekOf(other.camp));
    assert.ok("answer" in opened);
    const saved = await there.save(generated(opened.answer, 1));
    assert.ok("answer" in saved);
    assert.notEqual(keeping.text, null);
    const here = made(keeping).camp;
    assert.equal((await open(here)).schedule.option, null);
    // Notes about a group this camp hasn't: the week it was kept with is not this one.
    const own = made().camp;
    const week = await open(own);
    const built = own.built(week, 1);
    const kept = made(keeping).keeping;
    assert.ok(kept === keeping);
    const text = JSON.stringify({
      rev: 1,
      option: 1,
      notes: {
        v: 1,
        open: [[week.schedule.days[0]?.date, "no-such-group", "b0", "full"]],
        blank: [],
        floor: null,
        cut: 0
      },
      days: built.days.map(({ date, items, rows }) => ({ date, items, rows }))
    });
    const { camp } = made({ read: () => text, write: () => undefined });
    assert.equal((await open(camp)).schedule.option, null);
  });

  it("the setup is not kept: a camp that changed under it is read as changed", async () => {
    const { camp } = made();
    const old = await open(camp);
    await camp.records.save(camp.built(old, 1));
    await camp.changeSetup();
    const now = await open(camp);
    assert.notEqual(now.seen.split(".")[0], old.seen.split(".")[0]);
    assert.equal(now.seen.split(".")[1], "1");
  });
});

describe("when the browser keeps nothing", () => {
  const refusing: Keeping = {
    read: () => {
      throw new DOMException("denied", "SecurityError");
    },
    write: () => {
      throw new DOMException("full", "QuotaExceededError");
    }
  };

  it("every case still passes, as the week is held until the tab is reloaded", async () => {
    for (const [name, run] of Object.entries(cases)) {
      if (name !== LOCK_GATE) {
        await run(made(refusing).camp);
      }
    }
  });

  it("and a reload forgets the week", async () => {
    const { camp } = made(refusing);
    await camp.records.save(camp.built(await open(camp), 1));
    assert.equal((await open(camp)).schedule.option, 1);
    const reloaded = made(refusing).camp;
    assert.equal((await open(reloaded)).schedule.option, null);
  });
});

describe("its camp", () => {
  it("not coming is no answer, not a crash", async () => {
    const records = recordsInThisBrowser(
      () => Promise.reject(new Error("the file didn't come")),
      tab()
    );
    const { week } = made().camp;
    assert.deepEqual(await records.read(week), {
      failure: { kind: "noAnswer" }
    });
  });
});
