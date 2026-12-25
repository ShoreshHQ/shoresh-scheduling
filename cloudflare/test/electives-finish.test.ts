/**
 * Elective seats finalized, changed again, downloaded, moved with the published schedule and cleared, in
 * the medium made-up camp (app/door/elective-finish.ts, -clashes, -download, -clear, published-runs.ts).
 * What is expected is what the Apex classes do (ElectiveFinalize, ElectiveDownloads, PublishedRuns,
 * ElectiveClear).
 */
import assert from "node:assert/strict";
import { before, beforeEach, describe, it } from "node:test";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import type { ElectiveRun } from "../app/door/elective-rows.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  hereIn,
  rootsSeats,
  tab
} from "./app-doors.ts";
import { answerTo, generated, replyTo } from "./engine.ts";
import { todaysSeats, type TodaysSeats } from "./todays-seats.ts";

const CAMP = campWithTimes("medium");
const SEASON = CAMP.season.id;
const SET = "a0K5g00000Chug1";
const RUN = `run-${SET}`;
const DRAFT = "generated-p2-w2";
const WEDNESDAY = "2026-07-08";
const NATURE = CAMP.offerings.find(
  ({ activity }) =>
    CAMP.activities.find(({ id }) => id === activity)?.name === "Nature Walk"
)?.id;

type Row = Readonly<Record<string, unknown>>;
interface View extends Row {
  readonly run: Row;
  readonly revision: number;
  readonly seats: readonly Row[];
  readonly campers: readonly Row[];
  readonly times: readonly Row[];
}
let today: TodaysSeats;
let camp: CampInTab;
let storage: Storage;
const open = (askCore?: (request: string) => Promise<string>): void => {
  camp = campInThisTab(fileOf(CAMP), storage, askCore);
  answerWith(doorOver(camp));
};
before(async () => {
  today = await todaysSeats();
});
beforeEach(async () => {
  storage = tab();
  open();
  const week = await hereIn(camp).opened("p2", "w2");
  const saved = await camp.records.save({
    ...generated(week, 1),
    season: SEASON
  });
  assert.ok("answer" in saved);
});

const says = (sentence: string) => (error: unknown) => {
  const { body } = error as { body?: { message: string } };
  assert.equal(body?.message, sentence);
  return true;
};
const openRun = (runId = RUN): Promise<View> =>
  ask("ElectiveSeatsController.openRun", { runId }) as Promise<View>;
const assign = async (runId = RUN): Promise<View> => {
  const view = await openRun(runId);
  const planned = answerTo(
    JSON.stringify({ call: "assignSeats", input: today.inputOf(view) })
  ) as object;
  return ask("ElectiveSeatsController.assignSeats", {
    request: JSON.stringify(today.requestOf(view, planned))
  }) as Promise<View>;
};
const finalize = async (runId = RUN, revision?: unknown): Promise<View> =>
  ask("ElectiveSeatsController.finalizeRun", {
    runId,
    revision:
      revision === undefined ? (await openRun(runId)).revision : revision
  }) as Promise<View>;
const newVersion = (runId = RUN): Promise<View> =>
  ask("ElectiveSeatsController.startNewVersion", { runId }) as Promise<View>;
const change = async (more: object, runId = RUN): Promise<View> => {
  const { revision } = await openRun(runId);
  return ask("ElectiveSeatsController.changeSeat", {
    request: JSON.stringify({
      runId,
      revision,
      day: WEDNESDAY,
      blockId: "b2",
      ...more
    })
  }) as Promise<View>;
};
const keptRun = (id = RUN): ElectiveRun => {
  const found = camp.kept("electiveRuns").find((one) => one.id === id);
  assert.ok(found);
  return found;
};
/** Its row changed as another part of the camp may change it. */
const setRun = (more: Partial<ElectiveRun>, id = RUN): void => {
  camp.keep([{ kind: "electiveRuns", id, row: { ...keptRun(id), ...more } }]);
};
const edit = (
  change: (row: Row) => object,
  kind: "activities" | "locations" | "offerings" | "programs",
  id: string
) =>
  camp.changeSetup((setup) => {
    const row = (setup[kind] as readonly (Row & { id: string })[]).find(
      (one) => one.id === id
    );
    assert.ok(row);
    return {
      rows: [{ do: "change", kind, row: { ...row, ...change(row) } }],
      beside: []
    } as never;
  });
