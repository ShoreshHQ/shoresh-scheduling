/**
 * One week repeated on another, on the app's page (app/door/week/week-apply.ts, apply-plan.ts). What is expected
 * is what WeekApplyTest, WeekApplyKeepTest and WeekApplyWeeklyTest expect (WEEK-6.2, WEEK-6.20).
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { ask, tab, refusedWith } from "./app-doors.ts";
import {
  archived,
  ARCHERY,
  CANOE,
  changedMeanwhile,
  CHUGIM,
  CRAFTS,
  LUNCH,
  MUSIC,
  nextSeason,
  NOTES,
  ONE,
  openWeeks,
  PROGRAM,
  SWIM,
  TWO,
  type Screen,
  type WeekId,
  type Weeks
} from "./app-weeks.ts";

interface Outcome {
  readonly weekId: string;
  readonly weekName: string;
  readonly seen: string | null;
  readonly cellsChanging: number;
  readonly keptLocked: readonly string[];
  readonly handEditsReplaced: readonly string[];
  readonly leftOut: readonly string[];
  readonly notPlaced: readonly string[];
  readonly startsDraft: boolean;
  readonly published: boolean;
  readonly problem: string | null;
  readonly changedSince: boolean;
  readonly applied: boolean;
}

let weeks: Weeks;
let isFull = false;
const previewOf = (
  scheduleId: string,
  weekId: string = TWO,
  seenRevisions: string | null = null
): Promise<Outcome> =>
  ask("WeekApplyController.previewApply", {
    scheduleId,
    weekId,
    seenRevisions
  }) as Promise<Outcome>;
const apply = (
  scheduleId: string,
  seen: string | null,
  weekId: string = TWO
): Promise<Outcome> =>
  ask("WeekApplyController.applyToWeek", {
    scheduleId,
    weekId,
    seen
  }) as Promise<Outcome>;
/** Looked at, then applied, as the screen does. */
const applied = async (
  scheduleId: string,
  weekId: WeekId = TWO
): Promise<Outcome> => {
  const { seen, ...preview } = await previewOf(scheduleId, weekId);
  const done = await apply(scheduleId, seen, weekId);
  assert.deepEqual(
    { ...done, applied: false, seen: null },
    { ...preview, seen: null },
    "it did other than it said it would"
  );
  return done;
};

beforeEach(async () => {
  isFull = false;
  weeks = await openWeeks(tab(() => isFull));
  // Both weeks' first time blocks are Open, and Chugim meets in neither.
  await weeks.off(TWO, { fixedActivity: "fix2" });
  await weeks.setup({
    do: "delete",
    kind: "electiveSets",
    id: CHUGIM.slice(2)
  });
});

