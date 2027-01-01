/**
 * A made-up camp as this page is given it, in the shape a tab keeps one (door/shared/kept.ts): the preview's
 * own file, and beside it when its set times meet, where they fit, who they are for, and its campers with
 * what they chose (camps/). One with no time given stops the build.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { CampWeek } from "../../screens/records/records.ts";
import type { KeptCamp } from "../../screens/records/setup-in-memory.ts";
import { rowKinds } from "../../screens/records/setup.ts";
import {
  id,
  list,
  readAs,
  record,
  recordAnd,
  whole,
  type Of
} from "../../screens/records/shape.ts";
import {
  camper,
  type CamperChoices,
  type ElectiveRun
} from "./door/shared/elective-rows.ts";
import type { campFile, KeptRow } from "./door/shared/kept.ts";
import { draftOf } from "./door/shared/schedules.ts";
import { trialCamps } from "../build/trial-camps.ts";
import { campFrom } from "./camps/made-up.ts";
import { mediumCamp } from "./camps/medium.ts";
import { smallCamp } from "./camps/small.ts";
import { TEENS_BESIDE_SMALL, withRows } from "./camps/two-programs.ts";

type CampFile = Of<typeof campFile>;

const fixed = rowKinds.fixedActivities.shapes;
const recurring = rowKinds.recurringActivities.shapes;
const elective = rowKinds.electiveSets.shapes;
const MANY = 100_000;

/** Each by the activity's or set's own id, with the fields setup keeps it by. */
export const setTimes = record({
  fixedTimes: list(
    record({
      id,
      timeBlock: fixed.timeBlock,
      lastTimeBlock: fixed.lastTimeBlock,
      length: fixed.length,
      earlyDay: fixed.earlyDay,
      earlyBlocks: fixed.earlyBlocks
    }),
    MANY
  ),
  recurringTimes: list(
    record({
      id,
      timeBlock: recurring.timeBlock,
      lastTimeBlock: recurring.lastTimeBlock,
      length: recurring.length,
      days: recurring.days
    }),
    MANY
  ),
  electiveTimes: list(
    record({
      id,
      timeBlock: elective.timeBlock,
      lastTimeBlock: elective.lastTimeBlock,
      days: elective.days
    }),
    MANY
  ),
  /** How many fit where a set time meets, when the preview's file leaves it blank: that is one (docs/engine/protocol.md 1.6). */
  places: list(record({ id, groupsThatFit: whole(1, 1000) }), MANY),
  /** Activities the preview's file leaves out: one never built (0 times a week), for a rainy day to switch to. */
  activities: list(rowKinds.activities, MANY),
  /** Who one is for: a division or a group. None: everyone. */
  coverages: list(rowKinds.whoRows, MANY),
  /** Its campers, none a real one, and the activities each chose in an elective set, best first. */
  campers: list(
    recordAnd(
      {
        shapes: {
          id: camper.shapes.id,
          name: camper.shapes.name,
          camperNumber: camper.shapes.camperNumber,
          comment: camper.shapes.comment
        }
      },
      { group: id, electiveSet: id, choices: list(id, 100) }
    ),
    MANY
  )
});

/** One week of a camp, with when its set times meet: what this page's two files say of it. */
export type Camp = CampWeek &
  Omit<Of<typeof setTimes>, "places" | "activities">;

/** The names of those the camp has and no row says the time of: a screen would call them unset. */
export function withNoTimes(camp: Camp): string[] {
  const missing = (
    rows: readonly { readonly id: string; readonly name: string }[],
    times: readonly { readonly id: string }[]
  ): string[] =>
    rows
      .filter((one) => !times.some(({ id }) => id === one.id))
      .map(({ name }) => name);
  return [
    ...missing(camp.fixedActivities, camp.fixedTimes),
    ...missing(camp.recurringActivities, camp.recurringTimes),
    ...missing(camp.electiveSets, camp.electiveTimes)
  ];
}

