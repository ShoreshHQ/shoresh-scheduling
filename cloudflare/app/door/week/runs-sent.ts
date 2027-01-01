/**
 * A hand edit as the week editor sends it (SlotEdits.Edit), and as the camp's records take it: the same
 * runs, but for what isn't set up in Shoresh. A screen names that by its name where an id would be
 * ("T:Overnight"); the records tell the two apart ("T=Overnight", slots.ts).
 */
import type { Failure } from "../../../../screens/records/failure.ts";
import {
  handEdit,
  type Day,
  type HandEdit
} from "../../../../screens/records/records.ts";
import { readAs } from "../../../../screens/records/shape.ts";
import {
  carriesOn,
  OPEN,
  ownerOf,
  slotOf
} from "../../../../screens/records/slots.ts";
import { refuseTheRest } from "../shared/errors.ts";
import { rowsSent, type Row, type Week } from "../shared/here.ts";

const RUN = [
  "day",
  "groupId",
  "firstBlockId",
  "blockIds",
  "before",
  "after",
  "locksBefore",
  "previousLock",
  "locksAfter"
];

const listIn = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? (value as unknown[]) : [];

/** A cell as a screen names it, as the records do. */
function slotSent(slot: unknown, days: readonly Day[]): string {
  if (typeof slot !== "string" || slot === OPEN) {
    return OPEN;
  }
  const owner = ownerOf(slot);
  const [kind, called] = [owner.slice(0, 1), owner.slice(2)];
  const isNamedOnly =
    kind === "T" ||
    days.some(({ items }) =>
      items.some(
        (item) => item.kind === kind && item.id === null && item.name === called
      )
    );
  return `${carriesOn(slot) ? "^" : ""}${kind}${isNamedOnly ? "=" : ":"}${called}`;
}

/** The one edit a screen sends at a time: its runs, and a rainy day's marks as sent. */
export interface EditSent {
  readonly runs: Row[];
  readonly rain: unknown;
}

/** Null when it can't be read as one. */
export function editSent(edits: unknown): EditSent | null {
  const [edit, ...more] = rowsSent(edits);
  if (edit === undefined || more.length > 0) {
    return null;
  }
  refuseTheRest(edit, ["runs", "rain"]);
  const runs = rowsSent(edit["runs"]);
  for (const run of runs) {
    refuseTheRest(run, RUN);
  }
  return { runs, rain: edit["rain"] };
}

/**
 * The edit for the records, on this week with these days. `hasLocks`: Generated Schedule's draft keeps
 * locks; Manual Build's has none, so none are seen there and none are left (SlotSaves.saveOn).
 */
export function editOf(
  runs: readonly Row[],
  week: Week,
  {
    days,
    hasLocks
  }: { readonly days: readonly Day[]; readonly hasLocks: boolean }
): { readonly answer: HandEdit } | { readonly failure: Failure } {
  // Marks sent are taken as they are: not one for each cell is refused by the records, never filled in
  // or cut (GeneratedEdits). None sent, or a draft that keeps none: none seen.
  const marksIn = (run: Row, sent: unknown): unknown[] =>
    hasLocks && Array.isArray(sent)
      ? listIn(sent).map((mark) => mark ?? "")
      : listIn(run["after"]).map(() => "");
  return readAs(handEdit, {
    what: "handEdit",
    season: week.season.id,
    program: week.program.id,
    week: week.week.id,
    seen: week.seen,
    runs: runs.map((run) => ({
      date: run["day"],
      group: run["groupId"],
      timeBlocks: run["blockIds"],
      before: listIn(run["before"]).map((slot) => slotSent(slot, days)),
      after: listIn(run["after"]).map((slot) => slotSent(slot, days)),
      locked: marksIn(run, run["locksBefore"]),
      leaves:
        !hasLocks || Array.isArray(run["locksAfter"])
          ? marksIn(run, run["locksAfter"])
          : null
    })),
    items: days
      .flatMap(({ items }) => items)
      .filter(
        (item, i, all) =>
          all.findIndex((one) => slotOf(one) === slotOf(item)) === i
      )
  });
}
