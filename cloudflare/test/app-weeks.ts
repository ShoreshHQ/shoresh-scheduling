/**
 * The medium made-up camp on the app's page with a second week, and what a person does to either, for the
 * tests of what one week does to another and of what setup does to a week.
 */
import assert from "node:assert/strict";
import { mock } from "node:test";
import type { RowChange } from "../../screens/records/setup.ts";
import { campWithTimes } from "../app/camps.ts";
import type { CampInTab } from "../app/door/camp.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  tab,
  OPEN_SEASON
} from "./app-doors.ts";

const CAMP = fileOf(campWithTimes("medium"));
export const PROGRAM = "p2";
/** Week 1, whose Monday is Day 1, and Session 2. */
export const [ONE, TWO] = ["w2", "w3"] as const;
export const DAYS = {
  [ONE]: ["2026-07-06", "2026-07-07", "2026-07-08", "2026-07-09", "2026-07-10"],
  [TWO]: ["2026-07-13", "2026-07-14", "2026-07-15", "2026-07-16", "2026-07-17"]
} as const;
export const [SWIM, ARCHERY, CRAFTS, CANOE, MUSIC, LUNCH, CHUGIM] = [
  "A:a0",
  "A:a1",
  "A:a2",
  "A:a4",
  "A:a5",
  "F:fix1",
  "E:a0K5g00000Chug1"
] as const;
export type WeekId = keyof typeof DAYS;
export type Screen = "Generated" | "Manual";

export interface DayView {
  readonly dateValue: string;
  readonly blocks: readonly { readonly id: string; readonly name: string }[];
  readonly groups: readonly { readonly id: string; readonly name: string }[];
  readonly items: readonly {
    readonly kind: string;
    readonly id: string | null;
    readonly name: string;
  }[];
  readonly rows: readonly string[];
  readonly locks: readonly string[];
}
export interface Version {
  readonly id: string;
  readonly name: string;
}

export interface Weeks {
  /** The same weeks of another program. */
  readonly of: (program: string) => Weeks;
  readonly camp: CampInTab;
  /** The page opened again on what this tab kept. */
  readonly reload: () => void;
  readonly draft: (screen: Screen, week: WeekId) => string;
  readonly start: (screen: Screen, week: WeekId) => Promise<void>;
  /** The generated week sent to be saved, as it is now but for what `more` says. */
  readonly build: (
    week: WeekId,
    more?: {
      readonly action?: string;
      readonly revision?: string;
      readonly notes?: object;
      /** What a build puts in one time block of a group's day: an activity's id, or null for Open. */
      readonly at?: readonly [number, string, number];
      readonly holds?: string | null;
      /** How many time blocks it runs over, the later ones carrying on from the first. */
      readonly span?: number;
    }
  ) => Promise<{ readonly conflict: boolean; readonly message?: string }>;
  readonly days: (
    screen: Screen,
    week: WeekId
  ) => Promise<readonly DayView[] | null>;
  /** What a screen would send back to say which week it saw. */
  readonly seen: (screen: Screen, week: WeekId) => Promise<string>;
  /** One group's day, a cell each: "A:a1*" is locked, "" Open. */
  readonly row: (
    screen: Screen,
    week: WeekId,
    day: number,
    group: string
  ) => Promise<string[]>;
  /** Cells changed by hand; on Generated Schedule they are then locked. */
  readonly put: (
    screen: Screen,
    week: WeekId,
    at: readonly [day: number, group: string, block: number],
    after: readonly string[]
  ) => Promise<void>;
  readonly lock: (week: WeekId, change: object) => Promise<void>;
  readonly versions: (screen: Screen, week: WeekId) => Promise<Version[]>;
  readonly setup: (...rows: readonly object[]) => Promise<void>;
  readonly change: (
    kind:
      | "groups"
      | "timeBlocks"
      | "activities"
      | "weeks"
      | "fixedActivities"
      | "recurringActivities",
    id: string,
    to: object
  ) => Promise<void>;
  /** Marks something off in a week. */
  readonly off: (week: WeekId, what: object) => Promise<void>;
}

