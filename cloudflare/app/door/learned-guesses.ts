/**
 * What an import guessed (SetupGuesses, SetupGuessRecords, SetupGuessForget, SetupGuessConfirm): a
 * guess is about one field of one record, by its id, so it follows the record through a rename. It
 * stands until a person says it looks right or changes the field, and a person's say is never
 * undone by setting the field back (MEMO-8.1, 8.2). One about a record that is gone is neither
 * listed nor marked, and comes back with the record (MEMO-8.3).
 *
 * Salesforce forgets a guess in the record's own trigger, the moment the field changes. Here a
 * change to setup is another family's, so every read of what is guessed first forgets the guesses
 * whose field is no longer what was guessed: what a person can see is the same, the guess is kept
 * as forgotten with its event, and set back to the guess it is not marked again.
 * The values a guess is kept as, and a name in its key, are the core's (`guessOften`, `guessWho`,
 * `guessTarget`, `keyPart`).
 */
import { record, typed } from "../../../screens/records/shape.ts";
import { refusalFromServer } from "./errors.ts";
import type { Answer } from "./learned-book.ts";
import { answered, type Ask } from "./learned-core.ts";
import type { FullSetup } from "./setup-rows.ts";

const NOT_LOOKED_AT = "That can't be marked as looked at.";
const NOT_FOUND = "That was not found. It may have been deleted.";
export const PREFIX = "guessed|";

type Kind = "Activity" | "Location" | "Group";
/** The fields an import can guess, by the kind of record (SetupGuessValues.FIELDS_OF). */
const FIELDS: Readonly<Record<Kind, readonly string[]>> = {
  Activity: ["often", "who"],
  Location: ["fits"],
  Group: ["division"]
};

/** One record as a guess names it, and what its fields hold now. */
export interface Now {
  readonly id: string;
  readonly kind: Kind;
  readonly place: string | null;
  readonly name: string;
  readonly values: Readonly<Record<string, string>>;
}

export const isGuess = (one: Answer): boolean => one.guess !== null;

/** The record and field a guess is about. */
export function aboutOf(one: Answer): { id: string; field: string } {
  const [id = "", field = ""] = (one.guess ?? "").split("|");
  return { id, field };
}

async function valueOf(
  ask: Ask,
  call: string,
  fields: object
): Promise<string> {
  const said = await answered(ask, call, fields, record({ value: typed }));
  if ("says" in said) {
    throw new Error(`the core refused ${call}: ${said.says}`);
  }
  return said.answer.value;
}

/** An activity's who: each division and group by program and name, as the core keeps them. */
async function whoOf(
  ask: Ask,
  setup: FullSetup,
  activity: string
): Promise<string> {
  const programOf = (division: string | undefined): string =>
    setup.programs.find(
      ({ id }) => id === setup.divisions.find((d) => d.id === division)?.program
    )?.name ?? "";
  const targets = await Promise.all(
    setup.eligibilities
      .filter((one) => one.activity === activity)
      .map((one) => {
        const group = setup.groups.find(({ id }) => id === one.group);
        const division = setup.divisions.find(({ id }) => id === one.division);
        return valueOf(ask, "guessTarget", {
          program: programOf(group?.division ?? one.division ?? undefined),
          name: (group ?? division)?.name ?? ""
        });
      })
  );
  return valueOf(ask, "guessWho", { targets });
}

/** The records the guesses are about that are there now, with what their fields hold. */
export async function recordsNow(
  ask: Ask,
  setup: FullSetup,
  wanted: ReadonlySet<string>
): Promise<Map<string, Now>> {
  const found = new Map<string, Now>();
  for (const row of setup.activities.filter(({ id }) => wanted.has(id))) {
    found.set(row.id, {
      id: row.id,
      kind: "Activity",
      place: null,
      name: row.name,
      values: {
        often: await valueOf(ask, "guessOften", {
          min: row.timesPerWeekMin,
          max: row.timesPerWeekMax,
          noMax: row.noWeeklyMax
        }),
        who: await whoOf(ask, setup, row.id)
      }
    });
  }
  for (const row of setup.locations.filter(({ id }) => wanted.has(id))) {
    found.set(row.id, {
      id: row.id,
      kind: "Location",
      place: null,
      name: row.name,
      values: {
        fits: row.groupsThatFit === null ? "" : String(row.groupsThatFit)
      }
    });
  }
  for (const row of setup.groups.filter(({ id }) => wanted.has(id))) {
    const division = setup.divisions.find(({ id }) => id === row.division);
    found.set(row.id, {
      id: row.id,
      kind: "Group",
      place:
        setup.programs.find(({ id }) => id === division?.program)?.name ?? null,
      name: row.name,
      // A holding record is no division: the group is in none (DIV-1.1).
      values: {
        division:
          division === undefined || division.noDivision ? "" : division.name
      }
    });
  }
  return found;
}

