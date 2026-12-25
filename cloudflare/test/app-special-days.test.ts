/**
 * Special days and special events on the app's door, asked as today's screens ask it, over the medium
 * made-up camp. The sentences are the ones Salesforce says, stated here by hand.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import type { RowChange } from "../../screens/records/setup.ts";
import { specialItemInUse } from "../../screens/setup/special-items.ts";
import { addDays } from "../../screens/setup/weekdays.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  tab
} from "./app-doors.ts";

const { changedSince, setupNow } = await import("../app/door/since.ts");
const CAMP = campWithTimes("medium");
const FILE = fileOf(CAMP);
let camp: CampInTab;
beforeEach(() => {
  camp = campInThisTab(FILE, tab());
  answerWith(doorOver(camp));
});

interface Brief {
  readonly itemId: string;
  readonly planned: boolean;
  readonly planState: string;
  readonly rows: number;
  readonly periods: readonly { readonly items: readonly string[] }[];
  readonly days: readonly object[];
}
interface Special {
  readonly specialDays: readonly {
    readonly Id: string;
    readonly Name: string;
  }[];
  readonly specialEvents: readonly {
    readonly Id: string;
    readonly Name: string;
  }[];
  readonly briefs: readonly Brief[];
}
interface Saved {
  readonly id: string;
  readonly seeded?: object;
}
const special = async (): Promise<Special> => {
  const { special: shown } = (await ask(
    "SeasonSetupController.getSeasonSetupInCamp"
  )) as { special: Special };
  return shown;
};
const briefOf = async (id: string): Promise<Brief> => {
  const found = (await special()).briefs.find(({ itemId }) => itemId === id);
  assert.ok(found);
  return found;
};
const added = async (
  term: "SpecialDay" | "SpecialEvent",
  fields: object
): Promise<Saved> =>
  (await ask("SetupTablesController.saveRow", {
    record: { sobjectType: `${term}__c`, Season__c: "season", ...fields }
  })) as Saved;
const preview = async (
  recordId: string
): Promise<{ refusal: string | null; message: string; lines: string[] }> =>
  (await ask("SeasonSetupController.deletePreview", { recordId })) as {
    refusal: string | null;
    message: string;
    lines: string[];
  };
const says = (sentence: string) => (error: unknown) => {
  assert.equal((error as { body: { message: string } }).body.message, sentence);
  return true;
};
/** Puts rows in setup, past the door, as putting one on a day will. */
const setUp = (...rows: RowChange[]): Promise<unknown> =>
  camp.changeSetup(() => ({ rows }));
const onDay = (
  id: string,
  day: "Tuesday" | "Thursday" | "Monday" | "Friday",
  what: { specialDay: string } | { specialEvent: string }
): RowChange => ({
  do: "add",
  kind: "specialDates",
  row: { id, week: "w2", day, specialDay: null, specialEvent: null, ...what }
});

