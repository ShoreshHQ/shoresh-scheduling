/** What deleting a season takes with it (Apex SeasonContents). */
import type { FullSetup } from "./setup-rows.ts";
import type { Words } from "./words.ts";

/** No term of the camp's: each is one special day or event on one day. */
const PLACED = "SpecialDate";
const placed = (words: Words, count: number): string =>
  count === 1
    ? `${words.s("SpecialDay")} or ${words.sIn("SpecialEvent")} placed on a day`
    : `${words.p("SpecialDay")} and ${words.pIn("SpecialEvent")} placed on days`;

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
    ["SpecialDay", now.specialDays.length],
    ["SpecialEvent", now.specialEvents.length],
    [PLACED, now.specialDates.length],
    ["ElectiveSet", now.electiveSets.length],
    // Every screen says the camp's word for an elective of an offering.
    ["Elective", now.offerings.length]
  ];
  const lines = counts
    .filter(([, count]) => count > 0)
    .map(
      ([term, count]) =>
        `${String(count)} ${term === PLACED ? placed(words, count) : count === 1 ? words.s(term) : words.p(term)}`
    );
  if (schedules > 0) {
    lines.push(
      `${String(schedules)} saved ${schedules === 1 ? "schedule" : "schedules"}`
    );
  }
  return lines.length === 0 ? ["Nothing set up in it yet"] : lines;
}
