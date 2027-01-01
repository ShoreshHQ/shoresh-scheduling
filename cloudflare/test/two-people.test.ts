/**
 * Two people, or two tabs, in one camp of its own, over the real Worker and the camp's own object
 * (door/web-shelf.ts). A save made after someone else's takes theirs in and is done again, so the screen's
 * own "changed since" checks decide; one that can't be done again is refused, and works the next time.
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Send } from "../../screens/records/web.ts";
import { asFile, campWithTimes } from "../app/camps.ts";
import type { Shelf } from "../app/door/shared/shelf.ts";
import { doorOver, ownCampOver, OPEN_SEASON } from "./app-doors.ts";
import { startPlace, type Place } from "./place.ts";

const { openWebShelf, CHANGED_MEANWHILE } =
  await import("../app/door/web-shelf.ts");
const { draftOf } = await import("../app/door/shared/schedules.ts");

let place: Place;
before(async () => {
  place = await startPlace();
});
after(() => place.stop());

interface Inputs {
  readonly revision: string;
  readonly days: readonly {
    readonly dateValue: string;
    readonly items: readonly { kind: string; id: string; name: string }[];
    readonly rows: readonly string[];
    readonly locks: readonly string[];
    readonly blocks: readonly { id: string }[];
    readonly groups: readonly { id: string }[];
  }[];
}
interface Row {
  readonly id: string;
  readonly name: string;
}

/** One camp, and `page()`: another tab's own camp over it. */
async function campOn(name: string) {
  const local = place.campNamed(name);
  const sent: string[] = [];
  /** While it is, each save gets there and its answer doesn't come back. */
  const line = { isCut: false };
  const send: Send = async (address, init) => {
    sent.push(address.split("/").slice(-2).join("/"));
    const reply = await local.send(address, init);
    if (line.isCut && address.endsWith("/camp/save")) {
      throw new TypeError("Failed to fetch");
    }
    return reply;
  };
  const open = (): Promise<Shelf> => openWebShelf(place.server().url, send);
  const { camp, rows } = asFile(campWithTimes("medium"));
  await (
    await open()
  ).keep({ camp, isCampNew: true, rows, file: null, all: () => rows });

  const page = async () => {
    const shelf = await open();
    const own = ownCampOver(shelf);
    const door = doorOver(own);
    const ask = <T = unknown>(call: string, what: object = {}): Promise<T> => {
      const answer = door[call];
      assert.ok(answer, call);
      return answer(
        JSON.parse(JSON.stringify(what)) as Record<string, unknown>
      ) as Promise<T>;
    };
    const setup = () => own.setup(OPEN_SEASON);
    const groups = async (): Promise<readonly Row[]> => (await setup()).groups;
    /** Renames a group as its screen does: with the name this page last saw. */
    const rename = async (at: number, to: string, seen?: string) => {
      const group = (await groups())[at];
      assert.ok(group);
      return ask<{ changed: readonly string[]; theirs?: { Name: string } }>(
        "SetupTablesController.saveRow",
        {
          record: { sobjectType: "Group__c", Id: group.id, Name: to },
          seen: { Name: seen ?? group.name },
          extras: null
        }
      );
    };
    /** The first program's first week, as Generated Schedule names it. */
    const week = async () => {
      const { programs, weeks } = await setup();
      return { programId: programs[0]?.id ?? "", weekId: weeks[0]?.id ?? "" };
    };
    const inputs = async () =>
      ask<Inputs>("GeneratedScheduleController.getInputs", await week());
    const build = async () => {
      const { revision, days } = await inputs();
      return ask<{ conflict: boolean }>(
        "GeneratedScheduleController.saveWeek",
        {
          request: {
            ...(await week()),
            scheduleId: null,
            revision,
            action: "Generate",
            option: 1,
            days: days.map(({ dateValue, items, rows: its }) => ({
              dateValue,
              items: items.map(({ kind, id, name }) => ({ kind, id, name })),
              rows: its
            })),
            engineNotes: null
          }
        }
      );
    };
    /** Locks one cell, seen at `revision` (this page's own, now, when none is given). */
    const lock = async (group: number, block: number, revision?: string) => {
      const now = await inputs();
      const { programId, weekId } = await week();
      const [day] = now.days;
      assert.ok(day);
      return ask<{ conflict: boolean }>(
        "GeneratedScheduleController.setLocks",
        {
          scheduleId: draftOf(programId, weekId),
          revision: revision ?? now.revision,
          changes: [
            {
              action: "Lock",
              dateValue: day.dateValue,
              groupId: day.groups[group]?.id,
              blockId: day.blocks[block]?.id
            }
          ]
        }
      );
    };
    const locks = async (): Promise<readonly string[]> =>
      (await inputs()).days[0]?.locks ?? [];
    /** Manual Build's first day, each group's cells as `rows` names them ("" is open). */
    const byHandDay = async () => {
      const draft = await ask<{
        schedule: { days: Inputs["days"] } | null;
      }>("ManualBuildController.getDraft", await week());
      const day = draft.schedule?.days[0];
      assert.ok(day);
      return day;
    };
    const startByHand = async () =>
      ask("ManualBuildController.startBlankWeek", await week());
    /** Puts an activity (setup's `which`th) in a cell this page saw open. */
    const place = async (group: number, block: number, which: number) => {
      const { programId, weekId } = await week();
      const day = await byHandDay();
      const activity = (await setup()).activities[which]?.id ?? "";
      return ask<{ conflicts: readonly number[] }>(
        "ManualBuildController.saveSlots",
        {
          scheduleId: `manual-${programId}-${weekId}`,
          edits: [
            {
              runs: [
                {
                  day: day.dateValue,
                  groupId: day.groups[group]?.id,
                  firstBlockId: day.blocks[block]?.id,
                  blockIds: [day.blocks[block]?.id],
                  before: [""],
                  after: [`A:${activity}`]
                }
              ]
            }
          ]
        }
      );
    };
    const cell = async (group: number, block: number): Promise<string> =>
      (await byHandDay()).rows[group]?.split(",")[block] ?? "";
    return {
      shelf,
      own,
      ask,
      setup,
      groups,
      rename,
      inputs,
      week,
      build,
      lock,
      locks,
      startByHand,
      place,
      cell
    };
  };
  const names = async (): Promise<string[]> =>
    (await (await page()).groups()).map(({ name: one }) => one);
  return { page, names, sent, line };
}