export function campWithTimes(key: string): Camp {
  const trial = trialCamps().find((one) => one.key === key);
  const file = path.join(import.meta.dirname, "camps", `${key}.json`);
  const times = readAs(setTimes, JSON.parse(readFileSync(file, "utf8")));
  if (trial === undefined || "failure" in times) {
    throw new Error(`${file} doesn't give a trial camp's set times.`);
  }
  const { places, activities, ...meet } = times.answer;
  const camp = {
    ...trial.camp,
    ...meet,
    activities: [...trial.camp.activities, ...activities],
    locations: trial.camp.locations.map((one) => ({
      ...one,
      ...places.find(({ id }) => id === one.id)
    }))
  };
  const without = withNoTimes(camp);
  if (without.length > 0) {
    throw new Error(`${file} doesn't say when these meet: ${without.join()}`);
  }
  return camp;
}

/** That week as the only one of a whole camp: one season, one program, not built yet. */
export function asKept(camp: Camp): KeptCamp {
  const { season, week, campWords, schedule } = camp;
  const program = camp.program.id;
  /** When it meets. Every one has a row that says so: `withNoTimes` stopped it otherwise. */
  const meeting = <T extends { readonly id: string }>(
    times: readonly T[],
    of: string
  ): T => {
    const time = times.find(({ id }) => id === of);
    if (time === undefined) {
      throw new Error(`nothing says when ${of} meets`);
    }
    return time;
  };
  return {
    format: 1,
    campWords,
    seasons: [
      {
        revision: "start",
        setup: {
          season,
          campWords: [],
          programs: [{ ...camp.program, sortOrder: null }],
          weeks: [{ ...week, sortOrder: null }],
          divisions: camp.divisions.map((one) => ({ ...one, program })),
          groups: camp.groups,
          timeBlocks: camp.timeBlocks.map((one) => ({ ...one, program })),
          locations: camp.locations,
          // A blank "how many at once" builds as 1 (docs/engine/protocol.md 1.5), but no screen saves one.
          activities: camp.activities.map((one) =>
            one.groupsAtOnce === null && !one.noGroupLimit
              ? { ...one, groupsAtOnce: 1 }
              : one
          ),
          eligibilities: camp.eligibilities,
          offTimes: camp.offTimes,
          staffMembers: camp.staffMembers,
          leaders: camp.leaders,
          fixedActivities: camp.fixedActivities.map((one) => ({
            ...one,
            program,
            ...meeting(camp.fixedTimes, one.id)
          })),
          recurringActivities: camp.recurringActivities.map((one) => ({
            ...one,
            program,
            ...meeting(camp.recurringTimes, one.id)
          })),
          electiveSets: camp.electiveSets.map((one) => ({
            ...one,
            ...meeting(camp.electiveTimes, one.id)
          })),
          offerings: camp.offerings.map((one) => ({
            ...one,
            minimumToRun: null
          })),
          whoRows: camp.coverages,
          weekExceptions: camp.weekExceptions.map((one) => ({
            ...one,
            week: week.id
          })),
          specialDays: [],
          specialEvents: [],
          specialDates: []
        }
      }
    ],
    schedules: [
      { season: season.id, program, week: week.id, rev: 0, ...schedule }
    ],
    saves: []
  };
}

/** When the made-up campers' choices came: the same in every build. */
const CHOSEN_AT = "2026-06-22T14:00:00.000Z";

/**
 * Its campers and what they chose, as bringing in a sheet leaves them: seats still to assign, on the
 * week's generated schedule, so they are there to see once a person builds it.
 */
