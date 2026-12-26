/**
 * A rainy day on both week screens: the week kept first, cells and the marks they leave saved as one, and
 * where the marks go from there. Expected is what RainyDayTest and WeekApplyKeepTest expect (docs/adr/0019).
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { ask, tab } from "./app-doors.ts";
import {
  ARCHERY,
  CRAFTS,
  DAYS,
  MUSIC,
  ONE,
  openWeeks,
  PROGRAM,
  SWIM,
  TWO,
  type Screen,
  type Weeks
} from "./app-weeks.ts";

const [MONDAY, TUESDAY] = DAYS[ONE];
/** Acorns' Period 1, and Badgers', on Monday. */
const switched = (activity: string, group = "g00"): string =>
  `${group}|b0|${activity.slice(2)}|switched`;
const full = (activity: string, group = "g01"): string =>
  `${group}|b0|${activity.slice(2)}`;
const AFTER = [switched(MUSIC), full(ARCHERY)];

interface Saved {
  readonly conflicts: readonly number[];
  readonly revision: string | null;
}
interface Opened {
  readonly days: readonly {
    readonly dateValue: string;
    readonly rain: readonly string[];
  }[];
}
interface Preview {
  readonly revisions: string;
  readonly published: { readonly id: string } | null;
  readonly changes: readonly string[];
  readonly changeCount: number;
  readonly rainDayCount: number;
}

let weeks: Weeks;
let isFull = false;
beforeEach(async () => {
  isFull = false;
  weeks = await openWeeks(tab(() => isFull));
});
const refused = (message: string) => (error: unknown) => {
  assert.equal((error as { body: { message: string } }).body.message, message);
  return true;
};

