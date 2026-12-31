/**
 * What setup changed since a week was made, and "Update to match setup", on the app's page
 * (app/door/week/setup-match.ts). What is expected is what the SetupMatch* tests expect (WEEK-6.17, WEEK-6.18,
 * LOCK-5.6, SPECIAL-1.7).
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { ask, hereIn, OPEN_SEASON, tab, refusedWith } from "./app-doors.ts";
import {
  archived,
  ARCHERY,
  CANOE,
  changedMeanwhile,
  CHUGIM,
  DAYS,
  LUNCH,
  MUSIC,
  NOTES,
  ONE,
  openWeeks,
  nextSeason,
  SWIM,
  TWO,
  type Screen,
  type Weeks
} from "./app-weeks.ts";

// After the app's own names are there for them to read (app-doors.ts).
const { keptSchedules } = await import("../app/door/shared/drafts.ts");
const { scheduleRowOf } = await import("../app/door/shared/version-rows.ts");

interface Line {
  readonly place: string;
  readonly before: string;
  readonly after: string;
  readonly reason: string | null;
}
interface Change {
  readonly key: string;
  readonly dateValue: string;
  readonly summary: string | null;
  readonly lines: readonly Line[];
  readonly takesChoices: boolean;
}
interface Preview {
  readonly changes: readonly Change[];
  readonly dots: readonly { readonly key: string; readonly words: string }[];
  readonly revisions: string;
  readonly closedActivityIds: readonly string[];
  readonly awayGroupIds: readonly string[];
  readonly problem: string | null;
}
interface Updated {
  readonly refused: string | null;
  readonly view: object | null;
  readonly kept: boolean;
}

const [MONDAY, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY] = DAYS[ONE];
const BEFORE = "Before Update to match setup";
/** Day 5's marks, the first two groups': Swim by hand, a cell cleared by hand, then two more. */
const MARKS = [",2,2,,,", ",3,2,3,,"];

let weeks: Weeks;
let isFull = false;
const previewOf = (screen: Screen): Promise<Preview> =>
  ask("SetupMatchController.getSetupChanges", {
    scheduleId: weeks.draft(screen, ONE)
  }) as Promise<Preview>;
const update = (
  screen: Screen,
  keys: readonly string[],
  seenRevisions: string,
  versionKept = false
): Promise<Updated> =>
  ask("SetupMatchController.updateToMatchSetup", {
    scheduleId: weeks.draft(screen, ONE),
    ask: { keys, seenRevisions, versionKept }
  }) as Promise<Updated>;
/** Every change made, and then nothing left to change. */
const updateAll = async (screen: Screen): Promise<Updated> => {
  const { changes, revisions } = await previewOf(screen);
  assert.ok(changes.length > 0, "nothing to update");
  const done = await update(
    screen,
    changes.map(({ key }) => key),
    revisions
  );
  assert.equal(done.refused, null);
  const left = await previewOf(screen);
  assert.deepEqual(left.changes, []);
  assert.deepEqual(left.dots, []);
  return done;
};
const dotsOf = ({ dots }: Preview): Record<string, string> =>
  Object.fromEntries(dots.map(({ key, words }) => [key, words]));
const on = ({ changes }: Preview, date: string): Change => {
  const [change, ...more] = changes.filter((one) => one.dateValue === date);
  assert.ok(change);
  assert.deepEqual(more, []);
  return change;
};
const linesOf = ({ changes }: Preview): string[] =>
  changes.flatMap(({ lines }) =>
    lines.map(
      ({ place, before, after, reason }) =>
        `${place}: ${before} -> ${after} (${reason ?? ""})`
    )
  );

beforeEach(async () => {
  isFull = false;
  weeks = await openWeeks(tab(() => isFull));
});