export function startingRows(camp: Camp): KeptRow[] {
  const { season, week, program, campers } = camp;
  const nameOf = new Map(camp.activities.map(({ id, name }) => [id, name]));
  const runOf = (set: string): string => `run-${set}`;
  const runs = camp.electiveSets
    .filter(({ id }) => campers.some(({ electiveSet }) => electiveSet === id))
    .map(({ id, name }): ElectiveRun => ({
      id: runOf(id),
      season: season.id,
      name: `${name} · ${week.name}`,
      electiveSet: id,
      week: week.id,
      schedule: draftOf(program.id, week.id),
      status: "Committed",
      revision: 1,
      createdAt: CHOSEN_AT,
      sourceFile: null,
      sourceFingerprint: null,
      timesFingerprint: null,
      dropped: [],
      finalSchedule: null,
      finalizedAt: null,
      newVersionOf: null
    }));
  return [
    ...campers.map(({ id, name, camperNumber, comment }) => ({
      kind: "campers" as const,
      id,
      row: {
        id,
        season: season.id,
        name,
        camperNumber,
        comment,
        withdrawn: false
      }
    })),
    ...runs.map((row) => ({
      kind: "electiveRuns" as const,
      id: row.id,
      row
    })),
    ...campers.map(({ id: camper, group, electiveSet, choices }) => {
      const chose = choices.map((a, at): CamperChoices["choices"][number] => {
        const n = nameOf.get(a);
        if (n === undefined) {
          throw new Error(`${camper} chose ${a}, which isn't an activity.`);
        }
        return {
          n,
          a,
          l: null,
          add: null,
          r: at + 1,
          k: "ranked",
          d: null,
          p: null
        };
      });
      const row: CamperChoices = {
        id: `choices-${camper}`,
        run: runOf(electiveSet),
        camper,
        group,
        choices: chose,
        importedChoices: chose,
        manualChange: false
      };
      return { kind: "camperChoices" as const, id: row.id, row };
    })
  ];
}

/** The file a tab opens. */
export const asFile = (camp: Camp): CampFile => ({
  camp: asKept(camp),
  rows: startingRows(camp)
});

/** A camp with nothing in it, for a person to begin their own. */
const BLANK = { key: "blank", name: "Start From Blank" };
const blankCamp: KeptCamp = {
  format: 1,
  campWords: [],
  seasons: [],
  schedules: [],
  saves: []
};

/** A camp the app opens, at its own address: the choice says its size when it has one. */
export interface AppCamp {
  readonly key: string;
  readonly name: string;
  readonly camp?: Pick<CampWeek, "groups" | "activities">;
  readonly file: CampFile;
}
const blank: AppCamp = { ...BLANK, file: { camp: blankCamp, rows: [] } };

/** The camps a visitor chooses from, in that order: each the size of a real one (camps/made-up.ts). */
export const appCamps = (): AppCamp[] => [
  ...Object.entries({ small: smallCamp, medium: mediumCamp }).map(
    ([key, table]) => {
      const file = campFrom(table);
      const setup = file.camp.seasons[0]?.setup;
      return {
        key,
        name: table.name,
        file,
        ...(setup !== undefined && { camp: setup })
      };
    }
  ),
  blank
];

/**
 * The camp with its electives' places left open. The made-up camps close Nature Walk's place in a
 * week (we3), and a closed elective is offered at no time (ELECT-4.13): tests and walks that are not
 * about closing take it open.
 */
export const withElectivesOpen = (camp: Camp): Camp => ({
  ...camp,
  weekExceptions: camp.weekExceptions.filter(
    ({ location }) => location !== "loc2"
  )
});

/** The Small Camp, day and all, with a second program. */
function twoPrograms(): AppCamp {
  const file = campFrom(smallCamp);
  return {
    key: "two-programs",
    name: "Two Programs",
    file: { ...file, camp: withRows(file.camp, TEENS_BESIDE_SMALL) }
  };
}

/** The tests' camps at the same addresses, small enough to say every cell of; and one with two programs. */
export const testCamps = (): AppCamp[] => [
  ...trialCamps().map((one) => ({
    ...one,
    file: asFile(withElectivesOpen(campWithTimes(one.key)))
  })),
  blank,
  twoPrograms()
];