const everything = (): string =>
  JSON.stringify([
    camp.kept("electiveRuns"),
    camp.kept("seats"),
    camp.kept("schedules"),
    camp.kept("camperChoices"),
    camp.kept("campers")
  ]);
/** Refused in these words, with nothing changed. */
const refuses = async (
  asking: () => Promise<unknown>,
  sentence: string
): Promise<void> => {
  const before = everything();
  await assert.rejects(asking, says(sentence));
  assert.equal(everything(), before);
};

describe("Finalize", () => {
  it("fixes the seats with the names they have, and keeps the schedule they are on", async () => {
    const assigned = await assign();
    const view = await finalize();
    assert.equal(view.run["status"], "Final");
    assert.match(String(view.run["finalizedAt"]), /^\d{4}-.*Z$/);
    assert.equal(view.revision, assigned.revision + 1);
    assert.equal(view["scheduleChanged"], false);
    const nameless = (rows: readonly Row[]) =>
      rows.map((row) => ({
        ...row,
        activityName: null,
        locationName: null,
        groupName: null
      }));
    assert.deepEqual(nameless(view.seats), assigned.seats);
    const setup = await camp.setup();
    for (const seat of view.seats) {
      const offering = setup.offerings.find(
        ({ id }) => id === seat["offeringId"]
      );
      const activity = setup.activities.find(
        ({ id }) => id === offering?.activity
      );
      assert.equal(seat["activityName"], activity?.name);
      assert.equal(
        seat["locationName"],
        setup.locations.find(({ id }) => id === activity?.location)?.name ??
          null
      );
      const group = camp
        .kept("camperChoices")
        .find(({ camper }) => camper === seat["camperId"])?.group;
      assert.equal(
        seat["groupName"],
        setup.groups.find(({ id }) => id === group)?.name
      );
    }
    assert.ok(view.seats.some(({ locationName }) => locationName !== null));
    const { finalSchedule } = keptRun();
    const version = camp
      .kept("schedules")
      .find(({ id }) => id === finalSchedule);
    assert.equal(version?.name, `Electives finalized: ${keptRun().name}`);
    assert.equal(version.status, "Version");
    const [built] = await camp.weeks();
    assert.deepEqual(version.days, built?.days);
    const versions = (await ask("SchedulesController.getVersions", {
      programId: "p2",
      weekId: "w2"
    })) as Row[];
    assert.deepEqual(
      versions.map(({ name, reason }) => [name, reason]),
      [[version.name, "ElectivesFinalized"]]
    );
  });

  it("is refused before any seat is assigned, and for another revision", async () => {
    await refuses(() => finalize(), "Assign seats first.");
    await assign();
    for (const old of [1, null, "2"]) {
      await refuses(
        () => finalize(RUN, old),
        "These seats have changed since you opened them. Reload the page to see them."
      );
    }
    await finalize();
    await refuses(
      () => finalize(),
      `"${keptRun().name}" is final, so its seats can't change. Choose Change seats first.`
    );
  });

  it("is refused once the schedule changed under the seats", async () => {
    await assign();
    setRun({ timesFingerprint: "0".repeat(64) });
    await refuses(
      () => finalize(),
      "Schedule changed since seats were assigned. Assign again first."
    );
  });

  it("names the seat that no longer fits, and why", async () => {
    const { seats } = await assign();
    const [first] = seats;
    assert.ok(first);
    const nameOf = (id: unknown) =>
      camp.kept("campers").find((one) => one.id === id)?.name ?? "";
    const setup = await camp.setup();
    const offering = setup.offerings.find(
      ({ id }) => id === first["offeringId"]
    );
    const activity = setup.activities.find(
      ({ id }) => id === offering?.activity
    )?.name;
    await edit(
      () => ({ proposed: true }),
      "offerings",
      String(first["offeringId"])
    );
    await refuses(
      () => finalize(),
      `${nameOf(first["camperId"])}'s seat in ${String(activity)} (Day 3, Period 3) no longer fits: ${String(activity)} isn't offered to their Bunk then. Move it, or assign again, then finalize.`
    );
    await edit(
      () => ({ proposed: false }),
      "offerings",
      String(first["offeringId"])
    );
    const row = camp.kept("seats").find(({ id }) => id === first["id"]);
    assert.ok(row);
    // Thursday: the first day it is on is read first, so the others before it still fit.
    camp.keep([
      { kind: "seats", id: row.id, row: { ...row, date: "2026-07-09" } }
    ]);
    await refuses(
      () => finalize(),
      `${nameOf(first["camperId"])}'s seat in ${String(activity)} (Day 4) no longer fits: their Bunk has no elective time then now. Move it, or assign again, then finalize.`
    );
  });

  it("is refused while an elective is over its seats, one at its seats is not", async () => {
    const { seats, times } = await assign();
    const at = times.find((time) =>
      seats.some(
        ({ offeringId, camperId }) =>
          offeringId === "of1" &&
          (time["groupIds"] as string[]).includes(
            camp.kept("camperChoices").find(({ camper }) => camper === camperId)
              ?.group ?? ""
          )
      )
    );
    assert.ok(at);
    const count = seats.filter(({ offeringId, camperId }) => {
      const group = camp
        .kept("camperChoices")
        .find(({ camper }) => camper === camperId)?.group;
      return (
        offeringId === "of1" &&
        (at["groupIds"] as string[]).includes(group ?? "")
      );
    }).length;
    assert.ok(count > 1);
    // No other time has as many, so this one alone is over.
    await edit(() => ({ seats: count - 1 }), "offerings", "of1");
    await assert.rejects(finalize(), (error: unknown) => {
      const { body } = error as { body: { message: string } };
      assert.match(
        body.message,
        /^Archery is over its seats on Day 3, Period 3: \d+ of \d+\. Move a camper, then finalize\.$/
      );
      return true;
    });
    await edit(() => ({ seats: null }), "offerings", "of1");
    assert.equal((await finalize()).run["status"], "Final");
  });

  it("is refused while a place holds more than fits then", async () => {
    await assign();
    // Nature Walk there, once for each of the three divisions choosing then.
    const fits = (groupsThatFit: number) =>
      edit(() => ({ groupsThatFit }), "locations", "loc2");
    for (const few of [2, 1]) {
      await fits(few);
      await refuses(
        () => finalize(),
        "Double-booked on the schedule (Nature Center, Day 3, Period 3). Fix it, then finalize."
      );
    }
    await fits(3);
    // Archery and Ropes Course are at one place: five times one of them is offered.
    await edit(() => ({ groupsThatFit: 1 }), "locations", "loc4");
    await fits(2);
    await refuses(
      () => finalize(),
      "Double-booked on the schedule (Main Field, Day 3, Period 3; Nature Center, Day 3, Period 3). Fix it, then finalize."
    );
    await edit(() => ({ groupsThatFit: 5 }), "locations", "loc4");
    await fits(3);
    assert.equal((await finalize()).run["status"], "Final");
  });

  it("counts a carried-on activity at a place, and a deleted group's electives, but no proposed one", async () => {
    const CLASH =
      "Double-booked on the schedule (Nature Center, Day 3, Period 3). Fix it, then finalize.";
    await assign();
    await finalize();
    const { finalSchedule } = keptRun();
    const built = camp.kept("schedules").find(({ id }) => id === finalSchedule);
    const wednesday = built?.days.find(({ date }) => date === WEDNESDAY);
    assert.ok(built && wednesday);
    type Day = typeof wednesday;
    /** The seats assigned again, on a schedule whose Wednesday is this. */
    const assignOn = async (day: Day): Promise<void> => {
      const days = built.days.map((one) => (one === wednesday ? day : one));
      const row = { ...built, id: "changed", days };
      camp.keep([{ kind: "schedules", id: row.id, row }]);
      setRun({ status: "Committed", schedule: row.id, finalSchedule: null });
      await assign();
    };
    // Its place holds the three divisions' electives and no more.
    const at = wednesday.blocks.findIndex(({ id }) => id === "b2");
    const swim = wednesday.items.findIndex(({ kind }) => kind === "A");
    const activity = wednesday.items[swim]?.id;
    assert.ok(at > 0 && activity);
    await edit(() => ({ location: "loc2" }), "activities", activity);
    const [first = "", ...others] = wednesday.rows;
    const cells = first.split(",");
    cells.splice(at - 1, 2, String(swim + 1), "^");
    await assignOn({ ...wednesday, rows: [cells.join(","), ...others] });
    await refuses(() => finalize(), CLASH);

    const [group, ...groups] = wednesday.groups;
    assert.ok(group);
    await assignOn({
      ...wednesday,
      groups: [{ ...group, id: "deleted" }, ...groups]
    });
    await refuses(() => finalize(), CLASH);

    await edit(() => ({ groupsThatFit: 1 }), "locations", "loc2");
    await edit(() => ({ proposed: true }), "offerings", NATURE ?? "");
    await edit(() => ({ groupsThatFit: 20 }), "locations", "loc4");
    await assignOn({
      ...wednesday,
      groups: wednesday.groups.map((one, i) =>
        i < 2 ? { ...one, id: `deleted ${String(i)}` } : one
      )
    });
    assert.equal((await finalize()).run["status"], "Final");
  });

  it("says it can't where another program may be at the same place", async () => {
    await assign();
    await camp.changeSetup(
      (setup) =>
        ({
          rows: [
            {
              do: "add",
              kind: "programs",
              row: { ...setup.programs[0], id: "teens", name: "Teens" }
            }
          ],
          beside: []
        }) as never
    );
    await refuses(
      () => finalize(),
      "This copy can't finalize seats yet when the season has more than one program."
    );
  });

  it("looks again when a seat changed while the core was asked", async () => {
    await assign();
    const { revision } = await openRun();
    let isMoved = false;
    open((request) => {
      if (request.includes('"placeClashes"') && !isMoved) {
        isMoved = true;
        setRun({ revision: revision + 1 });
      }
      return Promise.resolve(replyTo(request));
    });
    await assert.rejects(
      finalize(RUN, revision),
      says(
        "These seats have changed since you opened them. Reload the page to see them."
      )
    );
    assert.equal(keptRun().status, "Committed");
    assert.deepEqual(camp.kept("schedules"), []);
  });

  it("is refused in an archived season", async () => {
    await assign();
    await camp.archive(SEASON, true);
    const before = everything();
    await assert.rejects(finalize());
    assert.equal(everything(), before);
  });
});

