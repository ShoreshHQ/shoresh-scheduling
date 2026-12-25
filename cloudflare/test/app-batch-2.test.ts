/**
 * Things that are only true with pieces of the app together: hand edits, match setup and applying a week
 * with special days; learned guesses with linked choices; what blocks a delete from setup, special days
 * and electives at once; an archived season. Each is stated by hand from Apex (WeekApplyKeep,
 * SetupGuessTriggers, InUse and ElectivesInUse, ArchivedSeasons).
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { ask, hereIn, OPEN_SEASON, tab } from "./app-doors.ts";
import { generated } from "./engine.ts";
import { campWithTimes } from "../app/camps.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { answerWith, campInThisTab, doorOver, fileOf } from "./app-doors.ts";
import {
  answerRow,
  keptAnswer,
  type Answer
} from "../app/door/learned-book.ts";

import {
  ARCHERY,
  CHUGIM,
  DAYS,
  ONE,
  openWeeks,
  SWIM,
  TWO,
  type Weeks
} from "./app-weeks.ts";

const SEASON = campWithTimes("medium").season.id;
let weeks: Weeks;
beforeEach(async () => {
  weeks = await openWeeks(tab());
});

const added = async (
  term: "SpecialDay" | "SpecialEvent",
  fields: object
): Promise<string> =>
  (
    (await ask("SetupTablesController.saveRow", {
      record: { sobjectType: `${term}__c`, Season__c: SEASON, ...fields }
    })) as { id: string }
  ).id;
interface Placed {
  readonly said: string;
}
const place = (
  call: "putOnDay" | "takeOffDay",
  specialDayId: string,
  day: string,
  weekId: string = ONE
): Promise<Placed> =>
  ask(`SpecialPlacingController.${call}`, {
    request: { specialDayId, weekId, day, answer: null }
  }) as Promise<Placed>;
const dates = async (): Promise<(string | null)[][]> =>
  (await weeks.camp.setup(OPEN_SEASON)).specialDates.map((one) => [
    one.week,
    one.day,
    one.specialDay ?? one.specialEvent
  ]);

describe("a week with a special day", () => {
  it("takes a hand edit on another day, keeps its day, and the edit stays after a reload", async () => {
    await weeks.start("Generated", ONE);
    const zoo = await added("SpecialDay", { Name: "Zoo" });
    await place("putOnDay", zoo, "Tuesday");
    const tuesday = await weeks.days("Generated", ONE);
    await weeks.put("Generated", ONE, [0, "g00", 1], [SWIM]);
    assert.equal((await weeks.row("Generated", ONE, 0, "g00"))[1], `${SWIM}*`);
    assert.deepEqual(await dates(), [[ONE, "Tuesday", zoo]]);
    assert.deepEqual(
      (await weeks.days("Generated", ONE))?.[1],
      tuesday?.[1],
      "the replaced day is not touched by an edit of another"
    );
    weeks.reload();
    assert.equal((await weeks.row("Generated", ONE, 0, "g00"))[1], `${SWIM}*`);
    assert.deepEqual(await dates(), [[ONE, "Tuesday", zoo]]);
  });

  it("starts over leaving the day its special day replaces as it is, and takes out every other activity and lock", async () => {
    await weeks.start("Generated", ONE);
    await weeks.put("Generated", ONE, [0, "g00", 1], [SWIM]);
    await weeks.put("Generated", ONE, [1, "g00", 1], [SWIM]);
    const zoo = await added("SpecialDay", { Name: "Zoo" });
    await place("putOnDay", zoo, "Tuesday");
    const before = (await weeks.days("Generated", ONE)) ?? [];
    const hasActivity = (day: (typeof before)[number]): boolean =>
      day.rows.some((row) =>
        row.split(",").some((cell) => day.items[Number(cell) - 1]?.kind === "A")
      );
    const [monday, tuesday] = before;
    assert.ok(monday && tuesday);
    assert.ok(hasActivity(monday), "Monday has one");
    assert.ok(hasActivity(tuesday), "the replaced Tuesday has one too");
    // As its screen sends it: every other day with no activity, the replaced day as it is.
    const cleared = before.map((day, d) => {
      if (d === 1) {
        return day;
      }
      const kept = day.items.filter(({ kind }) => kind !== "A");
      let isOut = false;
      return {
        ...day,
        items: kept,
        rows: day.rows.map((row) =>
          row
            .split(",")
            .map((cell) => {
              const item = day.items[Number(cell) - 1];
              isOut = cell === "^" ? isOut : item?.kind === "A";
              return isOut || item === undefined
                ? cell === "^" && !isOut
                  ? "^"
                  : ""
                : String(kept.indexOf(item) + 1);
            })
            .join(",")
        )
      };
    });
    await ask("GeneratedScheduleController.saveWeek", {
      request: {
        programId: "p2",
        weekId: ONE,
        scheduleId: weeks.draft("Generated", ONE),
        revision: await weeks.seen("Generated", ONE),
        action: "StartOver",
        option: 4,
        days: cleared.map(({ dateValue, items, rows }) => ({
          dateValue,
          items: items.map(({ kind, id, name }) => ({ kind, id, name })),
          rows
        })),
        engineNotes: null
      }
    });
    const after = (await weeks.days("Generated", ONE)) ?? [];
    assert.ok(after[0] && !hasActivity(after[0]), "Monday's activity went");
    assert.deepEqual(after[1]?.rows, before[1]?.rows, "the replaced day stays");
    assert.ok(
      after.every(({ locks }) => locks.every((row) => !row.includes("1"))),
      "no lock is left, that day's too"
    );
  });

  describe("Start over", () => {
    const send = async (
      days: readonly {
        readonly dateValue: string;
        readonly items: readonly {
          readonly kind: string;
          readonly id: string | null;
          readonly name: string;
        }[];
        readonly rows: readonly string[];
      }[]
    ): Promise<unknown> =>
      ask("GeneratedScheduleController.saveWeek", {
        request: {
          programId: "p2",
          weekId: ONE,
          scheduleId: weeks.draft("Generated", ONE),
          revision: await weeks.seen("Generated", ONE),
          action: "StartOver",
          option: 1,
          days: days.map(({ dateValue, items, rows }) => ({
            dateValue,
            items: items.map(({ kind, id, name }) => ({ kind, id, name })),
            rows
          })),
          engineNotes: null
        }
      });
    const refused = (error: unknown): boolean => {
      assert.equal(
        (error as { body: { message: string } }).body.message,
        "That change could not be read. Reload the page and try again."
      );
      return true;
    };

    it("refuses a save that leaves an activity on an ordinary day, and changes nothing", async () => {
      await weeks.start("Generated", ONE);
      await weeks.put("Generated", ONE, [0, "g00", 1], [SWIM]);
      const days = (await weeks.days("Generated", ONE)) ?? [];
      const before = await weeks.camp.weeks();
      await assert.rejects(send(days), refused);
      assert.deepEqual(await weeks.camp.weeks(), before);
    });

    it("refuses a save that takes out or moves any set time, fixed or recurring", async () => {
      await weeks.start("Generated", ONE);
      const days = (await weeks.days("Generated", ONE)) ?? [];
      const noActivities = days.map((day) => ({
        ...day,
        rows: day.rows.map((row) =>
          row
            .split(",")
            .map((cell) =>
              day.items[Number(cell) - 1]?.kind === "A" ? "" : cell
            )
            .join(",")
        )
      }));
      const kinds = new Set<string>();
      for (const kind of ["F", "R"]) {
        const without = noActivities.map((day) => ({
          ...day,
          rows: day.rows.map((row) => {
            let out = false;
            return row
              .split(",")
              .map((cell) => {
                // What carries on from one taken out goes with it, so the row is still readable.
                out =
                  cell === "^"
                    ? out
                    : day.items[Number(cell) - 1]?.kind === kind;
                return out ? "" : cell;
              })
              .join(",");
          })
        }));
        if (JSON.stringify(without) === JSON.stringify(noActivities)) {
          continue;
        }
        kinds.add(kind);
        await assert.rejects(send(without), refused);
      }
      assert.ok(kinds.size > 0, "this camp has a set time to take out");
    });
  });

  it("is made to match setup as before once its special day comes off", async () => {
    await weeks.start("Manual", ONE);
    await weeks.put("Manual", ONE, [0, "g00", 1], [SWIM]);
    await weeks.setup({ do: "delete", kind: "activities", id: "a0" });
    const lines = async (): Promise<string[]> => {
      const { changes } = (await ask("SetupMatchController.getSetupChanges", {
        scheduleId: weeks.draft("Manual", ONE)
      })) as { changes: { lines: { place: string; after: string }[] }[] };
      return changes.flatMap(({ lines: some }) =>
        some.map(({ place: at, after }) => `${at} -> ${after}`)
      );
    };
    const alone = await lines();
    assert.ok(alone.length > 0);
    const zoo = await added("SpecialDay", { Name: "Zoo" });
    await place("putOnDay", zoo, "Tuesday");
    await place("takeOffDay", zoo, "Tuesday");
    assert.deepEqual(await lines(), alone);
  });

  it("puts a special day on a built week and takes it off again with nothing said of setup being unable to compare", async () => {
    await weeks.start("Generated", ONE);
    const zoo = await added("SpecialDay", { Name: "Zoo" });
    const problem = async (): Promise<string | null> =>
      (
        (await ask("SetupMatchController.getSetupChanges", {
          scheduleId: weeks.draft("Generated", ONE)
        })) as { problem: string | null }
      ).problem;
    await place("putOnDay", zoo, "Tuesday");
    assert.equal(await problem(), null);
    await place("takeOffDay", zoo, "Tuesday");
    assert.equal(await problem(), null);
  });

  it("is applied to another week leaving the day that special day replaces, and says so", async () => {
    // Both weeks' first time blocks are Open, and Chugim meets in neither.
    await weeks.off(TWO, { fixedActivity: "fix2" });
    await weeks.setup({
      do: "delete",
      kind: "electiveSets",
      id: CHUGIM.slice(2)
    });
    await weeks.start("Generated", ONE);
    await weeks.put("Generated", ONE, [0, "g00", 0], [ARCHERY]);
    await weeks.put("Generated", ONE, [1, "g00", 0], [ARCHERY]);
    const zoo = await added("SpecialDay", { Name: "Zoo" });
    await place("putOnDay", zoo, "Tuesday", TWO);
    const before = await weeks.days("Generated", TWO);
    const { seen, leftOut, applied } = (await ask(
      "WeekApplyController.previewApply",
      {
        scheduleId: weeks.draft("Generated", ONE),
        weekId: TWO,
        seenRevisions: null
      }
    )) as { seen: string; leftOut: string[]; applied: boolean };
    assert.equal(applied, false);
    assert.ok(
      leftOut.some((line) => line.includes("Zoo stays")),
      leftOut.join(" | ")
    );
    await ask("WeekApplyController.applyToWeek", {
      scheduleId: weeks.draft("Generated", ONE),
      weekId: TWO,
      seen
    });
    assert.equal(
      (await weeks.row("Generated", TWO, 0, "g00"))[0],
      `${ARCHERY}*`
    );
    assert.deepEqual(
      (await weeks.days("Generated", TWO))?.[1],
      before?.[1],
      "its Tuesday has nothing copied into it"
    );
    assert.equal(DAYS[TWO].length, 5);
  });
});

describe("a week applied to one that has a special day on the same weekday", () => {
  it("says the target's special day stays, never the source's", async () => {
    await weeks.off(TWO, { fixedActivity: "fix2" });
    await weeks.setup({
      do: "delete",
      kind: "electiveSets",
      id: CHUGIM.slice(2)
    });
    await weeks.start("Generated", ONE);
    await weeks.put("Generated", ONE, [0, "g00", 0], [ARCHERY]);
    await place(
      "putOnDay",
      await added("SpecialDay", { Name: "Farm" }),
      "Tuesday",
      ONE
    );
    await place(
      "putOnDay",
      await added("SpecialDay", { Name: "Zoo" }),
      "Tuesday",
      TWO
    );
    const { leftOut } = (await ask("WeekApplyController.previewApply", {
      scheduleId: weeks.draft("Generated", ONE),
      weekId: TWO,
      seenRevisions: null
    })) as { leftOut: string[] };
    assert.ok(
      leftOut.some((line) => line.includes("Zoo stays")),
      leftOut.join(" | ")
    );
    assert.ok(
      !leftOut.some((line) => line.includes("Farm")),
      leftOut.join(" | ")
    );
  });
});

describe("a week applied from one with a special day", () => {
  it("copies nothing into the target's day that the source's special day replaces", async () => {
    await weeks.off(TWO, { fixedActivity: "fix2" });
    await weeks.setup({
      do: "delete",
      kind: "electiveSets",
      id: CHUGIM.slice(2)
    });
    await weeks.start("Generated", ONE);
    await weeks.put("Generated", ONE, [1, "g00", 0], [ARCHERY]);
    await weeks.put("Generated", ONE, [2, "g00", 0], [ARCHERY]);
    const zoo = await added("SpecialDay", { Name: "Zoo" });
    await place("putOnDay", zoo, "Tuesday", ONE);
    const before = await weeks.days("Generated", TWO);
    const { seen, leftOut } = (await ask("WeekApplyController.previewApply", {
      scheduleId: weeks.draft("Generated", ONE),
      weekId: TWO,
      seenRevisions: null
    })) as { seen: string; leftOut: string[] };
    assert.ok(leftOut.some((line) => line.includes("Zoo stays")));
    await ask("WeekApplyController.applyToWeek", {
      scheduleId: weeks.draft("Generated", ONE),
      weekId: TWO,
      seen
    });
    assert.deepEqual((await weeks.days("Generated", TWO))?.[1], before?.[1]);
    assert.equal(
      (await weeks.row("Generated", TWO, 2, "g00"))[0],
      `${ARCHERY}*`
    );
  });
});

/** A guess an import made about a record: "<record id>|<field>". */
const guess = (recordId: string, field: string): Answer =>
  answerRow({
    id: `g-${recordId}-${field}`,
    question: `guessed|old|${field}|${recordId}`,
    answer: "any",
    guess: `${recordId}|${field}`,
    savedAt: "2026-07-03T12:00:00.000Z",
    answeredOn: "2026-07-03"
  });