for (const screen of ["Generated", "Manual"] as const) {
  const [byHand, id] = [
    screen === "Generated" ? "+" : "",
    screen.toLowerCase()
  ];
  const source = `${id}-${PROGRAM}-${ONE}`;
  const put = (
    week: WeekId,
    at: readonly [number, string, number],
    after: readonly string[],
    on: Screen = screen
  ): Promise<void> => weeks.put(on, week, at, after);
  const row = (week: WeekId, day: number, group: string): Promise<string[]> =>
    weeks.row(screen, week, day, group);

  describe(`a week of ${screen === "Generated" ? "Generated Schedule" : "Manual Build"} applied to another`, () => {
    beforeEach(async () => {
      await weeks.start(screen, ONE);
      await put(ONE, [0, "g00", 0], [ARCHERY]);
    });

    it("is only looked at, then goes by its days into a new draft", async () => {
      await put(ONE, [2, "g01", 2], [CANOE, `^${CANOE}`]);
      const before = await weeks.days(screen, TWO);
      const preview = await previewOf(source);
      assert.equal(preview.startsDraft, true);
      assert.equal(preview.cellsChanging, 3);
      assert.equal(preview.weekName, "Session 2");
      assert.equal(preview.applied, false);
      assert.deepEqual(await weeks.days(screen, TWO), before);
      const done = await apply(source, preview.seen);
      assert.equal(done.applied, true);
      weeks.reload();
      assert.equal((await row(TWO, 0, "g00"))[0], ARCHERY + byHand);
      assert.deepEqual((await row(TWO, 2, "g01")).slice(2, 4), [
        CANOE + byHand,
        `^${CANOE}${byHand}`
      ]);
      // Set times are never marked, and a new draft replaced nothing, so nothing was kept first.
      assert.equal((await row(TWO, 0, "g00"))[4], LUNCH);
      assert.deepEqual(await weeks.versions(screen, TWO), []);
      // The other screen's week is still not started.
      const other = screen === "Manual" ? "Generated" : "Manual";
      assert.equal(
        other === "Manual"
          ? await weeks.days(other, TWO)
          : (await weeks.row(other, TWO, 0, "g00"))[0],
        other === "Manual" ? null : ""
      );
    });

    it("takes off what it doesn't have, leaves what is the same, and keeps the week first", async () => {
      await weeks.start(screen, TWO);
      await put(TWO, [0, "g00", 0], [ARCHERY]);
      await put(TWO, [0, "g01", 0], [CRAFTS]);
      const before = await weeks.days(screen, TWO);
      const done = await applied(source);
      assert.equal(done.startsDraft, false);
      assert.equal(done.cellsChanging, 1, "only Arts & Crafts comes off");
      assert.equal((await row(TWO, 0, "g01"))[0], "");
      // The same already, and now this week's own choice too: a Rebuild keeps it (WEEK-6.20).
      assert.equal((await row(TWO, 0, "g00"))[0], ARCHERY + byHand);
      const [kept, ...more] = await weeks.versions(screen, TWO);
      assert.deepEqual([kept?.name, more], ["Before applying Week 1", []]);
      const version = (await ask("SchedulesController.openSchedule", {
        scheduleId: kept?.id
      })) as { days: { rows: string[] }[] };
      assert.deepEqual(
        version.days.map(({ rows }) => rows),
        before?.map(({ rows }) => rows)
      );
    });

    it("changes nothing, and keeps no version, when nothing would be different", async () => {
      await weeks.start(screen, TWO);
      await put(TWO, [0, "g00", 0], [ARCHERY]);
      const before = await weeks.days(screen, TWO);
      const done = await applied(source);
      assert.deepEqual([done.applied, done.cellsChanging], [false, 0]);
      assert.deepEqual(await weeks.days(screen, TWO), before);
      assert.deepEqual(await weeks.versions(screen, TWO), []);
    });

    it("never touches a group away in either week, said once", async () => {
      await weeks.off(TWO, { group: "g01" });
      await weeks.start(screen, TWO);
      await put(TWO, [0, "g02", 0], [CRAFTS]);
      await put(ONE, [0, "g01", 0], [SWIM]);
      await put(ONE, [1, "g01", 0], [SWIM]);
      await put(ONE, [0, "g02", 0], [SWIM]);
      await weeks.off(ONE, { group: "g02" });
      const done = await applied(source);
      assert.deepEqual(done.leftOut, [
        "Badgers: away this Session, stays as it is",
        "Cardinals: away in Week 1, stays as it is",
        // As the camp's own file has it.
        "Geckos: away in Week 1, stays as it is"
      ]);
      assert.equal((await row(TWO, 0, "g02"))[0], CRAFTS + byHand);
      assert.equal((await row(TWO, 0, "g00"))[0], ARCHERY + byHand);
    });

    it("lists what can't go, and why, in the camp's words", async () => {
      await weeks.off(TWO, { activity: "a1" });
      await weeks.start(screen, TWO);
      await weeks.change("weeks", ONE, { endDate: "2026-07-11" });
      const { leftOut, applied: isApplied } = await applied(source);
      assert.equal(isApplied, false);
      assert.deepEqual(
        leftOut.filter((line) => !line.startsWith("Geckos")),
        ["Archery · Acorns · Day 1: not running this Session"]
      );
    });

    it("keeps the days it has none of, and lists those only it has", async () => {
      await weeks.start(screen, TWO);
      await put(TWO, [0, "g00", 0], [CRAFTS]);
      await put(TWO, [4, "g00", 0], [CRAFTS]);
      // Session 1 starts on its Tuesday in another copy of the camp: no Monday there.
      weeks = await openWeeks();
      await weeks.off(TWO, { fixedActivity: "fix2" });
      await weeks.setup({
        do: "delete",
        kind: "electiveSets",
        id: CHUGIM.slice(2)
      });
      await weeks.change("weeks", TWO, { startDate: "2026-07-14" });
      await weeks.start(screen, ONE);
      await weeks.start(screen, TWO);
      await put(ONE, [0, "g00", 1], [MUSIC]);
      await put(TWO, [0, "g00", 0], [ARCHERY]);
      const there = await applied(source);
      assert.ok(
        there.leftOut.includes("Day 1: that week has no such day"),
        there.leftOut.join("; ")
      );
      const back = await previewOf(`${id}-${PROGRAM}-${TWO}`, ONE);
      assert.ok(
        back.leftOut.includes("Day 1: stays as it is"),
        back.leftOut.join("; ")
      );
    });

    it("goes by its own season's setup, when the screens open on another", async () => {
      await put(ONE, [1, "g00", 1], [CRAFTS]);
      const before = await previewOf(source);
      await nextSeason(weeks);
      const { seen, ...after } = await previewOf(source);
      assert.deepEqual({ seen, ...after }, before);
      assert.equal((await apply(source, seen)).applied, true);
      assert.equal((await row(TWO, 1, "g00"))[1], CRAFTS + byHand);
    });

    it("is refused when either week was saved since it was looked at", async () => {
      await weeks.start(screen, TWO);
      const first = await previewOf(source);
      await put(TWO, [1, "g00", 0], [CRAFTS]);
      const now = await weeks.days(screen, TWO);
      const late = await apply(source, first.seen);
      assert.deepEqual([late.changedSince, late.applied], [true, false]);
      const second = await previewOf(source);
      await put(ONE, [1, "g00", 0], [CRAFTS]);
      assert.equal((await apply(source, second.seen)).changedSince, true);
      assert.equal((await apply(source, null)).changedSince, true);
      assert.deepEqual(await weeks.days(screen, TWO), now);
      assert.deepEqual(await weeks.versions(screen, TWO), []);
    });

    it("never takes the place of a change saved while it is worked out", async () => {
      let seen: string | null = null;
      const points = await changedMeanwhile(
        async () => {
          weeks = await openWeeks();
          await weeks.start(screen, ONE);
          await put(ONE, [0, "g00", 1], [ARCHERY]);
          await weeks.start(screen, TWO);
          ({ seen } = await previewOf(source));
          return weeks;
        },
        () => apply(source, seen),
        () => put(TWO, [1, "g00", 0], [CRAFTS]),
        async (late) => {
          assert.deepEqual([late.changedSince, late.applied], [true, false]);
          assert.equal((await row(TWO, 1, "g00"))[0], CRAFTS + byHand);
          assert.deepEqual(await weeks.versions(screen, TWO), []);
        }
      );
      assert.ok(points >= 2, `only ${String(points)} points`);
    });

    it("is refused when a week looked at with no draft was started since", async () => {
      const { seen } = await previewOf(source);
      await weeks.start(screen, TWO);
      assert.equal((await apply(source, seen)).changedSince, true);
    });

    it("says at once when the week on screen isn't as it was seen there", async () => {
      const seen = await weeks.seen(screen, ONE);
      assert.equal((await previewOf(source, TWO, seen)).changedSince, false);
      await put(ONE, [1, "g00", 0], [CRAFTS]);
      const late = await previewOf(source, TWO, seen);
      assert.deepEqual(
        [late.changedSince, late.seen, late.cellsChanging],
        [true, null, 0]
      );
    });

    it("isn't changed at all when the tab is full", async () => {
      await weeks.start(screen, TWO);
      const { seen } = await previewOf(source);
      const before = await weeks.days(screen, TWO);
      isFull = true;
      await assert.rejects(
        apply(source, seen),
        refusedWith(
          "This browser didn't keep it. Make some room on this device, then try again."
        )
      );
      assert.deepEqual(await weeks.days(screen, TWO), before);
      assert.deepEqual(await weeks.versions(screen, TWO), []);
    });

    it("isn't applied in an archived season", async () => {
      await weeks.start(screen, TWO);
      const { seen } = await previewOf(source);
      const before = await weeks.days(screen, TWO);
      const why = await archived(weeks);
      await assert.rejects(apply(source, seen), refusedWith(why));
      assert.deepEqual(await weeks.days(screen, TWO), before);
      assert.deepEqual(await weeks.versions(screen, TWO), []);
    });

    it("puts its own length in place of the same activity shorter or longer there", async () => {
      await put(ONE, [0, "g01", 1], [CANOE, `^${CANOE}`]);
      await put(ONE, [0, "g02", 1], [CANOE]);
      await weeks.start(screen, TWO);
      await put(TWO, [0, "g01", 1], [CANOE]);
      await put(TWO, [0, "g02", 1], [CANOE, `^${CANOE}`]);
      const { cellsChanging, leftOut, handEditsReplaced } =
        await applied(source);
      // Their own Canoe is there, but not as they left it: that is said too.
      assert.deepEqual(
        handEditsReplaced,
        screen === "Manual"
          ? []
          : [
              "Canoeing · Badgers · Day 1 · Period 2",
              "Canoeing · Cardinals · Day 1 · Period 2"
            ]
      );
      // Archery's cell, and one of each of these.
      assert.equal(cellsChanging, 3);
      assert.ok(!leftOut.some((line) => line.startsWith("Canoe")));
      assert.deepEqual((await row(TWO, 0, "g01")).slice(1, 3), [
        CANOE + byHand,
        `^${CANOE}${byHand}`
      ]);
      assert.deepEqual((await row(TWO, 0, "g02")).slice(1, 3), [
        CANOE + byHand,
        ""
      ]);
    });

    it("onto itself, or from nothing, is refused", async () => {
      for (const asked of [previewOf(source, ONE), apply(source, "1|1", ONE)]) {
        await assert.rejects(asked, refusedWith("That is the Session itself."));
      }
      await assert.rejects(
        previewOf("nowhere"),
        refusedWith(
          "That schedule was not found, or you do not have access to it."
        )
      );
    });

    it("leaves what is published there as it is, and says there is one", async () => {
      await weeks.start(screen, TWO);
      const controller = `${screen === "Manual" ? "ManualBuild" : "GeneratedSchedule"}Controller`;
      const scheduleId = `${id}-${PROGRAM}-${TWO}`;
      const { revisions } = (await ask(`${controller}.previewPublish`, {
        scheduleId
      })) as { revisions: string };
      const { published } = (await ask(`${controller}.publish`, {
        scheduleId,
        seenRevisions: revisions,
        seenPublishedId: null
      })) as { published: { id: string } };
      const of = (): Promise<unknown> =>
        ask("SchedulesController.openSchedule", { scheduleId: published.id });
      const before = await of();
      const done = await applied(source);
      assert.deepEqual([done.published, done.applied], [true, true]);
      assert.deepEqual(await of(), before);
    });
  });
}

