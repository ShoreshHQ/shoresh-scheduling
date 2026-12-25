/** What every family of calls reads the camp through: its setup, a week of it, and its schedules. */
import type { Day, OpenedWeek } from "../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import { seasonOrOpen, type CampInTab } from "./camp.ts";
import { refusalFromServer, thrown } from "./errors.ts";
import type { Row } from "./fields.ts";
import { weekInOrder } from "./order.ts";
import { rainOf, type RainDays } from "./rain-marks.ts";
import { draftOf, SCHEDULES, type Schedule } from "./schedules.ts";
import { setupWordsOf } from "./words.ts";

type Names = Pick<
  Week,
  | "groups"
  | "timeBlocks"
  | "activities"
  | "fixedActivities"
  | "recurringActivities"
  | "electiveSets"
>;
const scheduleGone = (): ReturnType<typeof refusalFromServer> =>
  refusalFromServer("That schedule wasn't found. Reload the page.");

export type { Row };

/** The rows a screen sent, each as one: what is no row at all has nothing in it, so it is refused as that. */
export const rowsSent = (value: unknown): Row[] =>
  Array.isArray(value)
    ? value.map((one: unknown) =>
        typeof one === "object" && one !== null ? (one as Row) : {}
      )
    : [];
/** A week, and the season's special days and events with the days they are on. */
export type Week = OpenedWeek &
  Pick<SeasonSetup, "specialDays" | "specialEvents" | "specialDates"> & {
    /** What rainy days left on its days. */
    readonly rain: RainDays;
  };
/** A schedule there is, whichever family has it. */
export type Built = Omit<Schedule, "revision" | "days"> & {
  readonly days: readonly Schedule["days"][number][];
};

/**
 * The answers made of more than one family's facts, and what each is about. Each family gives its own
 * part, in its own file (`Family`), and door.ts puts them together: none knows another's.
 */
export interface Wholes {
  readonly seasonSetup: SeasonSetup;
  readonly weekInputs: Week;
  readonly roots: SeasonSetup;
}
export type Whole = keyof Wholes;

export { draftOf };

export const textOr = (value: unknown, or: string): string =>
  typeof value === "string" ? value : or;

export interface Here {
  readonly camp: CampInTab;
  readonly setup: CampInTab["setup"];
  /** A week by its program and week, or the first of the season the screens open on. */
  readonly opened: (program?: unknown, week?: unknown) => Promise<Week>;
  /** Every schedule there is: the built weeks, and those kept. */
  readonly schedules: () => Promise<Built[]>;
  /** The week a schedule is of, with that schedule's days; one that isn't there is refused. */
  readonly ofSchedule: (scheduleId: unknown) => Promise<Week>;
  /** Every family's part of this answer, together. */
  readonly whole: <W extends Whole>(which: W, about: Wholes[W]) => Promise<Row>;
}

/** Days say setup's names as they are now (WEEK-6.21). */
function daysNamed(days: readonly Day[], setup: Names): Day[] {
  const names = new Map(
    [
      setup.groups,
      setup.timeBlocks,
      setup.activities,
      setup.fixedActivities,
      setup.recurringActivities,
      setup.electiveSets
    ].flatMap((rows) => rows.map(({ id, name }) => [id, name] as const))
  );
  const named = <
    T extends { readonly id: string | null; readonly name: string }
  >(
    rows: readonly T[]
  ): T[] =>
    rows.map((one) => ({
      ...one,
      name: (one.id === null ? undefined : names.get(one.id)) ?? one.name
    }));
  // One whose times changed in setup keeps its saved name too, until the week is updated to match.
  const isMoved = (block: Day["blocks"][number]): boolean =>
    setup.timeBlocks.some(
      ({ id, startTime, endTime }) =>
        id === block.id &&
        (startTime !== block.startTime || endTime !== block.endTime)
    );
  return days.map((one) => ({
    ...one,
    blocks: one.blocks.flatMap((block) =>
      isMoved(block) ? [block] : named([block])
    ),
    groups: named(one.groups),
    items: named(one.items)
  }));
}
const namedNow = (week: Week): Week => ({
  ...week,
  schedule: { ...week.schedule, days: daysNamed(week.schedule.days, week) }
});

/** What a schedule holds, for who needs no more of its week: read in a season of several programs too. */
export async function daysOf(
  { schedules }: Pick<Here, "schedules">,
  setup: SeasonSetup,
  scheduleId: string
): Promise<Pick<Built, "program" | "days">> {
  const found = (await schedules()).find(({ id }) => id === scheduleId);
  if (found === undefined) {
    throw scheduleGone();
  }
  return { program: found.program, days: daysNamed(found.days, setup) };
}

export function hereIn(
  camp: CampInTab,
  whole: Here["whole"] = () => Promise.resolve({})
): Here {
  const { setup } = camp;

  const opened = async (program?: unknown, week?: unknown): Promise<Week> => {
    const { sIn: word } = setupWordsOf(await camp.campWords());
    const now = await setup(
      seasonOrOpen(week ?? program),
      refusalFromServer(`That ${word("Week")} wasn't found. Reload the page.`)
    );
    const { season, programs, weeks, campWords } = now;
    if (programs.length > 1) {
      // The camp's store can't read another program's places yet, and would double-book them.
      const { sIn } = setupWordsOf(campWords);
      throw refusalFromServer(
        `This copy can't open a ${sIn("Week")} yet when the ${sIn("Season")} has more than one ${sIn("Program")}.`
      );
    }
    const read = await camp.records.read({
      what: "week",
      season: season.id,
      program: textOr(program, programs[0]?.id ?? "none"),
      week: textOr(week, weeks[0]?.id ?? "none")
    });
    if ("failure" in read) {
      throw thrown(read.failure);
    }
    const { specialDays, specialEvents, specialDates } = now;
    return namedNow({
      ...weekInOrder(read.answer, now),
      specialDays,
      specialEvents,
      specialDates,
      rain: rainOf(camp, draftOf(read.answer.program.id, read.answer.week.id))
    });
  };

  const schedules = async (): Promise<Built[]> => [
    ...(await camp.weeks()).map(({ program, week, option, notes, days }) => ({
      id: draftOf(program, week),
      program,
      week,
      status: "Draft" as const,
      origin: "Generated" as const,
      name: null,
      option,
      notes,
      days
    })),
    ...camp.kept(SCHEDULES)
  ];

  const ofSchedule = async (scheduleId: unknown): Promise<Week> => {
    const kept = camp.kept(SCHEDULES).find((one) => one.id === scheduleId);
    if (kept !== undefined) {
      const { option, notes, days, revision } = kept;
      const week = await opened(kept.program, kept.week);
      return namedNow({
        ...week,
        schedule: { option, notes, days },
        rain: rainOf(camp, kept.id),
        seen: String(revision)
      });
    }
    const built = (await camp.weeks()).find(
      ({ program, week }) => draftOf(program, week) === scheduleId
    );
    if (built === undefined) {
      throw scheduleGone();
    }
    return opened(built.program, built.week);
  };

  return { camp, setup, opened, schedules, ofSchedule, whole };
}
