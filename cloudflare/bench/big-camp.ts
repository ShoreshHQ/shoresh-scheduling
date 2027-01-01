/**
 * A made-up camp at the top of the size Shoresh is for: 616 campers in 44 bunks for 8 weeks, each week
 * built, its electives chosen, assigned and finalized. No name in it is a real person's. With Hebrew,
 * every other camper's name and what every choice names are Hebrew, which takes twice the bytes a letter.
 */
import type { KeptCampRow } from "../../screens/records/kept-camp.ts";
import type { Day } from "../../screens/records/records.ts";
import type { KeptWeek } from "../../screens/records/setup-in-memory.ts";
import { campFrom, type CampTable } from "../app/camps/made-up.ts";
import { mediumCamp } from "../app/camps/medium.ts";

/** Twice the medium camp's bunks: 44 of 14. */
const TABLE: CampTable = {
  ...mediumCamp,
  divisions: Object.fromEntries(
    Object.entries(mediumCamp.divisions).map(([division, bunks]) => [
      division,
      [...bunks, ...bunks.map((bunk) => `${bunk} Two`)]
    ])
  )
};
const HEBREW = "נועה איתן שירה אורי תמר יונתן מאיה איתמר".split(" ");
const FAMILY = "כהן לוי מזרחי פרץ ביטון אברהם פרידמן".split(" ");
/** A Hebrew camp's activities go by Hebrew names too, which every choice and seat repeats. */
const hebrewActivity = (name: string): string => `חוג ${name}`;

export interface Summer {
  /** What the camp itself gains: one season and its built weeks. */
  readonly season: { setup: object; revision: string };
  readonly weeks: readonly KeptWeek[];
  /** The families' rows as an Import leaves them: campers, runs, choices. */
  readonly imported: readonly KeptCampRow[];
  /** What Assign adds to each run: a seat for every choosing camper at each elective time. */
  readonly assigned: readonly KeptCampRow[];
  /** What Finalize changes: the seats with their names copied, each run final, its week's version kept. */
  readonly finalized: readonly KeptCampRow[];
  /** What Clear takes away: every seat, choice and run of the summer. */
  readonly cleared: readonly KeptCampRow[];
}

const plus = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

const row = (
  kind: KeptCampRow["kind"],
  value: { readonly id: string },
  bundle: string | null = null
): KeptCampRow => ({
  format: 1,
  kind,
  id: value.id,
  bundle,
  row: value
});

