/**
 * A hand edit as the week editor sends it (SlotEdits.Edit), and as the camp's records take it: the same
 * runs, but for what isn't set up in Shoresh. A screen names that by its name where an id would be
 * ("T:Overnight"); the records tell the two apart ("T=Overnight", slots.ts).
 */
import type { Failure } from "../../../screens/records/failure.ts";
import {
  handEdit,
  type Day,
  type HandEdit
} from "../../../screens/records/records.ts";
import { readAs } from "../../../screens/records/shape.ts";
import {
  carriesOn,
  OPEN,
  ownerOf,
  slotOf
} from "../../../screens/records/slots.ts";
import { refuseTheRest } from "./errors.ts";
import type { Row, Week } from "./here.ts";

const LOCKED = "1";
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

/** The runs of the one edit a screen sends at a time; null when it can't be read as one. */
export function runsSent(edits: unknown): Row[] | null {
  const [edit, ...more] = listIn(edits) as Row[];
  if (edit === undefined || more.length > 0) {
    return null;
  }
  refuseTheRest(edit, ["runs"]);
  const runs = listIn(edit["runs"]) as Row[];
  for (const run of runs) {
    refuseTheRest(run, RUN);
  }
  return runs;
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
  const locksIn = (run: Row, sent: unknown): boolean[] =>
    listIn(run["after"]).map((_, i) => hasLocks && listIn(sent)[i] === LOCKED);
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
      locked: locksIn(run, run["locksBefore"]),
      leaves:
        hasLocks && !Array.isArray(run["locksAfter"])
          ? null
          : locksIn(run, run["locksAfter"])
    })),
    items: days
      .flatMap(({ items }) => items)
      .filter(
        (item, i, all) =>
          all.findIndex((one) => slotOf(one) === slotOf(item)) === i
      )
  });
}

/**
 * Whether the cell that stays is the one just before a run that makes its placement longer or shorter,
 * and it was locked since the person looked: then it is a conflict, as any cell someone else changed,
 * and no refusal (GeneratedEdits.asSeen).
 */
export const isLockedSince = (
  runs: readonly Row[],
  { days }: { readonly days: readonly Day[] },
  at: Readonly<Record<string, string | undefined>>
): boolean => {
  const blocks = days.find(({ date }) => date === at["day"])?.blocks ?? [];
  const next =
    blocks[blocks.findIndex(({ id }) => id === at["timeBlock"]) + 1]?.id;
  const here = runs.filter(
    (run) => run["day"] === at["day"] && run["groupId"] === at["group"]
  );
  return (
    !here.some((run) => listIn(run["blockIds"]).includes(at["timeBlock"])) &&
    here.some(
      (run) =>
        listIn(run["blockIds"])[0] === next && run["previousLock"] !== LOCKED
    )
  );
};
