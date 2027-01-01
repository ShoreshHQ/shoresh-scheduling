/**
 * Special days and events in a camp with two weeks: each call is about the right one of them. The camp has
 * one program, for a week can't be opened here yet when there are two. The rest of what special days do is in app-special-placing.test.ts, over a camp with one of each;
 * what is expected is what the same Apex tests expect.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { Day } from "../../screens/records/records.ts";
import type { RowChange } from "../../screens/records/setup.ts";
import { replacedIn } from "../../screens/setup/special-items.ts";
import { asFile, campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  hereIn,
  OPEN_SEASON,
  tab
} from "./app-doors.ts";

const { changedSince, setupNow } = await import("../app/door/week/since.ts");
const MEDIUM = asFile(campWithTimes("medium"));
const [SEASON] = MEDIUM.camp.seasons;
assert.ok(SEASON);
const { setup } = SEASON;
const fileWith = (more: Partial<typeof setup> = {}): string =>
  `data:application/json,${encodeURIComponent(
    JSON.stringify({
      ...MEDIUM,
      camp: {
        ...MEDIUM.camp,
        seasons: [
          {
            ...SEASON,
            setup: {
              ...setup,
              season: {
                ...setup.season,
                endDate: "2026-07-17",
                numberedDays: false
              },
              weeks: [
                ...setup.weeks,
                {
                  id: "w3",
                  name: "Week 2",
                  startDate: "2026-07-13",
                  endDate: "2026-07-17",
                  sortOrder: null
                }
              ],
              ...more
            }
          }
        ]
      }
    })
  )}`;
const BUILT = "generated-p2-w2";
const [MONDAY, TUESDAY] = ["2026-07-06", "2026-07-07"];
type Item = Day["items"][number];

interface View {
  readonly groups: readonly { readonly id: string; readonly name: string }[];
  readonly items: readonly { readonly name: string }[];
  readonly rows: readonly string[];
}
interface Specials {
  readonly days: readonly {
    readonly dateValue: string;
    readonly name: string;
    readonly plan: View;
  }[];
  readonly events: readonly {
    readonly eventId: string;
    readonly name: string;
    readonly plan: View;
  }[];
}
interface Opened {
  readonly days: readonly View[];
  readonly revisions: string;
  readonly specials: Specials;
}

let camp: CampInTab;
const open = (file = fileWith()): void => {
  camp = campInThisTab(file, tab());
  answerWith(doorOver(camp));
};
beforeEach(() => {
  open();
});
const now = () => camp.setup(OPEN_SEASON);
const edit = (...rows: object[]): Promise<unknown> =>
  camp.changeSetup(() => ({ rows: rows as RowChange[] }), { of: OPEN_SEASON });
const change = async (
  kind: "specialDays" | "specialEvents" | "activities",
  id: string,
  to: object
): Promise<void> => {
  const was = (await now())[kind].find((one) => one.id === id);
  await edit({ do: "change", kind, row: { ...was, ...to } });
};
const added = async (
  term: "SpecialDay" | "SpecialEvent",
  Name: string
): Promise<string> =>
  (
    (await ask("SetupTablesController.saveRow", {
      record: { sobjectType: `${term}__c`, Season__c: "season", Name }
    })) as { id: string }
  ).id;
const place =
  (call: "putOnDay" | "takeOffDay") =>
  (specialDayId: string, weekId: string, day: string): Promise<unknown> =>
    ask(`SpecialPlacingController.${call}`, {
      request: { specialDayId, weekId, day, answer: null }
    });
const putOn = place("putOnDay");
const takeOff = place("takeOffDay");
const done = (said: string) => ({ asks: null, replaces: null, said });
const dates = async (): Promise<unknown[][]> =>
  (await now()).specialDates.map((one) => [
    one.week,
    one.day,
    one.specialDay ?? one.specialEvent
  ]);
const refuses = (asked: Promise<unknown>, sentence: string): Promise<void> =>
  assert.rejects(asked, (error) => {
    assert.equal(
      (error as { body: { message: string } }).body.message,
      sentence
    );
    return true;
  });
const opened = (scheduleId: string): Promise<Opened> =>
  ask("SchedulesController.openSchedule", { scheduleId }) as Promise<Opened>;

const event = (id: string | null, name: string): Item => ({
  kind: "S",
  id,
  name
});
/** The first group's first cells hold these, on this date. */
const holding =
  (date: string, ...items: Item[]) =>
  (day: Day): Day => {
    if (day.date !== date) {
      return day;
    }
    const [first = "", ...rest] = day.rows;
    const cells = first
      .split(",")
      .map((cell, b) =>
        b < items.length ? String(day.items.length + b + 1) : cell
      );
    return {
      ...day,
      items: [...day.items, ...items],
      rows: [cells.join(","), ...rest]
    };
  };