const guessesOf = async (): Promise<
  { recordId: string; field: string; value: string | null }[]
> =>
  (
    (await ask("SeasonSetupController.getSeasonSetupInCamp", {})) as {
      guesses: { recordId: string; field: string; value: string | null }[];
    }
  ).guesses;
const says = (sentence: string) => (error: unknown) => {
  assert.equal((error as { body: { message: string } }).body.message, sentence);
  return true;
};
const SET = "a0K5g00000Chug1";
const NEW = {
  offeringId: "of1",
  name: "Archery All Week",
  periodsOn: [{ weekday: "Wednesday", blockId: "b2" }]
};
/** A new linked choice, or the changes to the one with this id. */
const linkedChoice = (change: object | null = null): Promise<string> =>
  ask("LinkedChoicesController.saveLinkedChoice", {
    edit: JSON.stringify(change ?? NEW)
  }) as Promise<string>;

describe("a special event put in a cell by hand", () => {
  for (const screen of ["Generated", "Manual"] as const) {
    it(`is taken on ${screen === "Generated" ? "Generated Schedule" : "Manual Build"} by its name`, async () => {
      await weeks.start(screen, ONE);
      const fair = await added("SpecialEvent", { Name: "Carnival" });
      await weeks.put(screen, ONE, [0, "g00", 1], [`S:${fair}`]);
      const item = (await weeks.days(screen, ONE))?.[0]?.items.find(
        ({ kind }) => kind === "S"
      );
      assert.deepEqual(
        [item?.id, item?.name],
        [fair, "Carnival"],
        "named as setup names it, not by its id"
      );
      assert.equal(
        (await weeks.row(screen, ONE, 0, "g00"))[1],
        screen === "Generated" ? `S:${fair}*` : `S:${fair}`
      );
      await assert.rejects(
        weeks.put(screen, ONE, [0, "g00", 2], ["S:not-an-event"]),
        says("That special event was not found. It may have been deleted.")
      );
    });

    it(`refuses a save putting an event back that setup has since lost (what Redo sends), on ${screen === "Generated" ? "Generated Schedule" : "Manual Build"}, and the cell stays as it was`, async () => {
      await weeks.start(screen, ONE);
      const fair = await added("SpecialEvent", { Name: "Carnival" });
      await weeks.setup({ do: "delete", kind: "specialEvents", id: fair });
      const before = await weeks.row(screen, ONE, 0, "g00");
      await assert.rejects(
        weeks.put(screen, ONE, [0, "g00", 3], [`S:${fair}`]), // what Redo saves
        says("That special event was not found. It may have been deleted.")
      );
      assert.deepEqual(await weeks.row(screen, ONE, 0, "g00"), before);
    });
  }
});

