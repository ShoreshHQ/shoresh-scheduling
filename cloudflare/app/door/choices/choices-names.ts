/**
 * What a choices sheet's names are (Apex ChoicesImportActivities and ChoicesImportLinked): the ones the
 * person added become activities offered in the set, still to be confirmed (ELECT-2.3), and every choice
 * names an activity of the season.
 */
import { MOST_NAME } from "../../../../screens/setup/names.ts";
import { fold, isBlank, type Choices } from "./choices-merge.ts";
import type { Place } from "./choices-place.ts";
import {
  reload,
  rowWords,
  TOO_LONG,
  type SheetCamper,
  type SheetChoice
} from "./choices-sheet.ts";
import { refusalFromServer } from "../shared/errors.ts";
import { blankRow, type Now } from "../shared/setup-edit.ts";
import type { FullSetup } from "../shared/setup-rows.ts";

/** A row of the sheet, and its choices as far as they are worked out. */
interface Chosen {
  readonly row: SheetCamper;
  readonly choices: readonly SheetChoice[];
}

/** The names the person added, by how each reads: the season's activity, or a new one offered in the set. */
export function activitiesAdded(
  { now, edit }: Now,
  set: string,
  names: readonly (string | null)[]
): { readonly byName: ReadonlyMap<string, string>; readonly made: number } {
  const there = new Map(now.activities.map(({ id, name }) => [fold(name), id]));
  const offered = new Set(
    now.offerings
      .filter(({ electiveSet }) => electiveSet === set)
      .map(({ activity }) => activity)
  );
  const byName = new Map<string, string>();
  let made = 0;
  for (const name of names) {
    const key = fold(name);
    if (key === "" || byName.has(key)) {
      continue;
    }
    let activity = there.get(key);
    if (activity === undefined) {
      const called = (name ?? "").trim();
      if (called.length > MOST_NAME) {
        // Never said back: it may be as long as the file.
        throw refusalFromServer(TOO_LONG);
      }
      // How often 0: no build puts it in a regular week until someone says how often.
      const row = {
        ...blankRow("Activity"),
        name: called,
        timesPerWeekMin: 0,
        timesPerWeekMax: 0
      };
      edit.put("add", "Activity", row);
      activity = row.id;
      made += 1;
    }
    byName.set(key, activity);
    if (!offered.has(activity)) {
      edit.put("add", "Offering", {
        ...blankRow("Offering"),
        electiveSet: set,
        activity,
        proposed: true
      });
    }
  }
  return { byName, made };
}

/** Each row's choices, every one naming an activity of the season (Apex ChoicesImportLinked and Activities). */
export function pointed(
  now: FullSetup,
  { set, campers }: Pick<Place, "set" | "campers">,
  added: ReadonlyMap<string, string>
): Chosen[] {
  const linked = new Map(
    now.linkedChoices
      .filter(({ electiveSet }) => electiveSet === set.id)
      .map(({ id, offering }) => [
        id,
        now.offerings.find((one) => one.id === offering)?.activity
      ])
  );
  const inSeason = new Set([
    ...now.activities.map(({ id }) => id),
    ...added.values()
  ]);
  // Every row's linked choices are looked at before any row's activities, as today's import does.
  const linkedOnes = campers.map((row) => ({
    row,
    choices: (row.choices ?? []).map((one) => {
      if (one.l === null) {
        return one;
      }
      const activity = linked.get(one.l);
      if (activity === undefined) {
        throw reload(
          row,
          "a choice names a linked choice that is no longer in this set."
        );
      }
      return { ...one, a: activity, add: null };
    })
  }));
  return linkedOnes.map(({ row, choices }) => ({
    row,
    choices: choices.map((one) => {
      const a = isBlank(one.add) ? one.a : (added.get(fold(one.add)) ?? null);
      if (a !== null && !inSeason.has(a)) {
        throw reload(
          row,
          "a choice names an activity that is no longer in this season."
        );
      }
      return { ...one, a, add: null };
    })
  }));
}

const KINDS = ["ranked", "cell", "unordered"] as const;
/** The most of one camper's choices Salesforce keeps, as it writes them: blanks left out. */
const MOST_KEPT = 131_072;
const lengthOf = (choices: Choices): number =>
  JSON.stringify(choices, (_, value: unknown) => value ?? undefined).length;

/** The choices as they are kept; one with no name, or of a kind there isn't, is refused by its row. */
export function readable({ row, choices }: Chosen): Choices {
  const read = choices.map((one) => {
    const k = KINDS.find((kind) => kind === one.k);
    if (k === undefined || isBlank(one.n)) {
      throw refusalFromServer(
        `${rowWords(row)}a choice could not be read. Choose the file again.`
      );
    }
    return { ...one, n: one.n, k };
  });
  if (lengthOf(read) > MOST_KEPT) {
    throw refusalFromServer(TOO_LONG);
  }
  return read;
}
