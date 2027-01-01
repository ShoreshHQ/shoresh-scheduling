/**
 * The app's Generated Schedule builds with the Rust core (app/core). It must be the week today's
 * JavaScript engine builds from the very same input: the made-up camps as the app's own door and
 * screens hand them over, on several options, with days named and numbered, and filling only the open
 * cells. (Every rulebook week, asked of the core itself: live-core.test.ts.)
 */
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { asFile, campWithTimes, type Camp } from "../app/camps.ts";
import { TEEN_ROWS, withRows } from "../app/camps/two-programs.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { replyTo } from "./engine.ts";
import { withSalesforceIds } from "./sf-ids.ts";
import type { DayView } from "./app-weeks.ts";
import { appModules, type AppModules } from "./app-modules.ts";
import { todays, type Todays } from "./todays.ts";

const numbered = (camp: Camp, numberedDays: boolean): Camp => ({
  ...camp,
  season: { ...camp.season, numberedDays }
});

describe("the app's weeks, built by the Rust core", () => {
  let js: Todays;
  let app: AppModules;
  const asked = async (input: object): Promise<object> => {
    const week = app.weekIn(replyTo(await app.requestFor(input)), input);
    assert.ok(week, "the core refused it");
    return week;
  };
  before(async () => {
    js = await todays();
    app = await appModules();
  });

  for (const { key } of trialCamps()) {
    // Its set times go through with it.
    const camp = withSalesforceIds(campWithTimes(key)) as Camp;
    it(`say on the ${key} camp what today's says as it builds`, async () => {
      const input = await app.inputOf(camp, 1);
      const request = await app.requestFor(input);
      const { answer } = JSON.parse(
        replyTo(request.replace('"generate"', '"progress"'))
      ) as { answer: unknown[] };
      assert.ok(answer.length > 20, String(answer.length));
      assert.deepEqual(answer, app.stepsOf(input));
    });

    for (const [days, isNumbered] of [
      ["named", false],
      ["numbered", true]
    ] as const) {
      for (const option of [1, 2, 3]) {
        it(`are today's on the ${key} camp, option ${String(option)}, its days ${days}`, async (t) => {
          const input = await app.inputOf(numbered(camp, isNumbered), option);
          // What a screen sets for its season before it builds (c/importEngine nameDaysFor).
          const dayNaming = isNumbered
            ? { numbered: true, firstDay: input["firstDay"] }
            : null;
          const theirs = (from: object): { ok: boolean } =>
            js.inSeason({ dayNaming }, () => js.generateWeek(from)) as {
              ok: boolean;
            };
          const week = theirs(input);
          assert.equal(week.ok, true);
          const ours = await asked(input);
          assert.equal(js.canonical(ours), js.canonical(week));
          if (option === 1 && isNumbered === camp.season.numberedDays) {
            // The camp as it is, opened first: no cell left open, as on the preview's page. (`total`
            // counts the hours a group isn't here too.)
            const { cells, openCells } = ours as {
              cells: { filled: number };
              openCells: unknown[];
            };
            t.diagnostic(`${key}: ${String(cells.filled)} filled`);
            assert.deepEqual(openCells, []);
            // Kept for a rainy day, it is in no built week.
            assert.equal(js.canonical(ours).includes("Board Games"), false);
          }
          if (key === "medium") {
            assert.equal(/\bDay [1-5]\b/.test(js.canonical(ours)), isNumbered);
          }
          // Then only the open cells, over that week.
          const more = {
            ...input,
            days: (ours as { days: object }).days,
            mode: "fillOpen"
          };
          assert.equal(
            js.canonical(await asked(more)),
            js.canonical(theirs(more))
          );
        });
      }
    }
  }

  it("leave a day a special day replaces as it is, and build the rest", async () => {
    const camp = numbered(
      withSalesforceIds(campWithTimes("medium")) as Camp,
      false
    );
    const replaced = "2026-07-07";
    const input = await app.inputOf({ ...camp, replacedDates: [replaced] }, 1);
    assert.deepEqual(input["replacedDates"], [replaced]);
    const ours = (await asked(input)) as { days: { dateValue: string }[] };
    assert.equal(
      js.canonical(ours),
      js.canonical(
        js.inSeason({ dayNaming: null }, () => js.generateWeek(input))
      )
    );
    const { days } = input as unknown as { days: { dateValue: string }[] };
    const on = (all: { dateValue: string }[], date: string): string =>
      js.canonical(all.find(({ dateValue }) => dateValue === date) as object);
    assert.equal(on(ours.days, replaced), on(days, replaced));
    assert.notEqual(on(ours.days, "2026-07-08"), on(days, "2026-07-08"));
  });

  it("keep out of a place another program fills, as today's do", async () => {
    const camp = numbered(campWithTimes("medium"), false);
    const file = asFile(camp);
    const input = await app.inputOver(
      camp,
      { ...file, camp: withRows(file.camp, TEEN_ROWS) },
      (request) => Promise.resolve(replyTo(request)),
      1
    );
    assert.deepEqual(input["otherPrograms"], [
      {
        date: "2026-07-06",
        startTime: "08:30",
        endTime: "09:15",
        locationId: "loc3",
        activityId: null,
        groups: 3,
        names: ["Teen Swim"]
      }
    ]);
    const ours = (await asked(input)) as { days: DayView[] };
    assert.equal(
      js.canonical(ours),
      js.canonical(
        js.inSeason({ dayNaming: null }, () => js.generateWeek(input))
      )
    );
    /** How many bunks are at the Lake Dock on Monday in Periods 1 and 2, which the Teens' time cuts across. */
    const atTheDock = ({ days }: { days: DayView[] }): number => {
      const [monday] = days;
      assert.ok(monday);
      return monday.rows
        .flatMap((row, g) =>
          // The camp comes with a person's own lock there, which stays (LOCK-4.3).
          monday.groups[g]?.id === "g00" ? [] : row.split(",").slice(0, 2)
        )
        .filter((cell) =>
          ["a0", "a4"].includes(monday.items[Number(cell) - 1]?.id ?? "")
        ).length;
    };
    assert.equal(atTheDock(ours), 0);
    const alone = (await asked(await app.inputOf(camp, 1))) as {
      days: DayView[];
    };
    assert.notEqual(atTheDock(alone), 0);
  });

  it("say when they are emptier than the imported week, or it no longer matches, as today's do (GEN-8.19)", async () => {
    const camp = numbered(
      withSalesforceIds(campWithTimes("medium")) as Camp,
      false
    );
    const { days: full } = (await asked(await app.inputOf(camp, 1))) as {
      days: { groups: unknown[]; rows: string[] }[];
    };
    const oneGroupFewer = full.map((day) => ({
      ...day,
      groups: day.groups.slice(1),
      rows: day.rows.slice(1)
    }));
    // This year all but three activities are off that week, so last year's can't all be placed.
    const input = await app.inputOf(
      {
        ...camp,
        weekExceptions: [
          ...camp.weekExceptions,
          ...camp.activities.slice(3).map(({ id }, i) => ({
            id: `off${String(i)}`,
            activity: id,
            location: null,
            group: null,
            fixedActivity: null,
            recurringActivity: null
          }))
        ]
      },
      1
    );
    for (const [imported, said] of [
      [
        full,
        /^This Session has \d+ cells filled; the imported Session \("Last summer"\) has \d+\.$/
      ],
      [
        oneGroupFewer,
        /^The imported Session \("Last summer"\) no longer matches this Session's days, /
      ]
    ] as const) {
      const held = { ...input, imported, importedName: "Last summer" };
      const ours = (await asked(held)) as { floor: { reason: string } };
      assert.match(ours.floor.reason, said);
      assert.equal(
        js.canonical(ours),
        js.canonical(
          js.inSeason({ dayNaming: null }, () => js.generateWeek(held))
        )
      );
    }
  });

  it("keep a cell changed by hand, as the screen's locks name it beside the locked ones", async () => {
    const camp = campWithTimes("medium");
    const [monday, ...rest] = camp.schedule.days;
    assert.ok(monday);
    const marks = ["2,1,3,,,", ...monday.locks.slice(1).map(() => ",,,,,")];
    const input = await app.inputOf(
      {
        ...camp,
        schedule: {
          ...camp.schedule,
          days: [{ ...monday, locks: marks }, ...rest]
        }
      },
      1
    );
    const locksIn = (from: { locks?: unknown }): string[] =>
      (from.locks as { date: string; groupId: string; blockId: string }[])
        .filter(({ date }) => date === "2026-07-06")
        .map(({ groupId, blockId }) => `${groupId} ${blockId}`);
    const kept = ["g00 b0", "g00 b1", "g00 b2"];
    assert.deepEqual(locksIn(input), kept);
    const request = JSON.parse(await app.requestFor(input)) as {
      camp: object;
    };
    assert.deepEqual(locksIn(request.camp), kept);
  });

  it("stops at what changes a week and isn't sent to the core yet", async () => {
    const input = await app.inputOf(campWithTimes("medium"), 1);
    await assert.rejects(
      app.requestFor({
        ...input,
        somethingNew: [{ dateValue: "2026-07-06" }]
      }),
      /isn't sent this yet: somethingNew$/
    );
  });

  it("are none when the core refuses", () => {
    const failure = { kind: "refused", problem: { says: "idNotText" } };
    assert.equal(app.weekIn(JSON.stringify({ failure }), { days: [] }), null);
  });
});
