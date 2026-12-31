/**
 * Special days and events on a week: put on a day and taken off, set up from a cell, shown, compared
 * and published. Asked as today's screens ask, over the medium made-up camp; what is expected is what
 * the Apex tests expect (SpecialDayPlacingTest, SpecialSetUpTest, SpecialNamedTest, WeekSpecialsTest,
 * SpecialChangesTest, SchedulePublishTest), stated here by hand.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { Day } from "../../screens/records/records.ts";
import type { RowChange } from "../../screens/records/setup.ts";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  hereIn,
  tab,
  OPEN_SEASON
} from "./app-doors.ts";

const MEDIUM = campWithTimes("medium");
// Its days by their own names, not "Day 2".
const FILE = fileOf({
  ...MEDIUM,
  season: { ...MEDIUM.season, numberedDays: false }
});
const WEEK = { programId: "p2", weekId: "w2" };
const DRAFT = "generated-p2-w2";
const [MONDAY, TUESDAY] = ["2026-07-06", "2026-07-07"];

interface View {
  readonly dateValue: string | null;
  readonly blocks: readonly Named[];
  readonly groups: readonly Named[];
  readonly items: readonly (Named & { readonly kind: string })[];
  readonly rows: readonly string[];
}
interface Named {
  readonly id: string | null;
  readonly name: string;
  readonly gone: boolean;
}
interface Shown {
  readonly dateValue: string;
  readonly day: string;
  readonly specialDayId: string;
  readonly name: string;
  readonly plan: View;
  readonly whole: View | null;
}
interface Inputs {
  readonly revision: string;
  readonly days: readonly View[];
  readonly specials: { readonly days: readonly Shown[] };
  readonly published: { id: string; changedSince: boolean } | null;
}
interface Preview {
  readonly revisions: string;
  readonly published: { readonly id: string } | null;
  readonly changes: readonly string[];
  readonly changeCount: number;
  readonly specialDayCount: number;
  readonly eventCount: number;
}
interface Opened {
  readonly specials: {
    readonly days: readonly Shown[];
    readonly events: readonly {
      readonly eventId: string;
      readonly name: string;
      readonly plan: View;
    }[];
    readonly asPublished: boolean;
  };
}
interface Placed {
  readonly asks: string | null;
  readonly replaces: string | null;
  readonly said: string | null;
}

let camp: CampInTab;
let storage: Storage;
const open = (): void => {
  camp = campInThisTab(FILE, storage);
  answerWith(doorOver(camp));
};
beforeEach(() => {
  storage = tab();
  open();
});

const inputs = (): Promise<Inputs> =>
  ask("GeneratedScheduleController.getInputs", WEEK) as Promise<Inputs>;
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
  (specialDayId: unknown, day: string, more: object = {}): Promise<Placed> =>
    ask(`SpecialPlacingController.${call}`, {
      request: { specialDayId, weekId: "w2", day, answer: null, ...more }
    }) as Promise<Placed>;
const putOn = place("putOnDay");
const takeOff = place("takeOffDay");
const done = (said: string): Placed => ({ asks: null, replaces: null, said });
const dates = async (): Promise<(string | null)[][]> =>
  (await camp.setup(OPEN_SEASON)).specialDates.map((one) => [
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
/** Changes one row of setup. */
const change = (
  kind: "specialDays" | "specialEvents" | "groups",
  id: string,
  to: object
): Promise<unknown> =>
  camp.changeSetup(
    (now) => ({
      rows: [
        {
          do: "change",
          kind,
          row: { ...now[kind].find((one) => one.id === id), ...to }
        } as unknown as RowChange
      ]
    }),
    { of: OPEN_SEASON }
  );