describe("match setup with a special event in a cell", () => {
  it("says a special event deleted from setup is gone from the cell", async () => {
    await weeks.start("Manual", ONE);
    const fair = await added("SpecialEvent", { Name: "Carnival" });
    await weeks.put("Manual", ONE, [0, "g00", 1], [`S:${fair}`]);
    assert.equal(
      (await weeks.days("Manual", ONE))?.[0]?.items.find(
        ({ kind }) => kind === "S"
      )?.name,
      "Carnival"
    );
    const lines = async (): Promise<string[]> =>
      (
        (await ask("SetupMatchController.getSetupChanges", {
          scheduleId: weeks.draft("Manual", ONE)
        })) as { changes: { lines: { reason: string | null }[] }[] }
      ).changes.flatMap(({ lines: some }) =>
        some.map(({ reason }) => reason ?? "")
      );
    assert.deepEqual(await lines(), []);
    await weeks.setup({ do: "delete", kind: "specialEvents", id: fair });
    assert.deepEqual(await lines(), ["Deleted from setup"]);
  });
});

describe("match setup with a special day in a cell", () => {
  it("says one deleted from setup is gone, and says nothing of one still there", async () => {
    await weeks.start("Manual", ONE);
    const zoo = await added("SpecialDay", { Name: "Zoo" });
    await weeks.put("Manual", ONE, [0, "g00", 1], [`D:${zoo}`]);
    const lines = async (): Promise<string[]> =>
      (
        (await ask("SetupMatchController.getSetupChanges", {
          scheduleId: weeks.draft("Manual", ONE)
        })) as { changes: { lines: { reason: string | null }[] }[] }
      ).changes.flatMap(({ lines: some }) =>
        some.map(({ reason }) => reason ?? "")
      );
    assert.deepEqual(await lines(), []);
    await weeks.setup({ do: "delete", kind: "specialDays", id: zoo });
    assert.deepEqual(await lines(), ["Deleted from setup"]);
  });
});