const daysOf = async (week: string): Promise<readonly Day[]> =>
  (await hereIn(camp).opened("p2", week)).schedule.days;
/** Manual Build's draft of a week, its days changed as the test says. */
const byHand = async (
  to: (day: Day) => Day = (day) => day,
  week = "w2",
  days?: readonly Day[]
): Promise<void> => {
  camp.keep([
    {
      kind: "schedules",
      id: `hand-${week}`,
      row: {
        id: `hand-${week}`,
        program: "p2",
        week,
        status: "Draft",
        origin: "Manual",
        name: "Manual Build",
        revision: 3,
        option: null,
        notes: null,
        days: (days ?? (await daysOf(week))).map(to)
      }
    }
  ]);
};
/** Week 1 as built, its days changed as the test says. */
const built = async (to: (day: Day) => Day): Promise<void> => {
  const made = await camp.records.replace(
    { season: "season", program: "p2", week: "w2" },
    (week) => ({
      week: { option: 1, notes: null, days: week.days.map(to) },
      beside: []
    })
  );
  assert.ok(made);
};
const heldAt = (id: string, date: string, block: number): unknown => {
  const day = camp
    .kept("schedules")
    .find((one) => one.id === id)
    ?.days.find((one) => one.date === date);
  return day?.items[Number(day.rows[0]?.split(",")[block]) - 1];
};
const setUp = (
  kind: string,
  name: string,
  scheduleId = "hand-w2"
): Promise<{ said: string }> =>
  ask("SpecialPlacingController.setUpItem", {
    scheduleId,
    kind,
    name
  }) as Promise<{ said: string }>;

const PLAN = {
  revision: 1,
  blocks: [{ id: "b1", name: "Morning", startTime: "09:00", endTime: "12:00" }],
  groups: [
    { id: "st1", name: "Dunk tank" },
    { id: "st2", name: "Ring toss" }
  ],
  items: [{ kind: "A" as const, id: "a1", name: "Archery" }],
  rows: ["1", ""]
};
const preview = async (): Promise<{
  revisions: string;
  published: { id: string } | null;
  changes: readonly string[];
}> =>
  (await ask("ManualBuildController.previewPublish", {
    scheduleId: "hand-w2"
  })) as Awaited<ReturnType<typeof preview>>;
const publish = async (): Promise<string> => {
  const { revisions, published } = await preview();
  const made = (await ask("ManualBuildController.publish", {
    scheduleId: "hand-w2",
    seenRevisions: revisions,
    seenPublishedId: published?.id ?? null
  })) as { published: { id: string } | null };
  assert.ok(made.published);
  return made.published.id;
};

/** The special day has a group more, of none this week's schedule has. */
const withFalcons = async (id: string) => {
  const its = (await now()).specialDays.find((one) => one.id === id)?.plan;
  assert.ok(its);
  const plan = {
    ...its,
    groups: [{ id: "falcons", name: "Falcons" }, ...its.groups],
    rows: [its.blocks.map(() => "").join(), ...its.rows]
  };
  await change("specialDays", id, { plan });
  return plan;
};