it("a generated week applied onto one never built makes it Option 1", async () => {
  await weeks.start("Generated", ONE);
  await weeks.put("Generated", ONE, [0, "g00", 0], [ARCHERY]);
  const done = await applied(`generated-${PROGRAM}-${ONE}`);
  assert.deepEqual([done.startsDraft, done.applied], [true, true]);
  const made = (await weeks.camp.weeks()).find(({ week }) => week === TWO);
  assert.equal(made?.option, 1);
});

describe("a week applied onto Generated Schedule", () => {
  const source = `generated-${PROGRAM}-${ONE}`;
  beforeEach(async () => {
    await weeks.start("Generated", ONE);
    await weeks.start("Generated", TWO);
    await weeks.put("Generated", ONE, [0, "g00", 0], [ARCHERY]);
  });

  it("never touches a locked cell, listed in full, and says what it was in the way of", async () => {
    await weeks.put("Generated", TWO, [0, "g00", 0], [CRAFTS]);
    await weeks.put("Generated", ONE, [0, "g01", 0], [CRAFTS]);
    for (const groupId of ["g00", "g01"]) {
      await weeks.lock(TWO, {
        action: "Lock",
        dateValue: "2026-07-13",
        groupId,
        blockId: "b0"
      });
    }
    const before = await weeks.days("Generated", TWO);
    const done = await applied(source);
    assert.equal(done.applied, false);
    assert.deepEqual(done.handEditsReplaced, []);
    assert.deepEqual(done.keptLocked, [
      "Arts & Crafts · Acorns · Day 1 · Period 1",
      "Locked empty · Badgers · Day 1 · Period 1"
    ]);
    assert.deepEqual(
      done.leftOut.filter((line) => !line.startsWith("Geckos")),
      [
        "Archery · Acorns · Day 1: Arts & Crafts is there",
        "Arts & Crafts · Badgers · Day 1: locked empty"
      ]
    );
    assert.deepEqual(await weeks.days("Generated", TWO), before);
  });

  const generatedNow = async () =>
    (await weeks.camp.weeks()).find(({ week }) => week === TWO);

  it("drops the engine's notes, which were about the week it replaces", async () => {
    assert.equal((await weeks.build(TWO, { notes: NOTES })).conflict, false);
    assert.deepEqual((await generatedNow())?.notes, NOTES);
    assert.equal((await applied(source)).applied, true);
    assert.equal((await generatedNow())?.notes, null);
  });

  it("applied again replaces the cells it filled, each named as changed by hand", async () => {
    assert.equal((await applied(source)).applied, true);
    await weeks.put("Generated", ONE, [0, "g00", 0], [CRAFTS]);
    const again = await applied(source);
    assert.equal(again.applied, true);
    assert.deepEqual(again.keptLocked, []);
    assert.deepEqual(again.handEditsReplaced, [
      "Archery · Acorns · Day 1 · Period 1"
    ]);
    assert.equal(
      (await weeks.row("Generated", TWO, 0, "g00"))[0],
      CRAFTS + "+"
    );
  });

  it("names the hand edits it replaces, and the version kept first has every one, its mark too (WEEK-6.2)", async () => {
    // Theirs: one replaced, one cleared and filled, one the week doesn't have, one the same, one kept.
    await weeks.put("Generated", ONE, [0, "g01", 0], [SWIM]);
    await weeks.put("Generated", ONE, [0, "g03", 0], [SWIM]);
    await weeks.put("Generated", TWO, [0, "g00", 0], [CRAFTS]);
    await weeks.put("Generated", TWO, [0, "g01", 0], [""], ["2"]);
    await weeks.put("Generated", TWO, [0, "g02", 1], [CANOE, `^${CANOE}`]);
    await weeks.put("Generated", TWO, [0, "g03", 0], [SWIM]);
    await weeks.put("Generated", TWO, [0, "g03", 2], [MUSIC]);
    await weeks.put("Generated", TWO, [0, "g04", 1], [""], ["2"]);
    await weeks.lock(TWO, {
      action: "Lock",
      dateValue: "2026-07-13",
      groupId: "g03",
      blockId: "b2"
    });
    const before = await weeks.days("Generated", TWO);
    const done = await applied(source);
    assert.deepEqual(done.handEditsReplaced, [
      "Arts & Crafts · Acorns · Day 1 · Period 1",
      "Cleared by hand · Badgers · Day 1 · Period 1",
      "Canoeing · Cardinals · Day 1 · Period 2"
    ]);
    assert.deepEqual(done.keptLocked, [
      "Music · Dragonflies · Day 1 · Period 3"
    ]);
    const now = (group: string): Promise<string[]> =>
      weeks.row("Generated", TWO, 0, group);
    assert.equal((await now("g01"))[0], `${SWIM}+`);
    assert.deepEqual((await now("g02")).slice(1, 3), ["", ""]);
    assert.equal((await now("g04"))[1], "+", "cleared, and Open there too");
    const [kept] = await weeks.versions("Generated", TWO);
    await ask("GeneratedScheduleController.restoreVersion", {
      scheduleId: weeks.draft("Generated", TWO),
      versionId: kept?.id,
      seenRevisions: await weeks.seen("Generated", TWO)
    });
    const back = await weeks.days("Generated", TWO);
    assert.deepEqual(
      back?.map(({ rows, locks }) => [rows, locks]),
      before?.map(({ rows, locks }) => [rows, locks])
    );
  });

  it("can be a version or a published schedule, a person's own week too (WEEK-6.20)", async () => {
    await weeks.start("Manual", ONE);
    await weeks.put("Manual", ONE, [0, "g01", 0], [MUSIC]);
    const version = (await ask("ManualBuildController.saveVersion", {
      scheduleId: `manual-${PROGRAM}-${ONE}`,
      name: "Mine"
    })) as string;
    await weeks.put("Generated", TWO, [0, "g01", 0], [CRAFTS]);
    const done = await applied(version);
    assert.equal(done.applied, true);
    assert.deepEqual(done.handEditsReplaced, [
      "Arts & Crafts · Badgers · Day 1 · Period 1"
    ]);
    assert.equal((await weeks.row("Generated", TWO, 0, "g01"))[0], `${MUSIC}+`);
    assert.equal(await weeks.days("Manual", TWO), null);
  });

  it("says two groups of one name apart, by setup's names now (DIV-1.4, WEEK-6.21)", async () => {
    await weeks.put("Generated", TWO, [0, "g00", 0], [CRAFTS]);
    await weeks.change("groups", "g09", { name: "Acorns" });
    await weeks.change("activities", "a2", { name: "Craft" });
    await weeks.off(TWO, { group: "g09" });
    const done = await applied(source);
    assert.deepEqual(done.handEditsReplaced, [
      "Craft · Acorns (Lower Camp) · Day 1 · Period 1"
    ]);
    assert.ok(
      done.leftOut.includes(
        "Acorns (Upper Camp): away this Session, stays as it is"
      ),
      done.leftOut.join("; ")
    );
  });

  it("is still as seen when only setup moved on", async () => {
    const seen = await weeks.seen("Generated", ONE);
    const first = await previewOf(source, TWO, seen);
    await weeks.change("activities", "a5", { name: "Songs" });
    assert.equal((await previewOf(source, TWO, seen)).changedSince, false);
    assert.equal((await apply(source, first.seen)).applied, true);
  });
});