describe("a season read with a blank season", () => {
  it("is the season the screens open on, for Roots and for setup", async () => {
    const roots = await ask("RootsController.getTable", { seasonId: SEASON });
    const setup = await ask("SeasonSetupController.getSeasonSetupInCamp", {
      campId: "camp"
    });
    for (const blank of ["", null]) {
      assert.deepEqual(
        await ask("RootsController.getTable", { seasonId: blank }),
        roots
      );
      assert.deepEqual(
        await ask("SeasonSetupController.getSeasonSetupInCamp", {
          campId: "camp",
          seasonId: blank
        }),
        setup
      );
    }
  });
});

/** Week 1 built, as the elective seats need before a linked choice can be made. */
const build = async (): Promise<void> => {
  const week = await hereIn(weeks.camp).opened("p2", "w2");
  const saved = await weeks.camp.records.save({
    ...generated(week, 1),
    season: SEASON
  });
  assert.ok("answer" in saved);
};

describe("a guess about a linked choice", () => {
  beforeEach(build);

  it("is listed, forgotten when its periods change and not for a new name", async () => {
    const id = await linkedChoice();
    weeks.camp.keep([keptAnswer(guess(id, "periods"))]);
    assert.deepEqual(await guessesOf(), [
      { recordId: id, field: "periods", value: null }
    ]);
    await linkedChoice({ id, name: "Bows", seenName: "Archery All Week" });
    assert.equal((await guessesOf()).length, 1, "a new name changes no period");
    // A period the set has since left, taken off again, is a change of its periods.
    const [held] = weeks.camp.kept("linkedChoices");
    assert.ok(held);
    const friday = { weekday: "Friday" as const, timeBlock: "b0" };
    weeks.camp.keep([
      {
        kind: "linkedChoices",
        id,
        row: { ...held, periods: [...held.periods, friday] }
      }
    ]);
    await linkedChoice({
      id,
      periodsOff: [{ weekday: "Friday", blockId: "b0" }]
    });
    assert.deepEqual(await guessesOf(), []);
    const [row] = weeks.camp.kept("learned");
    assert.equal(row?.inBin, true);
    assert.equal(weeks.camp.kept("learnedEvents").length, 1);
  });

  it("is forgotten when a period of the same day at another time goes, and not when they only come in another order", async () => {
    const id = await linkedChoice();
    const [held] = weeks.camp.kept("linkedChoices");
    assert.ok(held);
    const wednesday = { weekday: "Wednesday" as const, timeBlock: "b0" };
    const [first] = held.periods;
    assert.ok(first);
    const both = { ...held, periods: [first, wednesday] };
    weeks.camp.keep([keptAnswer(guess(id, "periods"))]);
    const done = (before: typeof both, after: typeof both) => ({
      before: {} as never,
      after: {} as never,
      rows: [],
      picked: [],
      linked: { before: [before], after: [after] }
    });
    const reordered = { ...both, periods: [wednesday, first] };
    assert.deepEqual(weeks.camp.alongside(done(both, reordered)), []);
    const [bin] = weeks.camp.alongside(
      done(both, { ...both, periods: [first] })
    );
    assert.equal(bin?.kind, "learned");
    // The same day at another time is another period.
    const [moved] = weeks.camp.alongside(
      done({ ...both, periods: [first] }, { ...both, periods: [wednesday] })
    );
    assert.equal(moved?.kind, "learned");
  });

  it("is marked as looking right in the open season, and not for a record there is none of", async () => {
    const id = await linkedChoice();
    weeks.camp.keep([keptAnswer(guess(id, "periods"))]);
    assert.equal((await guessesOf()).length, 1);
    await ask("SetupGuessesController.confirmGuess", {
      recordId: id,
      field: "periods"
    });
    assert.deepEqual(await guessesOf(), []);
    assert.equal(weeks.camp.kept("learned")[0]?.inBin, true);
    await assert.rejects(
      ask("SetupGuessesController.confirmGuess", {
        recordId: "not-a-record",
        field: "periods"
      }),
      NOT_FOUND
    );
  });

  it("is marked as looking right in an older season, once a copy is the one the screens open on", async () => {
    const id = await linkedChoice();
    weeks.camp.keep([keptAnswer(guess(id, "periods"))]);
    await ask("SeasonSetupController.copySeason", {
      seasonId: SEASON,
      newName: "Next",
      newStartDate: "2031-06-23"
    });
    await ask("SetupGuessesController.confirmGuess", {
      recordId: id,
      field: "periods"
    });
    assert.equal(weeks.camp.kept("learned")[0]?.inBin, true);
  });

  it("is among what deleting its season takes", async () => {
    await linkedChoice();
    const asked = await ask("SeasonSetupController.deletePreview", {
      recordId: SEASON
    });
    assert.match(JSON.stringify(asked), /1 linked choice/i);
  });

  it("is no longer listed once its linked choice is deleted", async () => {
    const id = await linkedChoice();
    weeks.camp.keep([keptAnswer(guess(id, "periods"))]);
    await ask("SeasonSetupController.deleteRecord", { recordId: id });
    assert.deepEqual(await guessesOf(), []);
  });

  it("stays with the old season when the season is copied, and the copy has none", async () => {
    const id = await linkedChoice();
    weeks.camp.keep([keptAnswer(guess(id, "periods"))]);
    const copy = (await ask("SeasonSetupController.copySeason", {
      seasonId: SEASON,
      newName: "Next",
      newStartDate: "2031-06-23"
    })) as string;
    // The copy is the season the screens open on, and nothing is guessed about its records.
    assert.deepEqual(await guessesOf(), []);
    // What the camp learned lists every season's, so the old one's guess still stands.
    const learnedNow = (await ask("LearnedController.getLearned", {
      campId: "camp"
    })) as { question: string }[];
    assert.deepEqual(
      learnedNow.map(({ question }) => question.split("|").at(-1)),
      [id]
    );
    const [copied] = (await weeks.camp.setup(copy)).electiveSets;
    assert.ok(copied);
    assert.equal(weeks.camp.kept("linkedChoices").length, 2);
    assert.notEqual(SET, copied.id);
  });
});