describe("a special day in a camp with two weeks", () => {
  it("is on the week asked, whatever is on that weekday of the other", async () => {
    const zoo = await added("SpecialDay", "Zoo");
    const war = await added("SpecialDay", "Color War");
    await putOn(zoo, "w2", "Tuesday");
    assert.deepEqual(
      await takeOff(zoo, "w3", "Tuesday"),
      done('"Zoo" is not on Week 2 · Tuesday.')
    );
    assert.deepEqual(
      await putOn(war, "w3", "Tuesday"),
      done('"Color War" is on Week 2 · Tuesday.')
    );
    assert.deepEqual(await dates(), [
      ["w2", "Tuesday", zoo],
      ["w3", "Tuesday", war]
    ]);
    // "Set it up" on Week 2's Monday, which is Week 1's day for another.
    await putOn(war, "w2", "Monday");
    await byHand(
      holding("2026-07-13", { kind: "D", id: null, name: "Field Day" }),
      "w3"
    );
    assert.equal(
      (await setUp("D", "Field Day", "hand-w3")).said,
      '"Field Day" is set up as a special day, on Monday.'
    );
  });

  it("replaces its own week's days alone, said in the order they come", async () => {
    const zoo = await added("SpecialDay", "Zoo");
    await putOn(zoo, "w3", "Wednesday");
    await putOn(zoo, "w2", "Thursday");
    await putOn(zoo, "w2", "Monday");
    const replaced = async (weekId: string): Promise<string[]> =>
      (
        (await ask("GeneratedScheduleController.getInputs", {
          programId: "p2",
          weekId
        })) as { specials: Specials }
      ).specials.days.map(({ dateValue }) => dateValue);
    assert.deepEqual(await replaced("w2"), [MONDAY, "2026-07-09"]);
    assert.deepEqual(await replaced("w3"), ["2026-07-15"]);
    const week = await hereIn(camp).opened("p2", "w2");
    assert.deepEqual(week.replacedDates, [MONDAY, "2026-07-09"]);
    // The camp's own store reads them in no order.
    const { weeks, specialDates } = await now();
    const [first] = weeks.filter(({ id }) => id === "w2");
    assert.ok(first);
    for (const rows of [specialDates, specialDates.toReversed()]) {
      assert.deepEqual(
        replacedIn(first, rows).map(({ date }) => date),
        [MONDAY, "2026-07-09"]
      );
    }
  });

  it("moved to the other week, is a change to both", async () => {
    const [zoo, on] = [
      { id: "zoo", name: "Zoo", notes: null, plan: null, sortOrder: null },
      {
        id: "on",
        week: "w2",
        day: "Tuesday" as const,
        specialDay: "zoo",
        specialEvent: null
      }
    ];
    // One the camp came with, and one put on since.
    for (const isInFile of [true, false]) {
      open(
        fileWith(isInFile ? { specialDays: [zoo], specialDates: [on] } : {})
      );
      if (!isInFile) {
        await edit(
          { do: "add", kind: "specialDays", row: zoo },
          { do: "add", kind: "specialDates", row: on }
        );
      }
      const [one, two] = [
        await setupNow(camp, "w2"),
        await setupNow(camp, "w3")
      ];
      const since = async (): Promise<string[][]> => [
        await changedSince(camp, one, "w2"),
        await changedSince(camp, two, "w3")
      ];
      assert.deepEqual(await since(), [[], []]);
      await edit({
        do: "change",
        kind: "specialDates",
        row: { ...on, week: "w3" }
      });
      assert.deepEqual(await since(), [["Zoo"], ["Zoo"]]);
    }
  });

  it("is on no schedule without that day, and has only the schedule's own groups, published too", async () => {
    const zoo = await added("SpecialDay", "Zoo");
    const plan = await withFalcons(zoo);
    await putOn(zoo, "w2", "Tuesday");
    const days = await daysOf("w2");
    await byHand(
      undefined,
      "w2",
      days.filter(({ date }) => date !== TUESDAY)
    );
    assert.deepEqual((await opened("hand-w2")).specials.days, []);
    await byHand();
    for (const id of ["hand-w2", await publish()]) {
      const [shown, ...others] = (await opened(id)).specials.days;
      assert.deepEqual(others, []);
      assert.equal(shown?.name, "Zoo");
      const its = new Set(days[0]?.groups.map((one) => one.id));
      const wanted = plan.groups.filter((one) => its.has(one.id));
      assert.ok(wanted.length > 0 && wanted.length < plan.groups.length);
      assert.deepEqual(
        shown.plan.groups.map((one) => one.id),
        wanted.map((one) => one.id)
      );
      assert.equal(shown.plan.rows.length, wanted.length);
    }
  });

  it("its groups changed since it was published are said", async () => {
    const zoo = await added("SpecialDay", "Zoo");
    const plan = await withFalcons(zoo);
    await putOn(zoo, "w2", "Tuesday");
    await byHand();
    await publish();
    assert.deepEqual((await preview()).changes, []);
    // One not on this schedule, says nothing.
    const without = (name: string) => {
      const at = plan.groups.findIndex((one) => one.name === name);
      return {
        plan: {
          ...plan,
          groups: plan.groups.filter((_, g) => g !== at),
          rows: plan.rows.filter((_, g) => g !== at)
        }
      };
    };
    await change("specialDays", zoo, without("Falcons"));
    assert.deepEqual((await preview()).changes, []);
    await change("specialDays", zoo, without("Badgers"));
    assert.equal((await preview()).changes[0], "Tuesday · Zoo: Bunks changed");
  });
});

