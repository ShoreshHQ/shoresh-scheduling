/** Elective seats as their screen reads them: the season's runs, and one run whole (Apex ElectiveSeats, ElectiveRunState). */
import type { Day } from "../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import { cellsOf } from "../../../screens/records/slots.ts";
import { sayDay } from "../../../screens/setup/day-words.ts";
import type { CampInTab } from "./camp.ts";
import { electiveTimes, type ElectiveTimes } from "./elective-core.ts";
import type {
  CamperChoices,
  ElectiveRun,
  LinkedChoice,
  Seat
} from "./elective-rows.ts";
import { refusalFromServer } from "./errors.ts";
import { daysOf, type Built, type Here, type Row } from "./here.ts";
import { linkedChoicesOf } from "./setup-rows.ts";
import { carriedBy } from "./version-rows.ts";
import { replacing, withSpecialDays, type Special } from "./week-specials.ts";
import { setupWordsOf } from "./words.ts";

export const FINAL = "Final";

/** Rows in the order Salesforce gives them, by the text `said` makes of each. */
export const byText = <T>(rows: readonly T[], said: (row: T) => string): T[] =>
  rows
    .map((row) => ({ row, at: said(row) }))
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .map(({ row }) => row);

/** Every run on one of these schedules, the first made first. A made-up camp's waits for its week to be built. */
export const runsOn = (
  camp: Pick<CampInTab, "kept">,
  schedules: readonly { readonly id: string }[]
): ElectiveRun[] =>
  byText(
    camp
      .kept("electiveRuns")
      .filter(({ schedule }) => schedules.some(({ id }) => id === schedule)),
    ({ createdAt, id }) => `${createdAt} ${id}`
  );

const runInfo = (run: ElectiveRun): Row => ({
  id: run.id,
  name: run.name,
  setId: run.electiveSet,
  weekId: run.week,
  scheduleId: run.schedule,
  status: run.status,
  createdAt: run.createdAt,
  finalizedAt: run.finalizedAt,
  // Nobody signs in here.
  finalizedBy: null,
  newVersionOf: run.newVersionOf
});

export async function situation(here: Here, seasonId: unknown): Promise<Row> {
  const { season } = await here.setup(seasonId);
  const runs = runsOn(here.camp, await here.schedules());
  return {
    runs: runs.filter((run) => run.season === season.id).map(runInfo)
  };
}

type Offering = SeasonSetup["offerings"][number];
type Group = SeasonSetup["groups"][number];
/** One run as it is now. */
export interface RunNow {
  readonly run: ElectiveRun;
  readonly setup: SeasonSetup;
  /** Its schedule's. */
  readonly program: string;
  /** The program's groups, in setup's order. */
  readonly groups: readonly Group[];
  /** The set's, by their activity's name. */
  readonly offerings: readonly Offering[];
  readonly linkedChoices: readonly LinkedChoice[];
  /** Where the set sits on the run's schedule now, and as the run shows it: a final one, as it was finalized. */
  readonly live: ElectiveTimes;
  /** The special days on its schedule's days now, for Finalize to keep (ELECT-5.6). */
  readonly specials: readonly Special[];
  /** The days a special day replaces where this set is on that day or in the special day (ELECT-4.8). */
  readonly replaced: readonly string[];
  readonly shown: ElectiveTimes;
  /** The days `shown` is of. */
  readonly days: readonly Day[];
  /** The campers' choices, by camper; none of one withdrawn. */
  readonly choices: readonly CamperChoices[];
  readonly seats: readonly Seat[];
}

/** Whether a cell of these days holds the set. */
const isOn = (
  days: readonly Pick<Day, "blocks" | "items" | "rows">[],
  electiveSet: string
): boolean =>
  days.some(({ blocks, items, rows }) =>
    rows
      .flatMap((row) => cellsOf(row, blocks.length))
      .some((cell) => {
        const item = items[Number(cell) - 1];
        return item?.kind === "E" && item.id === electiveSet;
      })
  );

/** The special days on days its schedule has, as they are now. */
function specialsOn(
  { week }: ElectiveRun,
  setup: SeasonSetup,
  days: readonly Day[]
): Special[] {
  const its = setup.weeks.find(({ id }) => id === week);
  return its === undefined
    ? []
    : replacing({ ...setup, week: its }).filter((special) =>
        days.some(({ date }) => date === special.date)
      );
}

/** The dates of those where the set is on that day, or in the special day. */
const replacedFor = (
  { electiveSet }: ElectiveRun,
  specials: readonly Special[],
  days: readonly Day[]
): string[] =>
  specials.flatMap(({ date, plan }) =>
    date !== null &&
    isOn(
      [...days.filter((day) => day.date === date), ...(plan ? [plan] : [])],
      electiveSet
    )
      ? [date]
      : []
  );

/** Seats aren't read from a special day's own schedule here yet, and the day under it isn't happening. */
export function refuseReplaced({ setup, replaced }: RunNow): void {
  const [day] = replaced;
  if (day !== undefined) {
    const { pIn, sIn } = setupWordsOf(setup.campWords);
    throw refusalFromServer(
      `This copy can't show these ${pIn("Seats")} yet: ${sayDay(setup, day)} has a ${sIn("SpecialDay")}.`
    );
  }
}