describe("a final run", () => {
  beforeEach(async () => {
    await assign();
    await finalize();
  });

  it("stays as it was finalized, whatever is renamed", async () => {
    const before = await openRun();
    const download = await ask("ElectiveSeatsController.runDownload", {
      runId: RUN
    });
    await edit(() => ({ name: "Bows" }), "activities", "a1");
    const after = await openRun();
    assert.deepEqual(after.seats, before.seats);
    assert.deepEqual(after.times, before.times);
    assert.deepEqual(
      (
        (await ask("ElectiveSeatsController.runDownload", {
          runId: RUN
        })) as Row
      )["days"],
      (download as Row)["days"]
    );
  });

  it("keeps the version it is shown from", async () => {
    const versionId = keptRun().finalSchedule;
    await refuses(
      () =>
        ask("GeneratedScheduleController.deleteVersion", {
          scheduleId: DRAFT,
          versionId
        }),
      "This can't be deleted while something else still uses it. Change that first."
    );
  });

  it("starts a new version with its choices and its locked seats alone", async () => {
    const [locked] = (await openRun()).seats;
    assert.ok(locked);
    const row = camp.kept("seats").find(({ id }) => id === locked["id"]);
    camp.keep([
      { kind: "seats", id: row?.id ?? "", row: { ...row, locked: true } }
    ]);
    const old = await openRun();
    const copy = await newVersion();
    assert.notEqual(copy.run["id"], RUN);
    assert.deepEqual(
      [
        copy.run["status"],
        copy.run["newVersionOf"],
        copy.run["name"],
        copy.run["finalizedAt"],
        copy.revision,
        copy["assigned"]
      ],
      ["Committed", RUN, old.run["name"], null, 1, false]
    );
    assert.deepEqual(copy.campers, old.campers);
    assert.deepEqual(
      copy.seats.map(({ camperId, offeringId, locked, activityName }) => [
        camperId,
        offeringId,
        locked,
        activityName
      ]),
      [[locked["camperId"], locked["offeringId"], true, null]]
    );
    // The final one is as it was, and a second copy is refused.
    assert.deepEqual(await openRun(), old);
    await refuses(
      () => newVersion(),
      `"${keptRun().name}" is already being changed. Choose Draft in its menu.`
    );
    const id = String(copy.run["id"]);
    await refuses(
      () => newVersion(id),
      `"${keptRun().name}" isn't final, so there is nothing to change back. Reload the page.`
    );
    await assign(id);
    assert.equal((await finalize(id)).run["status"], "Final");
  });

  it("gives the downloads its groups' week, each thing once", async () => {
    const { view, weekName, days } = (await ask(
      "ElectiveSeatsController.runDownload",
      { runId: RUN }
    )) as {
      view: View;
      weekName: string;
      days: {
        day: string;
        blocks: Row[];
        bunks: { groupId: string; cells: (Row & { blocks: number })[] }[];
      }[];
    };
    assert.deepEqual(view, await openRun());
    const setup = await camp.setup();
    assert.equal(weekName, setup.weeks[0]?.name);
    const [built] = await camp.weeks();
    assert.ok(built);
    assert.deepEqual(
      days.map(({ day }) => day),
      built.days.map(({ date }) => date)
    );
    for (const [d, day] of built.days.entries()) {
      const its = days[d];
      assert.ok(its);
      assert.deepEqual(
        its.blocks,
        day.blocks.map(({ id, name, startTime }) => ({ id, name, startTime }))
      );
      for (const [g, row] of day.rows.entries()) {
        const cells: readonly { readonly blocks: number }[] =
          its.bunks[g]?.cells ?? [];
        const filled = row.split(",").filter((cell) => cell !== "").length;
        assert.equal(
          cells.reduce((sum, { blocks }) => sum + blocks, 0),
          filled
        );
        assert.equal(
          cells.length,
          row.split(",").filter((cell) => cell !== "" && cell !== "^").length
        );
      }
    }
    const electives = days.flatMap(({ day, bunks }) =>
      bunks.flatMap(({ cells }) =>
        cells
          .filter(({ thisSet }) => thisSet)
          .map(({ blockId, name, kind }) => [day, blockId, name, kind])
      )
    );
    assert.ok(electives.length > 0);
    assert.deepEqual(
      [...new Set(electives.map((one) => one.join(" ")))],
      [`${WEDNESDAY} b2 Chugim E`]
    );
  });

  it("alone can be downloaded", async () => {
    const copy = await newVersion();
    await assert.rejects(
      ask("ElectiveSeatsController.runDownload", { runId: copy.run["id"] }),
      says("Downloads come once seats are final. Finalize first.")
    );
  });
});

