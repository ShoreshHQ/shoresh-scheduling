/** Finalize, and Start a new version of a final run (Apex ElectiveFinalize). */
import { orNull, readAs, whole } from "../../../screens/records/shape.ts";
import { sayDay } from "../../../screens/setup/day-words.ts";
import type { CampInTab } from "./shared/camp.ts";
import { clashesOf } from "./elective-clashes.ts";
import { FINAL, type RunNow, fingerprint, runNow } from "./elective-run.ts";
import type { Seat } from "./shared/elective-rows.ts";
import { refusalFromServer } from "./shared/errors.ts";
import type { Built, Here } from "./shared/here.ts";
import { rainOf } from "./shared/rain-marks.ts";
import {
  activityOf,
  groupOf,
  keepLooked,
  NOT_FINAL,
  refuseArchived,
  saveRun,
  seatRow,
  timeIn,
  timeWords
} from "./seat-checks.ts";
import { limitOf } from "./elective-core.ts";
import { countsOf, seatedBy } from "./seat-counts.ts";
import { newId } from "./shared/setup-edit.ts";
import { newSchedule } from "./shared/version-rows.ts";
import type { Words } from "./shared/words.ts";

/** Salesforce's longest name. */
const LONGEST = 80;
const seenRevision = orNull(whole(0, 1_000_000_000));

/** Which seat no longer fits, and why. */
function notFitting(now: RunNow, words: Words, seat: Seat): string | null {
  const { offerings, setup } = now;
  const at = timeIn(now, groupOf(now, seat.camper), seat.date, seat.timeBlock);
  if (at?.offeringIds.includes(seat.offering) === true) {
    return null;
  }
  const activity = offerings.some(({ id }) => id === seat.offering)
    ? activityOf(now, seat.offering)
    : `a removed ${words.sIn("Elective")}`;
  const [when, why] =
    at === undefined
      ? [
          sayDay(setup, seat.date),
          `their ${words.sIn("Group")} has no ${words.sIn("Elective")} time then now.`
        ]
      : [
          timeWords(setup, at),
          now.closedOfferings.has(seat.offering)
            ? `${activity} is closed that week.`
            : `${activity} isn't offered to their ${words.sIn("Group")} then.`
        ];
  return `'s ${words.sIn("Seats")} in ${activity} (${when}) no longer fits: ${why}`;
}

async function refuseUnready(
  { camp }: Here,
  now: RunNow,
  words: Words
): Promise<void> {
  const seats = words.pIn("Seats");
  if (now.seats.length === 0) {
    throw refusalFromServer(`Assign ${seats} first.`);
  }
  if ((await fingerprint(now.live)) !== now.run.timesFingerprint) {
    throw refusalFromServer(
      `Schedule changed since ${seats} were assigned. Assign Again first.`
    );
  }
  for (const seat of now.seats) {
    const why = notFitting(now, words, seat);
    if (why !== null) {
      const camper = camp.kept("campers").find(({ id }) => id === seat.camper);
      throw refusalFromServer(
        `${camper?.name ?? "A camper"}${why} Move it, or assign again, then finalize.`
      );
    }
  }
}

/** Over its seats is shown while the seats are a draft, and refused here (ELECT-5.7). */
async function refuseOver(
  camp: CampInTab,
  now: RunNow,
  words: Words
): Promise<void> {
  const { counted } = await countsOf(camp, now.live.times, {
    seated: now.seats.map((seat) => seatedBy(seat, groupOf(now, seat.camper)))
  });
  for (const at of now.live.times) {
    for (const offering of now.offerings) {
      const count = counted.find(
        (one) => one.time === at.key && one.offering === offering.id
      )?.count;
      const { limit } =
        count === undefined ? { limit: null } : await limitOf(camp, offering);
      if (count !== undefined && limit !== null && count > limit) {
        throw refusalFromServer(
          `${activityOf(now, offering.id)} is over its ${words.pIn("Seats")} on ${timeWords(now.setup, at)}: ${String(count)} of ${String(limit)}. Move a camper, then finalize.`
        );
      }
    }
  }
}

