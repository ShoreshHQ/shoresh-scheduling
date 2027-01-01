/**
 * An AI on a camp's own Shoresh, through the connector's front door (ai-door.ts): the shared cases, asking
 * first, two people at once, and any actions in any order. Words are read from the code that says them.
 */
import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
  marksIn,
  saysByHand,
  saysLocked,
  slotsIn
} from "../../screens/records/slots.ts";
import { campWithTimes } from "../app/camps.ts";
import { aiOn, type Ai, type Heard } from "./ai-door.ts";
import { CASES, type At, type Cell, type Screen } from "./ai-cases.ts";
import { ask, fileOf } from "./app-doors.ts";

const { CHANGED_SINCE } = await import("../app/door/errors.ts");
const { ADDRESSES } = await import("../app/ai/place.ts");

const CAMP = fileOf(campWithTimes("medium"));
const IDS = { programId: "p2", weekId: "w2" };
const WEEK = { week: "Week 1" };
const [GENERATED, MANUAL] = ["Generated Schedule", "Manual Build"] as const;

/** The camp with its week built as setup has it, and begun blank on Manual Build too. */
async function openedCamp(): Promise<Ai> {
  const ai = aiOn(CAMP);
  const { revision, days } = (await ask(
    "GeneratedScheduleController.getInputs",
    IDS
  )) as { revision: string; days: { dateValue: string }[] };
  await ask("GeneratedScheduleController.saveWeek", {
    request: {
      ...IDS,
      scheduleId: null,
      revision,
      action: "Generate",
      option: 1,
      days,
      engineNotes: null
    }
  });
  await ask("ManualBuildController.startBlankWeek", IDS);
  return ai;
}

/** What was read, after any words before it. */
const jsonIn = (said: string): unknown => {
  const json = said.split("\n").find((line) => line.startsWith("{"));
  assert.ok(json, said);
  return JSON.parse(json);
};
interface Draft {
  readonly seen?: string;
  readonly rows: readonly (readonly string[])[];
}
async function readDraft(ai: Ai, schedule: Screen): Promise<Draft> {
  const { said, isRefused } = await ai.does("read_week_draft", {
    ...WEEK,
    schedule
  });
  assert.equal(isRefused, false, said);
  return jsonIn(said) as Draft;
}
/** What the AI reads in a cell, whichever of its placement's time blocks it is. */
function cellIn({ rows }: Draft, { at: [group, day, time] }: Cell): object {
  const row = rows.find(
    ([, its, who, block]) => its === day && who === group && block === time
  );
  assert.ok(row, `${group} ${day} ${time} begins a row`);
  return { holds: row[6], isLocked: (row[7] ?? "").includes("locked") };
}

const IDS_OF = {
  groups: { Acorns: "g00", Badgers: "g01" },
  days: { "Day 1": "2026-07-06", "Day 2": "2026-07-07" },
  activities: { Archery: "a1", Music: "a5" }
} as const;
const idIn = (of: Readonly<Record<string, string>>, name: string): string => {
  const id = of[name];
  assert.ok(id, name);
  return id;
};

/** Someone else, at the page's own screen, puts an activity in a cell as it is now. */
async function theyPut(
  ai: Ai,
  schedule: Screen,
  [group, day, time]: At,
  activity: string
): Promise<void> {
  const isManual = schedule === MANUAL;
  const at = [idIn(IDS_OF.groups, group), idIn(IDS_OF.days, day)] as const;
  const b = Number(time.slice("Period ".length)) - 1;
  const days = isManual
    ? ai.camps.camp.kept("schedules")[0]?.days
    : (await ai.camps.camp.weeks())[0]?.days;
  const on = days?.find(({ date }) => date === at[1]);
  assert.ok(on);
  const g = on.groups.findIndex(({ id }) => id === at[0]);
  const run = {
    day: at[1],
    groupId: at[0],
    firstBlockId: `b${String(b)}`,
    blockIds: [`b${String(b)}`],
    before: [slotsIn(on, g)[b]],
    after: [`A:${idIn(IDS_OF.activities, activity)}`],
    ...(!isManual && { locksBefore: [marksIn(on, g)[b]] })
  };
  const edits = [{ runs: [run] }];
  const { conflicts } = (await (isManual
    ? ask("ManualBuildController.saveSlots", {
        scheduleId: "manual-p2-w2",
        edits
      })
    : ask("GeneratedScheduleController.saveSlots", {
        request: {
          scheduleId: "generated-p2-w2",
          edits,
          revision: (
            (await ask("GeneratedScheduleController.getInputs", IDS)) as {
              revision: string;
            }
          ).revision,
          engineNotes: null
        }
      }))) as { conflicts: unknown[] };
  assert.deepEqual(conflicts, [], "they made their change");
}