for (const screen of ["Generated", "Manual"] as const satisfies Screen[]) {
  const controller =
    screen === "Manual"
      ? "ManualBuildController"
      : "GeneratedScheduleController";

  describe(`a rainy day on ${screen === "Manual" ? "Manual Build" : "Generated Schedule"}`, () => {
    const scheduleId = `${screen.toLowerCase()}-${PROGRAM}-${ONE}`;
    /** Cells of a group's Monday Period 1, and the marks, as one edit. */
    const save = async (
      cells: readonly (readonly [group: string, was: string, now: string])[],
      rain?: unknown,
      isUndo = false,
      seen?: string | null
    ): Promise<Saved> => {
      const seenLocks = new Map<string, string>();
      for (const [group] of cells) {
        const [cell = ""] = await weeks.row(screen, ONE, 0, group);
        seenLocks.set(group, cell.endsWith("*") ? "1" : "");
      }
      const edit = {
        runs: cells.map(([groupId, was, now]) => ({
          day: MONDAY,
          groupId,
          firstBlockId: "b0",
          blockIds: ["b0"],
          before: [was],
          after: [now],
          ...(screen === "Generated" && {
            locksBefore: [seenLocks.get(groupId) ?? ""],
            ...(isUndo && { locksAfter: [""] })
          })
        })),
        ...(rain !== undefined && { rain })
      };
      return (await ask(
        `${controller}.saveSlots`,
        screen === "Manual"
          ? { scheduleId, edits: [edit] }
          : {
              request: {
                scheduleId,
                edits: [edit],
                revision: seen ?? (await weeks.seen(screen, ONE)),
                engineNotes: null
              }
            }
      )) as Saved;
    };
    const on = (day: string, ...cells: string[]): object[] => [{ day, cells }];
    const marksOf = async (id: string): Promise<(readonly string[])[]> =>
      (
        (await ask("SchedulesController.openSchedule", {
          scheduleId: id
        })) as Opened
      ).days.map(({ rain }) => rain);
    const marks = async (): Promise<readonly string[]> => {
      const [monday, ...others] = await marksOf(scheduleId);
      assert.deepEqual(others.flat(), []);
      const shown = (await weeks.days(screen, ONE)) as unknown as
        Opened["days"] | null;
      assert.deepEqual(
        shown?.[0]?.rain,
        monday,
        "its own screen says the same"
      );
      return monday ?? [];
    };
    const itRains = (): Promise<Saved> =>
      save(
        [["g00", ARCHERY, MUSIC]],
        on(MONDAY, full(ARCHERY), switched(MUSIC))
      );
    const keep = (name: string): Promise<string> =>
      ask(`RainyDayController.keep${screen}Week`, {
        scheduleId,
        name
      }) as Promise<string>;
    const preview = (): Promise<Preview> =>
      ask(`${controller}.previewPublish`, { scheduleId }) as Promise<Preview>;
    const publish = async (): Promise<string> => {
      const { revisions, published } = await preview();
      const done = (await ask(`${controller}.publish`, {
        scheduleId,
        seenRevisions: revisions,
        seenPublishedId: published?.id ?? null
      })) as { published: { id: string } };
      return done.published.id;
    };

    /** A cell changed as a person does, unlocked first: a rainy day leaves what is locked alone. */
    const put = async (
      day: number,
      group: string,
      after: string
    ): Promise<void> => {
      const unlock = async (): Promise<void> => {
        if (screen === "Generated") {
          await weeks.lock(ONE, { action: "Unlock", groupId: group });
        }
      };
      await unlock();
      await weeks.put(screen, ONE, [day, group, 0], [after]);
      await unlock();
    };

    beforeEach(async () => {
      // The first time block is Open in both weeks, but for what a test puts there.
      await weeks.off(ONE, { fixedActivity: "fix2" });
      await weeks.off(TWO, { fixedActivity: "fix2" });
      await weeks.start(screen, ONE);
      await put(0, "g00", ARCHERY);
      await put(0, "g01", ARCHERY);
    });

    it("keeps the week first, as an automatic version", async () => {
      const id = await keep("Before rainy Monday");
      await itRains();
      const [version] = await weeks.versions(screen, ONE);
      assert.deepEqual(
        [version?.id, version?.name],
        [id, "Before rainy Monday"]
      );
      assert.equal(
        weeks.camp.kept("scheduleFacts").find((one) => one.id === id)?.reason,
        "AutoSaved"
      );
      const long = `Before Clear ${"B".repeat(80)} · Monday`;
      await keep(long);
      const [newest] = await weeks.versions(screen, ONE);
      assert.equal(newest?.name, `${long.slice(0, 77)}...`);
      await assert.rejects(
        ask(`RainyDayController.keep${screen}Week`, {
          scheduleId: "nowhere",
          name: "Before rainy Monday"
        }),
        refused("That schedule was not found, or you do not have access to it.")
      );
    });

    it("saves the switch and its marks as one, there after a reload", async () => {
      const saved = await itRains();
      assert.deepEqual(saved.conflicts, []);
      assert.deepEqual(await marks(), AFTER);
      weeks.reload();
      assert.deepEqual(await marks(), AFTER);
      assert.equal(
        (await weeks.row(screen, ONE, 0, "g00"))[0]?.replace("*", ""),
        MUSIC
      );
    });

    it("neither is kept when the tab is full or the cell was changed since", async () => {
      isFull = true;
      await assert.rejects(
        itRains(),
        refused(
          "This browser didn't keep it. Make some room on this device, then try again."
        )
      );
      isFull = false;
      const late = await save([["g00", CRAFTS, MUSIC]], on(MONDAY, ...AFTER));
      assert.deepEqual(late.conflicts, [0]);
      assert.deepEqual(await marks(), []);
    });

    it("takes marks alone, when nothing had anything indoors to switch to", async () => {
      const saved = await save([], on(MONDAY, full(ARCHERY)));
      assert.deepEqual(saved.conflicts, []);
      assert.equal(saved.revision === null, screen === "Manual");
      assert.deepEqual(await marks(), [full(ARCHERY)]);
    });

    it("an edit sent as nothing, or of nothing, is refused in words", async () => {
      for (const [edits, says] of [
        [
          [null],
          "That change could not be read. Reload the page and try again."
        ],
        [
          [{ runs: [null] }],
          "That day is not in this schedule. Reload the page."
        ]
      ] as const) {
        const asked = { scheduleId, edits };
        await assert.rejects(
          ask(
            `${controller}.saveSlots`,
            screen === "Manual"
              ? asked
              : {
                  request: {
                    ...asked,
                    revision: await weeks.seen(screen, ONE),
                    engineNotes: null
                  }
                }
          ),
          refused(says)
        );
      }
    });

    if (screen === "Generated") {
      it("takes no marks alone onto a week someone changed since", async () => {
        const seen = await weeks.seen(screen, ONE);
        await put(0, "g02", SWIM);
        const late = await save([], on(MONDAY, full(ARCHERY)), false, seen);
        assert.deepEqual(late.conflicts, [0]);
        assert.deepEqual(await marks(), []);
      });
    }

    it("a mark goes when its cell changes, for good, and stays when another does", async () => {
      await itRains();
      await put(0, "g02", SWIM);
      assert.deepEqual(await marks(), AFTER);
      await put(0, "g01", SWIM);
      assert.deepEqual(await marks(), [switched(MUSIC)]);
      await put(0, "g01", ARCHERY);
      assert.deepEqual(await marks(), [switched(MUSIC)]);
    });

    it("Undo puts the cells back and takes the marks away", async () => {
      await itRains();
      const undone = await save([["g00", MUSIC, ARCHERY]], on(MONDAY), true);
      assert.deepEqual(undone.conflicts, []);
      assert.deepEqual(await marks(), []);
    });

    it("a second rainy day leaves the first's marks", async () => {
      await itRains();
      await put(1, "g00", ARCHERY);
      await save([], on(TUESDAY, full(ARCHERY, "g00")));
      const [monday, tuesday] = await marksOf(scheduleId);
      assert.deepEqual([monday, tuesday], [AFTER, [full(ARCHERY, "g00")]]);
    });

    it("keeps no mark on a cell that doesn't hold its activity", async () => {
      await save(
        [["g00", ARCHERY, MUSIC]],
        on(MONDAY, full(ARCHERY), full(ARCHERY, "g02"), full(SWIM, "g00"))
      );
      assert.deepEqual(await marks(), [full(ARCHERY)]);
    });

    it("refuses marks it can't read, and a day not in the schedule, with nothing saved", async () => {
      const cells = [["g00", ARCHERY, MUSIC]] as const;
      const unread =
        "That change could not be read. Reload the page and try again.";
      for (const rain of [
        on(MONDAY, "g01|b0"),
        on(MONDAY, `${full(ARCHERY)}|wet`),
        on(MONDAY, `${full(ARCHERY)}|wet|switched`),
        on(MONDAY, "||"),
        [{ cells: [] }],
        [null],
        "wet"
      ]) {
        await assert.rejects(
          save(cells, rain),
          refused(unread),
          JSON.stringify(rain)
        );
      }
      await assert.rejects(
        save(cells, on("2026-07-25", full(ARCHERY))),
        refused("That day is not in this schedule. Reload the page.")
      );
      assert.equal(
        (await weeks.row(screen, ONE, 0, "g00"))[0]?.replace("*", ""),
        ARCHERY
      );
    });

    it("the version from before brings the dry day back, and one from after its marks", async () => {
      const dry = await keep("Before rainy Monday");
      await itRains();
      const wet = await keep("Wet");
      assert.deepEqual((await marksOf(wet))[0], AFTER);
      const restore = async (versionId: string): Promise<void> => {
        await ask(`${controller}.restoreVersion`, {
          scheduleId,
          versionId,
          seenRevisions: await weeks.seen(screen, ONE)
        });
      };
      await restore(dry);
      assert.deepEqual(await marks(), []);
      await restore(wet);
      assert.deepEqual(await marks(), AFTER);
      await ask(`${controller}.deleteVersion`, { scheduleId, versionId: wet });
      assert.equal(
        weeks.camp.kept("rainMarks").some(({ id }) => id === wet),
        false
      );
    });

    it("is published with its marks, and says when only they changed", async () => {
      await itRains();
      const published = await publish();
      assert.deepEqual((await marksOf(published))[0], AFTER);
      assert.equal((await preview()).changeCount, 0);
      // Changed and put back: the same cells, the raindrop gone.
      await put(0, "g00", SWIM);
      await put(0, "g00", MUSIC);
      const { changes, rainDayCount } = await preview();
      assert.deepEqual(
        [changes, rainDayCount],
        [["Day 1: rain marks changed"], 1]
      );
      assert.deepEqual((await marksOf(published))[0], AFTER);
      const again = await publish();
      assert.deepEqual((await marksOf(again))[0], [full(ARCHERY)]);
    });

    it("a rainy day stays as it is when a week is applied, in either week", async () => {
      await itRains();
      await put(1, "g00", CRAFTS);
      await weeks.start(screen, TWO);
      const applying = async (
        from: string,
        weekId: string
      ): Promise<readonly string[]> => {
        const { seen } = (await ask("WeekApplyController.previewApply", {
          scheduleId: from,
          weekId,
          seenRevisions: null
        })) as { seen: string };
        const { leftOut } = (await ask("WeekApplyController.applyToWeek", {
          scheduleId: from,
          weekId,
          seen
        })) as { leftOut: readonly string[] };
        return leftOut;
      };
      const said = "Day 1: rainy day, stays as it is";
      assert.ok((await applying(scheduleId, TWO)).includes(said));
      const there = await weeks.row(screen, TWO, 0, "g00");
      assert.notEqual(there[0]?.replace("*", ""), MUSIC);
      const tuesday = await weeks.row(screen, TWO, 1, "g00");
      assert.equal(tuesday[0]?.replace("*", ""), CRAFTS);
      // And back: nothing comes into it, nothing goes from it.
      const back = await applying(
        `${screen.toLowerCase()}-${PROGRAM}-${TWO}`,
        ONE
      );
      assert.ok(back.includes(said));
      assert.deepEqual(await marks(), AFTER);
    });
  });
}

