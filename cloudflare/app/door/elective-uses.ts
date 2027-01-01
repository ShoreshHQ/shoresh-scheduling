/** What electives use of setup, and so what can't be deleted yet (Apex ElectivesInUse). */
import type { CampInTab, KeptWeek } from "./shared/camp.ts";
import type {
  CamperChoices,
  ElectiveRun,
  Seat
} from "./shared/elective-rows.ts";
import { runsOfSeason, runsOn } from "./elective-run.ts";
import type { Term } from "./shared/fields.ts";
import { draftOf } from "./shared/schedules.ts";
import { quoted, thatOrThose, type Use } from "./shared/in-use-words.ts";
import type { FullSetup } from "./shared/setup-rows.ts";
import { andList, type Words } from "./shared/words.ts";

export { runsOfSeason };

/** Every run on a schedule there is, each with its program, and the choices and seats in them. */
export interface Runs {
  readonly runs: readonly (ElectiveRun & {
    readonly program: string | undefined;
  })[];
  readonly choices: readonly CamperChoices[];
  readonly seats: readonly Seat[];
}

type Schedules = readonly { readonly id: string; readonly program: string }[];
/** Every schedule there is, the built weeks among them. */
export const schedulesIn = (
  camp: Pick<CampInTab, "kept">,
  weeks: readonly Pick<KeptWeek, "program" | "week">[]
): Schedules => [
  ...weeks.map(({ program, week }) => ({
    id: draftOf(program, week),
    program
  })),
  ...camp.kept("schedules")
];

/**
 * As they are at once, so that a change's own turn can ask; the season's were brought before it
 * (`runsOfSeason`). No other season's seats name anything of this one.
 */
export function runsIn(
  camp: Pick<CampInTab, "kept" | "inRuns">,
  schedules: Schedules,
  season: string
): Runs {
  const programOf = new Map(schedules.map((one) => [one.id, one.program]));
  const runs = runsOn(camp, schedules)
    .filter((run) => run.season === season)
    .map((run) => ({ ...run, program: programOf.get(run.schedule) }));
  const ids = runs.map(({ id }) => id);
  return {
    runs,
    choices: camp.inRuns("camperChoices", ids),
    seats: camp.inRuns("seats", ids)
  };
}

/** The names of the runs that name this row, or would lose something with it. */
function runsUsing(
  now: FullSetup,
  { runs, choices, seats }: Runs,
  term: Term,
  id: string
): string[] {
  const groups = new Set(
    now.groups
      .filter((one) => one.id === id || one.division === id)
      .map((one) => one.id)
  );
  const inside = new Set(
    [
      ...choices.filter(({ group }) => groups.has(group ?? "")),
      ...seats.filter(
        ({ group, timeBlock, offering, linkedChoice }) =>
          groups.has(group ?? "") ||
          [timeBlock, offering, linkedChoice].includes(id)
      )
    ].map(({ run }) => run)
  );
  return runs
    .filter(
      (run) =>
        inside.has(run.id) ||
        (term === "Week" && run.week === id) ||
        (term === "Program" && run.program === id)
    )
    .map(({ name }) => name)
    .sort();
}

/** The linked choices for a division of this row, or at this time block. */
function namedBy(now: FullSetup, words: Words, term: Term, id: string): Use[] {
  const divisions = new Set(
    now.divisions
      .filter((one) => one.id === id || one.program === id)
      .map((one) => one.id)
  );
  const isAt = term === "TimeBlock";
  const names = now.linkedChoices
    .filter((one) =>
      isAt
        ? one.periods.some(({ timeBlock }) => timeBlock === id)
        : one.divisions.some((division) => divisions.has(division))
    )
    .map(({ name }) => name)
    .sort((a, b) => a.localeCompare(b));
  if (names.length === 0) {
    return [];
  }
  const those = thatOrThose(words, "LinkedChoice", names);
  if (isAt) {
    return [
      {
        part: `it is ${words.aIn("TimeBlock")} of ${quoted(names)}`,
        fix: `take it out of ${those}`
      }
    ];
  }
  const what =
    term === "Program" ? `some of its ${words.pIn("Division")} are` : "it is";
  return [
    {
      part: `${what} named by ${quoted(names)}`,
      fix: `change who ${those} ${names.length === 1 ? "is" : "are"} for`
    }
  ];
}

/** Everything of electives in the way but the sets that offer an activity, and what to do there first. */
export function electiveUses(
  now: FullSetup,
  words: Words,
  term: Term,
  id: string,
  runs: Runs
): Use[] {
  const names = runsUsing(now, runs, term, id);
  return [
    ...namedBy(now, words, term, id),
    ...(names.length === 0
      ? []
      : [
          {
            part: `it has ${words.pIn("Seats")} in ${quoted(names)}`,
            fix: "clear them"
          }
        ])
  ];
}

/** Why an elective set can't be deleted, naming the weeks it has seats in, or null. */
export function seatsInSet(
  now: FullSetup,
  words: Words,
  id: string,
  { runs }: Runs
): string | null {
  const weeks = now.weeks
    .filter((week) =>
      runs.some((run) => run.electiveSet === id && run.week === week.id)
    )
    .map(({ name }) => name);
  const set = now.electiveSets.find((one) => one.id === id)?.name ?? "";
  return weeks.length === 0
    ? null
    : `${set} has ${words.pIn("Seats")} in ${andList([...new Set(weeks)])}. Clear them first.`;
}
