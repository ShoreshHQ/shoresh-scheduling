/**
 * What an import guessed (SetupGuesses, SetupGuessRecords, SetupGuessForget, SetupGuessConfirm): a
 * guess is about one field of one record, by its id, so it follows the record through a rename. It
 * stands until a person says it looks right or changes the field, and a person's say is never undone
 * by setting the field back (MEMO-8.1, 8.2). One about a record that is gone is neither listed nor
 * marked, and comes back with the record (MEMO-8.3).
 *
 * Salesforce forgets a guess in the record's own trigger, the moment a save changes the field.
 * Here that is `forgottenBy`: camp.ts asks it for every save of setup, and keeps what it answers in
 * the same step as the save, comparing ids and values, never names. A read never writes.
 */
import { refusalFromServer } from "../shared/errors.ts";
import type { Answer } from "./learned-book.ts";
import type { SeasonSetup } from "../../../../screens/records/setup.ts";
import type { SetupDone } from "../shared/camp.ts";
import type { LinkedChoice } from "../shared/elective-rows.ts";

export const NOT_LOOKED_AT = "That can't be marked as looked at.";
export const NOT_FOUND = "That was not found. It may have been deleted.";
export const PREFIX = "guessed|";

export type Kind = "Activity" | "Location" | "Group" | "LinkedChoice";
/** The fields an import can guess, by the kind of record: the core's GUESSED_FIELDS (a test holds them the same). */
export const FIELDS: Readonly<Record<Kind, readonly string[]>> = {
  Activity: ["often", "who"],
  Location: ["fits"],
  Group: ["division"],
  LinkedChoice: ["periods"]
};

/** The part of setup a guess is about. */
export type Setup = {
  readonly [
    K in
      | "activities"
      | "locations"
      | "groups"
      | "divisions"
      | "programs"
      | "eligibilities"
      | "electiveSets"
  ]: readonly SeasonSetup[K][number][];
} & { readonly linkedChoices: readonly LinkedChoice[] };

/** One record as a guess names it. */
export interface Now {
  readonly id: string;
  readonly kind: Kind;
  readonly place: string | null;
  readonly name: string;
}

export const isGuess = (one: Answer): boolean => one.guess !== null;

/** The record and field a guess is about. */
export function aboutOf(one: Answer): { id: string; field: string } {
  const [id = "", field = ""] = (one.guess ?? "").split("|");
  return { id, field };
}

/** The record with this id, as setup has it now; none when it is gone. */
export function recordOf(setup: Setup, id: string): Now | undefined {
  const activity = setup.activities.find((one) => one.id === id);
  if (activity !== undefined) {
    return { id, kind: "Activity", place: null, name: activity.name };
  }
  const location = setup.locations.find((one) => one.id === id);
  if (location !== undefined) {
    return { id, kind: "Location", place: null, name: location.name };
  }
  const group = setup.groups.find((one) => one.id === id);
  if (group !== undefined) {
    const division = setup.divisions.find((one) => one.id === group.division);
    const program = setup.programs.find((one) => one.id === division?.program);
    return {
      id,
      kind: "Group",
      place: program?.name ?? null,
      name: group.name
    };
  }
  const choice = setup.linkedChoices.find((one) => one.id === id);
  if (choice !== undefined) {
    return {
      id,
      kind: "LinkedChoice",
      place:
        setup.electiveSets.find((one) => one.id === choice.electiveSet)?.name ??
        null,
      name: choice.name
    };
  }
  return undefined;
}

/** The guesses that stand: not forgotten, about a record that is there. */
export function standingOf(
  setup: Setup,
  rows: readonly Answer[]
): { readonly row: Answer; readonly record: Now }[] {
  return rows.flatMap((row) => {
    if (!isGuess(row) || row.inBin) {
      return [];
    }
    const record = recordOf(setup, aboutOf(row).id);
    return record === undefined ? [] : [{ row, record }];
  });
}

/** Times a week as saved: "2-3", "2-" (no most set), "2-none" (no weekly maximum). */
const oftenOf = (row: Setup["activities"][number]): string =>
  `${String(row.timesPerWeekMin ?? "")}-${row.noWeeklyMax ? "none" : String(row.timesPerWeekMax ?? "")}`;

/** A linked choice's periods, as a value that doesn't depend on their order. */
const periodsOf = ({ periods }: LinkedChoice): string =>
  JSON.stringify(
    periods.map(({ weekday, timeBlock }) => `${weekday}/${timeBlock}`).sort()
  );

/** What a save of setup did, as far as guesses can tell. */
export type Saved = SetupDone;