const publish = async (): Promise<Row> => {
  const seen = (await ask("GeneratedScheduleController.previewPublish", {
    scheduleId: DRAFT
  })) as { revisions: string; published: { id: string } | null };
  return (await ask("GeneratedScheduleController.publish", {
    scheduleId: DRAFT,
    seenRevisions: seen.revisions,
    seenPublishedId: seen.published?.id ?? null
  })) as Row;
};
const unpublish = async (): Promise<Row> =>
  (await ask("GeneratedScheduleController.unpublish", {
    scheduleId: DRAFT,
    seenPublishedId: published()
  })) as Row;
const published = (): string => {
  const found = camp
    .kept("schedules")
    .find(({ status }) => status === "Published");
  assert.ok(found);
  return found.id;
};
/** The draft changed, so that it can be published again: one cell more is Open. */
const changeTheWeek = async (): Promise<void> => {
  const week = await hereIn(camp).opened("p2", "w2");
  const days = week.schedule.days.map((day) => ({
    date: day.date,
    items: day.items,
    rows: day.rows.map((row, g) => {
      const cells = row.split(",");
      const at = cells.findIndex(
        (cell, b) =>
          g === 0 &&
          day.items[Number(cell) - 1]?.kind === "A" &&
          (day.locks[g] ?? "").split(",")[b] !== "1" &&
          cells[b + 1] !== "^"
      );
      return at === -1
        ? row
        : cells.map((cell, b) => (b === at ? "" : cell)).join(",");
    })
  }));
  const saved = await camp.records.save({
    ...generated(week, 1),
    season: SEASON,
    days
  });
  assert.ok("answer" in saved, JSON.stringify(saved));
};

