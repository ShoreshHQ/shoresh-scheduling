/**
 * What a build may put in a week by setup as it is when the save's turn comes, not as it was when the
 * week was opened (GeneratedChecks, GeneratedCellRules, GeneratedClosures). Only cells that changed are
 * asked about: a leftover may stay or be cleared. What is locked or set up there, and whether the days
 * are the week's own, is the camp's store's to refuse.
 */
import type { DayCells } from "../../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../../screens/records/setup.ts";
import {
  marksIn,
  OPEN,
  ownerOf,
  slotsIn
} from "../../../../screens/records/slots.ts";
import { weekdayOf } from "../../../../screens/setup/weekdays.ts";
import type { KeptWeek } from "../shared/camp.ts";
import { refusalFromServer, UNREADABLE } from "../shared/errors.ts";
import { weekRules } from "./week-rules.ts";

interface Placed {
  readonly slot: string;
  readonly group: string;
  readonly timeBlock: string;
  readonly date: string;
}

/** Why an activity can't be newly put in a cell this week, or null, in the order Apex asks. */
function whyNotIn(
  setup: SeasonSetup,
  week: string
): (placed: Placed) => string | null {
  const rules = weekRules(setup, { week });
  const weekName = setup.weeks.find(({ id }) => id === week)?.name ?? "";
  return ({ slot, group: groupId, timeBlock, date }) => {
    const group = setup.groups.find(({ id }) => id === groupId);
    const block = setup.timeBlocks.find(({ id }) => id === timeBlock);
    const activity = setup.activities.find(
      ({ id }) => `A:${id}` === ownerOf(slot)
    );
    if (
      group !== undefined &&
      block !== undefined &&
      !rules.atCamp(groupId, timeBlock)
    ) {
      return `${group.name} isn't at camp in ${block.name}.`;
    }
    if (activity === undefined) {
      return `That ${rules.words.sIn("Activity")} was not found. It may have been deleted.`;
    }
    if (rules.away.has(groupId)) {
      return `${group?.name ?? ""} isn't at camp in ${weekName}.`;
    }
    const place = rules.closed.get(activity.id);
    if (place !== undefined) {
      return `${place ?? activity.name} is closed in ${weekName}.`;
    }
    const isOff = setup.offTimes.some(
      (one) =>
        one.activity === activity.id &&
        one.timeBlock === timeBlock &&
        one.day === weekdayOf(date)
    );
    return isOff
      ? `${activity.name} doesn't run in ${block?.name ?? `that ${rules.words.sIn("TimeBlock")}`} on ${rules.dayName(date)}.`
      : null;
  };
}

/** Refuses the whole build at the first cell setup doesn't allow. `onlyOpen`: Fill the open cells. */
export function refuseBySetup(
  now: KeptWeek,
  setup: SeasonSetup,
  sent: { readonly days: readonly DayCells[]; readonly onlyOpen: boolean }
): void {
  const whyNot = whyNotIn(setup, now.week);
  for (const day of now.days) {
    const cells = sent.days.find(({ date }) => date === day.date);
    if (cells === undefined) {
      continue;
    }
    const made = { ...day, ...cells };
    for (const [g, group] of day.groups.entries()) {
      const was = slotsIn(day, g);
      const marks = marksIn(day, g);
      for (const [b, slot] of slotsIn(made, g).entries()) {
        if (slot === was[b] || (marks[b] ?? "") !== "") {
          continue;
        }
        if (sent.onlyOpen && was[b] !== OPEN) {
          throw refusalFromServer(UNREADABLE);
        }
        const why = ownerOf(slot).startsWith("A:")
          ? whyNot({
              slot,
              group: group.id,
              timeBlock: day.blocks[b]?.id ?? "",
              date: day.date
            })
          : null;
        if (why !== null) {
          throw refusalFromServer(why);
        }
      }
    }
  }
}
