/** Publish, its preview, and Unpublish (SchedulePublish and PublishedRows). */
import type { DoneUnshown } from "../../../../screens/records/failure.ts";
import { refusalFromServer, shownAfter } from "../shared/errors.ts";
import type { Draft } from "../shared/drafts.ts";
import type { Here, Row, Week } from "../shared/here.ts";
import { changesFrom, type Changes } from "./published-changes.ts";
import { nameInHistory, publishedName } from "./published-names.ts";
import { runsGoingTo } from "./published-runs.ts";
import { rainOf } from "../shared/rain-marks.ts";
import { asSeen } from "./restore.ts";
import {
  carriedBy,
  changed,
  listedIn,
  newSchedule,
  type Listed
} from "../shared/version-rows.ts";
import { specialsNow } from "../shared/week-specials.ts";
import { andList, setupWordsOf } from "../shared/words.ts";

const NOTHING_YET =
  "There is nothing to publish yet, so nothing was published.";

const placeOf = ({
  program,
  week
}: Week): { readonly program: string; readonly week: string } => ({
  program: program.id,
  week: week.id
});

const publishedIn = (
  { camp }: Pick<Here, "camp">,
  { program, week }: Week
): Listed[] =>
  listedIn(camp, { programId: program.id, weekId: week.id }, ["Published"]);

const whenPublished = ({ publishedAt, savedAt }: Listed): string | null =>
  publishedAt ?? savedAt;

const stateFor = (published: Listed, changedSince: boolean): Row => ({
  id: published.id,
  publishedAt: whenPublished(published),
  // Nobody signs in to this page.
  publishedBy: null,
  origin: published.origin,
  changedSince
});

const changesSince = (
  camp: Here["camp"],
  published: Listed,
  week: Week
): Changes =>
  changesFrom(
    {
      days: published.days,
      specials: carriedBy(camp, published.id),
      rain: rainOf(camp, published.id)
    },
    {
      days: week.schedule.days,
      specials: specialsNow(week),
      rain: week.rain
    },
    week
  );

/** The week's published schedule beside these days of it (PublishState), or null for none. */
export function publishedState(
  here: Pick<Here, "camp">,
  week: Week
): Row | null {
  const [current] = publishedIn(here, week);
  return current === undefined
    ? null
    : stateFor(current, changesSince(here.camp, current, week).count > 0);
}

function refuseUnpublishable(week: Week): void {
  if (week.schedule.days.length === 0) {
    throw refusalFromServer(NOTHING_YET);
  }
}

/** What publishing the draft now would do. */
export function preview(here: Here, { week }: Draft): Row {
  refuseUnpublishable(week);
  const [current] = publishedIn(here, week);
  const changes =
    current === undefined ? undefined : changesSince(here.camp, current, week);
  return {
    revisions: week.seen,
    published:
      current === undefined
        ? null
        : stateFor(current, (changes?.count ?? 0) > 0),
    changes: changes?.lines ?? [],
    changeCount: changes?.count ?? 0,
    moreLines: changes?.moreLines ?? 0,
    moreCount: changes?.moreCount ?? 0,
    renameCount: changes?.renames ?? 0,
    retimeCount: changes?.retimes ?? 0,
    specialDayCount: changes?.specialDays ?? 0,
    eventCount: changes?.events ?? 0,
    rainDayCount: changes?.rainDays ?? 0
  };
}

const NOT_DONE = {
  published: null,
  draftChanged: false,
  publishedChanged: false,
  unchanged: false,
  seatsLeft: null
};

/** One no longer published: a version, kept as history under when it was published. */
const asHistory = (one: Listed, week: Week) => {
  const kept = { ...one, publishedAt: whenPublished(one) };
  return changed({
    ...kept,
    status: "Version",
    name: nameInHistory(kept, week)
  });
};

/** The draft becomes the week's published schedule, if both are still as the preview showed them. */
export function publish(
  here: Here,
  draft: Draft,
  seen: { readonly revisions: unknown; readonly publishedId: unknown }
): Row | Promise<Row | DoneUnshown> {
  const { camp } = here;
  const { week } = draft;
  if (!asSeen(week, seen.revisions)) {
    return { ...NOT_DONE, draftChanged: true };
  }
  refuseUnpublishable(week);
  const published = publishedIn(here, week);
  const [current] = published;
  if ((current?.id ?? null) !== (seen.publishedId ?? null)) {
    return { ...NOT_DONE, publishedChanged: true };
  }
  if (current !== undefined && changesSince(camp, current, week).count === 0) {
    return {
      ...NOT_DONE,
      unchanged: true,
      published: stateFor(current, false)
    };
  }
  const copy = newSchedule(draft, {
    name: publishedName(week),
    publishedAt: new Date().toISOString()
  });
  const seats = runsGoingTo(camp, placeOf(week), { ...draft, id: copy.id });
  camp.keep([
    ...published.flatMap((one) => asHistory(one, week)),
    ...copy.rows,
    ...seats.rows
  ]);
  // The new one as just published: the same as it reads back.
  const [made] = publishedIn(here, week);
  const done = {
    ...NOT_DONE,
    published: made === undefined ? null : stateFor(made, false)
  };
  return shownAfter(done, () =>
    Promise.resolve().then(() => ({
      ...done,
      published: publishedState(here, week)
    }))
  );
}

/** Said of elective seats kept off the draft, which has its own (PublishedRuns.leftWords). */
function leftWords(week: Week, left: ReadonlySet<string>): string | null {
  const sets = week.electiveSets.filter(({ id }) => left.has(id));
  return sets.length === 0
    ? null
    : `Published ${setupWordsOf(week.campWords).pIn("Seats")} for ${andList(sets.map(({ name }) => name))} come back when you publish again.`;
}

/** The week's published schedule, if it is still the one seen, becomes history: the week has none. */
export async function unpublish(
  here: Here,
  draft: Draft,
  seenPublishedId: unknown
): Promise<Row> {
  const { week } = draft;
  const place = placeOf(week);
  const drafts = (await here.schedules()).filter(
    (one) =>
      one.status === "Draft" &&
      one.program === place.program &&
      one.week === place.week
  );
  const published = publishedIn(here, week);
  const [current] = published;
  if (current === undefined || current.id !== seenPublishedId) {
    return { ...NOT_DONE, publishedChanged: true };
  }
  // The draft it was published from, or with that one gone the one on screen.
  const from = drafts.find(({ origin }) => origin === current.origin) ?? draft;
  const seats = runsGoingTo(here.camp, place, from);
  here.camp.keep([
    ...published.flatMap((one) => asHistory(one, week)),
    ...seats.rows
  ]);
  return { ...NOT_DONE, seatsLeft: leftWords(week, seats.left) };
}
