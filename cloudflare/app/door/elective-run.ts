/** Elective seats as their screen reads them: the season's runs, and one run whole (Apex ElectiveSeats, ElectiveRunState). */
import type { Day } from "../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type { RunView } from "../../../screens/seats/reading.ts";
import type { CampInTab } from "./shared/camp.ts";
import {
  closedIn,
  electiveTimes,
  limitOf,
  type ElectiveTimes
} from "./elective-core.ts";
import type {
  CamperChoices,
  ElectiveRun,
  LinkedChoice,
  Seat
} from "./shared/elective-rows.ts";
import { refusalFromServer } from "./shared/errors.ts";
import { daysOf, type Built, type Here, type Row } from "./shared/here.ts";
import { linkedChoicesOf } from "./shared/setup-rows.ts";
import { carriedBy } from "./shared/version-rows.ts";
import {
  replacing,
  withSpecialDays,
  type Special
} from "./shared/week-specials.ts";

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

/** The season's runs, by their id: what its seats and choices are in. */
export const runsOfSeason = (
  camp: Pick<CampInTab, "kept">,
  season: string
): string[] =>
  camp
    .kept("electiveRuns")
    .flatMap((run) => (run.season === season ? [run.id] : []));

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
  const inSeason = runs.filter((run) => run.season === season.id).map(runInfo);
  return {
    runs: inSeason,
    // Something for Clear to remove: runs, or campers with no run (ELECT-5.17).
    hasCampers:
      inSeason.length > 0 ||
      here.camp.kept("campers").some((camper) => camper.season === season.id)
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
  /** The set's confirmed offerings closed in the run's week (ELECT-4.13); none on a final run. */
  readonly closedOfferings: ReadonlySet<string>;
  /** A final run whose set has something closed now: shown as out of date (ELECT-4.13). */
  readonly closedSinceFinal: boolean;
  /** Where the set sits on the run's schedule now (a special day's own time on a day it replaces), and as the run shows it: a final one, as it was finalized. */
  readonly live: ElectiveTimes;
  /** The special days on its schedule's days now, for Finalize to keep (ELECT-5.6). */
  readonly specials: readonly Special[];
  readonly shown: ElectiveTimes;
  /** The days `shown` is of: a day a special day replaces is the special day's own, or none before it has a schedule (ELECT-4.8). */
  readonly days: readonly Day[];
  /** The campers' choices, by camper; none of one withdrawn. */
  readonly choices: readonly CamperChoices[];
  readonly seats: readonly Seat[];
}

/**
 * The days as the run reads them: a day a special day replaces is the special day's own, its time blocks
 * named as its own. Its own blocks are "b1", "b2"... and a made-up camp's regular ones can be too, so a
 * seat at a regular time would otherwise read as one at the special day's (Salesforce keeps the two apart:
 * a seat's time block and its special block are different fields, ELECT-6.4).
 */
const OWN = "special-";
export const readDays = (
  days: readonly Day[],
  specials: readonly Special[]
): Day[] =>
  withSpecialDays(days, specials).map((day) =>
    specials.some(({ date }) => date === day.date)
      ? {
          ...day,
          blocks: day.blocks.map((block) => ({
            ...block,
            id: `${OWN}${block.id}`
          }))
        }
      : day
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
    : replacing(its, setup).filter((special) =>
        days.some(({ date }) => date === special.date)
      );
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
  // A closed elective is offered at no time (ELECT-4.13), but a final run keeps its rosters as it
  // was finalized: what is closed after that is not looked at.
  const closedNow = closedIn(setup, run.week);
  const closed = run.status === FINAL ? [] : closedNow;
  const timesOf = ({ days }: Pick<Built, "days">): Promise<ElectiveTimes> =>
    electiveTimes(camp, setup, {
      electiveSet: run.electiveSet,
      closed,
      days,
      groups,
      offerings
    });
  const specials = specialsOn(run, setup, itsSchedule.days);
  // A day a special day replaces is read from the special day's own schedule (ELECT-4.8); the regular
  // cells under it aren't a time of the set.
  const liveDays = readDays(itsSchedule.days, specials);
  const live = await timesOf({ days: liveDays });
  // As it was kept, names too: a final run never changes.
  const final =
    run.status === FINAL
      ? schedules.find(({ id }) => id === run.finalSchedule)
      : undefined;
  const days =
    final === undefined
      ? liveDays
      : readDays(final.days, carriedBy(camp, final.id));
  const shown = final === undefined ? live : await timesOf({ days });
  await camp.bring([run.id]);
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
    closedSinceFinal: false,
    closedOfferings: new Set(
      offerings
        .filter(
          ({ proposed, activity }) => !proposed && closed.includes(activity)
        )
        .map(({ id }) => id)
    ),
    live,
    specials,
    shown,
    days,
    choices: byText(
      camp
        .inRuns("camperChoices", [run.id])
        .filter(({ camper }) => !away.has(camper)),
      ({ camper }) => camper
    ),
    seats: byText(
      camp.inRuns("seats", [run.id]),
      ({ date, timeBlock, camper }) => `${date}|${timeBlock}|${camper}`
    )
  };
  // Out of date only when a final seat is in something closed since (ELECT-4.13).
  const closedNowIds = new Set(
    offerings
      .filter(
        ({ proposed, activity }) => !proposed && closedNow.includes(activity)
      )
      .map(({ id }) => id)
  );
  return {
    ...now,
    closedSinceFinal:
      run.status === FINAL &&
      now.seats.some(({ offering }) => closedNowIds.has(offering))
  };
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
export const runView = async (
  here: Here,
  runId: unknown
): Promise<Row & RunView> => viewOf(here, await runNow(here, runId));

export async function viewOf(here: Here, now: RunNow): Promise<Row & RunView> {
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
      ((await fingerprint(now.live)) !== run.timesFingerprint ||
        now.closedSinceFinal),
    times: now.shown.times,
    closedOfferingIds: [...now.closedOfferings].sort(),
    offerings: await Promise.all(
      now.offerings.map(async (one) => ({
        id: one.id,
        activityId: one.activity,
        name: nameOf.get(one.activity) ?? "",
        seats: one.seats,
        noLimit: one.noSeatLimit,
        // What the board counts by: how many may sit there is the core's to say (ELECT-4.1).
        limit: (await limitOf(here.camp, one)).limit,
        minimum: one.minimumToRun,
        proposed: one.proposed
      }))
    ),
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
        : (nameOf.get(division) ?? null)
    })),
    campers: now.choices.map(({ camper, group, choices }) => {
      const one = camperOf.get(camper);
      return {
        id: camper,
        name: one?.name ?? "",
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
    // Each held to its shape as the camp was opened (elective-rows.ts), so the board has nothing to read.
    dropped: run.dropped,
    unreadable: [],
    // Every save here is whole at once.
    save: null
  };
}

/**
 * A locked seat Assign keeps as it is: not one in something closed that week, whose camper is seated
 * again (ELECT-4.13; Apex ElectiveSeatChecks.held).
 */
export const heldAsLock = (
  now: RunNow,
  seat: { readonly locked: boolean; readonly offering: string }
): boolean => seat.locked && !now.closedOfferings.has(seat.offering);