/**
 * Asked with someone else's change saved in the middle, once at each point where the door waits for a week,
 * kept or as setup makes it: what it answered each time, and at how many points.
 */
export async function changedMeanwhile<T>(
  open: () => Promise<Weeks>,
  asked: (weeks: Weeks) => Promise<T>,
  theirs: (weeks: Weeks) => Promise<void>,
  check: (answer: T, weeks: Weeks) => Promise<void>
): Promise<number> {
  for (let at = 0; ; at += 1) {
    const weeks = await open();
    const { camp } = weeks;
    const { records, asSetUp } = camp;
    const { read } = records;
    let reached = -1;
    const theirsFirst = async (): Promise<void> => {
      reached += 1;
      if (reached === at) {
        mock.restoreAll();
        await theirs(weeks);
      }
    };
    mock.method(records, "read", async (...what: Parameters<typeof read>) => {
      await theirsFirst();
      return read(...what);
    });
    mock.method(camp, "asSetUp", async (...of: Parameters<typeof asSetUp>) => {
      const made = await asSetUp(...of);
      await theirsFirst();
      return made;
    });
    const answer = await asked(weeks);
    mock.restoreAll();
    if (reached < at) {
      return at;
    }
    await check(answer, weeks);
  }
}

/** The engine's notes of a week, as a build sends them. */
export const NOTES = { v: 1, open: [], blank: [], floor: null, cut: 3 };

export const TEENS = "teens";
const row = (kind: string, its: object): object => ({
  do: "add",
  kind,
  row: { sortOrder: 1, ...its }
});
/**
 * A second program with a day of its own, whose three groups swim on Mondays from 8:30 to 9:15: over the
 * end of Period 1 and the start of Period 2, filling the Lake Dock.
 */
export const TEEN_ROWS: readonly object[] = [
  row("programs", { id: TEENS, name: "Teens", days: ["Monday", "Tuesday"] }),
  row("divisions", {
    id: "teen-division",
    program: TEENS,
    name: "Teen division",
    noDivision: false
  }),
  ...["teen-1", "teen-2", "teen-3"].map((id, at) =>
    row("groups", {
      id,
      name: `Teen ${String(at + 1)}`,
      division: "teen-division",
      availability: "AllDay",
      sortOrder: at
    })
  ),
  ...(
    [
      ["teen-b0", "Teen morning", "08:30", "09:15", "Morning"],
      ["teen-b1", "Teen noon", "12:15", "13:15", "Afternoon"]
    ] as const
  ).map(([id, name, startTime, endTime, partOfDay], at) =>
    row("timeBlocks", {
      id,
      program: TEENS,
      name,
      startTime,
      endTime,
      partOfDay,
      sortOrder: at
    })
  ),
  row("recurringActivities", {
    id: "teen-swim",
    program: TEENS,
    name: "Teen Swim",
    location: "loc3",
    timeBlock: "teen-b0",
    lastTimeBlock: "teen-b0",
    length: 1,
    days: ["Monday"]
  })
];

/** Archives the weeks' season; what any change to it is then refused with. */
export const archived = async ({ camp }: Weeks): Promise<string> => {
  const { season } = await camp.setup(ONE);
  await ask("SeasonArchive.archive", { seasonId: season.id });
  return `"${season.name}" is archived, so it can't be changed. Bring it back first.`;
};

/** A season after this one, a copy of it, which the screens then open on. */
export const nextSeason = async ({ camp }: Weeks): Promise<void> => {
  const [now] = await camp.seasons();
  await ask("SeasonSetupController.copySeason", {
    seasonId: now?.season.id,
    newName: "Next summer",
    newStartDate: "2027-07-05"
  });
  assert.notEqual((await camp.setup(OPEN_SEASON)).season.id, now?.season.id);
};

