/** What deleting a season takes with it (Apex SeasonContents). */
import type { CampInTab, KeptRow } from "../shared/camp.ts";
import { filesKept } from "./import-files.ts";
import { IMPORTS, importsOf } from "./import-log.ts";
import {
  copiedFromRow,
  moreRow,
  typeRow,
  type FullSetup
} from "../shared/setup-rows.ts";
import type { Words } from "../shared/words.ts";

/** No term of the camp's: each is one special day or event on one day. */
const PLACED = "SpecialDate";
const placed = (words: Words, count: number): string =>
  count === 1
    ? `${words.s("SpecialDay")} or ${words.sIn("SpecialEvent")} placed on a day`
    : `${words.p("SpecialDay")} and ${words.pIn("SpecialEvent")} placed on days`;

/**
 * Its campers, how many of them there are choices of, and its seats: a final run's once, not again in
 * the new version started from it.
 */
function seatsIn({ season }: FullSetup, camp: Pick<CampInTab, "kept">) {
  const runs = camp
    .kept("electiveRuns")
    .filter((run) => run.season === season.id);
  const replaced = new Set(runs.map(({ newVersionOf }) => newVersionOf));
  const inRuns = (
    of: readonly (typeof runs)[number][]
  ): ((row: { readonly run: string }) => boolean) => {
    const ids = new Set(of.map(({ id }) => id));
    return ({ run }) => ids.has(run);
  };
  return {
    campers: camp.kept("campers").filter((one) => one.season === season.id)
      .length,
    chose: new Set(
      camp
        .kept("camperChoices")
        .filter(inRuns(runs))
        .map(({ camper }) => camper)
    ).size,
    seats: camp
      .kept("seats")
      .filter(inRuns(runs.filter(({ id }) => !replaced.has(id)))).length
  };
}

/** One line a kind that has any ("4 Weeks"), in the camp's words; saved schedules last. */
export function inSeason(
  now: FullSetup,
  words: Words,
  schedules: number,
  camp: Pick<CampInTab, "kept">
): string[] {
  const seats = seatsIn(now, camp);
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
    ["Elective", now.offerings.length],
    ["LinkedChoice", now.linkedChoices.length],
    ["Camper", seats.campers]
  ];
  const line = (term: string, count: number): string =>
    `${String(count)} ${term === PLACED ? placed(words, count) : count === 1 ? words.s(term) : words.p(term)}`;
  const lines = counts
    .filter(([, count]) => count > 0)
    .map(([term, count]) => line(term, count));
  if (seats.chose > 0) {
    lines.push(
      `choices of ${String(seats.chose)} ${seats.chose === 1 ? words.sIn("Camper") : words.pIn("Camper")}`
    );
  }
  if (seats.seats > 0) {
    lines.push(line("Seats", seats.seats));
  }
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
