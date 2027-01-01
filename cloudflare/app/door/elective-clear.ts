/**
 * End-of-season Clear (Apex ElectiveClear, ElectiveClearReading, ElectiveClearEarlier): the season's runs
 * go with their choices and seats, and every camper no other run uses. Sets, offerings and linked choices
 * stay. It removes only what the picture it was asked from showed.
 */
import { id, orNull, record, text } from "../../../screens/records/shape.ts";
import type { DoneUnshown } from "../../../screens/records/failure.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { CampInTab, KeptRow } from "./shared/camp.ts";
import { answerOf } from "./elective-core.ts";
import { byText, FINAL, runsOn, sha256 } from "./elective-run.ts";
import type { ElectiveRun } from "./shared/elective-rows.ts";
import {
  changedFromServer,
  refusalFromServer,
  shownAfter
} from "./shared/errors.ts";
import type { Built, Here, Row } from "./shared/here.ts";
import { goingWith, IN_RUNS } from "./shared/kept-kinds.ts";
import { by } from "./shared/order.ts";
import { keepLooked, refuseArchived, sentSeats } from "./seat-checks.ts";
import { linkedChoicesOf } from "./shared/setup-rows.ts";
import { listed } from "./shared/version-rows.ts";

const clearing = record({
  seasonId: orNull(id),
  /** None: the whole season. */
  weekId: orNull(id),
  stamp: orNull(text(64))
});
const LEFT_OUT = { seasonId: null, weekId: null, stamp: null };

interface WeekCounts {
  readonly weekId: string;
  readonly campersOnlyHere: number;
  /** The names of its runs still being worked on; and of those left on an earlier published schedule. */
  readonly working: readonly string[];
  readonly workingEarlier: readonly string[];
  readonly workingEarlierWhy: readonly string[];
}
interface Season {
  readonly setup: SeasonSetup;
  /** Every run of the season, by id: one waiting for its week to be built too. */
  readonly runs: readonly ElectiveRun[];
  /** Those whose week is built: the runs a screen opens. */
  readonly built: readonly ElectiveRun[];
  /** Each week's campers that no other week has. */
  readonly onlyIn: (week: string) => string[];
  readonly campers: readonly string[];
  readonly stamp: string;
  readonly weeks: readonly (WeekCounts & Row)[];
}

/** '"Chugim · Week 2" is still being worked on' and `ending`, and what to do. */
const stillWorkedOn = (
  names: readonly string[],
  ending: string,
  fix: string
): string =>
  names.length === 0
    ? ""
    : `"${[...names].sort().join('", "')}"${names.length === 1 ? " is" : " are"} still being worked on${ending} ${fix}`;

/**
 * What Clear says of runs still being worked on that were left on a schedule their week had published
 * before, which no screen opens: the steps that reach them, by week.
 */
async function earlierIn(
  camp: CampInTab,
  { weeks, programs }: SeasonSetup,
  runs: readonly ElectiveRun[],
  schedules: readonly Built[],
  isEarlier: (run: ElectiveRun) => boolean
): Promise<Map<string, string[]>> {
  const why = new Map<string, string[]>();
  if (!runs.some(isEarlier)) {
    return why;
  }
  const { earlier } = await answerOf<{
    readonly earlier: readonly {
      readonly week: string;
      readonly program: string | null;
      readonly runs: readonly string[];
      readonly build: boolean;
      readonly unpublish: boolean;
    }[];
  }>(camp, {
    call: "clearEarlier",
    schedules: schedules.map(({ program, week, status }) => ({
      program,
      week,
      hasDraft: status === "Draft",
      hasPublished: status === "Published"
    })),
    programs: programs.map(({ id, name }) => ({ id, name })),
    runs: runs.map((run) => ({
      name: run.name,
      week: run.week,
      program: schedules.find(({ id }) => id === run.schedule)?.program ?? null,
      stillWorkedOn: run.status !== FINAL,
      earlier: isEarlier(run)
    }))
  });
  for (const { week, program, runs: names, build, unpublish } of earlier) {
    const name = weeks.find(({ id }) => id === week)?.name ?? "";
    const said = program === null ? name : `${name} (${program})`;
    const it = build ? "it" : said;
    const steps = [
      ...(build ? [`build ${said}`] : []),
      unpublish ? `unpublish ${it} and publish it again` : `publish ${it}`,
      "finalize",
      "clear."
    ].join(", then ");
    why.set(week, [
      ...(why.get(week) ?? []),
      stillWorkedOn(
        names,
        ", on an earlier published schedule.",
        steps.slice(0, 1).toUpperCase() + steps.slice(1)
      )
    ]);
  }
  return why;
}