const preview = async (recordId: string): Promise<{ refusal: string | null }> =>
  (await ask("SeasonSetupController.deletePreview", { recordId })) as {
    refusal: string | null;
  };

describe("what keeps a row of setup from being deleted", () => {
  beforeEach(build);

  it("names a place's activities and its special event in one refusal, in Apex's order", async () => {
    const [location] = (await weeks.camp.setup(OPEN_SEASON)).locations;
    assert.ok(location);
    await added("SpecialEvent", { Name: "Carnival", Location__c: location.id });
    const { refusal } = await preview(location.id);
    assert.equal(
      refusal,
      'This can\'t be deleted yet: "Arts & Crafts", "Woodshop" happen here, and "Carnival" happens here. First choose another location for those activities and choose another location for that special event, then delete it.'
    );
  });

  it("names what a time block starts and the linked choice that sits at it, the electives' part last", async () => {
    const id = await linkedChoice();
    const [lunch] = (await weeks.camp.setup(OPEN_SEASON)).fixedActivities;
    assert.ok(lunch?.timeBlock);
    const [held] = weeks.camp.kept("linkedChoices");
    assert.ok(held);
    // A set time starts in this time block, and the linked choice sits in it too.
    weeks.camp.keep([
      {
        kind: "linkedChoices",
        id,
        row: {
          ...held,
          periods: [
            ...held.periods,
            { weekday: "Monday" as const, timeBlock: lunch.timeBlock }
          ]
        }
      }
    ]);
    const { refusal } = await preview(lunch.timeBlock);
    assert.equal(
      refusal,
      `This can't be deleted yet: "${lunch.name}" starts in it. First choose another time block for it, then delete it. Also, it is a time block of "Archery All Week". First take it out of that linked choice, then delete it.`
    );
  });
});