const FROM_THE_FILE = [
  [0, "g00", 1],
  [1, "g02", 3],
  [2, "g05", 3]
] as const;

const cellsOf = (day: DayView, g: number): string[] => {
  let held = "";
  return (day.rows[g] ?? "").split(",").map((cell) => {
    if (cell === "^") {
      return `^${held}`;
    }
    const item = day.items[Number(cell) - 1];
    held = item === undefined ? "" : `${item.kind}:${item.id ?? item.name}`;
    return held;
  });
};
export const locksOf = (day: DayView, g: number): boolean[] =>
  day.blocks.map((_, b) => day.locks[g]?.split(",")[b] === "1");

export async function openWeeks(storage: Storage = tab()): Promise<Weeks> {
  const opened = { camp: campInThisTab(CAMP, storage) };
  answerWith(doorOver(opened.camp));
  const weeks = weeksOf(opened, storage, PROGRAM);
  const [first] = (await opened.camp.setup(OPEN_SEASON)).weeks;
  await weeks.setup({
    do: "add",
    kind: "weeks",
    row: {
      ...first,
      id: TWO,
      name: "Session 2",
      startDate: DAYS[TWO][0],
      endDate: DAYS[TWO][4]
    }
  });
  return weeks;
}

function weeksOf(
  opened: { camp: CampInTab },
  storage: Storage,
  program: string
): Weeks {
  const about = (week: WeekId): object => ({
    programId: program,
    weekId: week
  });
  const draft = (screen: Screen, week: WeekId): string =>
    `${screen.toLowerCase()}-${program}-${week}`;
  const inputs = async (
    week: WeekId
  ): Promise<{ readonly revision: string; readonly days: DayView[] }> =>
    (await ask("GeneratedScheduleController.getInputs", about(week))) as {
      revision: string;
      days: DayView[];
    };
  const manual = async (
    week: WeekId
  ): Promise<{ readonly revisions: string; readonly days: DayView[] } | null> =>
    (
      (await ask("ManualBuildController.getDraft", about(week))) as {
        schedule: { revisions: string; days: DayView[] };
      } | null
    )?.schedule ?? null;
  const days: Weeks["days"] = async (screen, week) =>
    screen === "Manual"
      ? ((await manual(week))?.days ?? null)
      : (await inputs(week)).days;
  const setup: Weeks["setup"] = async (...rows) => {
    await opened.camp.changeSetup(() => ({ rows: rows as RowChange[] }), {
      of: OPEN_SEASON
    });
  };
  const seen: Weeks["seen"] = async (screen, week) =>
    screen === "Manual"
      ? ((await manual(week))?.revisions ?? "")
      : (await inputs(week)).revision;
  const at = async (
    screen: Screen,
    week: WeekId,
    d: number,
    group: string
  ): Promise<{ day: DayView; g: number }> => {
    const day = (await days(screen, week))?.[d];
    assert.ok(day);
    return { day, g: day.groups.findIndex(({ id }) => id === group) };
  };
  let marks = 0;

  const weeks: Weeks = {
    of: (other) => weeksOf(opened, storage, other),
    get camp() {
      return opened.camp;
    },
    reload: () => {
      opened.camp = campInThisTab(CAMP, storage);
      answerWith(doorOver(opened.camp));
    },
    draft,
    days,
    seen,
    setup,
    async start(screen, week) {
      if (screen === "Manual") {
        await ask("ManualBuildController.startBlankWeek", about(week));
        return;
      }
      const built = await weeks.build(week, { action: "Generate" });
      assert.equal(built.conflict, false);
      if (week === ONE && program === PROGRAM) {
        // The camp's own file has three placements locked here: taken out, so a test has only its own.
        for (const [d, group, block] of FROM_THE_FILE) {
          await weeks.lock(ONE, { action: "Unlock", groupId: group });
          await weeks.put("Generated", ONE, [d, group, block], [""]);
        }
      }
    },
    async build(
      week,
      { action = "Rebuild", at: cell, holds, span = 1, ...more } = {}
    ) {
      const { revision, days: now } = await inputs(week);
      const generated = draft("Generated", week);
      const isBuilt = (await opened.camp.weeks()).some(
        (one) => one.program === program && one.week === week
      );
      const sent = now.map(({ dateValue, items, rows, groups }, d) => {
        const its = items.map(({ kind, id, name }) => ({ kind, id, name }));
        if (cell?.[0] !== d) {
          return { dateValue, items: its, rows };
        }
        const [, group, block] = cell;
        const g = groups.findIndex(({ id }) => id === group);
        const made = (rows[g] ?? "").split(",");
        made[block] =
          holds === null || holds === undefined
            ? ""
            : String(its.push({ kind: "A", id: holds, name: holds }));
        for (let more = 1; more < span && holds !== null; more += 1) {
          made[block + more] = "^";
        }
        return { dateValue, items: its, rows: rows.with(g, made.join(",")) };
      });
      return (await ask("GeneratedScheduleController.saveWeek", {
        request: {
          ...about(week),
          scheduleId: isBuilt ? generated : null,
          revision: more.revision ?? revision,
          action,
          option: 1,
          days: sent,
          engineNotes:
            more.notes === undefined ? null : JSON.stringify(more.notes)
        }
      })) as { conflict: boolean; message?: string };
    },
    async row(screen, week, d, group) {
      const { day, g } = await at(screen, week, d, group);
      const locks = locksOf(day, g);
      return cellsOf(day, g).map((slot, b) => slot + (locks[b] ? "*" : ""));
    },
    async put(screen, week, [d, group, block], after) {
      const { day, g } = await at(screen, week, d, group);
      const cells = after.map((_, i) => block + i);
      const edits = [
        {
          runs: [
            {
              day: day.dateValue,
              groupId: group,
              firstBlockId: day.blocks[block]?.id,
              blockIds: cells.map((b) => day.blocks[b]?.id),
              before: cells.map((b) => cellsOf(day, g)[b]),
              after,
              ...(screen === "Generated" && {
                locksBefore: cells.map((b) => (locksOf(day, g)[b] ? "1" : ""))
              })
            }
          ]
        }
      ];
      const scheduleId = draft(screen, week);
      const { conflicts } = (await ask(
        screen === "Manual"
          ? "ManualBuildController.saveSlots"
          : "GeneratedScheduleController.saveSlots",
        screen === "Manual"
          ? { scheduleId, edits }
          : {
              request: {
                scheduleId,
                edits,
                revision: await seen(screen, week),
                engineNotes: null
              }
            }
      )) as { conflicts: number[] };
      assert.deepEqual(conflicts, []);
    },
    async lock(week, change) {
      const { conflict } = (await ask("GeneratedScheduleController.setLocks", {
        scheduleId: draft("Generated", week),
        changes: [change],
        revision: await seen("Generated", week)
      })) as { conflict: boolean };
      assert.equal(conflict, false);
    },
    async versions(screen, week) {
      const all = (await ask(
        "SchedulesController.getVersions",
        about(week)
      )) as (Version & { origin: string })[];
      return all.filter(({ origin }) => origin === screen);
    },
    async change(kind, id, to) {
      const rows = (await opened.camp.setup(OPEN_SEASON))[kind] as readonly {
        id: string;
      }[];
      const row = rows.find((one) => one.id === id);
      assert.ok(row);
      await setup({ do: "change", kind, row: { ...row, ...to } });
    },
    async off(week, what) {
      marks += 1;
      await setup({
        do: "add",
        kind: "weekExceptions",
        row: {
          id: `we-test-${String(marks)}`,
          activity: null,
          location: null,
          group: null,
          fixedActivity: null,
          recurringActivity: null,
          week,
          ...what
        }
      });
    }
  };
  return weeks;
}
