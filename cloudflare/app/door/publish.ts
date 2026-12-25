/** Publish, its preview, and Unpublish (SchedulePublish and PublishedRows). */
import { refusalFromServer } from "./errors.ts";
import type { Draft } from "./drafts.ts";
import type { Here, Row, Week } from "./here.ts";
import { changesFrom } from "./published-changes.ts";
import { nameInHistory, publishedName } from "./published-names.ts";
import { asSeen } from "./restore.ts";
import { changed, listedIn, newSchedule, type Listed } from "./version-rows.ts";

const NOTHING_YET =
  "There is nothing to publish yet, so nothing was published.";
// What a published schedule would lose unsaid: no family here keeps them with it yet.
const SPECIAL_DAYS =
  "This copy can't publish special days yet, so nothing was published.";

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

const changesSince = (published: Listed, week: Week) =>
  changesFrom(published.days, week.schedule.days, week);

/** The week's published schedule beside these days of it (PublishState), or null for none. */
export function publishedState(
  here: Pick<Here, "camp">,
  week: Week
): Row | null {
  const [current] = publishedIn(here, week);
  return current === undefined
    ? null
    : stateFor(current, changesSince(current, week).count > 0);
}

async function refuseUnpublishable(here: Here, week: Week): Promise<void> {
  if (week.schedule.days.length === 0) {
    throw refusalFromServer(NOTHING_YET);
  }
  const { specials } = await here.whole("weekInputs", week);
  const { days } = specials as { readonly days: readonly unknown[] };
  if (days.length > 0) {
    throw refusalFromServer(SPECIAL_DAYS);
  }
}

/** What publishing the draft now would do. */
export async function preview(here: Here, { week }: Draft): Promise<Row> {
  await refuseUnpublishable(here, week);
  const [current] = publishedIn(here, week);
  const changes =
    current === undefined ? undefined : changesSince(current, week);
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
    specialDayCount: 0,
    eventCount: 0,
    rainDayCount: 0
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
export async function publish(
  here: Here,
  draft: Draft,
  seen: { readonly revisions: unknown; readonly publishedId: unknown }
): Promise<Row> {
  const { camp } = here;
  const { week } = draft;
  if (!asSeen(week, seen.revisions)) {
    return { ...NOT_DONE, draftChanged: true };
  }
  await refuseUnpublishable(here, week);
  const published = publishedIn(here, week);
  const [current] = published;
  if ((current?.id ?? null) !== (seen.publishedId ?? null)) {
    return { ...NOT_DONE, publishedChanged: true };
  }
  if (current !== undefined && changesSince(current, week).count === 0) {
    return {
      ...NOT_DONE,
      unchanged: true,
      published: stateFor(current, false)
    };
  }
  const copy = newSchedule(camp, draft, {
    name: publishedName(week),
    publishedAt: new Date().toISOString()
  });
  camp.keep([
    ...published.flatMap((one) => asHistory(one, week)),
    ...copy.rows
  ]);
  return { ...NOT_DONE, published: publishedState(here, week) };
}

/** The week's published schedule, if it is still the one seen, becomes history: the week has none. */
export function unpublish(
  here: Here,
  { week }: Draft,
  seenPublishedId: unknown
): Row {
  const published = publishedIn(here, week);
  const [current] = published;
  if (current === undefined || current.id !== seenPublishedId) {
    return { ...NOT_DONE, publishedChanged: true };
  }
  here.camp.keep(published.flatMap((one) => asHistory(one, week)));
  return NOT_DONE;
}