describe("a week with a special day, kept as a version", () => {
  for (const [screen, id] of [
    ["Generated Schedule", BUILT],
    ["Manual Build", "hand-w2"]
  ] as const) {
    it(`comes back whole on ${screen}, the replaced day's own cells too`, async () => {
      const controller =
        id === BUILT ? "GeneratedScheduleController" : "ManualBuildController";
      const make = id === BUILT ? built : (to: (day: Day) => Day) => byHand(to);
      const swim: Item = { kind: "A", id: "a0", name: "Swim" };
      const archery: Item = { kind: "A", id: "a1", name: "Archery" };
      const zoo = await added("SpecialDay", "Zoo");
      await putOn(zoo, "w2", "Tuesday");
      await make((day) =>
        holding(MONDAY, archery)(holding(TUESDAY, archery, swim)(day))
      );
      const was = await opened(id);
      assert.deepEqual(
        was.specials.days.map(({ name }) => name),
        ["Zoo"]
      );
      await ask(`${controller}.saveVersion`, { scheduleId: id, name: "Mine" });
      await make((day) => holding(MONDAY, swim)(holding(TUESDAY, swim)(day)));
      const changed = await opened(id);
      assert.notDeepEqual(changed.days, was.days);

      const versions = (await ask("SchedulesController.getVersions", {
        programId: "p2",
        weekId: "w2"
      })) as { id: string; name: string }[];
      const mine = versions.find(({ name }) => name === "Mine");
      assert.ok(mine);
      const version = await opened(mine.id);
      const plain = ({ days }: Opened) =>
        days.map(({ items, rows, groups }) =>
          rows.map((row, g) => [
            groups[g]?.name,
            row.split(",").map((cell) => items[Number(cell) - 1]?.name ?? cell)
          ])
        );
      assert.deepEqual(plain(version), plain(was));
      assert.deepEqual(version.specials.days, was.specials.days);

      await ask(`${controller}.restoreVersion`, {
        scheduleId: id,
        versionId: mine.id,
        seenRevisions: changed.revisions
      });
      const back = await opened(id);
      assert.deepEqual(plain(back), plain(was));
      assert.deepEqual(back.specials.days, was.specials.days);
      // Off again, that day has the cells it was kept with.
      await takeOff(zoo, "w2", "Tuesday");
      assert.deepEqual(plain(await opened(id)), plain(was));
    });
  }
});