describe("a week's seats and its published schedule", () => {
  it("stay on the draft when it is first published, and a published run goes back to it", async () => {
    await publish();
    assert.equal(keptRun().schedule, DRAFT);
    const was = published();
    setRun({ schedule: was, name: "Chugim · Week 1 · Manual Build" });
    const { revision } = keptRun();
    const done = await unpublish();
    assert.equal(done["seatsLeft"], null);
    // Published from Generated Schedule, so no word of the name was its own.
    assert.deepEqual(
      [keptRun().schedule, keptRun().revision, keptRun().name],
      [DRAFT, revision + 1, "Chugim · Week 1 · Manual Build"]
    );
  });

  it("go along when it is published again", async () => {
    await publish();
    const was = published();
    setRun({ schedule: was });
    const { revision } = keptRun();
    await changeTheWeek();
    await publish();
    assert.notEqual(published(), was);
    assert.deepEqual(
      [keptRun().schedule, keptRun().revision],
      [published(), revision + 1]
    );
    assert.equal((await openRun()).campers.length, 37);
  });

  it("stay where they are, and Unpublish says so, when the draft has its own", async () => {
    await publish();
    const was = published();
    camp.keep([
      {
        kind: "electiveRuns",
        id: "second",
        row: { ...keptRun(), id: "second", schedule: was }
      }
    ]);
    const done = await unpublish();
    assert.equal(
      done["seatsLeft"],
      "Published seats for Chugim come back when you publish again."
    );
    assert.deepEqual(
      [keptRun("second").schedule, keptRun("second").revision],
      [was, keptRun().revision]
    );
    // And the next Publish takes them along.
    await publish();
    assert.equal(keptRun("second").schedule, published());
    assert.equal(keptRun().schedule, DRAFT);
  });

  it("take the newest of each set, one being worked on and a final one each", async () => {
    await publish();
    const first = published();
    const run = keptRun();
    const more = (id: string, schedule: string, status: string) => ({
      kind: "electiveRuns" as const,
      id,
      row: { ...run, id, schedule, status }
    });
    await changeTheWeek();
    await publish();
    const second = published();
    camp.keep([
      more("old", first, "Committed"),
      more("new", second, "Committed"),
      more("old-final", first, "Final")
    ]);
    await changeTheWeek();
    await publish();
    assert.equal(keptRun("old").schedule, first);
    assert.equal(keptRun("new").schedule, published());
    assert.equal(keptRun("old-final").schedule, published());
  });
});

