/** A version brought back into a draft, the week kept as a version first (ManualVersions.Restoring). */
import { generatedDraft, keptSchedules, type Draft } from "../shared/drafts.ts";
import { refusalFromServer, stillUsed } from "../shared/errors.ts";
import type { Here, Week } from "../shared/here.ts";
import { rainOf, rainRow } from "../shared/rain-marks.ts";
import { draftOf } from "../shared/schedules.ts";
import {
  KEPT_FIRST,
  listed,
  newSchedule,
  scheduleRowOf,
  withoutSchedule,
  type Listed
} from "../shared/version-rows.ts";
import { isWeekOf, markPlaced } from "../shared/whole-week.ts";
import { inSentence } from "../shared/words.ts";

/**
 * Whether the week is still as a screen saw it: the week alone, for what it sends back also says
 * which setup it saw (in-browser.ts), and setup never stops a Restore or a Publish.
 */
export const asSeen = (
  { seen }: Pick<Week, "seen">,
  ticket: unknown
): boolean =>
  typeof ticket === "string" &&
  ticket.split(".").at(-1) === seen.split(".").at(-1);

/**
 * What a screen's ticket says it saw, `week` being the week now: setup alone having moved on is no one
 * else's change to a week already built (WeekTickets), so then it is as seen.
 */
export const seenBy = (week: Week, ticket: unknown): string =>
  asSeen(week, ticket) ? week.seen : String(ticket);

/** A version of this program's week, or refused. */
export function versionOf(here: Here, week: Week, versionId: unknown): Listed {
  const found = listed(here.camp).find(
    (one) =>
      one.id === versionId &&
      one.status === "Version" &&
      one.program === week.program.id &&
      one.week === week.week.id
  );
  if (found === undefined) {
    throw refusalFromServer(
      `That ${inSentence(week, "Version")} was not found. It may have been deleted.`
    );
  }
  return found;
}

/** Deletes a version; one ever published, or the week as it was imported, is kept (WEEK-6.12). */
export function deleteVersion(
  here: Here,
  { week }: Draft,
  versionId: unknown
): void {
  const { id, name, publishedAt, origin } = versionOf(here, week, versionId);
  if (publishedAt !== null) {
    throw refusalFromServer(
      `"${name ?? ""}" was the ${inSentence(week, "PublishedSchedule")}, which is kept as history, so it can't be deleted.`
    );
  }
  if (origin === "Imported") {
    throw refusalFromServer(
      `"${name ?? ""}" is the ${inSentence(week, "Week")} as it was imported, which is kept as it came in, so it can't be deleted.`
    );
  }
  // What a final run is shown from.
  if (
    here.camp
      .kept("electiveRuns")
      .some(({ schedule, finalSchedule }) =>
        [schedule, finalSchedule].includes(id)
      )
  ) {
    throw stillUsed();
  }
  here.camp.keep(withoutSchedule(id));
}

/**
 * Into the built week, whole, with everything else kept beside it; false: someone saved the week since.
 * What Generated Schedule didn't build was placed by a person: it comes back changed by hand.
 */
async function intoGenerated(
  { camp }: Here,
  week: Week,
  version: Listed,
  keptFirst: ReturnType<typeof newSchedule>["rows"]
): Promise<boolean> {
  const { season, program, week: which, seen } = week;
  const rain = rainRow(draftOf(program.id, which.id), rainOf(camp, version.id));
  const replaced = await camp.records.replace(
    { season: season.id, program: program.id, week: which.id },
    (now) =>
      isWeekOf(seen, now)
        ? {
            week: {
              // A week not generated yet starts at 1 (GeneratedDrafts.startFrom).
              option: version.option ?? now.option ?? 1,
              days:
                version.origin === "Generated"
                  ? version.days
                  : markPlaced(version.days),
              // The engine's notes were about the week it replaces.
              notes: null
            },
            beside: [...keptFirst, rain]
          }
        : null
  );
  return replaced !== null;
}

/**
 * What Generated Schedule is answered: a line for each thing that had no room, or null when refused.
 * Never a line: only a day with a time block or a group twice has any (INGEST-4.20), and none is kept
 * here. An imported week comes joined, and its import lists what lost its place (import-versions.ts).
 */
export const noRoomSaid = (isRestored: boolean): readonly string[] | null =>
  isRestored ? [] : null;

/** Restore or Undo, the week as it was kept as `keptAs`; false: someone saved the week since. */
export async function restoreInto(
  here: Here,
  draft: Draft,
  sent: { readonly versionId: unknown; readonly seen: unknown },
  keptAs: string = KEPT_FIRST.restore
): Promise<boolean> {
  const { camp } = here;
  const version = versionOf(here, draft.week, sent.versionId);
  if (!asSeen(draft.week, sent.seen)) {
    return false;
  }
  const keptFirst =
    draft.days.length === 0
      ? []
      : newSchedule(draft, { name: keptAs, reason: "AutoSaved" }).rows;
  if (draft.origin === "Generated") {
    return intoGenerated(here, draft.week, version, keptFirst);
  }
  const now = keptSchedules(here).find(({ id }) => id === draft.id);
  // Saved again since it was read: nothing is waited for between this look and the keep.
  if (now === undefined || !asSeen({ seen: String(now.revision) }, sent.seen)) {
    return false;
  }
  camp.keep([
    ...keptFirst,
    scheduleRowOf({ ...now, days: version.days, revision: now.revision + 1 }),
    rainRow(now.id, rainOf(camp, version.id))
  ]);
  return true;
}

/** Generated Schedule started from a version; false: the week has one already. */
export async function startFrom(
  here: Here,
  week: Week,
  versionId: unknown
): Promise<boolean> {
  return (await generatedDraft(here, week)) === null
    ? intoGenerated(here, week, versionOf(here, week, versionId), [])
    : false;
}