describe("a special event on a week's cells", () => {
  it("is where a cell holds it, in the built week too, and nowhere a day only names it", async () => {
    const fair = await added("SpecialEvent", "Fair");
    await change("specialEvents", fair, { plan: PLAN });
    await byHand((day) => ({
      ...day,
      items: [...day.items, event(fair, "Fair")]
    }));
    assert.deepEqual(await dates(), []);
    assert.deepEqual((await opened("hand-w2")).specials.events, []);
    await built(holding(MONDAY, event(fair, "Fair")));
    assert.deepEqual(await dates(), [["w2", "Monday", fair]]);
    await refuses(
      ask("SeasonSetupController.deleteRecord", { recordId: fair }),
      "This special event can't be deleted yet: it is on Week 1 · Monday. First take it off that day, then delete it."
    );
  });

  it("is listed by name, its schedule with setup's names now, and what changes in it is said", async () => {
    const ids: string[] = [];
    for (const name of ["Zumba", "apple day", "Bake sale"]) {
      const id = await added("SpecialEvent", name);
      await change("specialEvents", id, { plan: PLAN });
      ids.push(id);
    }
    const [zumba = "", apple = "", bake = ""] = ids;
    await byHand(
      holding(
        MONDAY,
        event(zumba, "Zumba"),
        event(bake, "Bake sale"),
        event(apple, "apple day")
      )
    );
    await publish();
    await change("activities", "a1", { name: "Bows" });
    const { events } = (await opened("hand-w2")).specials;
    assert.deepEqual(
      events.map(({ name, plan }) => [name, plan.items[0]?.name]),
      [
        ["apple day", "Bows"],
        ["Bake sale", "Bows"],
        ["Zumba", "Bows"]
      ]
    );
    await change("activities", "a1", { name: "Archery" });
    assert.deepEqual((await preview()).changes, []);
    const [dunk, ring] = PLAN.groups;
    await change("specialEvents", bake, {
      plan: { ...PLAN, groups: [dunk, { ...ring, name: "Hoops" }] }
    });
    await change("specialEvents", zumba, {
      plan: {
        ...PLAN,
        blocks: PLAN.blocks.map((one) => ({ ...one, endTime: "11:30" }))
      }
    });
    assert.deepEqual((await preview()).changes, [
      "Bake sale: stations changed",
      "Zumba: time blocks changed"
    ]);
  });
});

describe("Set it up, by the name a cell has", () => {
  it("takes the cells nobody has set up, and leaves one that is", async () => {
    const old = await added("SpecialEvent", "Fair");
    await change("specialEvents", old, { name: "Old fair" });
    await byHand(holding(MONDAY, event(old, "Fair"), event(null, "Fair")));
    await setUp("S", "Fair");
    const made = (await now()).specialEvents.find(
      ({ name }) => name === "Fair"
    );
    assert.ok(made);
    assert.deepEqual(heldAt("hand-w2", MONDAY, 0), event(old, "Fair"));
    assert.deepEqual(heldAt("hand-w2", MONDAY, 1), event(made.id, "Fair"));
  });

  it('reads "&" as "and", takes the one spelled so, and asks about three', async () => {
    const both = await added("SpecialEvent", "Song & Dance");
    await byHand(holding(MONDAY, event(null, "Song and Dance")));
    assert.equal(
      (await setUp("S", "Song and Dance")).said,
      '"Song & Dance" is set up as a special event.'
    );
    assert.deepEqual(heldAt("hand-w2", MONDAY, 0), event(both, "Song & Dance"));

    for (const name of ["Color War", "Color-War", "Colorwar"]) {
      await added("SpecialEvent", name);
    }
    await byHand(holding(MONDAY, event(null, "Color-War")));
    assert.equal(
      (await setUp("S", "Color-War")).said,
      '"Color-War" is set up as a special event.'
    );
    await byHand(holding(MONDAY, event(null, "color war")));
    await refuses(
      setUp("S", "color war"),
      '"Color War", "Color-War" and "Colorwar" are all special events with that name, so Shoresh can\'t tell which you mean. Nothing was changed.'
    );
  });

  it("is refused by name on the built week, and nothing is set up", async () => {
    await built(holding(MONDAY, event(null, "Fair")));
    await refuses(
      setUp("S", "Fair", BUILT),
      "This copy can't set that up in Generated Schedule yet. Nothing was changed."
    );
    assert.deepEqual((await now()).specialEvents, []);
  });
});