describe("a line said to be fine", () => {
  const scheduleId = `generated-${PROGRAM}-${ONE}`;
  const accept = (line: unknown, on: string = scheduleId): Promise<string> =>
    ask("WeekAccepts.accept", { scheduleId: on, line }) as Promise<string>;
  const read = async (on: string = scheduleId): Promise<unknown> =>
    JSON.parse(
      (await ask("WeekAccepts.accepted", { scheduleId: on })) as string
    );
  const line = (k: unknown, s: unknown = null, n: unknown = null): string =>
    JSON.stringify({ k, s, n });

  beforeEach(() => weeks.start("Generated", ONE));

  it("is there on a later visit, and once, however often it is accepted (CORE-6.8)", async () => {
    assert.deepEqual(await read(), []);
    await accept(line("under|a1|2|4", "under|a1", 2));
    await accept(line("open"));
    const all = await accept(line("under|a1|1|4", "under|a1", 3));
    const expected = [
      { k: "open", s: null, n: null },
      { k: "under|a1|1|4", s: "under|a1", n: 3 }
    ];
    assert.deepEqual(JSON.parse(all), expected);
    await accept(line("open"));
    weeks.reload();
    assert.deepEqual(await read(), expected.toReversed());
  });

  it("is each draft's own, and never a version's", async () => {
    await weeks.start("Manual", ONE);
    const manual = `manual-${PROGRAM}-${ONE}`;
    await accept(line("open"), manual);
    assert.deepEqual(await read(), []);
    const version = (await ask("ManualBuildController.saveVersion", {
      scheduleId: manual,
      name: "Mine"
    })) as string;
    assert.deepEqual(await read(version), []);
    for (const gone of [version, "nowhere"]) {
      await assert.rejects(
        accept(line("open"), gone),
        refusedWith(
          "That schedule was not found, or you do not have access to it."
        )
      );
    }
  });

  for (const screen of ["Generated", "Manual"] as const) {
    it(`isn't kept in an archived season (${screen}), and is once it is back`, async () => {
      if (screen === "Manual") {
        await weeks.start(screen, ONE);
      }
      const draft = weeks.draft(screen, ONE);
      await accept(line("before"), draft);
      const { season } = await weeks.camp.setup(ONE);
      const why = await archived(weeks);
      for (const again of [false, true]) {
        if (again) {
          weeks.reload();
        }
        await assert.rejects(accept(line("open"), draft), refusedWith(why));
        assert.equal(((await read(draft)) as unknown[]).length, 1);
      }
      await ask("SeasonArchive.bringBack", { seasonId: season.id });
      await accept(line("open"), draft);
      assert.equal(((await read(draft)) as unknown[]).length, 2);
    });
  }

  it("goes when the week is built again, and stays through a hand edit", async () => {
    await accept(line("open"));
    await weeks.put("Generated", ONE, [0, "g00", 0], [ARCHERY]);
    assert.equal(((await read()) as unknown[]).length, 1);
    const built = await weeks.build(ONE);
    assert.equal(built.conflict, false);
    assert.deepEqual(await read(), []);
  });

  it("is refused when it isn't one, and nothing is kept", async () => {
    for (const wrong of [
      undefined,
      "",
      "not json",
      "null",
      line(""),
      line("  "),
      line(4),
      line("a", 4),
      line("a", null, -1),
      line("a", null, 1.5),
      line("x".repeat(2000))
    ]) {
      await assert.rejects(
        accept(wrong),
        refusedWith("That line could not be accepted."),
        wrong
      );
    }
    assert.deepEqual(await read(), []);
  });

  it("goes, the oldest first, when there are more than a week can keep", async () => {
    const long = "y".repeat(1900);
    for (let n = 0; n < 20; n += 1) {
      await accept(line(`${String(n)}${long}`));
    }
    const kept = (await read()) as { k: string }[];
    assert.ok(kept.length < 20 && JSON.stringify(kept).length <= 32_768);
    assert.ok(kept.at(-1)?.k.startsWith("19y"));
    assert.equal(kept.length, 16);
  });
});