/** Whether this save changed what a guess is about (SetupGuessTriggers). */
function changesField(
  { before, after, rows, picked, linked }: Saved,
  id: string,
  field: string
): boolean {
  if (picked.some((one) => one.id === id && one.field === field)) {
    return true;
  }
  switch (field) {
    case "often": {
      const was = before.activities.find((one) => one.id === id);
      const now = after.activities.find((one) => one.id === id);
      return (
        was !== undefined && now !== undefined && oftenOf(was) !== oftenOf(now)
      );
    }
    case "fits": {
      const was = before.locations.find((one) => one.id === id);
      const now = after.locations.find((one) => one.id === id);
      return (
        was !== undefined &&
        now !== undefined &&
        was.groupsThatFit !== now.groupsThatFit
      );
    }
    case "division": {
      const was = before.groups.find((one) => one.id === id);
      const now = after.groups.find((one) => one.id === id);
      return (
        was !== undefined && now !== undefined && was.division !== now.division
      );
    }
    case "periods": {
      const was = linked.before.find((one) => one.id === id);
      const now = linked.after.find((one) => one.id === id);
      return (
        was !== undefined &&
        now !== undefined &&
        periodsOf(was) !== periodsOf(now)
      );
    }
    case "who":
      // A row added, changed or taken away, even to what it was: who can do it was had a say on.
      return rows.some((one) => {
        if (one.kind !== "eligibilities") {
          return false;
        }
        const activity =
          one.do === "delete"
            ? before.eligibilities.find((row) => row.id === one.id)?.activity
            : one.row.activity;
        return activity === id;
      });
    default:
      return false;
  }
}

/** The guesses this save forgets: those it changed the field of, by id. */
export function forgottenBy(save: Saved, rows: readonly Answer[]): Answer[] {
  return rows.filter((row) => {
    if (!isGuess(row) || row.inBin) {
      return false;
    }
    const { id, field } = aboutOf(row);
    return changesField(save, id, field);
  });
}

/** The question a guess is remembered under, its names as its record is called now. */
export function questionOf(
  season: string,
  record: Now,
  field: string,
  part: (value: string | null) => Promise<string>
): Promise<string> {
  return Promise.all([part(record.place), part(record.name)]).then(
    ([place, name]) =>
      [`${PREFIX}${season}`, record.kind, place, name, field, record.id].join(
        "|"
      )
  );
}

/** What looks-right may be said of: refused with the screens' words when it can't be. */
export function mayLookAt(setup: Setup, id: unknown, field: unknown): void {
  if (typeof id !== "string") {
    throw refusalFromServer(NOT_LOOKED_AT);
  }
  const record = recordOf(setup, id);
  if (record === undefined) {
    // Another list's record is there, but nothing is guessed about it; a record that isn't, is gone.
    throw refusalFromServer(isAnyRecord(setup, id) ? NOT_LOOKED_AT : NOT_FOUND);
  }
  if (typeof field !== "string" || !FIELDS[record.kind].includes(field)) {
    throw refusalFromServer(NOT_LOOKED_AT);
  }
}

/** Whether a row of any list of setup has this id. */
function isAnyRecord(setup: object, id: string): boolean {
  return Object.values(setup).some(
    (rows) => Array.isArray(rows) && rows.some((one: unknown) => hasId(one, id))
  );
}

/** The guesses on the setup screen's records, in the order the screens read them. */
export function inSetupOrder(
  setup: Setup,
  standing: readonly { readonly row: Answer; readonly record: Now }[]
): { recordId: string; field: string; value: string | null }[] {
  const order = [
    ...setup.programs.flatMap(({ id: program }) =>
      setup.divisions
        .filter((d) => d.program === program)
        .flatMap(({ id: division }) =>
          setup.groups.filter((g) => g.division === division).map((g) => g.id)
        )
    ),
    ...setup.locations.map(({ id }) => id),
    ...setup.activities.map(({ id }) => id),
    ...setup.linkedChoices.map(({ id }) => id)
  ];
  return [...standing]
    .sort(
      (a, b) =>
        order.indexOf(a.record.id) - order.indexOf(b.record.id) ||
        FIELDS[a.record.kind].indexOf(aboutOf(a.row).field) -
          FIELDS[b.record.kind].indexOf(aboutOf(b.row).field)
    )
    .map(({ row, record }) => {
      const { field } = aboutOf(row);
      return {
        recordId: record.id,
        field,
        // A division's guess says which division the group is in now; none for a holding record.
        value: field === "division" ? divisionOf(setup, record.id) : null
      };
    });
}

/** The name of the division a group is in, "" for a holding record (DIV-1.1) or none. */
function divisionOf(setup: Setup, group: string): string {
  const division = setup.divisions.find(
    ({ id }) => id === setup.groups.find((one) => one.id === group)?.division
  );
  return division === undefined || division.noDivision ? "" : division.name;
}

const hasId = (one: unknown, id: string): boolean =>
  typeof one === "object" &&
  one !== null &&
  (one as { readonly id?: unknown }).id === id;
