/**
 * Versions and publishing on the app's page (app/door/versions.ts), asked as today's screens ask. What
 * is expected is what the Apex tests expect: ManualVersionsTest, GeneratedVersionsTest,
 * SchedulePublishTest, GeneratedPublishTest, PublishedChangesTest and SchedulesTest.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Day } from "../../screens/records/records.ts";
import { campWithTimes, type Camp } from "../app/camps.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import { LIST_KINDS, type RowChange } from "../../screens/records/setup.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  hereIn,
  tab,
  OPEN_SEASON,
  withoutSeats,
  refusedWith,
  openCamp
} from "./app-doors.ts";

const CAMP = campWithTimes("medium");
const WEEK = { programId: "p2", weekId: "w2" };
const DRAFT = "generated-p2-w2";
const MONDAY = "2026-07-06";

interface Row {
  readonly id: string;
  readonly name: string;
  readonly origin: string;
  readonly reason: string | null;
  readonly savedAt: string | null;
  readonly publishedAt: string | null;
  readonly namedByPublish: boolean;
}
interface Ref {
  readonly id: string | null;
  readonly name: string;
  readonly gone: boolean;
}
interface DayView {
  readonly dateValue: string;
  readonly blocks: readonly Ref[];
  readonly groups: readonly Ref[];
  readonly items: readonly (Ref & { readonly kind: string })[];
  readonly rows: readonly string[];
  readonly locks: readonly string[];
}
interface Published {
  readonly id: string;
  readonly publishedAt: string;
  readonly publishedBy: null;
  readonly origin: string;
  readonly changedSince: boolean;
}
interface Inputs {
  readonly scheduleId: string | null;
  readonly revision: string;
  readonly option: number | null;
  readonly days: readonly DayView[];
  readonly published: Published | null;
  readonly engine: { readonly notes: string | null };
}
interface Preview {
  readonly revisions: string;
  readonly published: Published | null;
  readonly changes: readonly string[];
  readonly changeCount: number;
  readonly moreLines: number;
  readonly moreCount: number;
  readonly renameCount: number;
  readonly retimeCount: number;
}
interface Result {
  readonly published: Published | null;
  readonly draftChanged: boolean;
  readonly publishedChanged: boolean;
  readonly unchanged: boolean;
  readonly seatsLeft: string | null;
}
interface View {
  readonly schedule: Row;
  readonly status: string;
  readonly days: readonly DayView[];
  readonly revisions: string;
  readonly specials: object;
}

const open = (storage: Storage = tab(), camp: Camp = CAMP): CampInTab => {
  const here = openCamp(fileOf(camp), storage);
  return here;
};
const of =
  <T>(call: string) =>
  (sent: object = {}): Promise<T> =>
    ask(call, sent) as Promise<T>;
const inputs = (): Promise<Inputs> =>
  of<Inputs>("GeneratedScheduleController.getInputs")(WEEK);
const saved = (): Promise<Row[]> =>
  of<Row[]>("SchedulesController.getSavedSchedules")(WEEK);
const versions = (): Promise<Row[]> =>
  of<Row[]>("SchedulesController.getVersions")(WEEK);
const view = (scheduleId: string): Promise<View> =>
  of<View>("SchedulesController.openSchedule")({ scheduleId });

/** What each screen asks of its own draft. */
const screen = (controller: string, scheduleId: string) => {
  const call =
    <T>(name: string) =>
    (sent: object = {}): Promise<T> =>
      of<T>(`${controller}.${name}`)({ scheduleId, ...sent });
  return {
    save: (name: unknown) => call<string>("saveVersion")({ name }),
    remove: (versionId: string) => call<null>("deleteVersion")({ versionId }),
    preview: call<Preview>("previewPublish"),
    publish: (seenRevisions: unknown, seenPublishedId: string | null) =>
      call<Result>("publish")({ seenRevisions, seenPublishedId }),
    unpublish: (seenPublishedId: string | null) =>
      call<Result>("unpublish")({ seenPublishedId }),
    restore: <T = readonly string[] | null>(
      versionId: string,
      seenRevisions: unknown
    ) => call<T>("restoreVersion")({ versionId, seenRevisions })
  };
};
const generated = screen("GeneratedScheduleController", DRAFT);
const manual = screen("ManualBuildController", "by-hand");

const ARCHERY = { kind: "A", id: "a1", name: "Archery" };
/** The week as it is now, with Archery for the first group on Monday at these time blocks. */
const withArchery = (
  days: readonly DayView[],
  at: readonly number[]
): (object &
  Pick<DayView, "rows"> & {
    readonly items: readonly Omit<DayView["items"][number], "gone">[];
  })[] =>
  days.map(({ dateValue, items, rows }) => {
    const kept = items.map(({ kind, id, name }) => ({ kind, id, name }));
    if (dateValue !== MONDAY) {
      return { dateValue, items: kept, rows };
    }
    const known = kept.findIndex(({ id }) => id === "a1");
    const number = String(known === -1 ? kept.length + 1 : known + 1);
    const cells = (rows[0] ?? "")
      .split(",")
      .map((cell, b) =>
        at.includes(b) ? number : cell === number ? "" : cell
      );
    return {
      dateValue,
      items: known === -1 ? [...kept, ARCHERY] : kept,
      rows: [cells.join(","), ...rows.slice(1)]
    };
  });