describe("a day a special day replaces, when a week is applied", () => {
  it("stays as it is, by the special day of either week", async () => {
    await weeks.off(ONE, { fixedActivity: "fix2" });
    await weeks.off(TWO, { fixedActivity: "fix2" });
    await weeks.start("Manual", ONE);
    await weeks.start("Manual", TWO);
    const { id } = (await ask("SetupTablesController.saveRow", {
      record: {
        sobjectType: "SpecialDay__c",
        Season__c: "season",
        Name: "Color War"
      }
    })) as { id: string };
    const put = (weekId: string, day: string): Promise<unknown> =>
      ask("SpecialPlacingController.putOnDay", {
        request: { specialDayId: id, weekId, day, answer: null }
      });
    for (const [day, group] of [
      [0, "g00"],
      [1, "g00"],
      [2, "g00"]
    ] as const) {
      await weeks.put("Manual", ONE, [day, group, 0], [CRAFTS]);
    }
    await put(ONE, "Monday");
    await put(TWO, "Tuesday");
    const scheduleId = `manual-${PROGRAM}-${ONE}`;
    const { seen } = (await ask("WeekApplyController.previewApply", {
      scheduleId,
      weekId: TWO,
      seenRevisions: null
    })) as { seen: string };
    const { leftOut } = (await ask("WeekApplyController.applyToWeek", {
      scheduleId,
      weekId: TWO,
      seen
    })) as { leftOut: readonly string[] };
    assert.deepEqual(
      leftOut.filter((line) => line.includes("Color War")),
      ["Day 1: Color War stays", "Day 2: Color War stays"]
    );
    const held = await Promise.all(
      [0, 1, 2].map((day) => weeks.row("Manual", TWO, day, "g00"))
    );
    assert.deepEqual(
      held.map((row) => row[0]),
      ["", "", CRAFTS]
    );
  });
});
