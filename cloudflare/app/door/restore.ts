/** A version brought back into a draft, the week kept as a version first (ManualVersions.Restoring). */
import type { Day } from "../../../screens/records/records.ts";
import { generatedDraft, keptSchedules, type Draft } from "./drafts.ts";
import { refusalFromServer, stillUsed, thrown } from "./errors.ts";
import { draftOf, type Here, type Week } from "./here.ts";
import { startedAs } from "./since.ts";
import {
  KEPT_FIRST,
  listed,
  newSchedule,
  scheduleRowOf,
  withoutSchedule,
  type Listed
} from "./version-rows.ts";
import { inSentence } from "./words.ts";

/**
 * Whether the week is still as a screen saw it: the week alone, for what it sends back also says
 * which setup it saw (in-browser.ts), and setup never stops a Restore or a Publish.
 */
export const asSeen = ({ seen }: Week, ticket: unknown): boolean =>
  typeof ticket === "string" &&
  ticket.split(".").at(-1) === seen.split(".").at(-1);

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
  here.camp.keep(withoutSchedule(here.camp, id));
}

/** A day's time blocks, groups and locked cells: `placed`, every activity someone placed is locked. */
function frameOf(day: Day, placed: boolean): string {
  const locked = day.rows.map((row, g) => {
    const locks = (day.locks[g] ?? "").split(",");
    let kind: string | undefined;
    return row.split(",").map((cell, b) => {
      kind = cell === "^" ? kind : day.items[Number(cell) - 1]?.kind;
      const byHand = kind !== undefined && kind !== "F" && kind !== "R";
      return locks[b] === "1" || (placed && byHand);
    });
  });
  const blocks = day.blocks.map(({ id, startTime, endTime }) => [
    id,
    startTime,
    endTime
  ]);
  return JSON.stringify([
    day.date,
    day.groups.map(({ id }) => id),
    blocks,
    locked
  ]);
}

/** The built week here has its own days, time blocks and locks, and can take on no others. */
function refuseOtherFrame(version: Listed, week: Week): void {
  const placed = version.origin !== "Generated";
  const theirs = version.days.map((day) => frameOf(day, placed));
  const ours = week.schedule.days.map((day) => frameOf(day, false));
  if (JSON.stringify(theirs) !== JSON.stringify(ours)) {
    throw refusalFromServer(
      `This copy can't bring "${version.name ?? ""}" into Generated Schedule yet: its locks or its time blocks aren't this ${inSentence(week, "Week")}'s. Nothing was changed.`
    );
  }
}

/** Into the built week, with everything else kept beside it; false: someone saved the week since. */
async function intoGenerated(
  { camp }: Here,
  week: Week,
  version: Listed,
  keptFirst: ReturnType<typeof newSchedule>["rows"]
): Promise<boolean> {
  refuseOtherFrame(version, week);
  const answer = await camp.records.save(
    {
      what: "restoredWeek",
      season: week.season.id,
      program: week.program.id,
      week: week.week.id,
      seen: week.seen,
      // A week not generated yet starts at 1 (GeneratedDrafts.startFrom).
      option: version.option ?? week.schedule.option ?? 1,
      days: version.days.map(({ date, items, rows }) => ({
        date,
        items,
        rows
      })),
      // The engine's notes were about the week it replaces.
      notes: null
    },
    [
      ...keptFirst,
      startedAs(camp, version.id, draftOf(week.program.id, week.week.id))
    ]
  );
  if (!("failure" in answer)) {
    return true;
  }
  if (answer.failure.kind === "changedSince") {
    return false;
  }
  throw thrown(answer.failure);
}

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
      : newSchedule(camp, draft, { name: keptAs, reason: "AutoSaved" }).rows;
  if (draft.origin === "Generated") {
    return intoGenerated(here, draft.week, version, keptFirst);
  }
  const now = keptSchedules(here).find(({ id }) => id === draft.id);
  if (now === undefined) {
    return false;
  }
  camp.keep([
    ...keptFirst,
    scheduleRowOf({ ...now, days: version.days, revision: now.revision + 1 }),
    startedAs(camp, version.id, draft.id)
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
