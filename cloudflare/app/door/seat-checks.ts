/**
 * What every save of a run's seats is checked against, and how it is kept (Apex ElectiveSeatChecks,
 * ElectiveRunState). Shared by Assign seats and a change by hand. No refusal names a camper.
 */
import { readAs, type Shape } from "../../../screens/records/shape.ts";
import {
  archivedRefusal,
  BRING_IT_BACK
} from "../../../screens/setup/season.ts";
import { sayDay } from "../../../screens/setup/day-words.ts";
import type { CampInTab, KeptRow } from "./shared/camp.ts";
import type { ElectiveTime } from "../../../screens/seats/reading.ts";
import type { ElectiveRun, Seat } from "./shared/elective-rows.ts";
import { FINAL, runNow, type RunNow } from "./elective-run.ts";
import {
  changedFromServer,
  type FromServer,
  NO_REPLY,
  refusalFromServer,
  thrown
} from "./shared/errors.ts";
import type { Here } from "./shared/here.ts";
import { setupWordsOf, type Words } from "./shared/words.ts";

export const notSent = (what: string): FromServer =>
  refusalFromServer(`${what} could not be sent. Try again.`);

/** What a screen sent about seats, over what a field left out stands for. */
export function sentSeats<T>(
  sent: unknown,
  shape: Shape<T>,
  leftOut: object
): T {
  let read: unknown;
  try {
    read = JSON.parse(String(sent));
  } catch {
    throw notSent("The seats");
  }
  const answer = readAs(
    shape,
    typeof read === "object" ? { ...leftOut, ...read } : read
  );
  if ("failure" in answer) {
    throw notSent("The seats");
  }
  return answer.answer;
}

/** Refuses any change in an archived season (WEEK-1.10). */
export function refuseArchived(
  camp: CampInTab,
  { season }: RunNow["setup"]
): void {
  if (camp.isArchived(season.id)) {
    throw refusalFromServer(`${archivedRefusal(season.name)} ${BRING_IT_BACK}`);
  }
}

/** A save to a final run, or one whose screen saw another revision, is refused. */
function refuseUnlessCurrent(
  run: ElectiveRun,
  seen: number | null,
  words: Words
): void {
  const seats = words.pIn("Seats");
  if (run.status === FINAL) {
    throw refusalFromServer(
      `"${run.name}" is final, so its ${seats} can't change. Choose Change ${seats} first.`
    );
  }
  if (run.revision !== seen) {
    throw changedFromServer(
      `These ${seats} have changed since you opened them. Reload the page to see them.`
    );
  }
}

/**
 * Keeps the rows `plan` makes, all or none. The core is waited for between looking and keeping, so it
 * is looked at again if anything was kept since.
 */
export async function keepLooked(
  camp: CampInTab,
  plan: () => Promise<readonly KeptRow[]>
): Promise<void> {
  for (;;) {
    const seen = camp.saves();
    const [planned] = await Promise.allSettled([plan()]);
    if (camp.saves() !== seen) {
      continue;
    }
    if (planned.status === "rejected") {
      // Nothing is kept yet, so it is known, even of a core that never answered.
      throw planned.reason === NO_REPLY
        ? thrown({ kind: "unexplained" })
        : planned.reason;
    }
    camp.keep(planned.value);
    return;
  }
}

/** What a save makes of a run: its seats' rows, others beside them, and whatever of the run itself it sets. */
export interface RunEdit {
  readonly seats: readonly KeptRow[];
  readonly beside?: readonly KeptRow[];
  readonly run?: Partial<ElectiveRun>;
}

/** Saves a run, and moves its revision on. */
export async function saveRun(
  here: Here,
  which: { readonly runId: string; readonly revision: number | null },
  plan: (now: RunNow, words: Words) => Promise<RunEdit>
): Promise<void> {
  const { camp } = here;
  await keepLooked(camp, async () => {
    const words = setupWordsOf(await camp.campWords());
    const now = await runNow(here, which.runId);
    const { run } = now;
    refuseUnlessCurrent(run, which.revision, words);
    const edit = await plan(now, words);
    refuseArchived(camp, now.setup);
    return [
      ...edit.seats,
      ...(edit.beside ?? []),
      {
        kind: "electiveRuns",
        id: run.id,
        row: { ...run, ...edit.run, revision: run.revision + 1 }
      }
    ];
  });
}

/** The group a camper is in that week, or null; one who isn't in the run is refused. */
export function groupOf(
  { choices }: Pick<RunNow, "choices">,
  camper: string | null
): string | null {
  const its = choices.find((one) => one.camper === camper);
  if (its === undefined) {
    throw refusalFromServer(
      "That camper is not in these seats. Reload the page."
    );
  }
  return its.group;
}

/** A seat as it is sent: any of it may be missing, and is then refused in its turn. */
export interface SentSeat {
  readonly camperId: string | null;
  readonly day: string | null;
  readonly blockId: string | null;
  readonly offeringId: string | null;
}
/** A seat sent, checked. */
export interface CheckedSeat {
  readonly camper: string;
  readonly group: string | null;
  readonly at: ElectiveTime;
  readonly offering: string;
}

/** The time a group takes there: its division's, or the first there for no group. */
export const timeIn = (
  { live }: Pick<RunNow, "live">,
  group: string | null,
  day: string | null,
  blockId: string | null
): ElectiveTime | undefined =>
  live.times.find(
    (time) =>
      time.day === day &&
      time.blockId === blockId &&
      (group === null || time.groupIds.includes(group))
  );

/** "Tuesday, Period 3". */
export const timeWords = (
  setup: RunNow["setup"],
  { day, blockName }: ElectiveTime
): string => `${sayDay(setup, day)}, ${blockName}`;

/**
 * A seat with the time its camper takes there. Refused when they have none, or when it doesn't offer what the seat is in.
 */
export function offeredAt(
  now: RunNow,
  words: Words,
  { camperId, day, blockId, offeringId }: SentSeat
): CheckedSeat {
  const group = groupOf(now, camperId);
  const at = timeIn(now, group, day, blockId);
  const seat = capitalized(words.aIn("Seats"));
  if (at === undefined) {
    const set = now.setup.electiveSets.find(
      ({ id }) => id === now.run.electiveSet
    );
    throw refusalFromServer(
      `${seat} is at a time when that camper has no ${set?.name ?? ""} on the schedule. Reload the page.`
    );
  }
  if (
    camperId === null ||
    offeringId === null ||
    !at.offeringIds.includes(offeringId)
  ) {
    throw refusalFromServer(
      `${seat} is in something not offered then. Reload the page.`
    );
  }
  return { camper: camperId, group, at, offering: offeringId };
}

export const linkedDontMatch = (words: Words): FromServer =>
  refusalFromServer(
    `${capitalized(words.aIn("Seats"))} sent as part of ${words.aIn("LinkedChoice")} doesn't match it. Reload the page and assign again.`
  );

export const capitalized = (words: string): string =>
  words.slice(0, 1).toUpperCase() + words.slice(1);

export const activityOf = (
  { setup, offerings }: Pick<RunNow, "setup" | "offerings">,
  offering: string
): string => {
  const activity = offerings.find(({ id }) => id === offering)?.activity;
  return setup.activities.find(({ id }) => id === activity)?.name ?? "";
};

export const seatRow = (row: Seat): KeptRow => ({
  kind: "seats",
  id: row.id,
  row
});
/** What a seat says of itself only once its run is final. */
export const NOT_FINAL = {
  activityName: null,
  locationName: null,
  groupName: null
} as const;
