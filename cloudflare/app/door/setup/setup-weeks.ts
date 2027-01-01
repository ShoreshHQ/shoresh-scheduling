/** A season's weeks from its dates, and weeks that followed a program's days put back. */
import { weeksToFill } from "../../../../screens/setup/weeks.ts";
import type { Sent } from "../shared/calls.ts";
import type { CampInTab } from "../shared/camp.ts";
import {
  changedFromServer,
  refusalFromServer,
  refuseTheRest
} from "../shared/errors.ts";
import { changing, newId } from "../shared/setup-edit.ts";

/** SeasonWeeks.fillFromSeasonDates */
export async function addWeeksFromSeasonDates(
  camp: CampInTab,
  { seasonId }: Sent
): Promise<null> {
  await changing(camp, { of: seasonId }, ({ now, words, edit }) => {
    const filled = weeksToFill(now.season, now.weeks, now.programs, words);
    if ("refused" in filled) {
      throw refusalFromServer(filled.refused);
    }
    for (const week of filled.weeks) {
      edit.put("add", "Week", { ...week, id: newId() });
    }
  });
  return null;
}

/** "Mon, Jul 6, 2026" */
const said = (date: string): string =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric"
  });

interface Moved {
  readonly weekId: string;
  readonly name: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly wasStart: string;
  readonly wasEnd: string;
}

/** WeeksPutBack.putBack: the undo of weeks following a program's days, while they are as it left them. */
export async function putWeeksBack(camp: CampInTab, sent: Sent): Promise<null> {
  refuseTheRest(sent, ["moved"]);
  const moved = JSON.parse(String(sent["moved"])) as Moved[] | null;
  // One of them may be gone: the season is any other's.
  const seasons = await camp.seasons();
  const of = (moved ?? []).find(({ weekId }) =>
    seasons.some(({ weeks }) => weeks.some(({ id }) => id === weekId))
  )?.weekId;
  await changing(camp, { of, named: "" }, ({ now, edit }) => {
    const changed: string[] = [];
    for (const week of moved ?? []) {
      const held = now.weeks.find(({ id }) => id === week.weekId);
      const runs = `${held?.startDate ?? ""} ${held?.endDate ?? ""}`;
      if (held === undefined) {
        changed.push(`"${week.name}" was deleted`);
      } else if (
        runs !== `${week.startDate} ${week.endDate}` &&
        runs !== `${week.wasStart} ${week.wasEnd}`
      ) {
        changed.push(
          `"${held.name}" now runs ${said(held.startDate)} to ${said(held.endDate)}`
        );
      } else {
        edit.put("change", "Week", {
          ...held,
          startDate: week.wasStart,
          endDate: week.wasEnd
        });
      }
    }
    if (changed.length > 0) {
      throw changedFromServer(
        `Changed by someone else since you opened it: ${changed.join("; ")}. Nothing was put back.`
      );
    }
  });
  return null;
}