/** One action on the week as it was just read. */
const asRead = async (
  ai: Ai,
  schedule: Screen,
  tool: string,
  input: object,
  person?: Parameters<Ai["does"]>[2]
): Promise<Heard> => {
  const { seen } = await readDraft(ai, schedule);
  const isUndo = tool === "undo_last_change";
  return ai.does(
    tool,
    { ...WEEK, schedule, ...(!isUndo && seen && { seen }), ...input },
    person
  );
};
const PUT_ARCHERY = {
  group: "Badgers",
  day: "Day 1",
  time: "Period 1",
  was: "Open",
  activity: "Archery"
};
const CELL: At = ["Badgers", "Day 1", "Period 1"];

describe("what an AI asks of a camp kept online", () => {
  for (const one of CASES) {
    it(`${one.tool}: ${one.name}`, async () => {
      const ai = await openedCamp();
      for (const [tool, input] of one.before ?? []) {
        const { isRefused, said } = await asRead(
          ai,
          one.screen,
          tool,
          input,
          () => "yes"
        );
        assert.equal(isRefused, false, said);
      }
      const { seen } = await readDraft(ai, one.screen);
      if (one.theirs !== undefined) {
        await theyPut(ai, one.screen, ...one.theirs);
      }
      const takesSeen = !["undo_last_change", "read_week_draft"].includes(
        one.tool
      );
      const { person } = one;
      const heard = await ai.does(
        one.tool,
        {
          ...WEEK,
          schedule: one.screen,
          ...(takesSeen && seen !== undefined && { seen }),
          ...one.input
        },
        person && (() => person)
      );
      assert.equal(heard.isRefused, one.isRefused ?? false, heard.said);
      assert.equal(heard.asked.length, person === undefined ? 0 : 1);
      const words = [heard.said, ...heard.asked].join("\n");
      for (const name of one.names) {
        assert.ok(words.includes(name), `${name}: ${words}`);
      }
      assert.equal(words.includes(CHANGED_SINCE), one.isTheirs ?? false, words);
      const left = await readDraft(ai, one.screen);
      for (const its of one.left) {
        const { holds, isLocked = false } = its;
        assert.deepEqual(cellIn(left, its), { holds, isLocked });
      }
    });
  }

  it("every address answered has a case", async () => {
    const ai = await openedCamp();
    await ai.does("list_seasons");
    for (const { tool, input, screen } of CASES) {
      await asRead(ai, screen, tool, input, () => "no");
    }
    assert.deepEqual(new Set(ai.sent), new Set(Object.keys(ADDRESSES)));
  });

  it("list_seasons: each season with its weeks and programs, and the one the screens open on", async () => {
    const ai = await openedCamp();
    const { said, isRefused } = await ai.does("list_seasons");
    assert.equal(isRefused, false);
    const camp = {
      season: "Medium Camp",
      camp: "Medium Camp",
      start_date: "2026-07-06",
      end_date: "2026-07-10",
      short_week: "keep",
      weeks: ["Week 1"],
      programs: ["Day Camp"]
    };
    assert.deepEqual(jsonIn(said), {
      opens_on: "Medium Camp",
      seasons: [camp],
      camps: ["Medium Camp"]
    });
    await ask("SeasonArchive.archive", { seasonId: "season" });
    const after = jsonIn((await ai.does("list_seasons")).said);
    assert.deepEqual(after, {
      opens_on: null,
      seasons: [{ ...camp, archived: true }],
      camps: ["Medium Camp"]
    });
  });

  it("an action that isn't here yet changes nothing and says so", async () => {
    const ai = await openedCamp();
    const before = ai.camps.camp.saves();
    const { isRefused } = await ai.does("publish_week", WEEK);
    assert.equal(isRefused, true);
    assert.equal(ai.camps.camp.saves(), before);
  });
});