async function readSeason(here: Here, seasonId: unknown): Promise<Season> {
  const { camp } = here;
  const schedules = await here.schedules();
  const setup = await here.setup(
    seasonId,
    refusalFromServer("That season is no longer there. Reload the page.")
  );
  const ofSeason = ({ season }: { readonly season: string }): boolean =>
    season === setup.season.id;
  const runs = byText(
    camp.kept("electiveRuns").filter(ofSeason),
    ({ id }) => id
  );
  // A made-up camp's choices are there before their week is built. No one works on those yet, so they
  // are counted and go with their week, but aren't runs to finalize first.
  const onSchedule = new Set(runsOn(camp, schedules).map(({ id }) => id));
  const built = runs.filter(({ id }) => onSchedule.has(id));
  const weekOf = new Map(runs.map((run) => [run.id, run.week]));
  await camp.bring(weekOf.keys());
  const choices = byText(
    camp.inRuns("camperChoices", weekOf.keys()),
    ({ camper }) => camper
  );
  const campersIn = (week: string): string[] => [
    ...new Set(
      choices
        .filter(({ run }) => weekOf.get(run) === week)
        .map(({ camper }) => camper)
    )
  ];
  const onlyIn = (week: string): string[] => {
    const elsewhere = new Set(
      choices
        .filter(({ run }) => weekOf.get(run) !== week)
        .map(({ camper }) => camper)
    );
    return campersIn(week).filter((camper) => !elsewhere.has(camper));
  };
  const campers = camp.kept("campers").filter(ofSeason);
  const nameOf = new Map(campers.map(({ id, name }) => [id, name]));
  const before = new Set(
    listed(camp)
      .filter(
        ({ status, publishedAt }) =>
          status === "Version" && publishedAt !== null
      )
      .map(({ id }) => id)
  );
  const isEarlier = ({ status, schedule }: ElectiveRun): boolean =>
    status !== FINAL && before.has(schedule);
  const why = await earlierIn(camp, setup, built, schedules, isEarlier);

  const countsOf = ({
    id: week,
    name
  }: SeasonSetup["weeks"][number]): WeekCounts & Row => {
    const its = built.filter((run) => run.week === week);
    const working = its.filter(({ status }) => status !== FINAL);
    const [first] = campersIn(week);
    // A sheet brought in for two schedules of the week is one camper's choices of a set, counted once.
    const made = new Map<string, number>();
    for (const { run, camper, choices: its } of choices) {
      if (weekOf.get(run) === week) {
        const set = runs.find(({ id }) => id === run)?.electiveSet ?? "";
        const key = `${set}|${camper}`;
        const count = its.filter(({ a }) => a !== null).length;
        made.set(key, Math.max(made.get(key) ?? 0, count));
      }
    }
    return {
      weekId: week,
      name,
      campers: campersIn(week).length,
      campersOnlyHere: onlyIn(week).length,
      camperName: first === undefined ? null : (nameOf.get(first) ?? null),
      choices: [...made.values()].reduce((sum, count) => sum + count, 0),
      seats: camp.inRuns(
        "seats",
        runs.flatMap((run) => (run.week === week ? [run.id] : []))
      ).length,
      runs: its.length,
      finals: its.length - working.length,
      lastFinalized:
        its
          .flatMap(({ finalizedAt }) => finalizedAt ?? [])
          .sort()
          .at(-1) ?? null,
      working: working.filter((run) => !isEarlier(run)).map(({ name }) => name),
      workingEarlier: working.filter(isEarlier).map(({ name }) => name),
      workingEarlierWhy: why.get(week) ?? []
    };
  };
  return {
    setup,
    runs,
    built,
    onlyIn,
    campers: campers.map(({ id }) => id),
    stamp: await sha256(
      [
        ...runs.map(
          ({ id, revision, status }) => `${id}:${String(revision)}:${status}`
        ),
        `campers:${String(campers.length)}`
      ].join(",")
    ),
    weeks: by(setup.weeks, ({ sortOrder, startDate, id }) => [
      sortOrder ?? -Infinity,
      startDate,
      id
    ]).map(countsOf)
  };
}