/** Cells of Manual Build's first day that a blank week leaves open. */
async function freeCells(page: {
  readonly groups: () => Promise<readonly Row[]>;
  readonly cell: (group: number, block: number) => Promise<string>;
}): Promise<[number, number][]> {
  const free: [number, number][] = [];
  for (let group = 0; group < 6; group += 1) {
    for (let block = 1; block < 4; block += 1) {
      if ((await page.cell(group, block)) === "") {
        free.push([group, block]);
      }
    }
  }
  assert.ok(free.length > 2, "a blank week has open cells");
  return free;
}

/** Refused for someone else's save. Held to the sentence the shelf has, so its wording is free. */
const isRefusedAsMeanwhile = (error: unknown): boolean => {
  assert.equal(
    (error as { body: { message: string } }).body.message,
    CHANGED_MEANWHILE
  );
  return true;
};

describe("two people in one camp", () => {
  it("keeps both names when two pages rename different groups", async () => {
    const { page, names } = await campOn("two-names");
    const [one, two] = [await page(), await page()];
    await one.rename(0, "First's");
    const said = await two.rename(1, "Second's");
    assert.deepEqual(said.changed, []);
    assert.deepEqual((await names()).slice(0, 2), ["First's", "Second's"]);
  });

  it("asks the second person when both rename the same group", async () => {
    const { page, names } = await campOn("same-name");
    const [one, two] = [await page(), await page()];
    await one.rename(0, "First's");
    const said = await two.rename(0, "Second's");
    assert.deepEqual(said.changed, ["Name"]);
    assert.equal(said.theirs?.Name, "First's");
    assert.equal((await names())[0], "First's");
    // Use yours: sent again with what they were shown.
    await two.rename(0, "Second's", "First's");
    assert.equal((await names())[0], "Second's");
  });

  it("keeps a lock through the other page's rename, and a rename through a lock", async () => {
    const { page, names } = await campOn("lock-and-name");
    const first = await page();
    assert.equal((await first.build()).conflict, false);
    const [one, two] = [await page(), await page()];
    const seen = (await two.inputs()).revision;
    await one.rename(0, "First's");
    assert.equal((await two.lock(1, 1, seen)).conflict, false);
    await one.rename(1, "First's too");
    const now = await page();
    assert.deepEqual((await names()).slice(0, 2), ["First's", "First's too"]);
    assert.equal((await now.locks())[1]?.split(",")[1], "1");
  });

  it("asks the second person when both change one week, and keeps the first's lock", async () => {
    const { page } = await campOn("two-locks");
    assert.equal((await (await page()).build()).conflict, false);
    const [one, two] = [await page(), await page()];
    const seen = (await two.inputs()).revision;
    await one.lock(0, 1);
    assert.equal((await two.lock(1, 1, seen)).conflict, true);
    const locks = await (await page()).locks();
    assert.equal(locks[0]?.split(",")[1], "1");
    assert.equal(locks[1]?.split(",")[1] ?? "", "");
  });

  it("keeps both hand changes of two cells, and asks about one cell", async () => {
    const { page } = await campOn("by-hand");
    await (await page()).startByHand();
    const [one, two] = [await page(), await page()];
    await two.startByHand();
    const free = await freeCells(await page());
    const [[a, b], [c, d]] = [free[0] ?? [0, 0], free[1] ?? [0, 0]];
    assert.deepEqual((await one.place(a, b, 0)).conflicts, []);
    assert.deepEqual((await two.place(c, d, 0)).conflicts, []);
    // The same cell as the first's: asked, and theirs stays.
    assert.deepEqual((await two.place(a, b, 1)).conflicts, [0]);
    const now = await page();
    assert.notEqual(await now.cell(a, b), "");
    assert.notEqual(await now.cell(c, d), "");
  });

  it("doesn't do a delete again: it is refused, and works the next time without a reload", async () => {
    const { page, names } = await campOn("a-delete");
    const two = await page();
    // A group nothing else names, so it can be deleted.
    const division = (await two.setup()).divisions[0]?.id;
    await two.ask("SetupTablesController.saveRow", {
      record: {
        sobjectType: "Group__c",
        Name: "Spare",
        Division__c: division
      },
      seen: null,
      extras: null
    });
    const one = await page();
    const gone = (await two.groups()).find(({ name: is }) => is === "Spare");
    assert.ok(gone);
    await one.rename(0, "First's");
    const remove = () =>
      two.ask("SeasonSetupController.deleteRecord", { recordId: gone.id });
    await assert.rejects(remove(), isRefusedAsMeanwhile);
    assert.ok((await names()).includes(gone.name));
    await remove();
    const left = await names();
    assert.equal(left[0], "First's");
    assert.ok(!left.includes(gone.name));
  });

  it("takes in the other's changes when the person comes back, without a save", async () => {
    const { page } = await campOn("come-back");
    const [one, two] = [await page(), await page()];
    await one.rename(0, "First's");
    await two.shelf.look?.();
    await two.own.whole(() => Promise.resolve());
    assert.equal((await two.groups())[0]?.name, "First's");
  });

  it("doesn't take theirs in under work that may still save what it was made from", async () => {
    const { page } = await campOn("under-work");
    const [one, two] = [await page(), await page()];
    const was = (await two.groups())[0]?.name;
    await two.own.whole(async () => {
      await one.rename(0, "First's");
      await two.shelf.look?.();
      await two.own.whole(() => Promise.resolve());
      assert.equal((await two.groups())[0]?.name, was);
    });
    await two.own.whole(() => Promise.resolve());
    assert.equal((await two.groups())[0]?.name, "First's");
  });

  it("doesn't build again with days worked out before theirs came", async () => {
    const { page } = await campOn("a-build");
    const [one, two] = [await page(), await page()];
    const { revision, days } = await two.inputs();
    await one.rename(0, "First's");
    await assert.rejects(
      two.ask("GeneratedScheduleController.saveWeek", {
        request: {
          ...(await two.week()),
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
      }),
      isRefusedAsMeanwhile
    );
  });

  it("never writes the camp's name over theirs unasked", async () => {
    const { page } = await campOn("two-camp-names");
    const [one, two] = [await page(), await page()];
    const name = (to: string) => ({
      records: [{ sobjectType: "Camp__c", Name: to }]
    });
    await one.ask("SeasonSetupController.saveRecords", name("First's Camp"));
    await assert.rejects(
      two.ask("SeasonSetupController.saveRecords", name("Second's Camp"))
    );
    assert.equal((await page()).own.kept("campNamed")[0]?.name, "First's Camp");
  });

  it("does nothing again once part of it was written, and gives up after three tries", async () => {
    const { page } = await campOn("not-twice");
    const [one, two] = [await page(), await page()];
    const named = (name: string) => [
      { kind: "campNamed" as const, id: "camp", row: { id: "camp", name } }
    ];
    let runs = 0;
    await assert.rejects(
      two.own.whole(async () => {
        runs += 1;
        two.own.keep(named("Part one"));
        // Waits for what is kept so far to be written.
        await two.own.whole(() => Promise.resolve());
        await one.own.whole(() => Promise.resolve());
        await one.rename(0, "First's").catch(() => one.rename(0, "First's"));
        two.own.keep(named("Part two"));
      }, true),
      isRefusedAsMeanwhile
    );
    assert.equal(runs, 1);
    runs = 0;
    await assert.rejects(
      two.own.whole(async () => {
        runs += 1;
        assert.ok(runs < 9, "it is tried for ever");
        await one.rename(0, `Name ${String(runs)}`);
        two.own.keep(named("Never"));
      }, true),
      isRefusedAsMeanwhile
    );
    assert.equal(runs, 3);
  });

  it("doesn't rename a saved version again over someone else's name for it", async () => {
    const { page } = await campOn("version-names");
    const first = await page();
    await first.startByHand();
    const { programId, weekId } = await first.week();
    const scheduleId = await first.ask<string>(
      "ManualBuildController.saveVersion",
      { scheduleId: `manual-${programId}-${weekId}`, name: "Draft" }
    );
    const [one, two] = [await page(), await page()];
    const rename = (by: typeof one, name: string) =>
      by.ask("SchedulesController.renameSchedule", { scheduleId, name });
    await rename(one, "First's");
    await assert.rejects(rename(two, "Second's"), isRefusedAsMeanwhile);
  });

  it("doesn't do again a save that got no answer, which may have been done", async () => {
    const { page, line } = await campOn("no-answer-once");
    const two = await page();
    await two.startByHand();
    const { programId, weekId } = await two.week();
    line.isCut = true;
    await assert.rejects(
      two.ask("ManualBuildController.saveVersion", {
        scheduleId: `manual-${programId}-${weekId}`,
        name: "Once"
      }),
      (error: { kind: string }) => error.kind === "noAnswer"
    );
    line.isCut = false;
    const kept = (await page()).own.kept("schedules");
    assert.equal(kept.filter(({ name }) => name === "Once").length, 1);
  });

  it("never takes in a camp older than the one it has", async () => {
    const { page } = await campOn("older-look");
    const [one, two] = [await page(), await page()];
    await assert.rejects(
      two.own.whole(async () => {
        await one.rename(0, "First's");
        // Found, and not taken in under this work.
        await two.shelf.look?.();
        await one.rename(0, "First's again");
        two.own.keep([
          {
            kind: "campNamed" as const,
            id: "camp",
            row: { id: "camp", name: "Mine" }
          }
        ]);
      }),
      isRefusedAsMeanwhile
    );
    for (const time of ["first", "second"]) {
      await two.own.whole(() => Promise.resolve());
      assert.equal((await two.groups())[0]?.name, "First's again", time);
    }
  });

  for (const what of ["week", "program", "season"] as const) {
    it(`doesn't delete a ${what} once more is inside it than they were asked about`, async () => {
      for (const comesBack of [true, false]) {
        const { page } = await campOn(`asked-${what}-${String(comesBack)}`);
        const maker = await page();
        const { weekId, programId } = await maker.week();
        const season = (await maker.setup()).season.id;
        // Every division of the made-up program is named elsewhere, so the program deleted is a new one.
        if (what === "program") {
          const add = async (record: object) =>
            (
              await maker.ask<{ id: string }>("SetupTablesController.saveRow", {
                record,
                seen: null,
                extras: null
              })
            ).id;
          await maker.ask("SeasonSetupController.saveRecords", {
            records: [
              { sobjectType: "Program__c", Name: "Extra", Season__c: season }
            ]
          });
          const program = (await maker.setup()).programs.find(
            ({ name }) => name === "Extra"
          )?.id;
          await add({
            sobjectType: "TimeBlock__c",
            Name: "Only",
            Program__c: program,
            StartTime__c: "09:00",
            EndTime__c: "10:00"
          });
          const division = await add({
            sobjectType: "Division__c",
            Name: "Extras",
            Program__c: program
          });
          await add({
            sobjectType: "Group__c",
            Name: "Extra 1",
            Division__c: division
          });
        }
        const [one, two] = [await page(), await page()];
        const extra = (await two.setup()).programs.find(
          ({ name }) => name === "Extra"
        );
        const built = extra?.id ?? programId;
        const recordId = { week: weekId, program: built, season }[what];
        const askFirst = () =>
          two.ask("SeasonSetupController.deletePreview", { recordId });
        const remove = () =>
          two.ask("SeasonSetupController.deleteRecord", { recordId });
        await askFirst();
        await one.ask("ManualBuildController.startBlankWeek", {
          programId: built,
          weekId
        });
        if (comesBack) {
          await two.shelf.look?.();
        }
        // However often the old question is answered.
        await assert.rejects(remove());
        await assert.rejects(remove());
        const there = await page();
        assert.equal(there.own.kept("schedules").length, 1);
        assert.equal((await there.week()).weekId, weekId);
        // Asked again, as it is now, it is theirs to delete.
        await askFirst();
        await remove();
        assert.equal((await page()).own.kept("schedules").length, 0);
      }
    });
  }

  it("doesn't rename a saved version over a name they were never shown", async () => {
    const { page } = await campOn("shown-name");
    const first = await page();
    await first.startByHand();
    const { programId, weekId } = await first.week();
    const scheduleId = await first.ask<string>(
      "ManualBuildController.saveVersion",
      { scheduleId: `manual-${programId}-${weekId}`, name: "Draft" }
    );
    const [one, two] = [await page(), await page()];
    await two.ask("SchedulesController.getVersions", { programId, weekId });
    const rename = (by: typeof one, name: string) =>
      by.ask("SchedulesController.renameSchedule", { scheduleId, name });
    const named = async () =>
      (await page()).own.kept("schedules").find(({ id }) => id === scheduleId)
        ?.name;
    await rename(one, "First's");
    await two.shelf.look?.();
    await assert.rejects(rename(two, "Second's"));
    assert.equal(await named(), "First's");
    // Told theirs, they may use their own.
    await rename(two, "Second's");
    assert.equal(await named(), "Second's");
  });

  it("asks for no sign-in on coming back while a save of its own is in doubt", async () => {
    const { page, line } = await campOn("doubt-look");
    const [one, two] = [await page(), await page()];
    await one.rename(0, "First's");
    assert.equal(await one.shelf.look?.(), false);
    assert.equal(await two.shelf.look?.(), true);
    line.isCut = true;
    await assert.rejects(one.rename(1, "Unsure"));
    line.isCut = false;
    await two.rename(2, "Second's").catch(() => two.rename(2, "Second's"));
    assert.equal(await one.shelf.look?.(), false);
  });

  it("never loses a lock or a hand change, whatever two pages do one after another", async () => {
    const { page } = await campOn("random-pairs");
    assert.equal((await (await page()).build()).conflict, false);
    await (await page()).startByHand();
    const free = (await freeCells(await page())).slice(0, 12);
    const placed = new Map<string, number>();
    // The same pairs every run.
    let seed = 20270101;
    const below = (n: number): number => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    /** What is held, by what it is: nothing here may be lost. */
    const locked = new Set<string>();
    const named = new Map<number, string>();
    const pages = [await page(), await page()];
    for (let step = 0; step < 36; step += 1) {
      const at = below(2);
      const mine = pages[at];
      assert.ok(mine);
      const doing = below(3);
      if (doing === 2) {
        const [group, block] = free[below(free.length)] ?? [0, 0];
        const key = `${String(group)}.${String(block)}`;
        const which = below(2);
        const first = placed.get(key);
        const said = await mine.place(group, block, which);
        // Another activity than the cell holds by now is asked about, and theirs stays.
        const isAsked = first !== undefined && first !== which;
        assert.deepEqual(said.conflicts, isAsked ? [0] : [], key);
        placed.set(key, first ?? which);
      } else if (doing === 0) {
        const [group, block] = [below(6), 1 + below(3)];
        const key = `${String(group)}.${String(block)}`;
        if (!locked.has(key)) {
          // What this page saw may be old: its own screen then says so, and they look again.
          const said = await mine.lock(group, block);
          if (said.conflict) {
            assert.equal((await mine.lock(group, block)).conflict, false);
          }
          locked.add(key);
        }
      } else {
        const group = below(6);
        const to = `Name ${String(step)}`;
        const said = await mine.rename(group, to);
        if (said.changed.length > 0) {
          await mine.rename(group, to, said.theirs?.Name);
        }
        named.set(group, to);
      }
      const there = await page();
      const locks = await there.locks();
      for (const key of locked) {
        const [group = 0, block = 0] = key.split(".").map(Number);
        assert.equal(
          locks[group]?.split(",")[block],
          "1",
          `${key} at ${String(step)}`
        );
      }
      for (const key of placed.keys()) {
        const [group = 0, block = 0] = key.split(".").map(Number);
        assert.notEqual(
          await there.cell(group, block),
          "",
          `${key} at ${String(step)}`
        );
      }
      const groups = await there.groups();
      for (const [group, to] of named) {
        assert.equal(
          groups[group]?.name,
          to,
          `group ${String(group)} at ${String(step)}`
        );
      }
    }
  });
});