describe("Shoresh asks first", () => {
  const versions = async (): Promise<{ name: string }[]> =>
    (
      (await ask("SchedulesController.getVersions", IDS)) as {
        name: string;
      }[]
    ).filter(({ name }) => name.startsWith("Before Clear"));

  it("nothing is kept until the Yes, and the Yes keeps the week as it was with it", async () => {
    const ai = await openedCamp();
    await asRead(ai, MANUAL, "change_schedule_cell", PUT_ARCHERY);
    const { camp } = ai.camps;
    const before = camp.saves();
    await asRead(ai, MANUAL, "clear_day", { day: "Day 1" }, () => {
      assert.equal(camp.saves(), before, "asked, and nothing done");
      return "no";
    });
    assert.equal(camp.saves(), before);
    assert.deepEqual(await versions(), []);
    const done = await asRead(ai, MANUAL, "clear_day", { day: "Day 1" }, () => {
      assert.equal(camp.saves(), before, "asked, and nothing done");
      return "yes";
    });
    assert.equal(camp.saves(), before + 1, "the clear and its version are one");
    const [version, ...more] = await versions();
    assert.deepEqual(more, []);
    assert.ok(version && done.said.includes(version.name), done.said);
  });

  it("a Yes to a week that changed meanwhile does nothing, and the new question is asked", async () => {
    const ai = await openedCamp();
    await asRead(ai, MANUAL, "change_schedule_cell", PUT_ARCHERY);
    const theirs: At = ["Acorns", "Day 1", "Period 1"];
    const first = await asRead(
      ai,
      MANUAL,
      "clear_day",
      { day: "Day 1" },
      async (): Promise<"yes"> => {
        await theyPut(ai, MANUAL, theirs, "Music");
        return "yes";
      }
    );
    assert.equal(first.isRefused, true);
    assert.ok(first.said.includes("Music"), "what it would be now is said");
    const left = await readDraft(ai, MANUAL);
    for (const [at, holds] of [
      [CELL, "Archery"],
      [theirs, "Music"]
    ] as const) {
      assert.deepEqual(cellIn(left, { at, holds }), { holds, isLocked: false });
    }
    assert.deepEqual(await versions(), []);
    const second = await asRead(
      ai,
      MANUAL,
      "clear_day",
      { day: "Day 1" },
      () => "yes"
    );
    assert.equal(second.isRefused, false);
    assert.notDeepEqual(second.asked, first.asked);
    assert.ok(second.asked[0]?.includes("Music"));
  });

  it("nobody is asked what a Yes couldn't do (API-1.181)", async () => {
    const ai = await openedCamp();
    await asRead(ai, MANUAL, "change_schedule_cell", PUT_ARCHERY);
    await ask("SeasonArchive.archive", { seasonId: "season" });
    for (const tool of ["clear_week", "undo_last_change"]) {
      const heard = await ai.does(tool, {
        ...WEEK,
        schedule: MANUAL,
        season: "Medium Camp"
      });
      assert.equal(heard.isRefused, true);
      assert.deepEqual(heard.asked, []);
      assert.ok(heard.said.includes('"Medium Camp"'), heard.said);
    }
  });
});

describe("two people at once", () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it("whenever theirs is saved during a clear, theirs stays, and the clear is whole or not at all", async () => {
    const theirs: At = ["Acorns", "Day 2", "Period 1"];
    const outcomes = new Set<boolean>();
    let at = 0;
    for (; ; at += 1) {
      const ai = await openedCamp();
      await asRead(ai, MANUAL, "change_schedule_cell", PUT_ARCHERY);
      const { camp } = ai.camps;
      const { records, asSetUp } = camp;
      const { read } = records;
      const versionsKept = () =>
        camp.kept("schedules").filter(({ status }) => status === "Version");
      let reached = -1;
      let wasFirst = true;
      const theirsNow = async (): Promise<void> => {
        reached += 1;
        if (reached === at) {
          mock.restoreAll();
          wasFirst = versionsKept().length === 0;
          await theyPut(ai, MANUAL, theirs, "Music");
        }
      };
      const heard = await asRead(
        ai,
        MANUAL,
        "clear_day",
        { day: "Day 1" },
        () => {
          // From here on: the Yes's own run, met at each place it waits for the camp.
          mock.method(
            records,
            "read",
            async (...of: Parameters<typeof read>) => {
              await theirsNow();
              return read(...of);
            }
          );
          mock.method(
            camp,
            "asSetUp",
            async (...of: Parameters<typeof asSetUp>) => {
              const made = await asSetUp(...of);
              await theirsNow();
              return made;
            }
          );
          return "yes";
        }
      );
      mock.restoreAll();
      if (reached < at) {
        break;
      }
      const left = await readDraft(ai, MANUAL);
      assert.deepEqual(cellIn(left, { at: theirs, holds: "" }), {
        holds: "Music",
        isLocked: false
      });
      const holds = heard.isRefused ? "Archery" : "Open";
      assert.deepEqual(cellIn(left, { at: CELL, holds }), {
        holds,
        isLocked: false
      });
      const [version, ...more] = versionsKept();
      assert.deepEqual(more, []);
      assert.equal(version === undefined, heard.isRefused);
      if (version !== undefined) {
        // The week as it was just before the clear: with theirs, when theirs came first.
        const day = version.days[1];
        assert.ok(day);
        assert.equal(slotsIn(day, 0)[0], wasFirst ? "A:a5" : "");
      }
      outcomes.add(heard.isRefused);
    }
    assert.ok(at > 2, "theirs was saved at several places");
    assert.deepEqual(outcomes, new Set([true, false]), "both ends were met");
  });
});