interface SavedWeek {
  readonly conflict: boolean;
  readonly versionId: string | null;
  readonly revision: string;
  readonly published: Published | null;
}
/** A build, with Archery for the first group on Monday where the test says. */
const build = async (
  at: readonly number[],
  { action = "Generate", option = 1, revision = "", notes = false } = {}
): Promise<SavedWeek> => {
  const now = await inputs();
  return of<SavedWeek>("GeneratedScheduleController.saveWeek")({
    request: {
      ...WEEK,
      scheduleId: now.scheduleId,
      revision: revision || now.revision,
      action,
      option,
      days: withArchery(now.days, at),
      engineNotes: notes
        ? JSON.stringify({ v: 1, open: [], blank: [], floor: null, cut: 0 })
        : null
    }
  });
};
/** Start over, as its screen sends it: only the set times are left, and no lock. */
const startedOver = async (): Promise<SavedWeek> => {
  const now = await inputs();
  return of<SavedWeek>("GeneratedScheduleController.saveWeek")({
    request: {
      ...WEEK,
      scheduleId: now.scheduleId,
      revision: now.revision,
      action: "StartOver",
      option: 4,
      days: now.days.map(({ dateValue, items, rows }) => {
        const kept = items.filter(({ kind }) => kind !== "A");
        let isOut = false;
        return {
          dateValue,
          items: kept.map(({ kind, id, name }) => ({ kind, id, name })),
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
      engineNotes: null
    }
  });
};
const mondays = (days: readonly DayView[]): string | undefined =>
  days[0]?.rows[0];
const publishNow = async (): Promise<Published> => {
  const { revisions, published } = await generated.preview();
  const result = await generated.publish(revisions, published?.id ?? null);
  assert.ok(result.published);
  return result.published;
};
/** Changes a row of setup, as its own screens will. */
const change = async (
  camp: CampInTab,
  kind: "groups" | "timeBlocks" | "activities" | "fixedActivities",
  id: string,
  to: object
): Promise<void> => {
  await camp.changeSetup(
    (now) => {
      const row = now[kind].find((one) => one.id === id);
      return {
        rows: [{ do: "change", kind, row: { ...row, ...to } } as RowChange]
      };
    },
    { of: OPEN_SEASON }
  );
};

/** Deletes a row of setup, as its own screens do. */
const remove = (recordId: string): Promise<null> =>
  of<null>("SeasonSetupController.deleteRecord")({ recordId });
/** Takes every row out of these lists, or those `isOne` picks, so that nothing uses what they name. */
const clear = async (
  camp: CampInTab,
  kinds: readonly ("eligibilities" | "offerings" | SetTimes)[],
  isOne: (row: object) => boolean = () => true
): Promise<void> => {
  await camp.changeSetup(
    (now) => ({
      rows: kinds.flatMap((kind) =>
        now[kind]
          .filter(isOne)
          .map(({ id }) => ({ do: "delete", kind, id }) as const)
      )
    }),
    { of: OPEN_SEASON }
  );
};
type SetTimes = "fixedActivities" | "recurringActivities";
/** Built again with no Archery in it, as it is once setup has none: its item, the last, goes too. */
const rebuiltWithout = async (): Promise<SavedWeek> => {
  const { days, revision } = await inputs();
  return of<SavedWeek>("GeneratedScheduleController.saveWeek")({
    request: {
      ...WEEK,
      scheduleId: DRAFT,
      revision,
      action: "Rebuild",
      option: 1,
      days: withArchery(days, []).map((day) => ({
        ...day,
        items: day.items.filter(({ id }) => id !== "a1")
      })),
      engineNotes: null
    }
  });
};

const NOT_FOUND =
  "That schedule was not found, or you do not have access to it.";
const GONE = "That version was not found. It may have been deleted.";

/** The week's days before anyone builds it. */
const blankDays = async (camp: CampInTab): Promise<readonly Day[]> =>
  (await hereIn(camp).opened("p2", "w2")).schedule.days;
const byHand = async (camp: CampInTab, more: object = {}): Promise<object> => {
  return {
    id: "by-hand",
    program: "p2",
    week: "w2",
    status: "Draft",
    origin: "Manual",
    name: "Manual Build",
    revision: 3,
    option: null,
    notes: null,
    days: await blankDays(camp),
    ...more
  };
};
const keep = (camp: CampInTab, row: object): void => {
  const { id } = row as { id: string };
  camp.keep([{ kind: "schedules", id, row }]);
};
/** A day by hand, as Manual Build keeps one. */
const placed = (days: readonly Day[], row: string): Day[] =>
  days.map((day, d) =>
    d === 0
      ? {
          ...day,
          items: [...day.items, { kind: "A", id: "a1", name: "Archery" }],
          rows: [row, ...day.rows.slice(1)]
        }
      : day
  );

describe("versions of the generated week", () => {
  it("are saved by hand, listed newest first, and there after a reload", async () => {
    const storage = tab();
    open(storage);
    await build([0], { option: 2 });
    assert.deepEqual(await versions(), []);
    const first = await generated.save("  First try ");
    const second = await generated.save("Second");
    open(storage);
    const rows = await versions();
    assert.deepEqual(
      rows.map(({ id }) => id),
      [second, first]
    );
    const [, older] = rows;
    assert.ok(older);
    const { savedAt, ...row } = older;
    assert.deepEqual(row, {
      id: first,
      name: "First try",
      origin: "Generated",
      reason: "SavedByHand",
      publishedAt: null,
      namedByPublish: false
    });
    assert.ok(Math.abs(Date.now() - Date.parse(savedAt ?? "")) < 60_000);
    assert.deepEqual(await saved(), rows);
    for (const other of [{ programId: "p9" }, { weekId: "w9" }]) {
      assert.deepEqual(
        await ask("SchedulesController.getVersions", { ...WEEK, ...other }),
        []
      );
    }
    const { schedule, status } = await view(DRAFT);
    assert.deepEqual([schedule.name, status], ["Generated Schedule", "Draft"]);
    // The draft is as it was.
    assert.equal(mondays((await inputs()).days), "3,2,,,1,");
  });

  it("need a name of 1 to 80 letters, asked after the schedule is found", async () => {
    open();
    await assert.rejects(generated.save(""), refusedWith(NOT_FOUND));
    await build([0]);
    const id = await generated.save("x".repeat(80));
    const rename = (name: unknown, scheduleId = id): Promise<null> =>
      of<null>("SchedulesController.renameSchedule")({ scheduleId, name });
    for (const tried of [generated.save, rename]) {
      for (const blank of ["", "   ", null, undefined]) {
        await assert.rejects(
          tried(blank),
          refusedWith("Give the version a name.")
        );
      }
      await assert.rejects(
        tried("x".repeat(81)),
        refusedWith("Keep the name to 80 characters or fewer.")
      );
    }
    // The spaces around it aren't counted.
    await rename(`  ${"y".repeat(80)} `);
    await rename(" <b>Rainy</b> week ");
    assert.deepEqual(
      (await versions()).map(({ name }) => name),
      ["<b>Rainy</b> week"]
    );
    await assert.rejects(rename("", "nowhere"), refusedWith(NOT_FOUND));
  });

  it("are all listed, however many, and keep none of the engine's notes", async () => {
    const camp = open();
    await build([0], { notes: true });
    const names = ["1", "2", "3", "4", "5", "6", "7"];
    for (const name of names) {
      await generated.save(name);
    }
    assert.deepEqual(
      (await versions()).map(({ name }) => name),
      names.toReversed()
    );
    assert.ok(camp.kept("schedules").every(({ notes }) => notes === null));
  });

  it("open as they were saved, saying what is gone since", async () => {
    const camp = open();
    await build([0]);
    const id = await generated.save("First");
    await change(camp, "groups", "g00", { name: "Acorn Owls" });
    await camp.changeSetup(
      (now) => {
        // Each with the rows that are about it.
        const about = ["g01", "a1", "b2"];
        const rows = LIST_KINDS.filter((kind) => kind !== "campWords").flatMap(
          (kind) =>
            now[kind]
              .filter((row) =>
                Object.values(row).some((value) =>
                  about.includes(String(value))
                )
              )
              .map(({ id }) => ({ do: "delete", kind, id }) as const)
        );
        return { rows };
      },
      { of: OPEN_SEASON }
    );
    const { schedule, status, days, revisions, specials } = await view(id);
    assert.equal(schedule.name, "First");
    assert.equal(status, "Version");
    assert.equal(revisions, "1");
    assert.deepEqual(specials, { days: [], events: [], asPublished: false });
    const [monday] = days;
    assert.ok(monday);
    assert.equal(days.length, 5);
    assert.equal(monday.groups[0]?.name, "Acorns");
    const gone = (rows: readonly Ref[]): string[] =>
      rows.filter((one) => one.gone).map(({ name }) => name);
    assert.deepEqual(gone(monday.groups), ["Badgers"]);
    assert.deepEqual(gone(monday.blocks), ["Period 3"]);
    assert.deepEqual(gone(monday.items), ["Archery"]);
    assert.equal(monday.locks[0], ",1,,,,");
    // One only ever noted by its name was never set up, so it isn't gone: and it comes back too.
    const noted = (await blankDays(camp)).map((day) => ({
      ...day,
      items: [...day.items, { kind: "A", id: null, name: "Nature walk" }]
    }));
    const more = { id: "noted", status: "Version", origin: "Generated" };
    keep(camp, await byHand(camp, { ...more, days: noted }));
    const last = (one: DayView | undefined) => one?.items.at(-1);
    const walk = { kind: "A", id: null, name: "Nature walk", gone: false };
    assert.deepEqual(last((await view("noted")).days[0]), walk);
    await generated.restore("noted", (await inputs()).revision);
    assert.deepEqual(last((await inputs()).days[0]), walk);
    // A day with no lock says none.
    assert.deepEqual(
      days.filter(({ locks }) => locks.length > 0).length,
      CAMP.schedule.days.filter(({ locks }) => locks.join("").includes("1"))
        .length
    );
    await assert.rejects(view("nowhere"), refusedWith(NOT_FOUND));
  });

  it("come back whole, the week kept first as Before Restore", async () => {
    const storage = tab();
    open(storage);
    await build([0], { option: 2 });
    const id = await generated.save("First");
    await build([2, 3], { action: "Rebuild", option: 5, notes: true });
    const before = await inputs();
    assert.notEqual(before.engine.notes, null);
    assert.deepEqual(await generated.restore(id, before.revision), []);
    open(storage);
    const after = await inputs();
    assert.equal(mondays(after.days), "3,2,,,1,");
    assert.equal(after.option, 2);
    assert.equal(after.engine.notes, null);
    assert.notEqual(after.revision, before.revision);
    const [kept] = await versions();
    assert.ok(kept);
    assert.deepEqual(
      [kept.name, kept.reason, kept.origin],
      ["Before Restore", "AutoSaved", "Generated"]
    );
    assert.equal(mondays((await view(kept.id)).days), ",2,3,3,1,");
    // And back again, with the option it was built with.
    await generated.restore(kept.id, after.revision);
    assert.equal((await inputs()).option, 5);
  });

  it("don't come back over a week saved since it was read, nor unseen", async () => {
    open();
    await build([0]);
    const id = await generated.save("First");
    const { revision } = await inputs();
    await build([2], { action: "Rebuild" });
    for (const stale of [revision, null, undefined, ""]) {
      assert.equal(await generated.restore(id, stale), null);
    }
    assert.equal(mondays((await inputs()).days), ",2,3,,1,");
    assert.deepEqual(
      (await versions()).map(({ name }) => name),
      ["Before Rebuild", "First"]
    );
  });

  it("come back though setup was renamed meanwhile", async () => {
    const camp = open();
    await build([0]);
    const id = await generated.save("First");
    await build([2], { action: "Rebuild" });
    const { revision } = await inputs();
    await change(camp, "fixedActivities", "fix1", { name: "Picnic" });
    await change(camp, "activities", "a1", { name: "Bows" });
    assert.deepEqual(await generated.restore(id, revision), []);
    const { days } = await inputs();
    assert.equal(mondays(days), "3,2,,,1,");
    assert.deepEqual(
      days[0]?.items.map(({ name }) => name),
      ["Picnic", "Swim", "Bows"]
    );
    // Saved with the new names, it comes back too.
    const renamed = await generated.save("Renamed");
    await build([2], { action: "Rebuild" });
    assert.deepEqual(
      await generated.restore(renamed, (await inputs()).revision),
      []
    );
    assert.equal(mondays((await inputs()).days), "3,2,,,1,");
  });

  it("come back with an activity deleted since, marked so, by Undo and by Restore", async () => {
    const camp = open();
    await build([0], { option: 2 });
    const id = await generated.save("First");
    await clear(
      camp,
      ["offerings"],
      (row) => "activity" in row && row.activity === "a1"
    );
    await remove("a1");
    const goneNow = async (): Promise<string[]> =>
      (await inputs()).days
        .flatMap(({ items }) => items)
        .filter(({ gone }) => gone)
        .map(({ name }) => name);
    // The week itself keeps it, as today, until it is built again.
    assert.deepEqual(await goneNow(), ["Archery"]);
    const { versionId, revision } = await rebuiltWithout();
    assert.deepEqual(await goneNow(), []);
    assert.deepEqual(
      await of("GeneratedUndoController.undoBuild")({
        scheduleId: DRAFT,
        versionId,
        seenRevisions: revision
      }),
      []
    );
    assert.equal(mondays((await inputs()).days), "3,2,,,1,");
    assert.deepEqual(await goneNow(), ["Archery"]);
    await rebuiltWithout();
    assert.deepEqual(
      await generated.restore(id, (await inputs()).revision),
      []
    );
    assert.equal(mondays((await inputs()).days), "3,2,,,1,");
    assert.deepEqual(await goneNow(), ["Archery"]);
    // Built by a person, it still can't be: only a version brings it back.
    await rebuiltWithout();
    await assert.rejects(
      build([0], { action: "Rebuild" }),
      refusedWith("That activity was not found. It may have been deleted.")
    );
    const week = await hereIn(camp).opened("p2", "w2");
    const [day] = week.schedule.days;
    assert.ok(day);
    const byPerson = await camp.records.save({
      what: "handEdit",
      season: week.season.id,
      program: "p2",
      week: "w2",
      seen: week.seen,
      runs: [
        {
          date: day.date,
          group: day.groups[0]?.id ?? "",
          timeBlocks: [day.blocks[0]?.id ?? ""],
          before: [""],
          after: ["A:a1"],
          locked: [""],
          leaves: null
        }
      ],
      items: [{ kind: "A", id: "a1", name: "Archery" }]
    });
    assert.deepEqual(byPerson, {
      failure: {
        kind: "refused",
        problem: { says: "notSetUp", activity: "a1", kind: "A" }
      }
    });
  });

  it("are this week's alone, and never the draft", async () => {
    const camp = open();
    await build([0]);
    const { revision } = await inputs();
    keep(camp, await byHand(camp));
    keep(camp, await byHand(camp, { id: "live", status: "Published" }));
    keep(
      camp,
      await byHand(camp, { id: "other", status: "Version", week: "w9" })
    );
    keep(
      camp,
      await byHand(camp, { id: "far", status: "Version", program: "p9" })
    );
    for (const id of ["by-hand", "live", "other", "far", DRAFT, "nowhere"]) {
      await assert.rejects(
        generated.restore(id, revision),
        refusedWith(GONE),
        id
      );
      await assert.rejects(generated.remove(id), refusedWith(GONE), id);
    }
    const version = await generated.save("First");
    for (const [id, says] of [
      [version, "A saved version can't be changed."],
      ["live", "A saved version can't be changed."],
      [
        "by-hand",
        "Only this Session's Generated Schedule can be saved here. Reload the page."
      ],
      ["nowhere", NOT_FOUND]
    ] as const) {
      const other = screen("GeneratedScheduleController", id);
      for (const tried of [
        other.save("x"),
        other.preview(),
        other.publish(revision, null),
        other.unpublish(null),
        other.remove(version),
        other.restore(version, revision)
      ]) {
        await assert.rejects(tried, refusedWith(says), id);
      }
    }
  });

  it("go when deleted, but not one ever published or imported", async () => {
    const storage = tab();
    const camp = open(storage);
    await build([0]);
    const id = await generated.save("First");
    await generated.save("Second");
    await generated.remove(id);
    // Nothing of it is left behind.
    const left = JSON.parse(
      storage.getItem(`app-kept ${fileOf(CAMP)}`) ?? ""
    ) as { rows: { id: string; row: object | null }[] };
    assert.deepEqual(
      left.rows.filter((one) => one.id === id && one.row !== null),
      []
    );
    open(storage);
    assert.deepEqual(
      (await versions()).map(({ name }) => name),
      ["Second"]
    );
    await assert.rejects(view(id), refusedWith(NOT_FOUND));
    await assert.rejects(generated.remove(id), refusedWith(GONE));

    const { id: live } = await publishNow();
    await generated.unpublish(live);
    await of("SchedulesController.renameSchedule")({
      scheduleId: live,
      name: "What we ran"
    });
    await assert.rejects(
      generated.remove(live),
      refusedWith(
        '"What we ran" was the published schedule, which is kept as history, so it can\'t be deleted.'
      )
    );
    open(storage);
    keep(
      camp,
      await byHand(camp, {
        id: "came-in",
        status: "Version",
        origin: "Imported",
        name: "Last summer"
      })
    );
    answerWith(doorOver(camp));
    await assert.rejects(
      generated.remove("came-in"),
      refusedWith(
        '"Last summer" is the Session as it was imported, which is kept as it came in, so it can\'t be deleted.'
      )
    );
  });

  it("start a week not generated yet, once", async () => {
    const camp = open();
    const start = (versionId: string): Promise<unknown> =>
      of("GeneratedScheduleController.restoreVersionAsNew")({
        ...WEEK,
        versionId
      });
    await assert.rejects(start("nowhere"), refusedWith(GONE));
    keep(
      camp,
      await byHand(camp, {
        id: "earlier",
        status: "Version",
        origin: "Generated",
        option: 4,
        days: placed(await blankDays(camp), "3,2,,,1,")
      })
    );
    assert.deepEqual(await start("earlier"), []);
    const now = await inputs();
    assert.equal(now.scheduleId, DRAFT);
    assert.equal(now.option, 4);
    assert.equal(mondays(now.days), "3,2,,,1,");
    // Nothing was there to keep first.
    assert.equal((await versions()).length, 1);
    assert.equal(await start("earlier"), null);
  });

  it("start a week though a set time was renamed since", async () => {
    const camp = open();
    const days = await blankDays(camp);
    keep(
      camp,
      await byHand(camp, {
        id: "earlier",
        status: "Version",
        origin: "Generated",
        days: placed(days, "3,2,,,1,")
      })
    );
    await change(camp, "fixedActivities", "fix1", { name: "Picnic" });
    assert.deepEqual(
      await of("GeneratedScheduleController.restoreVersionAsNew")({
        ...WEEK,
        versionId: "earlier"
      }),
      []
    );
    const { days: now } = await inputs();
    assert.equal(mondays(now), "3,2,,,1,");
    assert.equal(now[0]?.items[0]?.name, "Picnic");
  });

  it("are each week's own, and so is what is published", async () => {
    const camp = open();
    await camp.changeSetup(
      ({ weeks }) => ({
        rows: weeks.map((one) => ({
          do: "add",
          kind: "weeks",
          row: {
            ...one,
            id: "w3",
            name: "Session 2",
            startDate: "2026-07-13",
            endDate: "2026-07-17"
          }
        }))
      }),
      { of: OPEN_SEASON }
    );
    await build([0]);
    await generated.save("First");
    const live = await publishNow();
    const other = { programId: "p2", weekId: "w3" };
    const theirs = async (): Promise<Inputs> =>
      of<Inputs>("GeneratedScheduleController.getInputs")(other);
    const now = await theirs();
    assert.deepEqual([now.scheduleId, now.published], [null, null]);
    await of("GeneratedScheduleController.saveWeek")({
      request: {
        ...other,
        scheduleId: null,
        revision: now.revision,
        action: "Generate",
        option: 1,
        days: withArchery(now.days, []),
        engineNotes: null
      }
    });
    const second = screen("GeneratedScheduleController", "generated-p2-w3");
    await second.save("Theirs");
    const { revisions, published } = await second.preview();
    assert.equal(published, null);
    await second.publish(revisions, null);
    assert.deepEqual(
      (await of<Row[]>("SchedulesController.getVersions")(other)).map(
        ({ name }) => name
      ),
      ["Theirs"]
    );
    assert.deepEqual(
      (await versions()).map(({ name }) => name),
      ["First"]
    );
    assert.equal((await inputs()).published?.id, live.id);
    // The other week to copy from: its built week, what is published, then its versions.
    interface Source {
      readonly weekName: string;
      readonly name: string;
      readonly isVersion: boolean;
      readonly isPublished: boolean;
      readonly savedAt: string | null;
    }
    const sources = await of<Source[]>("WeekApplyController.getWeekSources")(
      other
    );
    assert.deepEqual(
      sources.map((one) => [one.name, one.isVersion, one.isPublished]),
      [
        ["Generated Schedule", false, false],
        ["Published schedule", false, true],
        ["First", true, false]
      ]
    );
    assert.deepEqual(
      sources.map(({ savedAt }) => savedAt),
      [null, live.publishedAt, (await versions())[0]?.savedAt]
    );
    // Manual Build's lists this week's own saved ones too, week by week.
    assert.deepEqual(
      (await of<Source[]>("ManualBuildController.getWeekSources")(other)).map(
        (one) => [one.weekName, one.name]
      ),
      [
        ["Week 1", "Published schedule"],
        ["Week 1", "First"],
        ["Session 2", "Published schedule"],
        ["Session 2", "Theirs"]
      ]
    );
    assert.equal(
      (await view("generated-p2-w3")).days[0]?.dateValue,
      "2026-07-13"
    );
  });

  it("start at option 1 when none is known", async () => {
    const camp = open();
    keep(
      camp,
      await byHand(camp, {
        id: "earlier",
        status: "Version",
        origin: "Generated"
      })
    );
    await of("GeneratedScheduleController.restoreVersionAsNew")({
      ...WEEK,
      versionId: "earlier"
    });
    assert.equal((await inputs()).option, 1);
  });

  it("come back with their own locks and time blocks, and what a person placed is changed by hand", async () => {
    const camp = open();
    await build([0]);
    const days = await blankDays(camp);
    keep(
      camp,
      await byHand(camp, {
        id: "hand",
        name: "By hand",
        status: "Version",
        // Its first was locked, its second changed by hand, its third cleared, its fourth locked empty.
        days: placed(days, "3,2,,,1,").map((day) => ({
          ...day,
          locks: day.groups.map((_, g) => (g === 0 ? "1,2,2,1,," : ",,,,,"))
        }))
      })
    );
    keep(
      camp,
      await byHand(camp, {
        id: "short",
        name: "Short",
        status: "Version",
        origin: "Generated",
        option: 7,
        days: days.slice(1)
      })
    );
    assert.deepEqual(
      await generated.restore("hand", (await inputs()).revision),
      []
    );
    const [monday] = (await inputs()).days;
    assert.equal(monday?.rows[0], "3,2,,,1,");
    // Its fixed activity, the last filled, never is (LOCK-1.3).
    assert.equal(monday.locks[0], "3,2,2,1,,");
    assert.deepEqual(
      await generated.restore("short", (await inputs()).revision),
      []
    );
    const now = await inputs();
    assert.deepEqual(
      now.days.map(({ dateValue, locks }) => [dateValue, locks]),
      days.slice(1).map(({ date, locks }) => [date, locks])
    );
    assert.equal(now.option, 7);
    assert.equal((await versions()).length, 4);
  });

  it("are both kept or neither when the tab is full", async () => {
    {
      let full = false;
      const storage = tab(() => full);
      const camp = open(storage);
      await build([0]);
      const id = await generated.save("First");
      const before = await inputs();
      full = true;
      const hasNoRoom = refusedWith(
        "This browser didn't keep it. Make some room on this device, then try again."
      );
      await assert.rejects(
        build([2], { action: "TryAnother", option: 2 }),
        hasNoRoom
      );
      await assert.rejects(build([2, 3], { action: "Rebuild" }), hasNoRoom);
      full = false;
      for (const one of [camp, open(storage)]) {
        answerWith(doorOver(one));
        assert.deepEqual(await inputs(), before);
        assert.deepEqual(
          (await versions()).map((row) => row.id),
          [id]
        );
      }
    }
  });
});

describe("a build that replaces the week", () => {
  it("keeps it first, says which version, and is undone", async () => {
    for (const [action, name] of [
      ["Rebuild", "Before Rebuild"],
      ["TryAnother", "Before Try another"],
      ["StartOver", "Before Start over"]
    ] as const) {
      open();
      await build([0], { option: 3 });
      const isOver = action === "StartOver";
      if (isOver) {
        await assert.rejects(
          build([2], { action, option: 4 }),
          refusedWith(
            "That change could not be read. Reload the page and try again."
          )
        );
      }
      const { versionId, revision } = await (isOver
        ? startedOver()
        : build([2], { action, option: 4 }));
      assert.ok(versionId);
      const [kept, ...more] = await versions();
      assert.ok(kept);
      assert.deepEqual(more, []);
      assert.deepEqual(
        [kept.id, kept.name, kept.reason],
        [versionId, name, "AutoSaved"]
      );
      assert.equal(mondays((await view(versionId)).days), "3,2,,,1,");
      const undo = (seenRevisions: string): Promise<unknown> =>
        of("GeneratedUndoController.undoBuild")({
          scheduleId: DRAFT,
          versionId,
          seenRevisions
        });
      if (isOver) {
        const { days } = await inputs();
        assert.ok(days.every(({ locks }) => locks.length === 0));
        assert.ok(
          days.every(({ items }) => items.every(({ kind }) => kind !== "A"))
        );
      }
      assert.equal(await undo("0"), null);
      assert.deepEqual(await undo(revision), []);
      const now = await inputs();
      assert.equal(mondays(now.days), "3,2,,,1,");
      assert.equal(now.option, 3);
      assert.deepEqual(
        (await versions()).map((one) => one.name),
        ["Before Undo", name]
      );
    }
  });

  it("keeps the week first by name before a rainy day or a clear, and the week itself is as it was", async () => {
    open();
    await build([0], { option: 3 });
    const before = await inputs();
    const keep = (name: unknown): Promise<string> =>
      of<string>("RainyDayController.keepGeneratedWeek")({
        scheduleId: DRAFT,
        name
      });
    const id = await keep("Before rainy Monday");
    const { schedule, days } = await view(id);
    assert.deepEqual(
      [schedule.name, schedule.origin, schedule.reason],
      ["Before rainy Monday", "Generated", "AutoSaved"]
    );
    assert.equal(mondays(days), mondays(before.days));
    assert.deepEqual(
      (await versions()).map((one) => one.id),
      [id]
    );
    const now = await inputs();
    assert.deepEqual([now.revision, now.option], [before.revision, 3]);
    // Too long a name is shortened to fit, never refused: the change after it goes ahead.
    const long = await keep(`Before Clear ${"Acorns ".repeat(20)}`);
    const { name } = (await view(long)).schedule;
    assert.equal(name.length, 80);
    assert.ok(name.startsWith("Before Clear Acorns") && name.endsWith("..."));
    // A blank one is refused, and nothing is kept.
    await assert.rejects(keep("  "), refusedWith("Give the version a name."));
    assert.equal((await versions()).length, 2);
    await assert.rejects(
      of("RainyDayController.keepGeneratedWeek")({
        scheduleId: id,
        name: "Again"
      }),
      refusedWith("A saved version can't be changed.")
    );
  });

  it("keeps none when it fills only the open cells, or is refused", async () => {
    open();
    await build([0]);
    const { revision } = await inputs();
    assert.equal((await build([0, 2], { action: "FillOpen" })).versionId, null);
    const beaten = await build([3], { action: "Rebuild", revision });
    assert.equal(beaten.conflict, true);
    await assert.rejects(
      build([3], { action: "Shuffle" }),
      refusedWith(
        "That change could not be read. Reload the page and try again."
      )
    );
    assert.deepEqual(await versions(), []);
  });

  it("keeps the week though the new one is the same", async () => {
    open();
    await build([0]);
    const { versionId } = await build([0], { action: "Rebuild" });
    assert.deepEqual(
      (await versions()).map(({ id }) => id),
      [versionId]
    );
  });

  it("keeps the week once when two builds are asked at the same moment", async () => {
    open();
    await build([0]);
    const both = await Promise.all([
      build([2], { action: "Rebuild" }),
      build([3], { action: "TryAnother" })
    ]);
    const [done, ...more] = both.filter(({ conflict }) => !conflict);
    assert.deepEqual(more, []);
    assert.deepEqual(
      (await versions()).map(({ id }) => id),
      [done?.versionId]
    );
  });
});

describe("publishing the generated week", () => {
  it("makes the first published schedule, with nothing to compare", async () => {
    const storage = tab();
    open(storage);
    await assert.rejects(generated.preview(), refusedWith(NOT_FOUND));
    await build([0], { option: 2 });
    const now = await inputs();
    assert.equal(now.published, null);
    const preview = await generated.preview();
    assert.deepEqual(preview, {
      revisions: now.revision,
      published: null,
      changes: [],
      changeCount: 0,
      moreLines: 0,
      moreCount: 0,
      renameCount: 0,
      retimeCount: 0,
      specialDayCount: 0,
      eventCount: 0,
      rainDayCount: 0
    });
    const result = await generated.publish(preview.revisions, null);
    const { published, ...rest } = result;
    assert.deepEqual(rest, {
      draftChanged: false,
      publishedChanged: false,
      unchanged: false,
      seatsLeft: null
    });
    assert.ok(published);
    open(storage);
    assert.deepEqual((await inputs()).published, published);
    assert.deepEqual(
      [published.publishedBy, published.origin, published.changedSince],
      [null, "Generated", false]
    );
    assert.ok(
      Math.abs(Date.now() - Date.parse(published.publishedAt)) < 60_000
    );
    const [row] = await saved();
    assert.ok(row);
    assert.deepEqual(
      [row.id, row.name, row.reason, row.publishedAt, row.namedByPublish],
      [published.id, "Published schedule", null, published.publishedAt, false]
    );
    // Versions lists what is kept, not what is published.
    assert.deepEqual(await versions(), []);
    const shown = await view(published.id);
    assert.equal(shown.status, "Published");
    assert.deepEqual(shown.specials, {
      days: [],
      events: [],
      asPublished: true
    });
    assert.equal(mondays(shown.days), "3,2,,,1,");
    assert.equal(shown.days[0]?.locks[0], ",1,,,,");
  });

  it("shows what changes, then keeps the old one as history", async () => {
    open();
    await build([0]);
    const first = await publishNow();
    const same = await generated.preview();
    assert.equal(same.changeCount, 0);
    assert.equal(same.published?.changedSince, false);
    const unchanged = await generated.publish(same.revisions, first.id);
    assert.equal(unchanged.unchanged, true);
    assert.equal(unchanged.published?.id, first.id);
    assert.equal((await saved()).length, 1);

    const changed = await build([2, 3], { action: "Rebuild" });
    assert.equal(changed.published?.changedSince, true);
    // The published copy is as it was.
    assert.equal(mondays((await view(first.id)).days), "3,2,,,1,");
    const preview = await generated.preview();
    assert.deepEqual(preview.changes, [
      "Acorns · Day 1 · Period 1: Archery → Open",
      "Acorns · Day 1 · Period 3 – Period 4: Open → Archery"
    ]);
    assert.equal(preview.changeCount, 3);
    assert.equal(preview.published?.changedSince, true);
    const second = await publishNow();
    assert.notEqual(second.id, first.id);
    const all = await saved();
    const [now, old, ...more] = all.filter(
      ({ name }) => name !== "Before Rebuild"
    );
    assert.deepEqual([all.length, more], [3, []]);
    assert.ok(now && old);
    assert.equal(now.id, second.id);
    assert.equal(old.id, first.id);
    assert.equal(old.publishedAt, first.publishedAt);
    assert.match(
      old.name,
      /^Published [A-Z][a-z]{2} \d{1,2}, (?:\d{1,2}:\d{2} [AP]M|\d{1,2}:\d{2})$/
    );
    assert.equal(old.namedByPublish, true);
    const { status, specials } = await view(old.id);
    assert.equal(status, "Version");
    // It is still shown as it was published.
    assert.deepEqual(specials, { days: [], events: [], asPublished: true });
  });

  it("makes history of every one there was, by when it was saved if that is all that is known", async () => {
    const camp = open();
    await build([0]);
    const savedAt = "2026-10-18T18:05:00.000Z";
    for (const id of ["one", "two"]) {
      keep(camp, await byHand(camp, { id, status: "Published" }));
      const row = { id, savedAt, reason: null, publishedAt: null };
      camp.keep([{ kind: "scheduleFacts", id, row }]);
    }
    assert.equal((await inputs()).published?.publishedAt, savedAt);
    await build([2], { action: "Rebuild" });
    const { id } = await publishNow();
    assert.deepEqual(
      (await saved())
        .filter(({ name }) => name !== "Before Rebuild")
        .map((one) => [one.id, one.publishedAt === savedAt]),
      [
        [id, false],
        ["two", true],
        ["one", true]
      ]
    );
    assert.deepEqual(
      (await versions())
        .filter(({ name }) => name !== "Before Rebuild")
        .map((one) => one.id),
      ["two", "one"]
    );
  });

  it("writes the time in its name one way, whatever the browser writes", async (t) => {
    const Real = Intl.DateTimeFormat;
    const named = async (
      hour: number,
      hour12: boolean,
      written?: string
    ): Promise<string | undefined> => {
      t.mock.timers.enable({
        apis: ["Date"],
        now: new Date(2026, 9, 18, hour, 5)
      });
      open();
      await build([0]);
      const { id } = await publishNow();
      // Its published name in other capitals is still that name, not one someone gave it.
      await of("SchedulesController.renameSchedule")({
        scheduleId: id,
        name: "PUBLISHED schedule"
      });
      const mock = t.mock.method(Intl, "DateTimeFormat", function (
        locale?: string,
        options?: Intl.DateTimeFormatOptions
      ) {
        const real = new Real(locale, options);
        return {
          resolvedOptions: () => ({ ...real.resolvedOptions(), hour12 }),
          format: (at: Date) => written ?? real.format(at)
        };
      } as unknown as typeof Intl.DateTimeFormat);
      await generated.unpublish(id);
      const [row] = await versions();
      mock.mock.restore();
      t.mock.timers.reset();
      assert.equal(row?.namedByPublish, true);
      return row.name;
    };
    assert.equal(await named(9, false), "Published Oct 18, 9:05");
    assert.equal(await named(14, false), "Published Oct 18, 14:05");
    assert.equal(
      await named(9, true, "Oct 18, 9:05\u202fAM"),
      "Published Oct 18, 9:05 AM"
    );
  });

  it("names a copy no longer published by when it was, on this computer's clock, unless renamed", async (t) => {
    // 18 October 2026, 14:05 here, whatever this computer's time zone.
    const at = new Date(2026, 9, 18, 14, 5);
    t.mock.timers.enable({ apis: ["Date"], now: at });
    open();
    await build([0]);
    const first = await publishNow();
    await generated.unpublish(first.id);
    const twelve = new Intl.DateTimeFormat(undefined, {
      hour: "numeric"
    }).resolvedOptions().hour12;
    const said = `Published Oct 18, ${twelve === false ? "14:05" : "2:05 PM"}`;
    assert.deepEqual(
      (await versions()).map(({ name, namedByPublish }) => [
        name,
        namedByPublish
      ]),
      [[said, true]]
    );
    const second = await publishNow();
    await of("SchedulesController.renameSchedule")({
      scheduleId: second.id,
      name: "What we ran"
    });
    await generated.unpublish(second.id);
    const [latest] = await versions();
    assert.ok(latest);
    assert.deepEqual(
      [latest.name, latest.namedByPublish],
      ["What we ran", false]
    );
  });

  it("is refused when the week or what is published isn't as the preview showed", async () => {
    open();
    await build([0]);
    const stale = await generated.preview();
    await build([2], { action: "Rebuild" });
    const all = await saved();
    for (const seen of [stale.revisions, null]) {
      const { draftChanged, published } = await generated.publish(seen, null);
      assert.equal(draftChanged, true);
      assert.equal(published, null);
    }
    // Nothing is left behind, published or not.
    assert.deepEqual(await saved(), all);
    const published = async (): Promise<string[]> =>
      (await saved())
        .filter(({ publishedAt }) => publishedAt !== null)
        .map(({ id }) => id);
    assert.deepEqual(await published(), []);
    const live = await publishNow();
    await build([3], { action: "Rebuild" });
    const { revisions } = await generated.preview();
    const since = await saved();
    for (const seen of [null, "another"]) {
      const result = await generated.publish(revisions, seen);
      assert.equal(result.publishedChanged, true);
      assert.equal((await generated.unpublish(seen)).publishedChanged, true);
    }
    assert.deepEqual(await saved(), since);
    assert.deepEqual(await published(), [live.id]);
  });

  it("is taken back by Unpublish, which keeps it as history", async () => {
    open();
    await build([0]);
    assert.equal((await generated.unpublish(null)).publishedChanged, true);
    const first = await publishNow();
    const result = await generated.unpublish(first.id);
    assert.deepEqual(result, {
      published: null,
      draftChanged: false,
      publishedChanged: false,
      unchanged: false,
      seatsLeft: null
    });
    assert.equal((await inputs()).published, null);
    const [kept] = await versions();
    assert.equal(kept?.id, first.id);
    assert.equal(kept.publishedAt, first.publishedAt);
    // Publishing again is a first publish; and history comes back into the week.
    assert.equal((await generated.preview()).published, null);
    await build([2], { action: "Rebuild" });
    assert.deepEqual(
      await generated.restore(first.id, (await inputs()).revision),
      []
    );
    assert.equal(mondays((await inputs()).days), "3,2,,,1,");
  });

  it("says setup's names as they are now, a rename being a change", async () => {
    const camp = open();
    await build([0]);
    const first = await publishNow();
    await change(camp, "groups", "g00", { name: "Acorn Owls" });
    await change(camp, "timeBlocks", "b1", { name: "Second" });
    await change(camp, "activities", "a1", { name: "archery" });
    assert.equal((await inputs()).published?.changedSince, true);
    const preview = await generated.preview();
    assert.deepEqual(preview.changes, [
      "Renamed: Acorns → Acorn Owls",
      "Renamed: Period 2 → Second",
      "Acorn Owls · Day 1 · Period 1: Archery → archery"
    ]);
    assert.deepEqual([preview.renameCount, preview.changeCount], [2, 3]);
    assert.equal((await view(first.id)).days[0]?.groups[0]?.name, "Acorns");
    const second = await publishNow();
    assert.equal(
      (await view(second.id)).days[0]?.groups[0]?.name,
      "Acorn Owls"
    );
    assert.equal((await inputs()).published?.changedSince, false);
  });

  it("keeps the saved name of a time block at other times now, until the week is updated", async () => {
    const camp = open();
    await build([0]);
    await change(camp, "timeBlocks", "b1", {
      name: "Second",
      startTime: "09:05"
    });
    assert.equal((await inputs()).days[0]?.blocks[1]?.name, "Period 2");
    const { id } = await publishNow();
    assert.equal((await view(id)).days[0]?.blocks[1]?.name, "Period 2");
  });

  it("tells two groups of one name apart by their divisions", async () => {
    const camp = open();
    await build([]);
    await publishNow();
    const { divisions, groups } = await camp.setup(OPEN_SEASON);
    const other = groups.find(({ division }) => division !== "div1");
    assert.ok(other);
    await change(camp, "groups", other.id, { name: "Acorns" });
    await build([0], { action: "FillOpen" });
    const its = divisions.find(({ id }) => id === other.division)?.name ?? "";
    const expected = [
      `Renamed: ${other.name} → Acorns (${its})`,
      "Acorns (Lower Camp) · Day 1 · Period 1: Open → Archery"
    ];
    assert.deepEqual((await generated.preview()).changes, expected);
    // One with no division of its own is said by its name alone.
    await camp.changeSetup(
      ({ divisions, groups }) => ({
        rows: [
          ...divisions.slice(0, 1).map(
            (one) =>
              ({
                do: "add",
                kind: "divisions",
                row: { ...one, id: "alone", name: "Alone", noDivision: true }
              }) as const
          ),
          ...groups
            .filter(({ id }) => id === "g00")
            .map(
              (one) =>
                ({
                  do: "change",
                  kind: "groups",
                  row: { ...one, division: "alone" }
                }) as const
            )
        ]
      }),
      { of: OPEN_SEASON }
    );
    assert.equal(
      (await generated.preview()).changes[1],
      "Acorns · Day 1 · Period 1: Open → Archery"
    );
  });

  it("puts the published name in the camp's own words", async () => {
    open(tab(), {
      ...CAMP,
      campWords: [
        { term: "PublishedSchedule", singular: "Final", plural: "Finals" },
        { term: "Version", singular: "Draft Copy", plural: "Draft Copies" }
      ]
    });
    await build([0]);
    await assert.rejects(
      generated.save(""),
      refusedWith("Give the Draft Copy a name.")
    );
    const { id } = await publishNow();
    assert.equal((await saved())[0]?.name, "Final");
    await generated.unpublish(id);
    assert.match((await saved())[0]?.name ?? "", /^Published /);
    await of("SchedulesController.renameSchedule")({
      scheduleId: id,
      name: "Week"
    });
    await assert.rejects(
      generated.remove(id),
      refusedWith(
        '"Week" was the Final, which is kept as history, so it can\'t be deleted.'
      )
    );
  });

  it("keeps its week and program from being deleted, once published, for good", async () => {
    const camp = open();
    await build([0]);
    await generated.save("First");
    const { id } = await publishNow();
    // What uses either is said first, as today: only then that it is kept as history.
    const SEATS =
      'it has seats in "Chugim · Week 1". First clear them, then delete it.';
    await assert.rejects(
      remove("w2"),
      refusedWith(`This can't be deleted yet: ${SEATS}`)
    );
    await assert.rejects(remove("p2"), (error) => {
      const { message } = (error as { body: { message: string } }).body;
      assert.ok(message.startsWith("This can't be deleted yet: some of its"));
      assert.ok(message.endsWith(` Also, ${SEATS}`), message);
      return true;
    });
    await withoutSeats(camp);
    await clear(camp, [
      "eligibilities",
      "fixedActivities",
      "recurringActivities"
    ]);
    const stay = async (): Promise<void> => {
      const before = await saved();
      for (const [recordId, name, word] of [
        ["w2", "Week 1", "Session"],
        ["p2", CAMP.program.name, "program"]
      ] as const) {
        await assert.rejects(
          remove(recordId),
          refusedWith(
            `"${name}" has published schedules, which are kept as history, so this ${word} can't be deleted.`
          )
        );
      }
      assert.deepEqual(await saved(), before);
      assert.equal((await inputs()).scheduleId, DRAFT);
    };
    await stay();
    // A version once published is history all the same.
    await generated.unpublish(id);
    await stay();
    // One another family published is known by its status alone.
    const other = open();
    keep(other, await byHand(other, { id: "live", status: "Published" }));
    await assert.rejects(remove("w2"));
    assert.equal((await camp.setup(OPEN_SEASON)).weeks.length, 1);
  });

  it("never published, a week goes with every version and all that is known of them", async () => {
    const storage = tab();
    const camp = open(storage);
    await camp.changeSetup(
      ({ weeks }) => ({
        rows: weeks.map((one) => ({
          do: "add",
          kind: "weeks",
          row: {
            ...one,
            id: "w3",
            name: "Session 2",
            startDate: "2026-07-13",
            endDate: "2026-07-17"
          }
        }))
      }),
      { of: OPEN_SEASON }
    );
    await build([0]);
    await generated.save("First");
    keep(camp, await byHand(camp));
    keep(
      camp,
      await byHand(camp, { id: "theirs", status: "Version", week: "w3" })
    );
    await withoutSeats(camp);
    await remove("w2");
    const { rows } = JSON.parse(
      storage.getItem(`app-kept ${fileOf(CAMP)}`) ?? "{}"
    ) as { rows: { kind: string; id: string; row: object | null }[] };
    assert.deepEqual(
      rows
        .filter(({ kind, row }) => row !== null && kind !== "campers")
        .map(({ kind, id }) => [kind, id]),
      [["schedules", "theirs"]]
    );
    open(storage);
    assert.deepEqual(await saved(), []);
  });

  it("is on Roots, the newest of all that is kept", async () => {
    const camp = open();
    keep(camp, await byHand(camp));
    const latest = async (): Promise<unknown> =>
      (await of<{ latestVersion: unknown }>("RootsController.getTable")())
        .latestVersion;
    assert.equal(await latest(), null);
    await build([0]);
    await generated.save("First");
    const [first] = await versions();
    assert.deepEqual(await latest(), {
      name: "First",
      weekId: "w2",
      savedAt: first?.savedAt,
      published: false
    });
    const { publishedAt } = await publishNow();
    assert.deepEqual(await latest(), {
      name: "Published schedule",
      weekId: "w2",
      savedAt: publishedAt,
      published: true
    });
  });
});

describe("what changes, line by line", () => {
  const BLOCKS = [
    { id: "t1", name: "Period 1", startTime: "09:00", endTime: "09:45" },
    { id: "t2", name: "Period 2", startTime: "10:00", endTime: "10:45" },
    { id: "t3", name: "Period 3", startTime: "11:00", endTime: "11:45" }
  ];
  const day = (rows: string[], more: Partial<Day> = {}): Day => ({
    date: MONDAY,
    blocks: BLOCKS,
    groups: [
      { id: "gA", name: "Group A" },
      { id: "gB", name: "Group B" }
    ],
    items: [
      { kind: "A", id: "aSwim", name: "Swim" },
      { kind: "A", id: "aGym", name: "Gym games" },
      { kind: "F", id: "fLunch", name: "Lunch" }
    ],
    rows,
    locks: [],
    ...more
  });
  /** The preview of these days over those published, in a camp that names its days. */
  const between = async (
    published: readonly Day[],
    draft: readonly Day[],
    numberedDays = false
  ): Promise<Preview> => {
    const camp = open(tab(), {
      ...CAMP,
      season: { ...CAMP.season, numberedDays }
    });
    keep(camp, await byHand(camp, { days: draft }));
    keep(
      camp,
      await byHand(camp, { id: "live", status: "Published", days: published })
    );
    return manual.preview();
  };
  const atTimes = (at: number, startTime: string, endTime: string, name = "") =>
    BLOCKS.map((block, b) =>
      b === at ? { ...block, startTime, endTime, ...(name && { name }) } : block
    );
  const TUESDAY = "2026-07-07";

  it("goes by day, group and time block, in the week's own order", async () => {
    const { changes, changeCount } = await between(
      [day(["1,,3", ",2,3"]), day(["1,,3", ",,3"], { date: TUESDAY })],
      [day([",,3", ",,3"], { date: TUESDAY }), day(["2,,3", "1,,3"])]
    );
    assert.deepEqual(changes, [
      "Group A · Monday · Period 1: Swim → Gym games",
      "Group B · Monday · Period 1: Open → Swim",
      "Group B · Monday · Period 2: Gym games → Open",
      "Group A · Tuesday · Period 1: Swim → Open"
    ]);
    assert.equal(changeCount, 4);
    assert.deepEqual(
      (await between([day([",,", ",,"])], [day(["1,,", ",,"])], true)).changes,
      ["Group A · Day 1 · Period 1: Open → Swim"]
    );
  });

  it("puts neighbours with the same change on one line, and counts their cells", async () => {
    const { changes, changeCount } = await between(
      [day([",,3", ",,3"])],
      [day(["1,^,3", "1,,1"])]
    );
    assert.deepEqual(changes, [
      "Group A · Monday · Period 1 – Period 2: Open → Swim",
      "Group B · Monday · Period 1: Open → Swim",
      "Group B · Monday · Period 3: Lunch → Swim"
    ]);
    assert.equal(changeCount, 4);
  });

  it("matches by record, not by place in the list, and never by lock", async () => {
    const { changes } = await between(
      [day(["1,,3", ",,3"])],
      [
        day(["2,,1", ",,1"], {
          items: [
            { kind: "F", id: "fLunch", name: "Lunch" },
            { kind: "A", id: "aSwim", name: "Swim" }
          ],
          locks: ["1,,", ",,"]
        })
      ]
    );
    assert.deepEqual(changes, []);
  });

  it("sees another record of the same name, and another kind of one", async () => {
    const swim = (kind: "A" | "F", id: string) =>
      day(["1,,", ",,"], { items: [{ kind, id, name: "Swim" }] });
    for (const other of [swim("A", "aOther"), swim("F", "aSwim")]) {
      assert.deepEqual((await between([swim("A", "aSwim")], [other])).changes, [
        "Group A · Monday · Period 1: Swim → Swim"
      ]);
    }
  });

  it("numbers a Sunday as the last day of a week that starts on Monday", async () => {
    const sunday = (row: string) => day([row, ",,"], { date: "2026-07-12" });
    const { changes } = await between([sunday(",,")], [sunday("1,,")], true);
    assert.deepEqual(changes, ["Group A · Day 7 · Period 1: Open → Swim"]);
  });

  it("says a day, group or time block only one side has as Open on the other", async () => {
    const tuesday = day(["1,,", ",,"], { date: TUESDAY });
    const monday = day([",,", ",,"]);
    assert.deepEqual((await between([monday], [monday, tuesday])).changes, [
      "Group A · Tuesday · Period 1: Open → Swim"
    ]);
    assert.deepEqual((await between([monday, tuesday], [monday])).changes, [
      "Group A · Tuesday · Period 1: Swim → Open"
    ]);
    assert.deepEqual(
      (
        await between(
          [day(["1,,2", "2,,"])],
          [
            day([",1"], {
              groups: [{ id: "gA", name: "Group A" }],
              blocks: BLOCKS.slice(0, 2)
            })
          ]
        )
      ).changes,
      [
        "Group A · Monday · Period 1: Swim → Open",
        "Group A · Monday · Period 2: Open → Swim",
        "Group A · Monday · Period 3: Gym games → Open",
        "Group B · Monday · Period 1: Gym games → Open"
      ]
    );
  });

  it("says a time block's new times once, by its first day at them", async () => {
    const rows = ["1,,3", ",,3"];
    const moved = await between(
      [day(rows), day(rows, { date: TUESDAY })],
      [
        day(rows),
        day(rows, {
          date: TUESDAY,
          blocks: atTimes(1, "10:30", "13:15")
        })
      ]
    );
    assert.deepEqual(moved.changes, [
      "New times: Period 2, 10:00 AM – 10:45 AM → 10:30 AM – 1:15 PM"
    ]);
    assert.deepEqual(
      [moved.retimeCount, moved.renameCount, moved.changeCount],
      [1, 0, 1]
    );
  });

  it("says one named by its times once: renamed, or at new times on a later day", async () => {
    const rows = ["1,,3", ",,3"];
    const was = atTimes(2, "11:00", "11:45", "11:00 AM – 11:45 AM");
    const now = atTimes(2, "12:00", "12:45", "12:00 PM – 12:45 PM");
    const renamed = await between(
      [day(rows, { blocks: was })],
      [day(rows, { blocks: now })]
    );
    assert.deepEqual(renamed.changes, [
      "Renamed: 11:00 AM – 11:45 AM → 12:00 PM – 12:45 PM"
    ]);
    assert.deepEqual([renamed.renameCount, renamed.retimeCount], [1, 0]);
    const later = await between(
      [day(rows, { blocks: was }), day(rows, { blocks: was, date: TUESDAY })],
      [day(rows, { blocks: was }), day(rows, { blocks: now, date: TUESDAY })]
    );
    assert.deepEqual(later.changes, [
      "New times: 11:00 AM – 11:45 AM → 12:00 PM – 12:45 PM"
    ]);
    assert.deepEqual([later.renameCount, later.retimeCount], [0, 1]);
  });

  it("goes by the first day of the week, however the days are kept, and sees capitals", async () => {
    const rows = [",,", ",,"];
    const named = (name: string) => [
      { id: "gA", name },
      { id: "gB", name: "Group B" }
    ];
    const { changes } = await between(
      [day(rows, { date: TUESDAY }), day(rows)],
      [
        day(rows, {
          date: TUESDAY,
          groups: named("Late"),
          blocks: atTimes(1, "10:30", "11:15")
        }),
        day(rows, {
          groups: named("group a"),
          blocks: atTimes(1, "10:05", "10:50")
        })
      ]
    );
    assert.deepEqual(changes, [
      "Renamed: Group A → group a",
      "New times: Period 2, 10:00 AM – 10:45 AM → 10:05 AM – 10:50 AM"
    ]);
  });

  it("names a run by its times when either end is", async () => {
    const blocks = atTimes(1, "10:00", "10:45", "10:00 AM – 10:45 AM");
    assert.deepEqual(
      (
        await between(
          [day([",,3", ",,3"], { blocks })],
          [day(["1,^,3", ",,3"], { blocks })]
        )
      ).changes,
      ["Group A · Monday · 9:00 AM – 10:45 AM: Open → Swim"]
    );
  });

  it("lists the first 30 and counts the rest, its lines and its cells", async () => {
    const dates = ["06", "07", "08", "09", "10", "11", "12", "13", "14"];
    const days = (rows: string[]): Day[] =>
      dates.map((date) => day(rows, { date: `2026-07-${date}` }));
    const { changes, moreLines, moreCount, changeCount } = await between(
      days(["1,,1", "1,^,"]),
      days([",,", ",,2"])
    );
    // Four lines a day, of five cells: Group B's first is of two. The 30th is the second of day 8.
    assert.equal(changes.length, 30);
    assert.equal(changeCount, 45);
    assert.equal(moreLines, 6);
    assert.equal(moreCount, 8);
  });
});

describe("Manual Build's versions and publishing", () => {
  interface DraftView {
    readonly schedule: View | null;
    readonly changedSince: boolean;
    readonly published: Published | null;
    readonly [more: string]: unknown;
  }
  const started = async (row = "3,2,,,1,") => {
    const storage = tab();
    const camp = open(storage);
    const days = await blankDays(camp);
    keep(camp, await byHand(camp, { days: placed(days, row) }));
    return { camp, storage, days };
  };
  const draft = (): Promise<DraftView | null> =>
    of<DraftView | null>("ManualBuildController.getDraft")(WEEK);

  it("open the draft of the week asked for alone", async () => {
    const { camp } = await started();
    assert.equal((await draft())?.schedule?.schedule.id, "by-hand");
    keep(camp, await byHand(camp, { week: "w9" }));
    assert.equal(await draft(), null);
  });

  it("say none of setup's cells when setup makes no week, and never when it isn't known", async () => {
    const { storage } = await started();
    await build([0]);
    const withCore = (answer: () => Promise<string>): void => {
      answerWith(doorOver(campInThisTab(fileOf(CAMP), storage, answer)));
    };
    assert.notDeepEqual((await draft())?.["setUpCells"], []);
    withCore(() =>
      Promise.resolve(
        JSON.stringify({
          failure: { kind: "refused", problem: { says: "noTimeBlocks" } }
        })
      )
    );
    assert.deepEqual((await draft())?.["setUpCells"], []);
    withCore(() => Promise.reject(new Error("the core didn't come")));
    await assert.rejects(draft(), { status: 0 });
  });

  it("save the draft as it is under a name", async () => {
    const { camp } = await started();
    await change(camp, "groups", "g00", { name: "Acorn Owls" });
    const id = await manual.save("First");
    const { schedule, days } = await view(id);
    assert.deepEqual(
      [schedule.origin, schedule.reason],
      ["Manual", "SavedByHand"]
    );
    // By the names it was saved with.
    assert.equal(days[0]?.groups[0]?.name, "Acorns");
    await manual.remove(id);
    assert.deepEqual(await versions(), []);
  });

  it("keeps the draft first by name before a rainy day or a clear, as an automatic version", async () => {
    const { camp } = await started();
    await change(camp, "groups", "g00", { name: "Acorn Owls" });
    const kept = of<string>("RainyDayController.keepManualWeek");
    const id = await kept({
      scheduleId: "by-hand",
      name: " Before rainy Monday "
    });
    const { schedule, days } = await view(id);
    assert.deepEqual(
      [schedule.name, schedule.origin, schedule.reason],
      ["Before rainy Monday", "Manual", "AutoSaved"]
    );
    assert.equal(days[0]?.groups[0]?.name, "Acorns");
    // Only a draft of this screen: a version, or the Generated week's, is not.
    await assert.rejects(
      kept({ scheduleId: id, name: "Again" }),
      refusedWith("A saved version can't be changed.")
    );
    await assert.rejects(
      kept({ scheduleId: DRAFT, name: "Again" }),
      refusedWith(NOT_FOUND)
    );
  });

  it("come back after the draft is kept, a day the version lacks going", async () => {
    const { camp, days, storage } = await started();
    keep(
      camp,
      await byHand(camp, {
        id: "v1",
        name: "Short",
        status: "Version",
        days: days.slice(0, 2)
      })
    );
    const back = await manual.restore<DraftView>("v1", "3");
    assert.equal(back.changedSince, false);
    assert.equal(back.schedule?.days.length, 2);
    assert.equal(back.schedule.revisions, "4");
    // Archery is for the upper divisions: not for the first one's groups.
    const activities = back["activities"] as { id: string; notFor: string[] }[];
    assert.deepEqual(
      activities.find(({ id }) => id === "a1")?.notFor,
      CAMP.groups
        .filter(({ division }) => division === "div1")
        .map(({ id }) => id)
    );
    open(storage);
    assert.deepEqual(await draft(), back);
    const [kept] = await versions();
    assert.equal(kept?.name, "Before Restore");
    assert.equal(mondays((await view(kept.id)).days), "3,2,,,1,");
    // Seen after its own change, it goes on.
    assert.equal(
      (await manual.restore<DraftView>(kept.id, "4")).schedule?.days.length,
      5
    );
  });

  it("change nothing in a week someone changed since, and say only that", async () => {
    const { camp } = await started();
    const id = await manual.save("First");
    keep(camp, await byHand(camp, { revision: 4 }));
    const refusedView = await manual.restore<DraftView>(id, "3");
    assert.equal(refusedView.changedSince, true);
    assert.equal(refusedView.schedule, null);
    assert.equal((await versions()).length, 1);
    assert.equal((await draft())?.schedule?.revisions, "4");
  });

  it("never take the place of a change saved while the version was being fetched", async (t) => {
    const { camp } = await started();
    const id = await manual.save("First");
    const theirs = await byHand(camp, { revision: 4 });
    const { read } = camp.records;
    t.mock.method(camp.records, "read", (what: Parameters<typeof read>[0]) => {
      keep(camp, theirs);
      return read(what);
    });
    assert.equal((await manual.restore<DraftView>(id, "3")).changedSince, true);
    assert.equal((await versions()).length, 1);
    assert.equal((await draft())?.schedule?.revisions, "4");
  });

  it("keep nothing first from a draft with no days, and publish none", async () => {
    const { camp, days } = await started();
    keep(camp, await byHand(camp, { days: [] }));
    keep(camp, await byHand(camp, { id: "v1", status: "Version", days }));
    const says = refusedWith(
      "There is nothing to publish yet, so nothing was published."
    );
    await assert.rejects(manual.preview(), says);
    await assert.rejects(manual.publish("3", null), says);
    await manual.restore("v1", "3");
    assert.deepEqual(
      (await versions()).map(({ id }) => id),
      ["v1"]
    );
  });

  it("publish over the generated one: a week has one published schedule", async () => {
    await started();
    await build([2]);
    const first = await publishNow();
    const { revisions, published, changes } = await manual.preview();
    assert.equal(published?.id, first.id);
    assert.deepEqual(changes, [
      "Acorns · Day 1 · Period 1: Open → Archery",
      "Acorns · Day 1 · Period 3: Archery → Open"
    ]);
    const second = (await manual.publish(revisions, first.id)).published;
    assert.equal(second?.origin, "Manual");
    assert.equal((await draft())?.published?.id, second.id);
    const now = (await inputs()).published;
    assert.deepEqual([now?.id, now?.changedSince], [second.id, true]);
    assert.equal(
      (await saved()).find(({ id }) => id === first.id)?.namedByPublish,
      true
    );
    assert.equal((await manual.unpublish(second.id)).publishedChanged, false);
    assert.equal((await inputs()).published, null);
  });

  it("are refused on anything but a Manual Build draft", async () => {
    await started();
    await build([2]);
    const version = await manual.save("First");
    for (const [id, says] of [
      [DRAFT, "A saved version can't be changed."],
      [version, "A saved version can't be changed."],
      ["nowhere", NOT_FOUND]
    ] as const) {
      const other = screen("ManualBuildController", id);
      for (const tried of [
        other.save("x"),
        other.preview(),
        other.publish("1", null),
        other.unpublish(null),
        other.remove(version),
        other.restore(version, "1")
      ]) {
        await assert.rejects(tried, refusedWith(says), id);
      }
    }
  });
});