/** Manual Build's draft, its days changed as the test says. */
const byHand = async (to: (day: Day) => Day): Promise<void> => {
  const { days } = (await hereIn(camp).opened("p2", "w2")).schedule;
  camp.keep([
    {
      kind: "schedules",
      id: "by-hand",
      row: {
        id: "by-hand",
        program: "p2",
        week: "w2",
        status: "Draft",
        origin: "Manual",
        name: "Manual Build",
        revision: 3,
        option: null,
        notes: null,
        days: days.map(to)
      }
    }
  ]);
};
/** The first group's first cells hold these, on these dates. */
const holding =
  (on: readonly string[], ...items: Day["items"][number][]) =>
  (day: Day): Day => {
    if (!on.includes(day.date)) {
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
const kept = (): Day[] => {
  const draft = camp.kept("schedules").find(({ id }) => id === "by-hand");
  assert.ok(draft);
  return draft.days;
};
/** What the first group has at a time block of a day. */
const heldAt = (days: readonly Day[], date: string, block: number): unknown => {
  const day = days.find((one) => one.date === date);
  return day?.items[Number(day.rows[0]?.split(",")[block]) - 1];
};

const manual = (call: string, sent: object = {}): Promise<unknown> =>
  ask(`ManualBuildController.${call}`, { scheduleId: "by-hand", ...sent });
const preview = (): Promise<Preview> =>
  manual("previewPublish") as Promise<Preview>;
const publish = async (): Promise<string> => {
  const { revisions, published } = await preview();
  const result = (await manual("publish", {
    seenRevisions: revisions,
    seenPublishedId: published?.id ?? null
  })) as { published: { id: string } | null };
  assert.ok(result.published);
  return result.published.id;
};
const openedAs = (scheduleId: string): Promise<Opened> =>
  ask("SchedulesController.openSchedule", { scheduleId }) as Promise<Opened>;

const PLAN = {
  revision: 1,
  blocks: [
    { id: "b1", name: "Morning", startTime: "09:00", endTime: "12:00" },
    { id: "b2", name: "Afternoon", startTime: "13:00", endTime: "15:00" }
  ],
  groups: [{ id: "st1", name: "Dunk tank" }],
  items: [{ kind: "A" as const, id: "a1", name: "Archery" }],
  rows: ["1,"]
};
const event = (id: string | null, name: string) => ({
  kind: "S" as const,
  id,
  name
});

describe("a special day on a day of a week", () => {
  it("goes on, asks before it replaces another, and comes off", async () => {
    const zoo = await added("SpecialDay", "Zoo");
    const war = await added("SpecialDay", "Color War");
    assert.deepEqual(
      await putOn(zoo, "Tuesday"),
      done('"Zoo" is on Week 1 · Tuesday.')
    );
    assert.deepEqual(
      await putOn(zoo, "Tuesday"),
      done('"Zoo" is already on Week 1 · Tuesday.')
    );
    assert.deepEqual(await putOn(war, "Tuesday"), {
      asks: 'Week 1 · Tuesday already has the special day "Zoo". Use this one instead? "Zoo" stays saved.',
      replaces: "Zoo",
      said: null
    });
    assert.deepEqual(await dates(), [["w2", "Tuesday", zoo]]);
    assert.deepEqual(
      await putOn(war, "Tuesday", { answer: "replace" }),
      done('"Color War" is on Week 1 · Tuesday.')
    );
    assert.deepEqual(await dates(), [["w2", "Tuesday", war]]);
    assert.deepEqual(
      await takeOff(zoo, "Tuesday"),
      done('"Zoo" is not on Week 1 · Tuesday.')
    );
    assert.deepEqual(
      await takeOff(war, "Tuesday"),
      done(
        'Week 1 · Tuesday has its regular schedule again. "Color War" stays saved.'
      )
    );
    assert.deepEqual(await dates(), []);
    assert.equal((await camp.setup(OPEN_SEASON)).specialDays.length, 2);
  });

  it("is refused for what isn't a special day, a week that isn't there, and a day the week hasn't", async () => {
    const zoo = await added("SpecialDay", "Zoo");
    const fair = await added("SpecialEvent", "Fair");
    await refuses(putOn(fair, "Tuesday"), "That can't be put on a day.");
    await refuses(putOn(null, "Tuesday"), "That can't be put on a day.");
    await refuses(takeOff(fair, "Tuesday"), "That can't be taken off a day.");
    await refuses(
      putOn(zoo, "Tuesday", { weekId: "gone" }),
      "That was not found, or you don't have access to it. Reload the page."
    );
    await assert.rejects(putOn(zoo, "Sunday"));
    assert.deepEqual(await dates(), []);
  });

  it("is shown on the week with its own schedule, by setup's names now, and the week's own cells stay", async () => {
    const before = await inputs();
    assert.deepEqual(before.specials.days, []);
    const zoo = await added("SpecialDay", "Zoo");
    await putOn(zoo, "Tuesday");
    const [group] = (await camp.setup(OPEN_SEASON)).groups;
    assert.ok(group);
    await change("groups", group.id, { name: "Comets" });
    const { days, specials } = await inputs();
    assert.equal(specials.days.length, 1);
    const [shown] = specials.days;
    assert.ok(shown);
    assert.deepEqual(
      [shown.dateValue, shown.day, shown.specialDayId, shown.name],
      [TUESDAY, "Tuesday", zoo, "Zoo"]
    );
    assert.equal(shown.plan.dateValue, TUESDAY);
    assert.ok(shown.plan.rows.length > 0);
    assert.ok(shown.plan.groups.some(({ name }) => name === "Comets"));
    assert.ok(shown.plan.blocks.every(({ gone }) => !gone));
    // One program, so its groups are the whole camp's.
    assert.equal(shown.whole, null);
    assert.deepEqual(
      days.map(({ rows }) => rows),
      before.days.map(({ rows }) => rows)
    );
  });

  it("without a schedule of its own yet still replaces its day", async () => {
    const zoo = await added("SpecialDay", "Zoo");
    await change("specialDays", zoo, { plan: null });
    await putOn(zoo, "Tuesday");
    const [shown] = (await inputs()).specials.days;
    assert.deepEqual(
      [shown?.name, shown?.plan.rows, shown?.plan.blocks],
      ["Zoo", [], []]
    );
  });

  it("shows only the week's groups, and beside them the whole day when it has more", async () => {
    const zoo = await added("SpecialDay", "Zoo");
    const { specialDays } = await camp.setup(OPEN_SEASON);
    const plan = specialDays.find(({ id }) => id === zoo)?.plan;
    assert.ok(plan);
    await change("specialDays", zoo, {
      plan: {
        ...plan,
        groups: [{ id: "elsewhere", name: "Teens" }, ...plan.groups],
        rows: [plan.rows[0] ?? "", ...plan.rows]
      }
    });
    await putOn(zoo, "Tuesday");
    const [shown] = (await inputs()).specials.days;
    assert.ok(shown?.whole);
    assert.equal(shown.plan.groups.length, plan.groups.length);
    assert.ok(!shown.plan.groups.some(({ id }) => id === "elsewhere"));
    assert.equal(shown.plan.rows.length, plan.rows.length);
    const [first] = shown.whole.groups;
    assert.deepEqual([first?.id, first?.gone], ["elsewhere", true]);
  });
});

describe("a special event on a week", () => {
  it("is on the days a draft's cells hold it, for as long as they do", async () => {
    const fair = await added("SpecialEvent", "Fair");
    await byHand(holding([MONDAY, TUESDAY], event(fair, "Fair")));
    assert.deepEqual(await dates(), [
      ["w2", "Monday", fair],
      ["w2", "Tuesday", fair]
    ]);
    const { refusal } = (await ask("SeasonSetupController.deletePreview", {
      recordId: fair
    })) as { refusal: string };
    const said =
      "This special event can't be deleted yet: it is on Week 1 · Monday and Week 1 · Tuesday. First take it off those days, then delete it.";
    assert.equal(refusal, said);
    await refuses(
      ask("SeasonSetupController.deleteRecord", { recordId: fair }),
      said
    );
    // A version of the week holds it too, and says nothing of where it is now.
    await manual("saveVersion", { name: "Mine" });
    await byHand((day) => day);
    assert.deepEqual(await dates(), []);
    await ask("SeasonSetupController.deleteRecord", { recordId: fair });
    assert.deepEqual((await camp.setup(OPEN_SEASON)).specialEvents, []);
  });

  it("is on no day the week hasn't, and one since deleted is on none", async () => {
    const fair = await added("SpecialEvent", "Fair");
    const SATURDAY = "2026-07-11";
    await byHand((day) =>
      holding(
        [SATURDAY],
        event(fair, "Fair")
      )(
        holding(
          [MONDAY],
          event("gone", "Old fair")
        )(day.date === TUESDAY ? { ...day, date: SATURDAY } : day)
      )
    );
    assert.deepEqual(heldAt(kept(), SATURDAY, 0), event(fair, "Fair"));
    assert.deepEqual(await dates(), []);
  });

  it("shows its own schedule, once it has one, on days no special day replaces", async () => {
    const fair = await added("SpecialEvent", "Fair");
    const none = await added("SpecialEvent", "Bake sale");
    await change("specialEvents", fair, { plan: PLAN });
    await byHand(
      holding([MONDAY], event(fair, "Fair"), event(none, "Bake sale"))
    );
    const { events, days, asPublished } = (await openedAs("by-hand")).specials;
    assert.equal(asPublished, false);
    assert.deepEqual(days, []);
    assert.deepEqual(
      events.map(({ eventId, name }) => [eventId, name]),
      [[fair, "Fair"]]
    );
    const [shown] = events;
    assert.deepEqual(shown?.plan.rows, ["1,"]);
    assert.equal(shown.plan.dateValue, null);
    // Its stations are its own: setup has none, and they aren't gone.
    assert.deepEqual(
      [shown.plan.groups[0]?.gone, shown.plan.items[0]?.gone],
      [false, false]
    );
    await putOn(await added("SpecialDay", "Zoo"), "Monday");
    const after = (await openedAs("by-hand")).specials;
    assert.deepEqual(after.events, []);
    assert.deepEqual(
      after.days.map(({ name }) => name),
      ["Zoo"]
    );
  });
});

describe("Set it up, on a cell an import noted", () => {
  const setUp = (kind: string, name: string): Promise<unknown> =>
    ask("SpecialPlacingController.setUpItem", {
      scheduleId: "by-hand",
      kind,
      name
    });

  it("makes the special event, and its cells hold it", async () => {
    await byHand(
      holding(
        [MONDAY, TUESDAY],
        event(null, "Color  war"),
        event(null, "Bake sale"),
        event(null, "color war"),
        event(null, "Fete")
      )
    );
    assert.deepEqual(await setUp("S", " Color war "), {
      said: '"Color war" is set up as a special event.'
    });
    const { specialEvents } = await camp.setup(OPEN_SEASON);
    assert.deepEqual(
      specialEvents.map(({ name }) => name),
      ["Color war"]
    );
    const id = specialEvents[0]?.id ?? "";
    for (const date of [MONDAY, TUESDAY]) {
      const its = event(id, "Color war");
      assert.deepEqual(heldAt(kept(), date, 0), its);
      assert.deepEqual(heldAt(kept(), date, 1), event(null, "Bake sale"));
      assert.deepEqual(heldAt(kept(), date, 2), its);
      assert.deepEqual(heldAt(kept(), date, 3), event(null, "Fete"));
      const day = kept().find((one) => one.date === date);
      assert.equal(
        day?.items.filter((item) => item.kind === "S").length,
        3,
        "the two that are the same are one item"
      );
    }
    assert.equal(
      camp.kept("schedules").find((one) => one.id === "by-hand")?.revision,
      4
    );
    assert.deepEqual(
      (await dates()).map(([, day]) => day),
      ["Monday", "Tuesday"]
    );
  });

  it("uses the one there is, and asks when two read the same", async () => {
    const war = await added("SpecialEvent", "Color-War");
    await byHand(holding([MONDAY], event(null, "Color war")));
    assert.deepEqual(await setUp("S", "Color war"), {
      said: '"Color-War" is set up as a special event.'
    });
    assert.deepEqual(heldAt(kept(), MONDAY, 0), event(war, "Color-War"));
    await added("SpecialEvent", "Colorwar");
    await byHand(holding([MONDAY], event(null, "Color war")));
    await refuses(
      setUp("S", "Color war"),
      '"Color-War" and "Colorwar" are both special events with that name, so Shoresh can\'t tell which you mean. Nothing was changed.'
    );
    assert.deepEqual(heldAt(kept(), MONDAY, 0), event(null, "Color war"));
  });

  it("makes the special day, or the trip, and puts it on each day that has no other", async () => {
    const other = await added("SpecialDay", "Field Day");
    await putOn(other, "Tuesday");
    const trip = { kind: "T" as const, id: null, name: "Zoo" };
    await byHand(holding([MONDAY, TUESDAY, "2026-07-08"], trip));
    const before = kept();
    assert.deepEqual(await setUp("T", "Zoo"), {
      said: '"Zoo" is set up as a special day, on Monday and Wednesday. Tuesday already has "Field Day", so it isn\'t on that day.'
    });
    assert.deepEqual(kept(), before);
    const zoo = (await camp.setup(OPEN_SEASON)).specialDays.find(
      ({ name }) => name === "Zoo"
    );
    // It starts from the camp's regular day, as one added on Special events does.
    assert.ok(zoo?.plan && zoo.plan.rows.length > 0);
    assert.deepEqual(
      (await inputs()).specials.days.map(({ name }) => name),
      ["Zoo", "Field Day", "Zoo"]
    );
  });

  it("makes the elective set, with no offerings yet", async () => {
    const set = { kind: "E" as const, id: null, name: "Chugim" };
    await byHand(holding([MONDAY], set));
    assert.deepEqual(await setUp("E", "Chugim"), {
      said: '"Chugim" is set up as an elective set.'
    });
    const made = (await camp.setup(OPEN_SEASON)).electiveSets.find(
      ({ name }) => name === "Chugim"
    );
    assert.ok(made);
    assert.deepEqual(heldAt(kept(), MONDAY, 0), { ...set, id: made.id });
  });

  it("is refused for anything else, and for a schedule that isn't there", async () => {
    await byHand((day) => day);
    for (const [kind, name] of [
      ["A", "Swim"],
      ["S", "  "],
      ["SD", "Swim"],
      ["", "Swim"]
    ] as const) {
      await refuses(setUp(kind, name), "That can't be set up here.");
    }
    await refuses(
      ask("SpecialPlacingController.setUpItem", {
        scheduleId: "gone",
        kind: "S",
        name: "Fair"
      }),
      "That schedule was not found, or you do not have access to it."
    );
  });

  it("from Roots makes it by name, on no day yet", async () => {
    const named = (kind: string, name: string): Promise<unknown> =>
      ask("SpecialPlacingController.setUpNamed", {
        seasonId: "season",
        kind,
        name
      });
    const zoo = (await named("T", "Zoo")) as { itemId: string; said: string };
    assert.equal(zoo.said, '"Zoo" is set up. Put it on a day here.');
    assert.deepEqual(await named("D", "zoo"), zoo);
    const fair = (await named("S", "Fair")) as { itemId: string };
    const { specialDays, specialEvents } = await camp.setup(OPEN_SEASON);
    assert.deepEqual(
      [specialDays.map(({ id }) => id), specialEvents.map(({ id }) => id)],
      [[zoo.itemId], [fair.itemId]]
    );
    assert.deepEqual(await dates(), []);
    await refuses(named("E", "Chugim"), "That can't be set up here.");
  });
});

interface Built {
  readonly conflict: boolean;
  readonly message?: string;
}
/** Saves a build of the week as it was opened. */
const built = ({ revision, days }: Inputs): Promise<unknown> =>
  ask("GeneratedScheduleController.saveWeek", {
    request: {
      ...WEEK,
      scheduleId: null,
      revision,
      action: "Generate",
      option: 1,
      days: days.map(({ dateValue, items, rows }) => ({
        dateValue,
        items: items.map(({ kind, id, name }) => ({ kind, id, name })),
        rows
      })),
      engineNotes: null
    }
  });

describe("a week with special days, published", () => {
  it("keeps them as they were then, across a reload, whatever changes after", async () => {
    const zoo = await added("SpecialDay", "Zoo");
    const fair = await added("SpecialEvent", "Fair");
    await change("specialEvents", fair, { plan: PLAN });
    await putOn(zoo, "Tuesday");
    await byHand(holding([MONDAY], event(fair, "Fair")));
    const id = await publish();
    const then = await openedAs(id);
    assert.equal(then.specials.asPublished, true);
    assert.deepEqual(
      [
        then.specials.days.map(({ name, dateValue }) => [name, dateValue]),
        then.specials.events.map(({ name }) => name)
      ],
      [[["Zoo", TUESDAY]], ["Fair"]]
    );
    assert.deepEqual((await preview()).changes, []);
    await takeOff(zoo, "Tuesday");
    await change("specialDays", zoo, { name: "Aquarium", plan: null });
    open();
    assert.deepEqual((await openedAs(id)).specials, then.specials);
  });

  it("says each difference, special days and events first, and hides the replaced day's own cells", async () => {
    const zoo = await added("SpecialDay", "Zoo");
    const war = await added("SpecialDay", "Color War");
    await change("specialDays", war, { notes: "Two teams" });
    const fair = await added("SpecialEvent", "Fair");
    await byHand(holding([MONDAY], event(fair, "Fair")));
    await publish();
    assert.deepEqual((await preview()).changes, []);
    const said = async (): Promise<[readonly string[], number, number]> => {
      const { changes, changeCount, specialDayCount, eventCount } =
        await preview();
      assert.equal(changeCount, changes.length);
      return [changes, specialDayCount, eventCount];
    };

    await putOn(zoo, "Tuesday");
    // What changes under it is out of sight.
    await byHand((day) =>
      holding([TUESDAY], { kind: "A", id: "a1", name: "Archery" })(
        holding([MONDAY], event(fair, "Fair"))(day)
      )
    );
    assert.deepEqual(await said(), [["Tuesday: the regular day → Zoo"], 1, 0]);
    await change("specialEvents", fair, { plan: PLAN });
    assert.deepEqual(await said(), [
      ["Tuesday: the regular day → Zoo", "Fair: schedule added"],
      1,
      1
    ]);
    await publish();

    await change("specialEvents", fair, {
      plan: { ...PLAN, blocks: PLAN.blocks.slice(0, 1), rows: [""] }
    });
    const plan = (await camp.setup(OPEN_SEASON)).specialDays.find(
      ({ id }) => id === zoo
    )?.plan;
    assert.ok(plan);
    await change("specialDays", zoo, {
      name: "Aquarium",
      notes: "Bring hats",
      plan: {
        ...plan,
        blocks: plan.blocks.map((block, b) =>
          b === 0 ? { ...block, name: "Early" } : block
        )
      }
    });
    const [lines, days, events] = await said();
    assert.deepEqual(lines, [
      "Tuesday: Zoo → Aquarium",
      "Tuesday · Aquarium: notes changed",
      "Tuesday · Aquarium: time blocks changed",
      "Fair: time blocks changed",
      "Dunk tank · Fair · Morning: Archery → Open"
    ]);
    assert.deepEqual([days, events], [3, 1]);

    await change("specialEvents", fair, { plan: null });
    await putOn(war, "Tuesday", { answer: "replace" });
    assert.deepEqual((await said())[0], [
      "Tuesday: Zoo → Color War",
      "Fair: schedule removed"
    ]);
    await takeOff(war, "Tuesday");
    assert.equal((await said())[0][0], "Tuesday: Zoo → the regular day");
    // Its cells no longer hold the event: that is what changed, not its schedule.
    await byHand((day) => day);
    assert.ok(!(await said())[0].includes("Fair: schedule removed"));
  });

  it("the built week says it changed since when a special day goes on it", async () => {
    await built(await inputs());
    const seen = (await ask("GeneratedScheduleController.previewPublish", {
      scheduleId: DRAFT
    })) as Preview;
    await ask("GeneratedScheduleController.publish", {
      scheduleId: DRAFT,
      seenRevisions: seen.revisions,
      seenPublishedId: null
    });
    assert.equal((await inputs()).published?.changedSince, false);
    await putOn(await added("SpecialDay", "Zoo"), "Tuesday");
    assert.equal((await inputs()).published?.changedSince, true);
  });

  it("a week opened before a special day went on it isn't built as if it hadn't", async () => {
    const before = await inputs();
    const zoo = await added("SpecialDay", "Zoo");
    await putOn(zoo, "Friday");
    const refused = (await built(before)) as Built;
    assert.deepEqual(
      [refused.conflict, refused.message],
      [
        true,
        "Zoo changed since you opened this Session. Open it again, then generate."
      ]
    );
    const now = await inputs();
    assert.deepEqual(
      now.specials.days.map(({ day, name }) => [day, name]),
      [["Friday", "Zoo"]]
    );
    assert.equal(((await built(now)) as Built).conflict, false);
  });
});