describe("a new special day", () => {
  it("SPECIAL-2.1: starts from the regular day, and says what it left out", async () => {
    const { id, seeded } = await added("SpecialDay", {
      Name: "Color War",
      Notes__c: "Two teams"
    });
    assert.deepEqual(seeded, {
      program: "Day Camp",
      timeBlocks: 6,
      broughtIn: ["Lunch"],
      notEveryDay: ["Cabin Clean-Up", "Cabin Visit"],
      // The week it is marked off in is this camp's only one.
      notEveryWeek: ["Flag Raising"],
      otherTimes: [],
      slotTaken: []
    });
    const { periods, ...brief } = await briefOf(id);
    assert.deepEqual(brief, {
      itemId: id,
      planned: true,
      // What it started with is nothing a person put there (SPECIAL-6.5).
      planState: "empty",
      rows: 11,
      problem: null,
      days: []
    });
    assert.deepEqual(
      periods,
      CAMP.timeBlocks.map(({ name, startTime, endTime }, b) => ({
        name,
        startTime,
        endTime,
        items: b === 4 ? ["Lunch"] : []
      }))
    );
    const [day] = (await camp.setup()).specialDays;
    assert.equal(day?.plan?.revision, 1);
    assert.deepEqual(
      day.plan.blocks.map((one) => one.id),
      ["b1", "b2", "b3", "b4", "b5", "b6"]
    );
  });

  it("names the bunk whose slot is taken, and a recurring activity it starts with is nothing planned", async () => {
    // A camp kept so: setup itself never lets two have a bunk at one time.
    const recurringTimes = CAMP.recurringTimes.map((row) => ({
      ...row,
      days: CAMP.program.days,
      // Cabin Clean-Up, for three bunks, is at Lunch.
      ...(row.id === "rec1" ? { timeBlock: "b4", lastTimeBlock: "b4" } : {})
    }));
    camp = campInThisTab(
      fileOf({ ...CAMP, recurringTimes, weekExceptions: [] }),
      tab()
    );
    answerWith(doorOver(camp));
    const { id, seeded } = await added("SpecialDay", { Name: "Zoo" });
    const { broughtIn, slotTaken } = seeded as Record<string, string[]>;
    assert.deepEqual(broughtIn, ["Lunch", "Flag Raising", "Cabin Visit"]);
    assert.deepEqual(
      slotTaken,
      ["g00", "g01", "g02"].map(
        (one) =>
          `Cabin Clean-Up · ${CAMP.groups.find((row) => row.id === one)?.name ?? ""}`
      )
    );
    const { planState, periods } = await briefOf(id);
    assert.equal(planState, "empty");
    assert.deepEqual(periods[3]?.items, ["Cabin Visit"]);
  });

  it("starts with nothing where there are no time blocks to start from", async () => {
    await setUp(
      ...["fix1", "fix2"].map((id) => ({
        do: "delete" as const,
        kind: "fixedActivities" as const,
        id
      })),
      ...["rec1", "rec2"].map((id) => ({
        do: "delete" as const,
        kind: "recurringActivities" as const,
        id
      })),
      ...CAMP.timeBlocks.map(({ id }) => ({
        do: "delete" as const,
        kind: "timeBlocks" as const,
        id
      }))
    );
    const { id, seeded } = await added("SpecialDay", { Name: "Zoo" });
    assert.deepEqual(seeded, {
      program: null,
      timeBlocks: 0,
      broughtIn: [],
      notEveryDay: [],
      notEveryWeek: [],
      otherTimes: [],
      slotTaken: []
    });
    assert.equal((await briefOf(id)).planState, "none");
  });

  it("isn't made when the core gives no answer, and only an added one starts a schedule", async () => {
    let isOut = true;
    const { replyTo } = await import("./engine.ts");
    camp = campInThisTab(FILE, tab(), (request) =>
      isOut && request.includes("startSpecialDay")
        ? Promise.reject(new Error("no answer"))
        : Promise.resolve(replyTo(request))
    );
    answerWith(doorOver(camp));
    await assert.rejects(added("SpecialDay", { Name: "Zoo" }));
    assert.deepEqual((await camp.setup()).specialDays, []);
    isOut = false;
    // An event on a day replaces none, so the core isn't told of it.
    const fair = await added("SpecialEvent", { Name: "Night Fair" });
    await setUp(onDay("d1", "Tuesday", { specialEvent: fair.id }));
    const { id } = await added("SpecialDay", { Name: "Zoo" });
    isOut = true;
    // Renamed, it keeps its schedule, and asks for no other.
    const { plan } = (await camp.setup()).specialDays[0] ?? {};
    const renamed = await ask("SetupTablesController.saveRow", {
      record: { sobjectType: "SpecialDay__c", Id: id, Name: "Zoo Day" },
      seen: { Name: "Zoo" }
    });
    assert.deepEqual(renamed, { id, changed: [] });
    const [day] = (await camp.setup()).specialDays;
    assert.deepEqual([day?.name, day?.plan], ["Zoo Day", plan]);
    const event = await added("SpecialEvent", { Name: "Fair" });
    assert.equal("seeded" in event, false);
    assert.equal((await briefOf(event.id)).planState, "none");
  });
});