/** The question a guess is remembered under, its names as its record is called now. */
export async function questionOf(
  ask: Ask,
  season: string,
  record: Now,
  field: string
): Promise<string> {
  const part = (value: string | null): Promise<string> =>
    valueOf(ask, "keyPart", { value });
  return [
    `${PREFIX}${season}`,
    record.kind,
    await part(record.place),
    await part(record.name),
    field,
    record.id
  ].join("|");
}

/** The guesses that stand: each with the record it is about, the guesses forgotten since they were kept apart. */
export interface Standing {
  readonly standing: readonly { readonly row: Answer; readonly record: Now }[];
  /** The guesses whose field is no longer what was guessed: forgotten. */
  readonly changed: readonly Answer[];
}

export async function standingOf(
  ask: Ask,
  setup: FullSetup,
  rows: readonly Answer[]
): Promise<Standing> {
  const guesses = rows.filter((one) => isGuess(one) && !one.inBin);
  if (guesses.length === 0) {
    return { standing: [], changed: [] };
  }
  const there = await recordsNow(
    ask,
    setup,
    new Set(guesses.map((one) => aboutOf(one).id))
  );
  const standing: { row: Answer; record: Now }[] = [];
  const changed: Answer[] = [];
  for (const row of guesses) {
    const { id, field } = aboutOf(row);
    const record = there.get(id);
    const value = record?.values[field];
    if (record === undefined || value === undefined) {
      // Gone: it keeps its guesses, and none is read until it is back.
      continue;
    }
    if (value === row.answer) {
      standing.push({ row, record });
    } else {
      changed.push(row);
    }
  }
  return { standing, changed };
}

/** Which record kind a row of setup is, by its id, or none. */
export function kindOf(setup: FullSetup, id: unknown): Kind | "other" | null {
  if (typeof id !== "string") {
    return null;
  }
  const isIn = (rows: readonly { readonly id: string }[]): boolean =>
    rows.some((one) => one.id === id);
  if (isIn(setup.activities)) return "Activity";
  if (isIn(setup.locations)) return "Location";
  if (isIn(setup.groups)) return "Group";
  const others = Object.values(setup).filter(Array.isArray) as {
    readonly id?: unknown;
  }[][];
  return others.some((rows) => rows.some((one) => one.id === id))
    ? "other"
    : null;
}

/** What looks-right may be said of: refused with the screens' words when it can't be. */
export function mayLookAt(setup: FullSetup, id: unknown, field: unknown): void {
  const kind = kindOf(setup, id);
  if (kind === null && typeof id === "string") {
    throw refusalFromServer(NOT_FOUND);
  }
  const fields = kind === null || kind === "other" ? [] : FIELDS[kind];
  if (typeof field !== "string" || !fields.includes(field)) {
    throw refusalFromServer(NOT_LOOKED_AT);
  }
}

/** The fields of the season's records Shoresh guessed, in the order the screens read them. */
export function inSetupOrder(
  setup: FullSetup,
  standing: Standing["standing"]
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
    ...setup.activities.map(({ id }) => id)
  ];
  const at = (id: string): number => order.indexOf(id);
  return [...standing]
    .sort(
      (a, b) =>
        at(a.record.id) - at(b.record.id) ||
        FIELDS[a.record.kind].indexOf(aboutOf(a.row).field) -
          FIELDS[b.record.kind].indexOf(aboutOf(b.row).field)
    )
    .map(({ row, record }) => {
      const { field } = aboutOf(row);
      return {
        recordId: record.id,
        field,
        // A group's division is said beside the mark: none for a holding record.
        value: field === "division" ? (record.values["division"] ?? "") : null
      };
    });
}