describe("an archived season", () => {
  beforeEach(build);

  it("takes no special day on a week, no linked choice and no delete", async () => {
    const zoo = await added("SpecialDay", { Name: "Zoo" });
    const id = await linkedChoice();
    await ask("SeasonArchive.archive", { seasonId: SEASON });
    const archived = (error: unknown): boolean => {
      const { body } = error as { body: { message: string } };
      assert.match(body.message, /archived/);
      return true;
    };
    await assert.rejects(place("putOnDay", zoo, "Tuesday"), archived);
    await assert.rejects(
      linkedChoice({ id, name: "Bows", seenName: "Archery All Week" }),
      archived
    );
    assert.equal((await preview(zoo)).refusal?.includes("archived"), true);
    assert.deepEqual(await dates(), []);
  });
});

describe("a save of setup from special days", () => {
  it("forgets the guess it changed, in the same step as it places the day", async () => {
    const [activity] = (await weeks.camp.setup(OPEN_SEASON)).activities;
    assert.ok(activity);
    weeks.camp.keep([keptAnswer(guess(activity.id, "often"))]);
    const zoo = await added("SpecialDay", { Name: "Zoo" });
    await place("putOnDay", zoo, "Tuesday");
    assert.equal(
      (await guessesOf()).length,
      1,
      "placing a day changes no guess"
    );
    await weeks.camp.changeSetup(
      () => ({
        rows: [
          {
            do: "change",
            kind: "activities",
            row: { ...activity, timesPerWeekMax: 9 }
          },
          {
            do: "add",
            kind: "specialDates",
            row: {
              id: "d9",
              week: ONE,
              day: "Thursday",
              specialDay: zoo,
              specialEvent: null
            }
          }
        ]
      }),
      { of: OPEN_SEASON }
    );
    assert.deepEqual(await guessesOf(), []);
    assert.equal(weeks.camp.kept("learned")[0]?.inBin, true);
  });
});