async function refuseClashes(
  { camp, schedules }: Here,
  now: RunNow
): Promise<void> {
  const clashes = await clashesOf(camp, now, await schedules());
  if (clashes.length > 0) {
    throw refusalFromServer(
      `Double-booked on the schedule (${clashes.join("; ")}). Fix it, then finalize.`
    );
  }
}

/** A seat with the names it is finalized with, so its downloads never change. */
function named(now: RunNow, seat: Seat): Seat {
  const { activities, locations } = now.setup;
  const offering = now.offerings.find(({ id }) => id === seat.offering);
  const activity = activities.find(({ id }) => id === offering?.activity);
  const nameIn = (
    rows: readonly { readonly id: string; readonly name: string }[],
    id: string | null | undefined
  ): string | null =>
    rows.find((one) => one.id === id)?.name.slice(0, LONGEST) ?? null;
  return {
    ...seat,
    activityName: activity?.name.slice(0, LONGEST) ?? null,
    locationName: nameIn(locations, activity?.location),
    groupName: nameIn(now.groups, seat.group)
  };
}

/** The run's seats fixed, with a version of its schedule as it is: what a final run is shown from. */
export async function finalizeRun(
  here: Here,
  runId: string,
  revision: unknown
): Promise<string> {
  const { camp } = here;
  const seen = readAs(seenRevision, revision ?? null);
  await saveRun(
    here,
    { runId, revision: "answer" in seen ? seen.answer : null },
    async (now, words) => {
      const { run } = now;
      await refuseUnready(here, now, words);
      await refuseOver(camp, now, words);
      await refuseClashes(here, now);
      const kept = newSchedule(asStored(camp, await here.schedules(), now), {
        name: `${words.p("Elective")} finalized: ${run.name}`.slice(0, LONGEST),
        reason: "ElectivesFinalized"
      });
      return {
        seats: now.seats.map((seat) => seatRow(named(now, seat))),
        beside: kept.rows,
        run: {
          status: FINAL,
          finalizedAt: new Date().toISOString(),
          finalSchedule: kept.id
        }
      };
    }
  );
  return runId;
}

/** The run's schedule as it was saved, with the special days on it: what it shows never changes when one does (ELECT-5.6). */
function asStored(
  camp: CampInTab,
  schedules: readonly Built[],
  { run: { schedule }, specials }: RunNow
): Parameters<typeof newSchedule>[0] {
  const found = schedules.find(({ id }) => id === schedule);
  if (found === undefined) {
    throw new Error("a run was read without its schedule");
  }
  const { id, origin, option, days, program, week } = found;
  return {
    id,
    origin,
    option,
    days,
    program,
    week,
    rain: rainOf(camp, id),
    specials: [...specials]
  };
}

/** A copy of a final run to go on with: its choices, and the seats a person locked. Its id. */
export async function startNewVersion(
  here: Here,
  runId: unknown
): Promise<string> {
  const { camp } = here;
  const copy = newId();
  await keepLooked(camp, async () => {
    const now = await runNow(here, runId);
    const { run } = now;
    if (run.status !== FINAL) {
      throw refusalFromServer(
        `"${run.name}" isn't final, so there is nothing to change back. Reload the page.`
      );
    }
    const isStarted = camp
      .kept("electiveRuns")
      .some(
        ({ electiveSet, week, schedule, status }) =>
          status !== FINAL &&
          electiveSet === run.electiveSet &&
          week === run.week &&
          schedule === run.schedule
      );
    if (isStarted) {
      throw refusalFromServer(
        `"${run.name}" is already being changed. Choose Draft in its menu.`
      );
    }
    refuseArchived(camp, now.setup);
    return [
      {
        kind: "electiveRuns",
        id: copy,
        row: {
          ...run,
          id: copy,
          status: "Committed",
          revision: 1,
          createdAt: new Date().toISOString(),
          timesFingerprint: null,
          dropped: [],
          finalSchedule: null,
          finalizedAt: null,
          newVersionOf: run.id
        }
      },
      ...now.choices.map((one) => {
        const id = newId();
        return {
          kind: "camperChoices" as const,
          id,
          row: { ...one, id, run: copy }
        };
      }),
      ...now.seats
        .filter(({ locked }) => locked)
        .map((seat) =>
          seatRow({ ...seat, ...NOT_FINAL, id: newId(), run: copy })
        )
    ];
  });
  return copy;
}