export async function runNow(here: Here, runId: unknown): Promise<RunNow> {
  const { camp } = here;
  // The camp first: its file brings the rows it starts with.
  const schedules = await here.schedules();
  const run = runsOn(camp, schedules).find(({ id }) => id === runId);
  if (run === undefined) {
    throw refusalFromServer(
      "These seats are no longer there. Reload the page."
    );
  }
  const setup = await here.setup(run.season);
  const itsSchedule = await daysOf(here, setup, run.schedule);
  const divisions = setup.divisions.filter(
    ({ program }) => program === itsSchedule.program
  );
  const groups = setup.groups.filter(({ division }) =>
    divisions.some(({ id }) => id === division)
  );
  const offerings = setup.offerings.filter(
    ({ electiveSet }) => electiveSet === run.electiveSet
  );
  const timesOf = ({ days }: Pick<Built, "days">): Promise<ElectiveTimes> =>
    electiveTimes(camp, setup, {
      electiveSet: run.electiveSet,
      days,
      groups,
      offerings
    });
  const live = await timesOf(itsSchedule);
  // As it was kept, names too: a final run never changes.
  const final =
    run.status === FINAL
      ? schedules.find(({ id }) => id === run.finalSchedule)
      : undefined;
  const days =
    final === undefined
      ? itsSchedule.days
      : withSpecialDays(final.days, carriedBy(camp, final.id));
  const shown = final === undefined ? live : await timesOf({ days });
  const specials = specialsOn(run, setup, itsSchedule.days);
  const away = new Set(
    camp
      .kept("campers")
      .filter(({ withdrawn }) => withdrawn)
      .map(({ id }) => id)
  );
  const now: RunNow = {
    run,
    setup,
    program: itsSchedule.program,
    groups,
    offerings,
    linkedChoices: linkedChoicesOf(camp, [{ id: run.electiveSet }]),
    live,
    specials,
    replaced: replacedFor(run, specials, itsSchedule.days),
    shown,
    days,
    choices: byText(
      camp
        .kept("camperChoices")
        .filter((one) => one.run === run.id && !away.has(one.camper)),
      ({ camper }) => camper
    ),
    seats: byText(
      camp.kept("seats").filter((one) => one.run === run.id),
      ({ date, timeBlock, camper }) => `${date}|${timeBlock}|${camper}`
    )
  };
  // A final run is shown as it was finalized.
  if (run.status !== FINAL) {
    refuseReplaced(now);
  }
  return now;
}

/** The same cells give the same text (ElectiveTimes.fingerprint). */
export const fingerprint = ({ cells }: ElectiveTimes): Promise<string> =>
  sha256(cells.join("\n"));

export async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Choices as the screen reads them: text, blank keys left out (CamperChoices.write). */
const written = (choices: CamperChoices["choices"]): string =>
  JSON.stringify(choices, (_key, value: unknown) => value ?? undefined);

/** One run as the seats screen shows it (ElectiveSeats.RunView). */
export const runView = async (here: Here, runId: unknown): Promise<Row> =>
  viewOf(here, await runNow(here, runId));

export async function viewOf(here: Here, now: RunNow): Promise<Row> {
  const { run, setup } = now;
  const isAssigned = run.timesFingerprint !== null;
  const nameOf = new Map(
    [...setup.activities, ...setup.divisions, ...setup.electiveSets].map(
      ({ id, name }) => [id, name]
    )
  );
  const camperOf = new Map(
    here.camp.kept("campers").map((one) => [one.id, one])
  );
  return {
    run: runInfo(run),
    revision: run.revision,
    setName: nameOf.get(run.electiveSet),
    sourceFile: run.sourceFile,
    assigned: isAssigned,
    scheduleChanged:
      isAssigned &&
      (now.replaced.length > 0 ||
        (await fingerprint(now.live)) !== run.timesFingerprint),
    times: now.shown.times,
    offerings: now.offerings.map((one) => ({
      id: one.id,
      activityId: one.activity,
      name: nameOf.get(one.activity),
      seats: one.seats,
      noLimit: one.noSeatLimit,
      minimum: one.minimumToRun,
      proposed: one.proposed
    })),
    linkedChoices: now.linkedChoices.map((one) => ({
      id: one.id,
      name: one.name,
      offeringId: one.offering,
      appliesTo: one.appliesTo,
      divisionIds: one.divisions,
      periods: one.periods.map(({ weekday, timeBlock }) => ({
        weekday,
        blockId: timeBlock
      }))
    })),
    groups: now.groups.map(({ id, name, division }) => ({
      id,
      name,
      divisionId: division,
      divisionName: setup.divisions.some(
        (one) => one.id === division && one.noDivision
      )
        ? null
        : nameOf.get(division)
    })),
    campers: now.choices.map(({ camper, group, choices }) => {
      const one = camperOf.get(camper);
      return {
        id: camper,
        name: one?.name,
        camperNumber: one?.camperNumber,
        comment: one?.comment,
        groupId: group,
        choices: written(choices)
      };
    }),
    seats: now.seats.map((one) => ({
      id: one.id,
      camperId: one.camper,
      day: one.date,
      blockId: one.timeBlock,
      offeringId: one.offering,
      linkedChoiceId: one.linkedChoice,
      locked: one.locked,
      byHand: one.byHand,
      activityName: one.activityName,
      locationName: one.locationName,
      groupName: one.groupName
    })),
    dropped: run.dropped.length === 0 ? null : JSON.stringify(run.dropped),
    unreadable: [],
    // Every save here is whole at once.
    save: null
  };
}