/** Summer `n` (from 1) of the camp: its own ids throughout, so several are kept beside each other. */
export function summer(n: number, hebrew = false): Summer {
  const file = campFrom(TABLE);
  const [season] = file.camp.seasons;
  if (season === undefined) {
    throw new Error("the made-up camp has no season");
  }
  const own = (id: string): string => `${id}-s${String(n)}`;
  const seasonId = own(season.setup.season.id);
  const setup = {
    ...season.setup,
    season: {
      ...season.setup.season,
      id: seasonId,
      name: `Summer ${String(2025 + n)}`
    }
  };
  const groupName = new Map(setup.groups.map(({ id, name }) => [id, name]));
  const activities = setup.activities.map(({ id, name }) => ({
    kind: "A" as const,
    id,
    name
  }));
  /** A built week's days, every cell holding one of the camp's activities. */
  const daysOf = (monday: string): Day[] =>
    [0, 1, 2, 3, 4].map((d) => ({
      date: plus(monday, d),
      blocks: setup.timeBlocks.map(({ id, name, startTime, endTime }) => ({
        id,
        name,
        startTime,
        endTime
      })),
      groups: setup.groups.map(({ id, name }) => ({ id, name })),
      items: activities,
      rows: setup.groups.map((_, g) =>
        setup.timeBlocks
          .map((_block, b) => String(((g + b + d) % activities.length) + 1))
          .join(",")
      ),
      locks: []
    }));
  const weeks = setup.weeks.map((week): KeptWeek => ({
    season: seasonId,
    program: "program",
    week: week.id,
    rev: 1,
    option: 1,
    notes: null,
    days: daysOf(week.startDate)
  }));

  const imported: KeptCampRow[] = [];
  const assigned: KeptCampRow[] = [];
  const finalized: KeptCampRow[] = [];
  const cleared: KeptCampRow[] = [];
  const camperGroup = new Map<string, string | null>();
  for (const { kind, row: value } of file.rows) {
    if (value === null || kind === "campNamed") {
      continue;
    }
    if (kind === "campers") {
      const camper = value as { id: string; camperNumber: string };
      const at = Number(camper.camperNumber);
      imported.push(
        row("campers", {
          ...camper,
          id: own(camper.id),
          season: seasonId,
          ...(hebrew &&
            at % 2 === 0 && {
              name: `${HEBREW[at % HEBREW.length] ?? ""} ${FAMILY[at % FAMILY.length] ?? ""}`
            })
        } as { id: string })
      );
    } else if (kind === "electiveRuns") {
      const run = value as { id: string; week: string; name: string };
      const kept = { ...run, id: own(run.id), season: seasonId };
      imported.push(row("electiveRuns", kept));
      const version = own(`final-${run.week}`);
      const week = weeks.find((one) => one.week === run.week);
      finalized.push(
        row("electiveRuns", {
          ...kept,
          status: "Final",
          revision: 3,
          finalSchedule: version,
          finalizedAt: "2026-06-22T15:00:00.000Z"
        } as { id: string }),
        row("schedules", {
          id: version,
          program: "program",
          week: run.week,
          status: "Version",
          origin: "Generated",
          name: "Final seats",
          revision: 1,
          option: 1,
          notes: null,
          days: week?.days ?? []
        } as { id: string })
      );
      cleared.push({ ...row("electiveRuns", kept), row: null });
    } else if (kind === "camperChoices") {
      const choices = value as {
        id: string;
        run: string;
        camper: string;
        group: string | null;
        choices: { a: string | null; n: string }[];
      };
      const id = own(choices.id);
      const run = own(choices.run);
      camperGroup.set(own(choices.camper), choices.group);
      const chosen = hebrew
        ? choices.choices.map((choice) => ({
            ...choice,
            n: hebrewActivity(choice.n)
          }))
        : choices.choices;
      const kept = {
        ...choices,
        id,
        run,
        camper: own(choices.camper),
        choices: chosen,
        importedChoices: chosen
      };
      imported.push(row("camperChoices", kept, run));
      cleared.push({ ...row("camperChoices", kept, run), row: null });
      const week = setup.weeks.find(({ id: w }) => run === own(`run-${w}`));
      const [first] = chosen;
      // Tuesday and Thursday, the camp's elective time.
      for (const day of [1, 3]) {
        const seat = {
          id: `seat-${String(day)}-${id}`,
          run,
          camper: kept.camper,
          group: choices.group,
          date: plus(week?.startDate ?? "2026-06-22", day),
          timeBlock: "period-period-5",
          offering: `offered-${first?.a ?? ""}`,
          linkedChoice: null,
          locked: false,
          byHand: false,
          activityName: null,
          locationName: null,
          groupName: null
        };
        assigned.push(row("seats", seat, run));
        finalized.push(
          row(
            "seats",
            {
              ...seat,
              activityName: first?.n ?? null,
              locationName: "Dining Hall",
              groupName: groupName.get(choices.group ?? "") ?? null
            } as { id: string },
            run
          )
        );
        cleared.push({ ...row("seats", seat, run), row: null });
      }
    }
  }
  return {
    season: { setup, revision: "start" },
    weeks,
    imported,
    assigned,
    finalized,
    cleared
  };
}

/** The summer's rows as they are once all of that is done. */
export function wholeRows({ imported, finalized }: Summer): KeptCampRow[] {
  const byKey = new Map(
    [...imported, ...finalized].map((one) => [`${one.kind} ${one.id}`, one])
  );
  return [...byKey.values()];
}

/** One save that carries the whole of a summer. */
export function wholeSave(from: number, one: Summer): object {
  return {
    from,
    saveId: `whole-${one.weeks[0]?.season ?? ""}`,
    camp: {
      format: 1,
      campWords: [],
      saves: [],
      seasons: [one.season],
      schedules: one.weeks,
      goneSeasons: [],
      goneSchedules: []
    },
    rows: wholeRows(one)
  };
}