/** The season's campers, choices, seats and runs week by week, and what stays (ElectiveClear.Picture). */
export async function clearPicture(
  here: Here,
  seasonId: unknown
): Promise<Row> {
  const { setup, campers, weeks, stamp } = await readSeason(here, seasonId);
  const nameOf = new Map(setup.activities.map(({ id, name }) => [id, name]));
  return {
    seasonName: setup.season.name,
    campers: campers.length,
    weeks,
    sets: setup.electiveSets.map(({ name }) => name),
    offerings: setup.offerings.map(({ activity }) => nameOf.get(activity)),
    linked: byText(
      linkedChoicesOf(here.camp, setup.electiveSets),
      ({ name, id }) => `${name.toLowerCase()} ${id}`
    ).map(({ name }) => name),
    stamp,
    // A Clear here is whole at once.
    save: null
  };
}

/** Clears the season or one week, exactly as the picture with this stamp showed it. */
export async function clearElectives(
  here: Here,
  sent: unknown
): Promise<Row | DoneUnshown> {
  const { seasonId, weekId, stamp } = sentSeats(sent, clearing, LEFT_OUT);
  const nothing = (): ReturnType<typeof refusalFromServer> =>
    refusalFromServer("Nothing to clear.");
  if (seasonId === null) {
    throw nothing();
  }
  const { camp } = here;
  let cleared = { runs: 0, campers: 0 };
  await keepLooked(camp, async () => {
    const now = await readSeason(here, seasonId);
    if (now.stamp !== stamp) {
      throw changedFromServer(
        "Something changed since this was drawn. Look again, then clear."
      );
    }
    const isGoing = ({ week }: { readonly week: string }): boolean =>
      weekId === null || week === weekId;
    const runs = now.runs.filter(isGoing);
    const campers = weekId === null ? now.campers : now.onlyIn(weekId);
    if (runs.length === 0 && campers.length === 0) {
      throw nothing();
    }
    const weeks = now.weeks.filter((one) => isGoing({ week: one.weekId }));
    const said = [
      stillWorkedOn(
        weeks.flatMap(({ working }) => working),
        ".",
        "Finalize first, then clear."
      ),
      ...weeks.flatMap(({ workingEarlierWhy }) => workingEarlierWhy)
    ]
      .filter((one) => one !== "")
      .join(" ");
    if (said !== "") {
      throw refusalFromServer(said);
    }
    refuseArchived(camp, now.setup);
    cleared = {
      runs: now.built.filter(isGoing).length,
      campers: campers.length
    };
    return goingRows(camp, now.runs, [...runs.map(({ id }) => id), ...campers]);
  });
  return shownAfter(undefined, async () => ({
    ...cleared,
    picture: await clearPicture(here, seasonId)
  }));
}

/** These runs and campers, and the choices and seats in or of them, each deleted. */
function goingRows(
  camp: CampInTab,
  ofSeason: readonly ElectiveRun[],
  ids: readonly string[]
): KeptRow[] {
  const going = new Set(ids);
  const runs = ofSeason.map(({ id }) => id);
  const rows = [
    ...(["electiveRuns", "campers"] as const).flatMap((kind) =>
      camp.kept(kind).map((row): KeptRow => ({ kind, id: row.id, row }))
    ),
    ...IN_RUNS.flatMap((kind) =>
      camp.inRuns(kind, runs).map((row): KeptRow => ({ kind, id: row.id, row }))
    )
  ];
  return [
    ...rows
      .filter(({ id }) => going.has(id))
      .map((one) => ({ ...one, row: null })),
    ...goingWith(ids, rows)
  ];
}
