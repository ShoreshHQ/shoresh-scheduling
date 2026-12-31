/**
 * A week's day with its own time blocks, saved as a special day on that day (INGEST-4.3; Apex
 * ImportSpecialDayWrites): its schedule has the file's time blocks and cells, and the program's own time
 * blocks aren't touched. One that is so every week is one special day on all of them (INGEST-4.12).
 */
import {
  plan as planShape,
  type Plan
} from "../../../../screens/records/plan.ts";
import { readAs } from "../../../../screens/records/shape.ts";
import { refusalFromServer } from "../shared/errors.ts";
import type { Keys } from "./import-entry.ts";
import { unreadable } from "./import-plan.ts";
import { dayIn, Item } from "./import-setup-plan.ts";
import { cellsIn, unrepeated, weekOf } from "./import-versions.ts";
import type { Saving } from "./import-writer.ts";
import type { Draft } from "../shared/setup-draft.ts";
import { blankRow, newId } from "../shared/setup-edit.ts";

const [MOST_BLOCKS, MOST_GROUPS, MOST_NAME] = [40, 150, 80];

function planIn(one: Item, keys: Keys): Plan {
  const read = readAs(planShape, {
    revision: 1,
    ...cellsIn(one.value("grid"), keys, (key) => key)
  });
  if ("failure" in read) {
    throw unreadable();
  }
  const { blocks, groups } = read.answer;
  if (blocks.length > MOST_BLOCKS || groups.length > MOST_GROUPS) {
    throw refusalFromServer(
      "That file is too big to be one schedule. Check it is the right file."
    );
  }
  return unrepeated(read.answer);
}

/**
 * Refuses a second special day on one day (INGEST-4.6, 4.9): the screen leaves out a day that has one,
 * so one found here was added since the files were read.
 */
function refuseTaken(
  draft: Draft,
  asked: readonly { readonly week: string; readonly day: string }[]
): void {
  const at = (week: unknown, day: unknown): string =>
    JSON.stringify([week, day]);
  const taken = new Map(
    draft
      .rows("SpecialDate")
      .filter(({ specialDay }) => specialDay !== null)
      .map(({ week, day, specialDay }) => [at(week, day), specialDay])
  );
  const seen = new Set<string>();
  for (const { week, day } of asked) {
    const there = taken.get(at(week, day));
    if (there !== undefined) {
      const name = String(draft.row("SpecialDay", there)?.["name"]);
      throw refusalFromServer(
        `${day} of that week now has ${name}, added after these files were read. Nothing was saved.`
      );
    }
    if (seen.has(at(week, day))) {
      throw refusalFromServer(
        "Two of the files' days would be the same day's special day. Nothing was saved."
      );
    }
    seen.add(at(week, day));
  }
}

export function saveSpecialDays(
  { draft, keys, writer }: Saving,
  items: readonly Item[]
): void {
  const days = items.map((one) => {
    const day = dayIn(one.value("day"));
    const weeks = [one, ...one.rows("also").map((also) => new Item(also))];
    return {
      name: one.name(MOST_NAME),
      plan: planIn(one, keys),
      on: weeks.map((week) => ({ week: weekOf(week, keys), day }))
    };
  });
  refuseTaken(
    draft,
    days.flatMap(({ on }) => on)
  );
  for (const { name, plan, on } of days) {
    const row = { ...blankRow("SpecialDay"), plan };
    writer.add("SpecialDay", row, { name });
    for (const { week, day } of on) {
      writer.add(
        "SpecialDate",
        { id: newId() },
        { week, day, specialDay: row.id, specialEvent: null }
      );
    }
  }
}
