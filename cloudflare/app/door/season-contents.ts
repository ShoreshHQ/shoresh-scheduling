/** What deleting a season takes with it (Apex SeasonContents). */
import type { CampInTab, KeptRow } from "./camp.ts";
import { filesKept } from "./import-files.ts";
import { IMPORTS, importsOf } from "./import-log.ts";
import {
  copiedFromRow,
  moreRow,
  typeRow,
  type FullSetup
} from "./setup-rows.ts";
import type { Words } from "./words.ts";

/** One line a kind that has any ("4 Weeks"), in the camp's words; saved schedules last. */
export function inSeason(
  now: FullSetup,
  words: Words,
  schedules: number
): string[] {
  const counts: readonly (readonly [term: string, count: number])[] = [
    ["Week", now.weeks.length],
    ["Program", now.programs.length],
    // One that only holds a group in no division isn't one (DIV-1.1).
    ["Division", now.divisions.filter((one) => !one.noDivision).length],
    ["Group", now.groups.length],
    ["TimeBlock", now.timeBlocks.length],
    ["LocationType", now.locationTypes.length],
    ["Location", now.locations.length],
    ["StaffMember", now.staffMembers.length],
    ["Activity", now.activities.length],
    ["FixedActivity", now.fixedActivities.length],
    ["RecurringActivity", now.recurringActivities.length],
    ["ElectiveSet", now.electiveSets.length],
    // Every screen says the camp's word for an elective of an offering.
    ["Elective", now.offerings.length]
  ];
  const lines = counts
    .filter(([, count]) => count > 0)
    .map(
      ([term, count]) =>
        `${String(count)} ${count === 1 ? words.s(term) : words.p(term)}`
    );
  if (schedules > 0) {
    lines.push(
      `${String(schedules)} saved ${schedules === 1 ? "schedule" : "schedules"}`
    );
  }
  return lines.length === 0 ? ["Nothing set up in it yet"] : lines;
}

/** What families keep of a season, which goes in the same step; its own rows go in the camp's store. */
export function goesWithSeason(camp: CampInTab, now: FullSetup): KeptRow[] {
  const { id: season } = now.season;
  return [
    copiedFromRow(season, null),
    ...now.locationTypes.map(({ id }) => typeRow(id, null)),
    ...[...now.locations, ...now.activities, ...now.staffMembers].map(
      ({ id }) => moreRow(id, null)
    ),
    ...importsOf(camp, season).map(({ id }): KeptRow => ({
      kind: IMPORTS,
      id,
      row: null
    })),
    ...filesKept(camp, season)
  ];
}