describe("special days and events in setup", () => {
  it("are listed in the screen's order, days first, each with the days it is on", async () => {
    const zoo = await added("SpecialDay", { Name: "zoo" });
    const art = await added("SpecialDay", { Name: "Art", SortOrder__c: 2 });
    const war = await added("SpecialDay", { Name: "War", SortOrder__c: 1 });
    const fair = await added("SpecialEvent", { Name: "Fair" });
    await setUp(
      onDay("d1", "Thursday", { specialEvent: fair.id }),
      onDay("d2", "Tuesday", { specialEvent: fair.id })
    );
    const { specialDays, specialEvents, briefs } = await special();
    assert.deepEqual(
      specialDays.map(({ Name }) => Name),
      ["War", "Art", "zoo"]
    );
    assert.deepEqual(specialEvents, [{ Id: fair.id, Name: "Fair" }]);
    assert.deepEqual(
      briefs.map(({ itemId }) => itemId),
      [war.id, art.id, zoo.id, fair.id]
    );
    assert.deepEqual(briefs[3]?.days, [
      { weekId: "w2", day: "Tuesday" },
      { weekId: "w2", day: "Thursday" }
    ]);
  });

  it("SPECIAL-6.5: a schedule with anything a person put in it is planned", async () => {
    const { id } = await added("SpecialEvent", {
      Name: "Fair",
      Notes__c: "In town"
    });
    const [event] = (await camp.setup()).specialEvents;
    assert.ok(event);
    const plan = {
      revision: 2,
      blocks: [
        { id: "b1", name: "First", startTime: "09:00", endTime: "09:45" },
        { id: "b2", name: "Second", startTime: "10:00", endTime: "10:45" }
      ],
      groups: [
        { id: "s1", name: "Tent" },
        { id: "s2", name: "Field" }
      ],
      items: [
        { kind: "A" as const, id: "a1", name: "Swim" },
        { kind: "A" as const, id: null, name: "Face paint" }
      ],
      rows: ["1,^", "2,"]
    };
    await setUp({
      do: "change",
      kind: "specialEvents",
      row: { ...event, notes: "By the lake", plan }
    });
    // Its notes are kept with it alone, so they go when it does.
    assert.deepEqual(camp.kept("setupMore"), []);
    assert.deepEqual((await special()).specialEvents, [
      { Id: id, Name: "Fair", Notes__c: "By the lake" }
    ]);
    const { planState, rows, periods } = await briefOf(id);
    assert.deepEqual([planState, rows], ["planned", 2]);
    assert.deepEqual(
      periods.map(({ items }) => items),
      [["Swim", "Face paint"], ["Swim"]]
    );
  });

  it("one on a day can't be deleted, said with every day, and its week says what it takes off", async () => {
    const { season } = await camp.setup();
    await setUp({
      do: "change",
      kind: "seasons",
      row: { ...season, numberedDays: false }
    });
    const { id: day } = await added("SpecialDay", { Name: "Field Day" });
    const { id: event } = await added("SpecialEvent", { Name: "Carnival" });
    await setUp(
      onDay("d3", "Thursday", { specialEvent: event }),
      onDay("d1", "Tuesday", { specialDay: day }),
      onDay("d2", "Monday", { specialEvent: event })
    );
    const dayUsed =
      "This special day can't be deleted yet: it is on Week 1 · Tuesday. First take it off that day, then delete it.";
    assert.equal((await preview(day)).refusal, dayUsed);
    assert.equal(
      (await preview(event)).refusal,
      "This special event can't be deleted yet: it is on Week 1 · Monday and Week 1 · Thursday. First take it off those days, then delete it."
    );
    await assert.rejects(
      ask("SeasonSetupController.deleteRecord", { recordId: day }),
      says(dayUsed)
    );
    assert.match(
      (await preview("w2")).message,
      /^Delete Week 1\? Anything inside it is deleted too\..* It takes "Field Day" off Tuesday and "Carnival" off Monday and Thursday\.$/
    );
    await ask("SeasonSetupController.deleteRecord", { recordId: "w2" });
    assert.deepEqual((await camp.setup()).specialDates, []);
    assert.equal((await preview(day)).refusal, null);
    await ask("SeasonSetupController.deleteRecord", { recordId: day });
    assert.deepEqual((await special()).specialDays, []);
  });

  it("is said to be on each day in the order camp has them, the last of a week too, up to 20", () => {
    const rows = (count: number) =>
      Array.from({ length: count }, (_, w) => ({
        id: `w${String(w)}`,
        // Named against their dates, and kept so.
        name: `Week ${String(count - w)}`,
        startDate: addDays("2026-01-04", 7 * (count - w)),
        endDate: addDays("2026-01-04", 7 * (count - w) + 4)
      }));
    const say = (): string => "special day";
    const words = { s: say, p: say, sIn: say, pIn: say, aIn: say };
    const said = (count: number): string | null =>
      specialItemInUse(
        "SpecialDay",
        "zoo",
        {
          season: { startDate: "2026-01-04", numberedDays: false },
          programs: [],
          weeks: rows(count),
          specialDays: [{ id: "zoo", name: "Zoo" }],
          specialDates: rows(count).map(({ id }) => ({
            id: `on-${id}`,
            week: id,
            day: "Thursday",
            specialDay: "zoo",
            specialEvent: null
          }))
        },
        words
      );
    const names = (count: number): string[] =>
      Array.from(
        { length: count },
        (_, w) => `Week ${String(w + 1)} · Thursday`
      );
    assert.ok(
      said(3)?.includes(
        `it is on ${names(2).join(", ")} and Week 3 · Thursday.`
      )
    );
    assert.ok(
      said(20)?.includes(`${names(19).join(", ")} and Week 20 · Thursday.`)
    );
    assert.ok(said(21)?.includes(`${names(20).join(", ")} and more.`));
  });

  it("an event keeps its location from being deleted, and goes with a merged one", async () => {
    const { id } = await added("SpecialEvent", {
      Name: "Carnival",
      Location__c: "loc0"
    });
    const [here] = (await camp.setup()).locations.filter(
      (one) => one.id === "loc0"
    );
    assert.ok(here);
    assert.match(
      (await preview("loc0")).refusal ?? "",
      /"Carnival" happens here\. First .*choose another location for that special event, then delete it\.$/
    );
    await setUp({
      do: "add",
      kind: "locations",
      row: { ...here, id: "again" }
    });
    const seen = (await camp.setup()).locations
      .filter(({ name }) => name === here.name)
      .map((one) => ({
        Id: one.id,
        Name: one.name,
        GroupsThatFit__c: one.groupsThatFit
      }));
    await ask("SetupTablesController.mergeLocations", {
      keepId: "again",
      groupsThatFit: 3,
      seen
    });
    const { specialEvents, locations } = await camp.setup();
    assert.equal(specialEvents.find((one) => one.id === id)?.location, "again");
    assert.ok(!locations.some((one) => one.id === "loc0"));
  });

  it("a season says how many it takes, and a copy of it has none (ADR 0014 choice 2)", async () => {
    const { id: day } = await added("SpecialDay", { Name: "Field Day" });
    const { id: event } = await added("SpecialEvent", { Name: "Carnival" });
    await setUp(onDay("d1", "Tuesday", { specialDay: day }));
    const lines = async (): Promise<string[]> =>
      (await preview("season")).lines.filter((line) => line.includes("pecial"));
    assert.deepEqual(await lines(), [
      "1 Special day",
      "1 Special event",
      "1 Special day or special event placed on a day"
    ]);
    await setUp(onDay("d2", "Thursday", { specialEvent: event }));
    assert.equal(
      (await lines())[2],
      "2 Special days and special events placed on days"
    );
    const copy = await ask("SeasonSetupController.copySeason", {
      seasonId: "season",
      newName: "Next",
      newStartDate: "2027-07-05"
    });
    const { specialDays, specialEvents, specialDates, weeks } =
      await camp.setup(copy);
    assert.deepEqual([specialDays, specialEvents, specialDates], [[], [], []]);
    assert.equal(weeks.length, 1);
    assert.equal((await camp.setup("season")).specialDates.length, 2);
  });

  it("a week says it changed when a special day goes on it, not for an event or a plan", async () => {
    const then = await setupNow(camp, "w2");
    const changed = (): Promise<string[]> =>
      changedSince(camp, then, "w2", { names: false });
    const { id: day } = await added("SpecialDay", { Name: "Field Day" });
    const { id: event } = await added("SpecialEvent", { Name: "Carnival" });
    await setUp(onDay("d1", "Thursday", { specialEvent: event }));
    assert.deepEqual(await changed(), []);
    await setUp(onDay("d2", "Tuesday", { specialDay: day }));
    assert.deepEqual(await changed(), ["Field Day"]);
  });

  it("a built week keeps only the setup it is built from, and says what is put back as it was", async () => {
    await added("SpecialDay", { Name: "Field Day" });
    const fair = await added("SpecialEvent", { Name: "Carnival" });
    await setUp(onDay("d1", "Thursday", { specialEvent: fair.id }));
    const [day] = (await camp.setup()).specialDays;
    assert.ok(day?.plan);
    await setUp(onDay("d2", "Friday", { specialDay: day.id }));
    const then = await setupNow(camp, "w2");
    assert.deepEqual([...then.keys()], ["specialDates d2"]);
    const changed = (names: boolean): Promise<string[]> =>
      changedSince(camp, then, "w2", { names });
    assert.deepEqual(await changed(true), []);
    // Off again, setup is as the file has it: not as the week was built.
    await setUp({ do: "delete", kind: "specialDates", id: "d2" });
    assert.deepEqual(await changed(false), ["Field Day"]);
    await setUp(onDay("d2", "Friday", { specialDay: day.id }));

    const [swim] = (await camp.setup()).activities;
    assert.ok(swim);
    const to = (more: object): Promise<unknown> =>
      setUp({ do: "change", kind: "activities", row: { ...swim, ...more } });
    await to({ name: "Lake", timesPerWeekMax: 9 });
    const built = await setupNow(camp, "w2");
    const since = (names: boolean): Promise<string[]> =>
      changedSince(camp, built, "w2", { names });
    await to({ timesPerWeekMax: 9 });
    assert.deepEqual(await since(false), []);
    assert.deepEqual(await since(true), [swim.name]);
    await to({});
    assert.deepEqual(await since(false), [swim.name]);
    // Only its name had been changed: the week says names as they are now.
    await to({ name: "Lake" });
    const renamed = await setupNow(camp, "w2");
    await to({});
    assert.deepEqual(
      await changedSince(camp, renamed, "w2", { names: false }),
      []
    );
    assert.deepEqual(await changedSince(camp, renamed, "w2", { names: true }), [
      swim.name
    ]);
  });

  it("stay as they are across a reload", async () => {
    const storage = tab();
    camp = campInThisTab(FILE, storage);
    answerWith(doorOver(camp));
    const { id } = await added("SpecialDay", { Name: "Zoo" });
    await setUp(onDay("d1", "Tuesday", { specialDay: id }));
    const before = await special();
    const again = campInThisTab(FILE, storage);
    answerWith(doorOver(again));
    assert.equal(again.isLost, false);
    assert.deepEqual(await special(), before);
  });
});