describe("Roots' elective seats", () => {
  it("are a final run's as it was finalized, whatever became of the schedule", async () => {
    await assign();
    await finalize();
    const counted = async (): Promise<Row[]> => {
      const table = await rootsSeats(hereIn(camp), await camp.setup(SEASON));
      return table["seats"] as Row[];
    };
    const before = await counted();
    assert.ok(before.some(({ taken }) => Number(taken) > 0));
    // The same schedule, no longer with the set in it.
    const { finalSchedule } = keptRun();
    const version = camp
      .kept("schedules")
      .find(({ id }) => id === finalSchedule);
    assert.ok(version);
    const days = version.days.map((day) => ({
      ...day,
      rows: day.rows.map(() => day.blocks.map(() => "").join(","))
    }));
    const row = { ...version, id: "emptied", days };
    camp.keep([{ kind: "schedules", id: row.id, row }]);
    setRun({ schedule: row.id });
    assert.equal((await openRun())["scheduleChanged"], true);
    assert.deepEqual(await counted(), before);
  });
});

describe("Clear at season end", () => {
  interface Picture extends Row {
    readonly stamp: string;
    readonly weeks: readonly Row[];
  }
  const picture = (): Promise<Picture> =>
    ask("ElectiveSeatsController.clearPicture", {
      seasonId: SEASON
    }) as Promise<Picture>;
  const clear = async (more: object = {}): Promise<Row> =>
    ask("ElectiveSeatsController.clearElectives", {
      request: JSON.stringify({
        seasonId: SEASON,
        weekId: null,
        stamp: (await picture()).stamp,
        ...more
      })
    }) as Promise<Row>;

  it("draws the season, and what stays", async () => {
    const drawn = await picture();
    const made = camp
      .kept("camperChoices")
      .flatMap(({ choices }) => choices.filter(({ a }) => a !== null)).length;
    assert.deepEqual(
      [drawn["seasonName"], drawn["campers"], drawn["sets"], drawn["save"]],
      [CAMP.season.name, 37, ["Chugim"], null]
    );
    assert.deepEqual(drawn["offerings"], [
      "Archery",
      "Drama",
      "Nature Walk",
      "Ropes Course"
    ]);
    const [week] = drawn.weeks;
    assert.ok(week);
    assert.deepEqual(
      [week["campers"], week["campersOnlyHere"], week["choices"]],
      [37, 37, made]
    );
    assert.deepEqual(
      [week["runs"], week["finals"], week["seats"], week["working"]],
      [1, 0, 0, [keptRun().name]]
    );
    await assign();
    await finalize();
    const [later] = (await picture()).weeks;
    assert.deepEqual(
      [later?.["finals"], later?.["seats"], later?.["lastFinalized"]],
      [1, 35, keptRun().finalizedAt]
    );
    assert.deepEqual(later?.["working"], []);
  });

  it("is refused while seats are worked on, or once anything changed", async () => {
    await refuses(
      () => clear(),
      `"${keptRun().name}" is still being worked on. Finalize first, then clear.`
    );
    const { stamp } = await picture();
    await assign();
    await finalize();
    await refuses(
      () => clear({ stamp }),
      "Something changed since this was drawn. Look again, then clear."
    );
    await refuses(() => clear({ seasonId: null }), "Nothing to clear.");
    await camp.archive(SEASON, true);
    const before = everything();
    await assert.rejects(clear());
    assert.equal(everything(), before);
  });

  it("removes the runs, choices, seats and campers for good, and then the set can go", async () => {
    await assign();
    await finalize();
    const kept = camp.kept("schedules").length;
    const { runs, campers, picture: after } = await clear();
    assert.deepEqual([runs, campers], [1, 37]);
    assert.deepEqual(
      [
        (after as Picture)["campers"],
        (after as Picture).weeks[0]?.["runs"],
        (after as Picture)["sets"]
      ],
      [0, 0, ["Chugim"]]
    );
    open();
    await camp.weeks();
    for (const kind of [
      "electiveRuns",
      "camperChoices",
      "seats",
      "campers"
    ] as const) {
      assert.deepEqual(camp.kept(kind), [], kind);
    }
    assert.equal(camp.kept("schedules").length, kept);
    await refuses(() => clear(), "Nothing to clear.");
    await ask("SeasonSetupController.deleteRecord", { recordId: SET });
    assert.deepEqual((await camp.setup()).electiveSets, []);
  });

  it("says how to reach seats left on an earlier published schedule", async () => {
    await publish();
    const was = published();
    camp.keep([
      {
        kind: "electiveRuns",
        id: "second",
        row: { ...keptRun(), id: "second", name: "Left", schedule: was }
      }
    ]);
    await unpublish();
    await assign();
    await finalize();
    const [week] = (await picture()).weeks;
    const why =
      '"Left" is still being worked on, on an earlier published schedule. Publish Week 1, then finalize, then clear.';
    assert.deepEqual(
      [
        week?.["working"],
        week?.["workingEarlier"],
        week?.["workingEarlierWhy"]
      ],
      [[], ["Left"], [why]]
    );
    await refuses(() => clear(), why);
    await publish();
    assert.equal(keptRun("second").schedule, published());
  });
});

it("a move by hand stays locked into the new version", async () => {
  await assign();
  const { campers, seats } = await openRun();
  const left = campers.find(
    ({ id }) => !seats.some(({ camperId }) => camperId === id)
  );
  assert.ok(left);
  await edit(() => ({ seats: null }), "offerings", "of3");
  await change({ camperId: left["id"], offeringId: "of3" });
  await finalize();
  const copy = await newVersion();
  assert.deepEqual(
    copy.seats.map(({ camperId, byHand }) => [camperId, byHand]),
    [[left["id"], true]]
  );
});