describe("what the connector is never to send is refused by the camp too", () => {
  const sending = async (
    run: object,
    more: object = {}
  ): Promise<[string, boolean]> => {
    const ai = await openedCamp();
    const { placeOver } = await import("../app/ai/place.ts");
    const { seen } = await readDraft(ai, GENERATED);
    const before = ai.camps.camp.saves();
    const { status, body } = await placeOver(ai.camps).ask({
      api: "schedule_cell",
      method: "POST",
      fields: {
        ...WEEK,
        schedule: GENERATED,
        change: "A change",
        revision: seen,
        runs: [
          {
            day: "2026-07-06",
            groupId: "g00",
            firstBlockId: "b1",
            blockIds: ["b1"],
            before: ["A:a0"],
            after: ["A:a1"],
            ...run
          }
        ],
        ...more
      }
    });
    assert.equal(ai.camps.camp.saves(), before, body);
    return [(JSON.parse(body) as { message: string }).message, status === 200];
  };

  it("a run over a locked cell, whatever locks it says it saw", async () => {
    for (const [mark, why] of [
      ["1", "Acorns · Day 1 · Period 2"],
      // Said to be unlocked, it isn't as it was seen.
      ["", "Changed by someone else"]
    ] as const) {
      const [said, isDone] = await sending({ locksBefore: [mark] });
      assert.equal(isDone, false);
      assert.ok(said.includes(why), said);
    }
  });

  it("a change that doesn't say what was read, or says more than Shoresh knows", async () => {
    for (const [more, why] of [
      [{ revision: "" }, "(seen)"],
      [{ force: true }, '"force"']
    ] as const) {
      const [said, isDone] = await sending({ locksBefore: ["1"] }, more);
      assert.equal(isDone, false);
      assert.ok(said.includes(why), said);
    }
  });

  it("a change that says which locks to leave, as only an Undo does (LOCK-4.13)", async () => {
    const [, isDone] = await sending({ locksBefore: ["1"], locksAfter: [""] });
    assert.equal(isDone, false);
  });
});

