/**
 * The door that answers today's screens' Apex calls (app/door/), asked as a screen asks it.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type { AskCore } from "../../screens/records/in-browser.ts";
import { appCamp } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  FAMILIES,
  fileOf,
  FILES,
  hereIn,
  tab
} from "./app-doors.ts";
import { appModules } from "./app-modules.ts";
import { generated } from "./engine.ts";

const LWC = path.resolve(
  import.meta.dirname,
  "../../force-app/main/default/lwc"
);
const { stepsShown } = await appModules();

const MEDIUM = fileOf(appCamp("medium"));
const open = (
  storage: Storage,
  camp = MEDIUM,
  askCore?: AskCore
): CampInTab => {
  const here = campInThisTab(camp, storage, askCore);
  answerWith(doorOver(here));
  return here;
};
const rename = (name: string, seen: string, more?: object): Promise<unknown> =>
  ask("SetupTablesController.saveRow", {
    record: { sobjectType: "Group__c", Id: "g00", Name: name },
    seen: { Name: seen },
    ...more
  });
const setupText = async (): Promise<string> =>
  JSON.stringify(await ask("SeasonSetupController.getSeasonSetupInCamp"));

const refused = (says: RegExp) => (error: unknown) => {
  const { ok, body } = error as {
    ok: boolean;
    body: { message: string; exceptionType?: string };
  };
  assert.equal(ok, false);
  assert.match(body.message, says);
  assert.equal(body.exceptionType, "System.AuraHandledException");
  return true;
};

describe("today's screens' door, over the camp in this tab", () => {
  it("keeps a renamed group across a reload", async () => {
    const storage = tab();
    open(storage);
    assert.deepEqual(await rename("Acorn Owls", "Acorns"), {
      id: "g00",
      changed: []
    });
    open(storage);
    const text = await setupText();
    assert.match(text, /"Acorn Owls"/);
    assert.doesNotMatch(text, /"Acorns"/);
  });

  it("shows a name someone else changed, and writes nothing over it", async () => {
    open(tab());
    await rename("Acorn Owls", "Acorns");
    assert.deepEqual(await rename("Oak Owls", "Acorns"), {
      id: null,
      changed: ["Name"],
      theirs: { Id: "g00", Name: "Acorn Owls" }
    });
    assert.match(await setupText(), /"Acorn Owls"/);
  });

  it("refuses a blank name in Salesforce's shape", async () => {
    open(tab());
    await assert.rejects(rename("  ", "Acorns"), refused(/required is blank/));
  });

  it("names a group that was removed", async () => {
    const camp = open(tab());
    camp.keep([{ kind: "groups", id: "g00", row: null }]);
    await assert.rejects(
      rename("Acorn Owls", "Acorns"),
      refused(/^Acorns was removed\. Reload the page\.$/)
    );
  });

  it("says plainly what isn't here yet, with the call's name in the console", async (t) => {
    const { mock } = t.mock.method(console, "error", () => undefined);
    open(tab());
    // No screen makes this call, so no family will ever answer it.
    await assert.rejects(ask("MadeUpController.neverMade"), (error) => {
      assert.equal(
        (error as { body: { stackTrace: string } }).body.stackTrace,
        "MadeUpController.neverMade"
      );
      return refused(/^That isn't here yet\.$/)(error);
    });
    assert.deepEqual(mock.calls[0]?.arguments, [
      "Not answered here yet: MadeUpController.neverMade"
    ]);
  });

  it("refuses a row save holding anything it wouldn't keep, and keeps none of it", async (t) => {
    t.mock.method(console, "error", () => undefined);
    open(tab());
    const nothing = { weeksOff: [], weeksBackOn: [], seenWho: null };
    for (const more of [
      { extras: { ...nothing, weeksBackOn: ["w2"] } },
      { extras: { ...nothing, weeksOff: [{ target: "g00", week: "w2" }] } },
      { extras: { ...nothing, someday: false } },
      { someday: "too" }
    ]) {
      await assert.rejects(
        rename("Acorn Owls", "Acorns", more),
        refused(/^Nothing was saved/),
        JSON.stringify(more)
      );
    }
    for (const record of [
      { sobjectType: "Group__c", Id: "g00", Name: "Owls", SortOrder__c: 9 },
      { sobjectType: "Activity__c", Id: "a0", Name: "Swimming" },
      { sobjectType: "Group__c", Name: "Owls" }
    ]) {
      await assert.rejects(
        ask("SetupTablesController.saveRow", { record, seen: {} }),
        refused(/can only change a group's name/)
      );
    }
    assert.doesNotMatch(await setupText(), /Owls|Swimming/);
    assert.deepEqual(
      await rename("Acorn Owls", "Acorns", { extras: nothing }),
      {
        id: "g00",
        changed: []
      }
    );
  });

  it("keeps any row of setup, all or none, and tells a row the camp can't hold", async () => {
    const storage = tab();
    const camp = open(storage);
    const { activities, groups, offTimes } = await camp.setup();
    const [first] = activities;
    const [group] = groups;
    const [off] = offTimes;
    assert.ok(first && group && off);
    assert.throws(() => {
      camp.keep([
        { kind: "groups", id: group.id, row: null },
        { kind: "activities", id: first.id, row: { ...first, length: "two" } }
      ]);
    }, /can hold: activities/);
    assert.deepEqual((await camp.setup()).groups, groups);

    camp.keep([
      { kind: "activities", id: first.id, row: { ...first, length: 2 } },
      { kind: "offTimes", id: off.id, row: null },
      { kind: "groups", id: "new", row: { ...group, id: "new", name: "Owls" } }
    ]);
    const now = await open(storage).setup();
    assert.equal(now.activities.find(({ id }) => id === first.id)?.length, 2);
    assert.equal(now.offTimes.length, offTimes.length - 1);
    // In setup's order: the same sort order as the first, then by name.
    assert.deepEqual(
      now.groups.slice(0, 2).map(({ name }) => name),
      [group.name, "Owls"]
    );
  });

  it("has one file for every call a screen makes, and answers no other", (t) => {
    const made = new Set(
      readdirSync(LWC, { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".js") && !file.includes("__tests__"))
        .flatMap((file) => [
          ...readFileSync(path.join(LWC, file), "utf8").matchAll(
            /@salesforce\/apex\/([\w.]+)/g
          )
        ])
        .map(([, name = ""]) => name)
    );
    const listed = Object.values(FILES).flat() as string[];
    assert.deepEqual([...listed].sort(), [...made].sort());

    const here = hereIn(campInThisTab(MEDIUM, tab()));
    let answered = 0;
    for (const [file, family] of Object.entries(FAMILIES)) {
      const own: readonly string[] = FILES[file as keyof typeof FILES];
      const answers = Object.keys(family(here).answers);
      answered += answers.length;
      assert.deepEqual(
        answers.filter((call) => !own.includes(call)),
        [],
        `${file}.ts answers a call table.ts doesn't give it`
      );
      t.diagnostic(
        `${file}: ${String(answers.length)} of ${String(own.length)} answered`
      );
    }
    t.diagnostic(`${String(answered)} of ${String(listed.length)} in all`);
  });

  it("says no answer came, not what is wrong, when the camp doesn't come", async () => {
    open(tab(), "data:application/json,{}");
    await assert.rejects(ask("SeasonSetupController.getSeasons"), (error) => {
      const { body } = error as { body: Record<string, unknown> };
      assert.deepEqual(body, { message: "Disconnected or Canceled" });
      return true;
    });
  });

  it("gets started with a step only once every call it needs is answered", () => {
    const all = Object.values(FILES).flat() as string[];
    const without = (...calls: string[]) =>
      stepsShown(all.filter((call) => !calls.includes(call)));
    // Giving people access is a Salesforce admin's: never here.
    assert.deepEqual(without(), [
      "sample",
      "season",
      "week",
      "electives",
      "publish"
    ]);
    assert.deepEqual(stepsShown([]), []);
    assert.deepEqual(without("GeneratedScheduleController.publish"), [
      "sample",
      "season",
      "week",
      "electives"
    ]);
    assert.deepEqual(without("ImportController.saveSetup"), [
      "week",
      "electives",
      "publish"
    ]);
    assert.deepEqual(
      without(
        "ElectiveSeatsController.finalizeRun",
        "GeneratedScheduleController.saveWeek"
      ),
      ["sample", "season", "publish"]
    );
  });

  describe("a week", () => {
    const WEEK = { programId: "p2", weekId: "w2" };
    interface Inputs {
      readonly revision: string;
      readonly option: number | null;
      readonly days: readonly { readonly rows: string[] }[];
    }
    const inputs = async (): Promise<Inputs> =>
      (await ask("GeneratedScheduleController.getInputs", WEEK)) as Inputs;
    const save = async (
      camp: CampInTab,
      revision: string,
      more?: object
    ): Promise<unknown> => {
      const week = await hereIn(camp).opened();
      const built = generated(week, 1);
      return ask("GeneratedScheduleController.saveWeek", {
        request: {
          ...WEEK,
          revision,
          scheduleId: null,
          action: "Generate",
          option: 1,
          days: built.days.map(({ date, ...day }) => ({
            ...day,
            dateValue: date
          })),
          engineNotes: JSON.stringify(built.notes),
          ...more
        }
      });
    };
    const conflict = async (answer: Promise<unknown>): Promise<string> => {
      const { conflict, message } = (await answer) as {
        conflict: boolean;
        message: string;
      };
      assert.equal(conflict, true);
      return message;
    };

    it("is built, is on Roots as it is, and is there after a reload", async () => {
      const storage = tab();
      const camp = open(storage);
      const roots = async () =>
        (await ask("RootsController.getTable")) as {
          builtWeekIds: string[];
          generated: {
            groups: string[];
            rows: {
              startTime: string;
              fixed: string | null;
              cells: { name: string; locked: boolean }[];
            }[];
          } | null;
        };
      assert.deepEqual((await roots()).builtWeekIds, []);
      assert.equal((await roots()).generated, null);
      const saved = (await save(camp, (await inputs()).revision)) as {
        scheduleId: string;
        locks: object[];
      };
      assert.deepEqual(saved.locks[0], {
        dateValue: "2026-07-06",
        groupId: "g00",
        blockId: "b1"
      });
      open(storage);
      const { builtWeekIds, generated } = await roots();
      assert.deepEqual(builtWeekIds, ["w2"]);
      assert.deepEqual(generated?.groups.slice(0, 2), ["Acorns", "Badgers"]);
      assert.equal(generated.rows[0]?.startTime, "08:00");
      assert.deepEqual(generated.rows[1]?.cells[0], {
        name: "Swim",
        locked: true
      });
      const { schedules } = (await ask(
        "SeasonSetupController.getSeasonSetupInCamp"
      )) as { schedules: object[] };
      assert.deepEqual(schedules, [
        {
          Id: saved.scheduleId,
          Program__c: "p2",
          Week__c: "w2",
          Status__c: "Draft",
          Origin__c: "Generated"
        }
      ]);
    });

    it("is never replaced by a build that keeps it as a version first, or by a beaten save", async () => {
      const camp = open(tab());
      const { revision } = await inputs();
      await save(camp, revision);
      const built = await inputs();
      for (const action of ["Rebuild", "TryAnother", "StartOver"]) {
        await assert.rejects(
          save(camp, built.revision, { action, option: 2, engineNotes: null }),
          refused(/can't keep versions yet/)
        );
      }
      // Another tab of thought: made from the week as it was before.
      assert.match(
        await conflict(save(camp, revision, { option: 2 })),
        /^Someone else changed this schedule/
      );
      assert.deepEqual(await inputs(), built);
    });

    it("keeps no build that moves what is locked, and none while the core can't be asked", async () => {
      const storage = tab();
      const camp = open(storage);
      const { revision, days } = await inputs();
      // The week as it is built, but for its one locked cell, left Open.
      const week = await hereIn(camp).opened();
      const moved = generated(week, 1).days.map(({ date, ...day }, d) => ({
        ...day,
        dateValue: date,
        rows: day.rows.map((row, g) => {
          const locks = week.schedule.days[d]?.locks[g]?.split(",") ?? [];
          let isLocked = false;
          return row
            .split(",")
            .map((cell, b) => {
              isLocked = cell === "^" ? isLocked : locks[b] === "1";
              return isLocked ? "" : cell;
            })
            .join(",");
        })
      }));
      await assert.rejects(
        save(camp, revision, { days: moved, engineNotes: null }),
        refused(/^That didn't work, and nothing was changed/)
      );
      const without = open(storage, MEDIUM, () =>
        Promise.reject(new Error("the core didn't come"))
      );
      await assert.rejects(save(without, revision), { status: 0 });
      assert.deepEqual((await inputs()).days, days);
      assert.equal((await inputs()).option, null);
      // Once it can be, the same build is kept.
      await save(open(storage), revision);
      assert.equal((await inputs()).option, 1);
    });

    it("refuses a build holding anything it wouldn't keep", async (t) => {
      t.mock.method(console, "error", () => undefined);
      const camp = open(tab());
      await assert.rejects(
        save(camp, (await inputs()).revision, { clearedLocks: ["g00"] }),
        refused(/^Nothing was saved/)
      );
      assert.equal((await inputs()).option, null);
    });

    it("says what changed in setup since it was opened, and since it was built", async () => {
      const camp = open(tab());
      const { revision } = await inputs();
      const changes = async (): Promise<string | null> =>
        (
          (await ask("SetupMatchController.getSetupChanges", {
            scheduleId: "generated-draft"
          })) as { problem: string | null }
        ).problem;
      await rename("Acorn Owls", "Acorns");
      assert.equal(
        await conflict(save(camp, revision)),
        "Acorn Owls changed since you opened this Session. Open it again, then generate."
      );
      await save(camp, (await inputs()).revision);
      assert.equal(await changes(), null);
      // The week says names as they are now, so a name alone is no difference.
      await rename("Oak Owls", "Acorn Owls");
      assert.equal(await changes(), null);

      const { activities, offTimes } = await camp.setup();
      const [swim] = activities;
      const [off] = offTimes;
      assert.ok(swim && off);
      camp.keep([
        { kind: "activities", id: swim.id, row: { ...swim, length: 2 } },
        {
          kind: "offTimes",
          id: "ot5",
          row: { ...off, id: "ot5", activity: "a3" }
        }
      ]);
      assert.match(
        (await changes()) ?? "",
        /^Shoresh can't compare this Session .* made: Swim, Dance\.$/
      );
      // Back as it was: no difference.
      camp.keep([
        { kind: "activities", id: swim.id, row: swim },
        { kind: "offTimes", id: "ot5", row: null }
      ]);
      assert.equal(await changes(), null);
    });

    it("is found by its schedule's id, whichever family made it", async () => {
      const camp = open(tab());
      const here = hereIn(camp);
      const { schedule } = await here.opened();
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
            name: null,
            revision: 3,
            option: null,
            notes: null,
            days: schedule.days.slice(0, 1)
          }
        }
      ]);
      const found = await here.ofSchedule("by-hand");
      assert.equal(found.schedule.days.length, 1);
      assert.equal(found.seen, "3");
      const { manual, generated } = (await ask("RootsController.getTable")) as {
        manual: { groups: string[] } | null;
        generated: null;
      };
      assert.equal(manual?.groups[0], "Acorns");
      assert.equal(generated, null);
      await assert.rejects(
        here.ofSchedule("generated-draft"),
        refused(/wasn't found/)
      );
    });
  });
});