interface Built {
  readonly scheduleId: string | null;
  readonly revision: string;
  readonly days: readonly {
    readonly dateValue: string;
    readonly items: readonly {
      kind: string;
      id: string | null;
      name: string;
    }[];
    readonly rows: readonly string[];
    readonly blocks: readonly { id: string }[];
    readonly groups: readonly { id: string }[];
    readonly locks: readonly string[];
  }[];
}

for (const { key } of trialCamps()) {
  describe(`Start over in the ${key} camp`, () => {
    it("clears the locks with the activities, and leaves the set times", async () => {
      const camp = campInThisTab(fileOf(campWithTimes(key)), tab());
      answerWith(doorOver(camp));
      const setup = await camp.setup(OPEN_SEASON);
      const week = {
        programId: setup.programs[0]?.id,
        weekId: setup.weeks[0]?.id
      };
      const inputs = (): Promise<Built> =>
        ask("GeneratedScheduleController.getInputs", week) as Promise<Built>;
      const save = async (action: string, days: Built["days"], more: object) =>
        (await ask("GeneratedScheduleController.saveWeek", {
          request: {
            ...week,
            scheduleId: (await inputs()).scheduleId,
            revision: (await inputs()).revision,
            action,
            option: 1,
            days: days.map(({ dateValue, items, rows }) => ({
              dateValue,
              items: items.map(({ kind, id, name }) => ({ kind, id, name })),
              rows
            })),
            engineNotes: null,
            ...more
          }
        })) as { conflict?: boolean };
      const blank = await inputs();
      assert.equal((await save("Generate", blank.days, {})).conflict, false);
      // An activity put by hand on Generated Schedule is locked where it lands.
      const at = (await inputs()).days[0];
      assert.ok(at?.groups[0] && at.blocks[0]);
      let placed = false;
      for (const { id } of setup.activities) {
        try {
          await ask("GeneratedScheduleController.saveSlots", {
            request: {
              scheduleId: `generated-${String(week.programId)}-${String(week.weekId)}`,
              revision: (await inputs()).revision,
              edits: [
                {
                  runs: [
                    {
                      day: at.dateValue,
                      groupId: at.groups[0].id,
                      firstBlockId: at.blocks[0].id,
                      blockIds: [at.blocks[0].id],
                      before: [""],
                      after: [`A:${id}`],
                      locksBefore: [""]
                    }
                  ]
                }
              ],
              engineNotes: null
            }
          });
          placed = true;
          break;
        } catch {
          // Another activity may fit this camp's cell.
        }
      }
      assert.ok(placed, "an activity was put by hand");
      // Lock the first cell that is Open, as the editor does.
      const first = (await inputs()).days[0];
      assert.ok(first);
      const block = first.blocks.find(
        (_, b) => first.rows[0]?.split(",")[b] === ""
      );
      assert.ok(block && first.groups[0]);
      await ask("GeneratedScheduleController.setLocks", {
        scheduleId: `generated-${String(week.programId)}-${String(week.weekId)}`,
        changes: [
          {
            action: "Lock",
            dateValue: first.dateValue,
            groupId: first.groups[0].id,
            blockId: block.id
          }
        ],
        revision: (await inputs()).revision
      });
      assert.ok(
        (await inputs()).days.some(({ locks }) =>
          locks.some((row) => row.includes("1"))
        ),
        "a cell is locked"
      );
      // Start over, as its screen sends it: no activity and no lock.
      const now = (await inputs()).days;
      const done = await save(
        "StartOver",
        now.map(({ items, rows, ...day }) => {
          const kept = items.filter(({ kind }) => kind !== "A");
          let isOut = false;
          return {
            ...day,
            items: kept,
            rows: rows.map((row) =>
              row
                .split(",")
                .map((cell) => {
                  const item = items[Number(cell) - 1];
                  isOut = cell === "^" ? isOut : item?.kind === "A";
                  return isOut || item === undefined
                    ? cell === "^" && !isOut
                      ? "^"
                      : ""
                    : String(kept.indexOf(item) + 1);
                })
                .join(",")
            )
          };
        }),
        { option: 4 }
      );
      assert.equal(done.conflict, false);
      assert.ok(
        (await inputs()).days.every(({ locks }) =>
          locks.every((row) => !row.includes("1"))
        ),
        "no lock is left"
      );
    });
  });
}