for (const screen of ["Generated", "Manual"] as const) {
  const put = (
    day: number,
    group: string,
    block: number,
    ...after: string[]
  ): Promise<void> => weeks.put(screen, ONE, [day, group, block], after);
  const row = (day: number, group: string): Promise<string[]> =>
    weeks.row(screen, ONE, day, group);
  /** As a hand edit leaves it here: Generated Schedule marks it. */
  const [mark, said] =
    screen === "Generated" ? ["+", " (changed by hand)"] : ["", ""];

  describe(`setup's changes to a week of ${screen}`, () => {
    beforeEach(() => weeks.start(screen, ONE));

    it("are none as setup makes it, nor for a new name", async () => {
      await put(0, "g00", 1, SWIM);
      await weeks.change("activities", "a0", { name: "Lake Swim" });
      await weeks.change("groups", "g00", { name: "Oaks" });
      await weeks.change("fixedActivities", "fix1", { name: "Dinner" });
      const { revisions, ...rest } = await previewOf(screen);
      assert.equal(revisions, await weeks.seen(screen, ONE));
      assert.deepEqual(rest, {
        changes: [],
        dots: [],
        // Woodshop is off, and Nature Walk's place is closed.
        closedActivityIds: ["a7", "a8"],
        awayGroupIds: ["g06"],
        problem: null
      });
    });

    it("clear a deleted activity after keeping the week, and nothing else", async () => {
      await put(0, "g00", 1, SWIM, `^${SWIM}`);
      await put(0, "g01", 1, ARCHERY);
      await weeks.setup({ do: "delete", kind: "activities", id: "a0" });
      const preview = await previewOf(screen);
      const { key, ...change } = on(preview, MONDAY);
      assert.deepEqual(change, {
        dateValue: MONDAY,
        summary: null,
        lines: [
          {
            place: "Acorns · Day 1 · Period 2 – Period 3",
            before: `Swim${said}`,
            after: "Open",
            reason: "Deleted from setup"
          }
        ],
        takesChoices: true
      });
      assert.deepEqual(dotsOf(preview), {
        [`${MONDAY}|g00|b1`]: "Deleted from setup",
        [`${MONDAY}|g00|b2`]: "Deleted from setup"
      });
      const done = await update(screen, [key], preview.revisions);
      assert.deepEqual(
        [done.refused, done.kept, done.view === null],
        [null, true, screen === "Generated"]
      );
      assert.deepEqual(await row(0, "g00"), ["", "", "", "", LUNCH, ""]);
      assert.equal((await row(0, "g01"))[1], ARCHERY + mark);
      const [version, ...more] = await weeks.versions(screen, ONE);
      assert.equal(version?.name, BEFORE);
      assert.deepEqual(more, []);
      weeks.reload();
      assert.deepEqual(await row(0, "g00"), ["", "", "", "", LUNCH, ""]);
    });

    it("say an activity off this week, and one whose place is closed", async () => {
      await put(0, "g00", 1, SWIM);
      await put(0, "g01", 1, ARCHERY);
      await weeks.off(ONE, { activity: "a0" });
      await weeks.off(ONE, { location: "loc4" });
      const preview = await previewOf(screen);
      assert.deepEqual(dotsOf(preview), {
        [`${MONDAY}|g00|b1`]: "Not running this Session",
        [`${MONDAY}|g01|b1`]: "Main Field is closed this Session"
      });
    });

    it("say an activity that doesn't run then, on that day and time block alone", async () => {
      await put(0, "g00", 1, SWIM);
      await put(1, "g00", 1, SWIM);
      await weeks.setup({
        do: "add",
        kind: "offTimes",
        row: { id: "ot9", activity: "a0", day: "Monday", timeBlock: "b1" }
      });
      assert.deepEqual(dotsOf(await previewOf(screen)), {
        [`${MONDAY}|g00|b1`]: "Not running then"
      });
    });

    it("bring a fixed activity in one cell at a time, saying what goes for it", async () => {
      await put(0, "g00", 1, SWIM);
      await weeks.setup({
        do: "add",
        kind: "recurringActivities",
        row: {
          id: "rec9",
          name: "Assembly",
          location: null,
          sortOrder: 9,
          program: "p2",
          timeBlock: "b1",
          lastTimeBlock: "b1",
          length: 1,
          days: ["Monday"]
        }
      });
      const preview = await previewOf(screen);
      // Jays aren't here in the morning and Geckos are away.
      assert.equal(preview.changes.length, 9);
      const [taken, open] = preview.changes;
      assert.ok(taken && open);
      assert.deepEqual(taken.lines, [
        {
          place: "Acorns · Day 1 · Period 2",
          before: `Swim${said}`,
          after: "Assembly",
          reason: "Assembly goes here"
        }
      ]);
      assert.deepEqual(open.lines, [
        {
          place: "Badgers · Day 1 · Period 2",
          before: "Open",
          after: "Assembly",
          reason: "Assembly goes here"
        }
      ]);
      assert.deepEqual([taken.takesChoices, open.takesChoices], [true, false]);
      const done = await update(screen, [open.key], preview.revisions);
      assert.deepEqual([done.refused, done.kept], [null, false]);
      assert.equal((await row(0, "g01"))[1], "R:rec9");
      assert.equal((await row(0, "g00"))[1], SWIM + mark);
      assert.equal((await row(0, "g02"))[1], "");
      assert.deepEqual(await weeks.versions(screen, ONE), []);
      assert.equal((await previewOf(screen)).changes.length, 8);
    });

    it("say where a set time moved to, on both its cells", async () => {
      await weeks.change("recurringActivities", "rec1", {
        timeBlock: "b3",
        lastTimeBlock: "b3"
      });
      const preview = await previewOf(screen);
      const dots = dotsOf(preview);
      for (const block of ["b3", "b5"]) {
        assert.equal(
          dots[`${FRIDAY}|g00|${block}`],
          "Cabin Clean-Up moved to Period 4"
        );
      }
      assert.equal(Object.keys(dots).length, 6, "the three groups it is for");
      const done = await updateAll(screen);
      assert.equal(done.kept, false, "a set time isn't a choice of theirs");
      assert.deepEqual(await row(4, "g00"), ["", "", "", "R:rec1", LUNCH, ""]);
    });

    it("are its own season's, when the screens open on another", async () => {
      await put(0, "g00", 1, SWIM);
      await weeks.setup({ do: "delete", kind: "activities", id: "a0" });
      const before = await previewOf(screen);
      assert.equal(before.changes.length, 1);
      await nextSeason(weeks);
      assert.deepEqual(await previewOf(screen), before);
      await updateAll(screen);
      assert.equal((await row(0, "g00"))[1], "");
    });

    it("keep one version for each opening of the list, however many updates", async () => {
      await put(0, "g00", 1, SWIM);
      await put(1, "g00", 1, SWIM);
      await weeks.setup({ do: "delete", kind: "activities", id: "a0" });
      const first = await previewOf(screen);
      const one = await update(
        screen,
        [first.changes[0]?.key ?? ""],
        first.revisions
      );
      const second = await previewOf(screen);
      const two = await update(
        screen,
        [second.changes[0]?.key ?? ""],
        second.revisions,
        one.kept
      );
      assert.deepEqual([one.kept, two.kept], [true, false]);
      const versions = await weeks.versions(screen, ONE);
      assert.deepEqual(
        versions.map(({ name }) => name),
        [BEFORE]
      );
    });

    it("change nothing in a week saved since, or when setup changed again", async () => {
      await put(0, "g00", 1, SWIM);
      await weeks.setup({ do: "delete", kind: "activities", id: "a0" });
      const seen = await previewOf(screen);
      const keys = seen.changes.map(({ key }) => key);
      await put(0, "g01", 1, ARCHERY);
      const nothing = { view: null, kept: false };
      assert.deepEqual(await update(screen, keys, seen.revisions), {
        refused: "changedSince",
        ...nothing
      });
      const { revisions } = await previewOf(screen);
      for (const wrong of [[], ["no such change"], [...keys, "nor this"]]) {
        assert.deepEqual(await update(screen, wrong, revisions), {
          refused: "setupChanged",
          ...nothing
        });
      }
      await weeks.setup({
        do: "add",
        kind: "recurringActivities",
        row: {
          id: "rec9",
          name: "Assembly",
          location: null,
          sortOrder: 9,
          program: "p2",
          timeBlock: "b1",
          lastTimeBlock: "b1",
          length: 1,
          days: ["Monday"]
        }
      });
      // The same cell now becomes something else than was shown.
      assert.deepEqual(await update(screen, keys, revisions), {
        refused: "setupChanged",
        ...nothing
      });
      assert.equal((await row(0, "g00"))[1], SWIM + mark);
      assert.deepEqual(await weeks.versions(screen, ONE), []);
    });

    it("never take the place of a change saved while they are made", async () => {
      let sent: Preview | null = null;
      let refusals = 0;
      const points = await changedMeanwhile(
        async () => {
          weeks = await openWeeks();
          await weeks.start(screen, ONE);
          await put(0, "g00", 1, SWIM);
          await weeks.setup({ do: "delete", kind: "activities", id: "a0" });
          sent = await previewOf(screen);
          return weeks;
        },
        () =>
          update(
            screen,
            sent?.changes.map(({ key }) => key) ?? [],
            sent?.revisions ?? ""
          ),
        () => put(0, "g01", 1, ARCHERY),
        async (late) => {
          assert.equal((await row(0, "g01"))[1], ARCHERY + mark);
          // Theirs came once it was done, or it wasn't done at all.
          const isDone = late.refused === null;
          refusals += isDone ? 0 : 1;
          assert.ok(isDone || late.refused === "changedSince");
          assert.equal((await row(0, "g00"))[1], isDone ? "" : SWIM + mark);
          assert.equal(
            (await weeks.versions(screen, ONE)).length,
            isDone ? 1 : 0
          );
        }
      );
      assert.ok(points >= 2 && refusals >= 2);
    });

    it("leave the week and its versions as they were in a full tab", async () => {
      await put(0, "g00", 1, SWIM);
      await weeks.setup({ do: "delete", kind: "activities", id: "a0" });
      const { changes, revisions } = await previewOf(screen);
      isFull = true;
      await assert.rejects(
        update(
          screen,
          changes.map(({ key }) => key),
          revisions
        ),
        refusedWith(/didn't keep it/)
      );
      isFull = false;
      for (const again of [false, true]) {
        if (again) {
          weeks.reload();
        }
        assert.equal((await row(0, "g00"))[1], SWIM + mark);
        assert.deepEqual(await weeks.versions(screen, ONE), []);
        assert.equal(await weeks.seen(screen, ONE), revisions);
      }
    });

    it("are one change for a day whose time blocks changed, keeping what fits", async () => {
      await put(0, "g00", 0, ARCHERY);
      await put(0, "g01", 1, SWIM, `^${SWIM}`);
      await weeks.setup({
        do: "add",
        kind: "timeBlocks",
        row: {
          id: "b9",
          name: "Snack Time",
          startTime: "09:45",
          endTime: "10:00",
          partOfDay: "Morning",
          sortOrder: 9,
          program: "p2"
        }
      });
      const preview = await previewOf(screen);
      assert.equal(preview.changes.length, 5);
      const change = on(preview, MONDAY);
      assert.equal(change.summary, "Day 1: Snack Time added");
      assert.equal(change.takesChoices, true);
      assert.deepEqual(change.lines, [
        {
          place: "Badgers · Day 1 · Period 2 – Period 3",
          before: `Swim${said}`,
          after: "Open",
          reason: "Its time blocks changed"
        }
      ]);
      const quiet = on(preview, TUESDAY);
      assert.deepEqual([quiet.lines, quiet.takesChoices], [[], false]);
      await updateAll(screen);
      const day = (await weeks.days(screen, ONE))?.[0];
      assert.deepEqual(
        day?.blocks.map(({ id }) => id),
        ["b0", "b1", "b9", "b2", "b3", "b4", "b5"]
      );
      assert.equal((await row(0, "g00"))[0], ARCHERY + mark);
      assert.deepEqual(await row(0, "g01"), ["", "", "", "", "", LUNCH, ""]);
    });

    it("say a time block's new times, and take them", async () => {
      await put(0, "g00", 1, SWIM);
      await weeks.change("timeBlocks", "b1", { endTime: "09:50" });
      const preview = await previewOf(screen);
      const change = on(preview, MONDAY);
      assert.equal(change.summary, "Day 1: Period 2 now 9:00 AM – 9:50 AM");
      assert.deepEqual([change.lines, change.takesChoices], [[], false]);
      assert.deepEqual(preview.dots, []);
      const done = await update(screen, [change.key], preview.revisions);
      assert.deepEqual([done.refused, done.kept], [null, false]);
      assert.equal((await row(0, "g00"))[1], SWIM + mark);
      // The other days, not chosen, stay as they were.
      assert.deepEqual(
        (await previewOf(screen)).changes.map(({ dateValue }) => dateValue),
        [TUESDAY, WEDNESDAY, THURSDAY, FRIDAY]
      );
    });

    it("say a group away, and one here part of the day", async () => {
      await put(0, "g00", 1, SWIM);
      await put(0, "g01", 5, ARCHERY);
      await weeks.off(ONE, { group: "g00" });
      await weeks.change("groups", "g01", { availability: "MorningOnly" });
      const preview = await previewOf(screen);
      const change = on(preview, MONDAY);
      assert.equal(change.summary, "Day 1: Acorns not at camp this Session");
      const dots = dotsOf(preview);
      assert.equal(dots[`${MONDAY}|g00|b1`], "Not at camp this Session");
      assert.equal(dots[`${MONDAY}|g00|b4`], "Not at camp this Session");
      assert.equal(dots[`${MONDAY}|g01|b5`], "Not at camp then");
      assert.equal(dots[`${MONDAY}|g01|b4`], "Not at camp then");
      assert.deepEqual(preview.awayGroupIds.toSorted(), ["g00", "g06"]);
      await updateAll(screen);
      const day = (await weeks.days(screen, ONE))?.[0];
      assert.ok(!day?.groups.some(({ id }) => id === "g00"));
      assert.deepEqual(await row(0, "g01"), ["", "", "", "", "", ""]);
    });

    it("tell two groups of one name apart by their division", async () => {
      await put(0, "g00", 1, SWIM);
      await weeks.change("groups", "g10", { name: "Acorns" });
      await weeks.setup({ do: "delete", kind: "activities", id: "a0" });
      assert.deepEqual(linesOf(await previewOf(screen)), [
        `Acorns (Lower Camp) · Day 1 · Period 2: Swim${said} -> Open (Deleted from setup)`
      ]);
    });

    it("take off the days a shorter session lost, keeping it first", async () => {
      await put(4, "g00", 1, SWIM);
      await weeks.change("weeks", ONE, { endDate: WEDNESDAY });
      const preview = await previewOf(screen);
      assert.deepEqual(
        preview.changes.map(({ dateValue, summary }) => [dateValue, summary]),
        [
          [THURSDAY, "Day 4: not a day of Day Camp now"],
          [FRIDAY, "Day 5: not a day of Day Camp now"]
        ]
      );
      assert.equal(
        dotsOf(preview)[`${FRIDAY}|g00|b1`],
        "Not a day of Day Camp now"
      );
      const done = await updateAll(screen);
      assert.equal(done.kept, true);
      assert.deepEqual(
        (await weeks.days(screen, ONE))?.map(({ dateValue }) => dateValue),
        [MONDAY, TUESDAY, WEDNESDAY]
      );
      // Longer again: the days come back, in their order.
      await weeks.change("weeks", ONE, { endDate: FRIDAY });
      assert.deepEqual(
        (await previewOf(screen)).changes.map(({ summary }) => summary),
        ["Day 4: added", "Day 5: added"]
      );
      await updateAll(screen);
      assert.deepEqual(
        (await weeks.days(screen, ONE))?.map(({ dateValue }) => dateValue),
        DAYS[ONE]
      );
    });

    it("add the days before the week's first day ahead of it", async () => {
      await weeks.change("weeks", ONE, { startDate: WEDNESDAY });
      await updateAll(screen);
      assert.equal((await weeks.days(screen, ONE))?.[0]?.dateValue, WEDNESDAY);
      await put(0, "g00", 1, SWIM);
      await weeks.change("weeks", ONE, { startDate: MONDAY });
      const { changes } = await previewOf(screen);
      assert.deepEqual(
        changes.map(({ dateValue }) => dateValue),
        [MONDAY, TUESDAY]
      );
      await updateAll(screen);
      assert.deepEqual(
        (await weeks.days(screen, ONE))?.map(({ dateValue }) => dateValue),
        DAYS[ONE]
      );
      assert.equal((await row(2, "g00"))[1], SWIM + mark);
    });

    it("are still shown in an archived season, and none is made", async () => {
      await put(0, "g00", 1, SWIM);
      await weeks.setup({ do: "delete", kind: "activities", id: "a0" });
      const before = await previewOf(screen);
      const why = await archived(weeks);
      assert.deepEqual(await previewOf(screen), before);
      await assert.rejects(
        update(
          screen,
          before.changes.map(({ key }) => key),
          before.revisions
        ),
        refusedWith(why)
      );
      assert.equal((await row(0, "g00"))[1], SWIM + mark);
      assert.deepEqual(await weeks.versions(screen, ONE), []);
    });

    it("say why a week can't be laid out from setup now, and update nothing", async () => {
      if (screen === "Manual") {
        // A week nobody is at camp in opens here only once its generated one is built.
        await weeks.start("Generated", ONE);
      }
      const seen = await weeks.seen(screen, ONE);
      const { groups } = await weeks.camp.setup(OPEN_SEASON);
      for (const { id } of groups) {
        if (id !== "g06") {
          await weeks.off(ONE, { group: id });
        }
      }
      const { problem, changes, dots } = await previewOf(screen);
      assert.equal(problem, "No Bunks of Day Camp are at camp in Week 1.");
      assert.deepEqual([changes, dots], [[], []]);
      await assert.rejects(update(screen, ["any"], seen), refusedWith(problem));
    });

    it("are of a draft alone: a version and no schedule are refused", async () => {
      for (const scheduleId of ["none", null]) {
        await assert.rejects(
          ask("SetupMatchController.getSetupChanges", { scheduleId }),
          refusedWith(/./)
        );
      }
      await put(0, "g00", 1, SWIM);
      await weeks.setup({ do: "delete", kind: "activities", id: "a0" });
      await updateAll(screen);
      const [version] = await weeks.versions(screen, ONE);
      assert.ok(version);
      await assert.rejects(
        ask("SetupMatchController.getSetupChanges", {
          scheduleId: version.id
        }),
        refusedWith(/./)
      );
      await assert.rejects(
        ask("SetupMatchController.updateToMatchSetup", {
          scheduleId: version.id,
          ask: { keys: ["any"], seenRevisions: "1", versionKept: false }
        }),
        refusedWith(/./)
      );
    });
  });
}

describe("an elective set given a time", () => {
  const chugim = (to: object): Promise<void> =>
    weeks.setup({
      do: "change",
      kind: "electiveSets",
      row: {
        id: CHUGIM.slice(2),
        name: "Chugim",
        timeBlock: "b2",
        lastTimeBlock: null,
        days: ["Wednesday"],
        ...to
      }
    });

  beforeEach(() => weeks.start("Manual", ONE));

  it("is there once after the update, never twice, and says why", async () => {
    await weeks.put("Manual", ONE, [0, "g00", 1], [CHUGIM]);
    await chugim({ days: ["Monday"] });
    const dots = dotsOf(await previewOf("Manual"));
    assert.equal(dots[`${MONDAY}|g00|b1`], "Now at its set time");
    assert.equal(dots[`${MONDAY}|g01|b2`], "Chugim goes here");
    await updateAll("Manual");
    assert.deepEqual((await weeks.row("Manual", ONE, 0, "g00")).slice(0, 3), [
      "",
      "",
      CHUGIM
    ]);
  });

  it("deleted since is taken out", async () => {
    await weeks.setup({
      do: "delete",
      kind: "electiveSets",
      id: CHUGIM.slice(2)
    });
    assert.equal(
      dotsOf(await previewOf("Manual"))[`${WEDNESDAY}|g00|b2`],
      "Deleted from setup"
    );
    assert.equal((await updateAll("Manual")).kept, true);
    assert.equal((await weeks.row("Manual", ONE, 2, "g00"))[2], "");
  });
});

/** Named by a file (here put in the kept week as an import will): it wins its cells (SPECIAL-1.7). */
describe("a trip or special event", () => {
  const noted = (kind: "T" | "S", name: string, row: string): void => {
    const draft = keptSchedules(hereIn(weeks.camp)).find(
      ({ id }) => id === weeks.draft("Manual", ONE)
    );
    assert.ok(draft);
    const days = draft.days.map((day, d) =>
      d === 0
        ? {
            ...day,
            items: [
              { kind, id: null, name },
              { kind: "F" as const, id: "fix1", name: "Lunch" }
            ],
            rows: day.rows.map((was, g) =>
              g === 0 ? row : was.replace(/1/, "2")
            )
          }
        : day
    );
    weeks.camp.keep([scheduleRowOf({ ...draft, days })]);
  };
  const recurring = (timeBlock: string, last: string, length: number) =>
    weeks.setup({
      do: "add",
      kind: "recurringActivities",
      row: {
        id: "rec9",
        name: "Assembly",
        location: null,
        sortOrder: 9,
        program: "p2",
        timeBlock,
        lastTimeBlock: last,
        length,
        days: ["Monday"]
      }
    });
  const row = (group: string): Promise<string[]> =>
    weeks.row("Manual", ONE, 0, group);

  beforeEach(() => weeks.start("Manual", ONE));

  for (const [kind, name] of [
    ["T", "Zoo Trip"],
    ["S", "Carnival"]
  ] as const) {
    it(`(${name}) keeps its cells, and what is newly set up there gives way`, async () => {
      noted(kind, name, ",1,,,2,");
      await recurring("b1", "b1", 1);
      const preview = await previewOf("Manual");
      assert.equal(dotsOf(preview)[`${MONDAY}|g00|b1`], undefined);
      await updateAll("Manual");
      assert.equal((await row("g00"))[1], `${kind}:${name}`);
      assert.equal((await row("g01"))[1], "R:rec9");
    });
  }

  it("set up and put in a cell keeps it, and once deleted from setup is taken out", async () => {
    const { id } = (await ask("SetupTablesController.saveRow", {
      record: {
        sobjectType: "SpecialEvent__c",
        Season__c: "season",
        Name: "Carnival"
      }
    })) as { id: string };
    await weeks.put("Manual", ONE, [0, "g00", 1], [`S:${id}`]);
    await recurring("b1", "b1", 1);
    const there = dotsOf(await previewOf("Manual"));
    assert.equal(there[`${MONDAY}|g00|b1`], undefined);
    await updateAll("Manual");
    assert.equal((await row("g00"))[1], `S:${id}`);

    await weeks.setup({ do: "delete", kind: "specialEvents", id });
    const preview = await previewOf("Manual");
    assert.equal(dotsOf(preview)[`${MONDAY}|g00|b1`], "Deleted from setup");
    await updateAll("Manual");
    // What setup has there comes in its place.
    assert.equal((await row("g00"))[1], "R:rec9");
  });

  it("leaves the rest of a run it is partly over, starting again after it", async () => {
    noted("T", "Zoo Trip", "1,,,1,2,");
    for (const week of [ONE, TWO] as const) {
      await weeks.off(week, { fixedActivity: "fix2" });
    }
    await recurring("b0", "b3", 4);
    await updateAll("Manual");
    assert.deepEqual((await row("g00")).slice(0, 4), [
      "T:Zoo Trip",
      "R:rec9",
      "^R:rec9",
      "T:Zoo Trip"
    ]);
    assert.deepEqual((await row("g01")).slice(0, 4), [
      "R:rec9",
      "^R:rec9",
      "^R:rec9",
      "^R:rec9"
    ]);
  });

  it("over a set's whole time leaves the group its own placement of the set", async () => {
    noted("T", "Zoo Trip", ",,1,,2,");
    await weeks.put("Manual", ONE, [0, "g00", 0], [CHUGIM]);
    const set = {
      id: CHUGIM.slice(2),
      name: "Chugim",
      timeBlock: "b2",
      lastTimeBlock: null,
      days: ["Monday"]
    };
    await weeks.setup({ do: "change", kind: "electiveSets", row: set });
    await updateAll("Manual");
    assert.deepEqual((await row("g00")).slice(0, 3), [
      CHUGIM,
      "",
      "T:Zoo Trip"
    ]);
    // Over a part of it: the rest is at its time, so the other isn't kept.
    await weeks.setup({
      do: "change",
      kind: "electiveSets",
      row: { ...set, timeBlock: "b1", lastTimeBlock: "b2" }
    });
    await updateAll("Manual");
    assert.deepEqual((await row("g00")).slice(0, 3), [
      "",
      CHUGIM,
      "T:Zoo Trip"
    ]);
  });
});

describe("locks and Update to match setup", () => {
  beforeEach(() => weeks.start("Generated", ONE));

  it("say a cell locked empty, and take it only when it is chosen", async () => {
    await weeks.lock(ONE, {
      action: "Lock",
      dateValue: FRIDAY,
      groupId: "g00",
      blockId: "b1"
    });
    await weeks.change("recurringActivities", "rec1", {
      timeBlock: "b1",
      lastTimeBlock: "b1"
    });
    const preview = await previewOf("Generated");
    const change = preview.changes.find(({ lines }) =>
      lines.some(({ place }) => place === "Acorns · Day 5 · Period 2")
    );
    assert.ok(change);
    assert.deepEqual(change.lines, [
      {
        place: "Acorns · Day 5 · Period 2",
        before: "Locked empty",
        after: "Cabin Clean-Up",
        reason: "Cabin Clean-Up moved to Period 2"
      }
    ]);
    assert.equal(change.takesChoices, true);
    const done = await update("Generated", [change.key], preview.revisions);
    assert.equal(done.kept, true);
    // The lock went with what it kept; the cell is a set time now, which has none.
    assert.equal((await weeks.row("Generated", ONE, 4, "g00"))[1], "R:rec1");
  });

  it("say what was changed or cleared by hand, and keep the marks of the rest", async () => {
    await weeks.put("Generated", ONE, [4, "g00", 1], [SWIM]);
    await weeks.put("Generated", ONE, [4, "g01", 1], [SWIM]);
    await weeks.put("Generated", ONE, [4, "g01", 2], [CANOE]);
    await weeks.put("Generated", ONE, [4, "g01", 3], [MUSIC]);
    const made = (await weeks.camp.weeks()).find(({ week }) => week === ONE);
    assert.ok(made);
    await weeks.camp.records.replace(
      { season: made.season, program: made.program, week: ONE },
      (now) => ({
        week: {
          ...now,
          days: now.days.map((day, d) =>
            d === 4
              ? { ...day, locks: day.groups.map((_, g) => MARKS[g] ?? ",,,,,") }
              : day
          )
        }
      })
    );
    await weeks.setup({ do: "delete", kind: "activities", id: "a0" });
    await weeks.change("recurringActivities", "rec1", {
      timeBlock: "b2",
      lastTimeBlock: "b2"
    });
    const preview = await previewOf("Generated");
    const said = preview.changes
      .flatMap(({ lines }) => lines)
      .filter(({ place }) => place.startsWith("Acorns · Day 5"))
      .map(({ place, before }) => [place, before]);
    assert.deepEqual(said.slice(0, 2), [
      ["Acorns · Day 5 · Period 2", "Swim (changed by hand)"],
      ["Acorns · Day 5 · Period 3", "Cleared by hand"]
    ]);
    // Locked as well as changed by hand: it is the lock that is named.
    assert.equal(
      preview.changes
        .flatMap(({ lines }) => lines)
        .find(({ place }) => place === "Badgers · Day 5 · Period 2")?.before,
      "Swim (Locked)"
    );
    await updateAll("Generated");
    const kept = (await weeks.camp.weeks()).find(({ week }) => week === ONE);
    const [, badgers] = kept?.days[4]?.locks ?? [];
    assert.equal(badgers, ",,,3,,");
  });

  it("say each kind of choice a line takes: what they locked, and what they only changed by hand", async () => {
    await weeks.put("Generated", ONE, [0, "g00", 1], [SWIM]);
    await weeks.put("Generated", ONE, [0, "g00", 2], [ARCHERY]);
    await weeks.put("Generated", ONE, [0, "g01", 1], [SWIM]);
    await weeks.put("Generated", ONE, [0, "g01", 1], [""], ["2"]);
    for (const [groupId, blockId] of [
      ["g00", "b2"],
      ["g01", "b2"]
    ] as const) {
      await weeks.lock(ONE, {
        action: "Lock",
        dateValue: MONDAY,
        groupId,
        blockId
      });
    }
    await weeks.setup({
      do: "add",
      kind: "recurringActivities",
      row: {
        id: "rec9",
        name: "Assembly",
        location: null,
        sortOrder: 9,
        program: "p2",
        timeBlock: "b1",
        lastTimeBlock: "b2",
        length: 2,
        days: ["Monday"]
      }
    });
    assert.deepEqual(linesOf(await previewOf("Generated")).slice(0, 2), [
      "Acorns · Day 1 · Period 2 – Period 3: Swim + Archery (Locked, changed by hand) -> Assembly (Assembly goes here)",
      "Badgers · Day 1 · Period 2 – Period 3: Locked empty + Cleared by hand -> Assembly (Assembly goes here)"
    ]);
  });

  it("name an activity called Open as an activity", async () => {
    await weeks.change("activities", "a0", { name: "Open" });
    await weeks.put("Generated", ONE, [4, "g00", 1], [SWIM]);
    await weeks.change("recurringActivities", "rec1", {
      timeBlock: "b1",
      lastTimeBlock: "b1"
    });
    const { changes } = await previewOf("Generated");
    const line = changes
      .flatMap(({ lines }) => lines)
      .find(({ place }) => place === "Acorns · Day 5 · Period 2");
    assert.equal(line?.before, "Open (changed by hand)");
  });

  it("leave the engine's notes and option with the week", async () => {
    assert.equal((await weeks.build(ONE, { notes: NOTES })).conflict, false);
    await weeks.put("Generated", ONE, [0, "g00", 1], [SWIM]);
    await weeks.setup({ do: "delete", kind: "activities", id: "a0" });
    const stated = async () => {
      const now = (await weeks.camp.weeks()).find(({ week }) => week === ONE);
      return [now?.option, now?.notes];
    };
    const before = await stated();
    assert.deepEqual(before, [1, NOTES]);
    await updateAll("Generated");
    assert.deepEqual(await stated(), before);
  });

  it("stay on everything a whole-day change carries over", async () => {
    await weeks.put("Generated", ONE, [0, "g00", 1], [MUSIC]);
    await weeks.put("Generated", ONE, [0, "g01", 5], [CANOE]);
    await weeks.setup(
      { do: "delete", kind: "recurringActivities", id: "rec1" },
      { do: "delete", kind: "timeBlocks", id: "b5" }
    );
    const preview = await previewOf("Generated");
    const change = on(preview, MONDAY);
    assert.equal(change.summary, "Day 1: Period 6 no longer set up");
    assert.deepEqual(change.lines, [
      {
        place: "Badgers · Day 1 · Period 6",
        before: "Canoeing (changed by hand)",
        after: "Open",
        reason: "Period 6 is no longer set up"
      }
    ]);
    await update("Generated", [change.key], preview.revisions);
    assert.deepEqual(await weeks.row("Generated", ONE, 0, "g00"), [
      "",
      `${MUSIC}+`,
      "",
      "",
      LUNCH
    ]);
  });
});