describe("any actions in any order", () => {
  /** The same numbers for the same seed. */
  const numbers = (seed: number) => {
    let at = seed;
    return (below: number): number => {
      at = (Math.imul(at, 1_103_515_245) + 12_345) & 0x7f_ff_ff_ff;
      return (at >> 8) % below;
    };
  };
  interface Kept {
    readonly slot: string;
    readonly isLocked: boolean;
    readonly isByHand: boolean;
  }
  /** Every cell of the built week as the camp has it, by its group, day and time block. */
  const cellsNow = async (ai: Ai): Promise<Map<string, Kept>> =>
    new Map(
      (await ai.camps.camp.weeks()).flatMap(({ days }) =>
        days.flatMap((day, d) =>
          day.groups.flatMap(({ name }, g) => {
            const marks = marksIn(day, g);
            return slotsIn(day, g).map((slot, b): [string, Kept] => [
              `${name}|Day ${String(d + 1)}|Period ${String(b + 1)}`,
              {
                slot,
                isLocked: saysLocked(marks[b] ?? ""),
                isByHand: saysByHand(marks[b] ?? "")
              }
            ]);
          })
        )
      )
    );

  for (const seed of [1, 2, 3, 4, 5, 6]) {
    it(`lose no lock and no hand edit: seed ${String(seed)}`, async () => {
      const next = numbers(seed);
      const pick = <T>(of: readonly T[]): T => of[next(of.length)] as T;
      const ai = await openedCamp();
      let { rows, seen } = await readDraft(ai, GENERATED);
      const counts = new Map<string, number>();
      /** The groups' days each change by the AI reached, newest last: all its Undo may touch. */
      const steps: (readonly (readonly string[])[])[] = [];
      for (let step = 0; step < 40; step += 1) {
        // Three times in four the AI reads first; otherwise what it read may be old.
        if (next(4) !== 0) {
          ({ rows, seen } = await readDraft(ai, GENERATED));
        }
        const [one, other] = [pick(rows), pick(rows)];
        const from = { group: one[2], day: one[1], time: one[3] };
        const was = one[6];
        const [tool, input, mayChange] = pick([
          [
            "change_schedule_cell",
            {
              ...from,
              was,
              activity: pick(["Open", "Archery", "Canoeing", "Chugim"])
            },
            [one]
          ],
          [
            "move_cell",
            {
              ...from,
              was,
              to_group: other[2],
              to_day: other[1],
              to_time: other[3]
            },
            [one, other]
          ],
          ["lock_cells", from, []],
          ["unlock_cells", from, []],
          ["undo_last_change", {}, null]
        ] as const);
        const before = await cellsNow(ai);
        const heard = await ai.does(
          tool,
          {
            ...WEEK,
            schedule: GENERATED,
            ...(tool !== "undo_last_change" && { seen }),
            ...input
          },
          () => "yes"
        );
        const after = await cellsNow(ai);
        const key = `${tool} ${heard.isRefused ? "refused" : "done"}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        const why = `seed ${String(seed)}, step ${String(step)}: ${tool} ${JSON.stringify(input)}: ${heard.said}`;
        if (heard.isRefused) {
          assert.deepEqual(after, before, why);
          continue;
        }
        const reached = new Set(
          (mayChange ?? steps.pop() ?? []).map((row) =>
            [row[2], row[1]].join("|")
          )
        );
        if (
          mayChange !== null &&
          mayChange.length > 0 &&
          // What the cell held already is no step, as in the screen's history.
          !isDeepStrictEqual(after, before)
        ) {
          steps.push(mayChange);
        }
        for (const [at, had] of before) {
          const has = after.get(at);
          const day = at.slice(0, at.lastIndexOf("|"));
          const isIts = at === [from.group, from.day, from.time].join("|");
          if (had.isLocked && mayChange === null) {
            // The screen's Undo puts back what a cell held, and leaves the lock a person chose since.
            assert.equal(has?.isLocked, true, `${at} was locked. ${why}`);
          } else if (had.isLocked && tool !== "unlock_cells") {
            assert.deepEqual(
              { slot: has?.slot, isLocked: has?.isLocked },
              { slot: had.slot, isLocked: true },
              `${at} was locked. ${why}`
            );
          }
          if (!reached.has(day)) {
            assert.equal(
              has?.slot,
              had.slot,
              `${at} isn't its to change. ${why}`
            );
            assert.equal(has.isByHand, had.isByHand, `${at}: ${why}`);
          }
          if (tool === "unlock_cells" && had.isLocked && !has?.isLocked) {
            assert.ok(
              isIts ||
                had.slot.startsWith("^") ||
                day === `${String(from.group)}|${String(from.day)}`,
              why
            );
          }
        }
      }
      for (const key of [
        "change_schedule_cell done",
        "move_cell done",
        "lock_cells done",
        "unlock_cells done",
        "undo_last_change done"
      ]) {
        assert.ok(counts.has(key), `${key}: ${JSON.stringify([...counts])}`);
      }
    });
  }

  it("Undo of an older change keeps a lock the person chose since", async () => {
    const ai = await openedCamp();
    await asRead(ai, GENERATED, "change_schedule_cell", PUT_ARCHERY);
    await asRead(ai, GENERATED, "lock_cells", {
      group: "Badgers",
      day: "Day 1",
      time: "Period 1"
    });
    const undone = await asRead(
      ai,
      GENERATED,
      "undo_last_change",
      {},
      () => "yes"
    );
    assert.equal(undone.isRefused, false, undone.said);
    assert.deepEqual(
      cellIn(await readDraft(ai, GENERATED), { at: CELL, holds: "" }),
      { holds: "Open", isLocked: true }
    );
  });
});