const NOT_FOUND = (error: unknown): boolean => {
  const { body } = error as { body: { message: string } };
  assert.match(body.message, /not found|wasn't found/);
  return true;
};

describe("a season a screen sent blank", () => {
  it("is no season: refused as one not found, never the one the screens open on", async () => {
    for (const blank of ["", null, undefined, "   "]) {
      await assert.rejects(weeks.camp.setup(blank), NOT_FOUND);
      await assert.rejects(
        weeks.camp.changeSetup(() => ({ rows: [] }), { of: blank }),
        NOT_FOUND
      );
    }
    await assert.rejects(
      ask("SeasonSetupController.getSeasonSetupInCamp", {
        campId: "camp",
        seasonId: "  "
      }),
      NOT_FOUND
    );
    // The setup read of Apex, which takes none, is the season the screens open on.
    const read = (await ask("SeasonSetupController.getSeasonSetupInCamp", {
      campId: "camp"
    })) as { season: { Id: string } };
    assert.ok(read.season);
    await assert.rejects(
      ask("SeasonSetupController.copySeason", {
        seasonId: "",
        newName: "Next",
        newStartDate: "2031-06-23"
      }),
      NOT_FOUND
    );
  });
});

describe("a change to a record of an older season", () => {
  beforeEach(build);

  it("forgets that season's guess, read before and after in its own season, and leaves the open season's", async () => {
    const [activity] = (await weeks.camp.setup(OPEN_SEASON)).activities;
    assert.ok(activity);
    weeks.camp.keep([keptAnswer(guess(activity.id, "often"))]);
    const copy = (await ask("SeasonSetupController.copySeason", {
      seasonId: SEASON,
      newName: "Next",
      newStartDate: "2031-06-23"
    })) as string;
    assert.equal((await weeks.camp.setup(OPEN_SEASON)).season.id, copy);
    // The copy's own activity is another record: changing it forgets nothing of the older one.
    const [theirs] = (await weeks.camp.setup(copy)).activities;
    assert.ok(theirs);
    await weeks.camp.changeSetup(
      () => ({
        rows: [
          {
            do: "change",
            kind: "activities",
            row: { ...theirs, timesPerWeekMax: 9 }
          }
        ]
      }),
      { of: copy }
    );
    assert.equal(weeks.camp.kept("learned")[0]?.inBin, false);
    // The older season's, changed while the open season is the copy.
    await weeks.camp.changeSetup(
      () => ({
        rows: [
          {
            do: "change",
            kind: "activities",
            row: { ...activity, timesPerWeekMax: 9 }
          }
        ]
      }),
      { of: SEASON }
    );
    assert.equal(weeks.camp.kept("learned")[0]?.inBin, true);
  });
});
