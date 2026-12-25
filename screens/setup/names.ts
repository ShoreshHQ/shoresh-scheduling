/**
 * Names in setup: how a refused row is named, and which rows are flagged as the same.
 */

/** Something required is left blank: the platform's plain words (ScreenErrors, REQUIRED_FIELD_MISSING). */
export const REQUIRED_BLANK =
  "Something required is blank. Fill it in and save again.";

/**
 * The longest name Salesforce takes: the Name field of every setup kind is Text with no length of
 * its own in its metadata, which is the platform's 80 (a test reads each kind's metadata, and the
 * camp words and a location's area, which say 80). Counted as Apex counts, `String.length()`:
 * UTF-16 units, as JavaScript's `.length` does, so an emoji is two. Today's test
 * (IncomingSetupTest) holds 81 `x` refused and a name of 80 saved.
 */
export const MOST_NAME = 80;

/** What the platform says of a value too long (`ScreenErrors.PLAIN` STRING_TOO_LONG, with the screen's advice). */
export const TOO_LONG =
  "Something typed is too long. Shorten it and save again.";

/**
 * Why a name is too long, said with the name as typed (a row already saved: with the name it has,
 * `savedName`): `"<80 characters and one more>": Something typed is too long. Shorten it and save
 * again.` One rule for every kind. Asked first of a save: nothing else of the row is looked at
 * once a value does not fit. Salesforce probably checks length after the before-save triggers, so
 * a week that also starts on a taken day would be told that first there ("Another week already
 * starts on that date."): not proved, to check when the org is next used.
 */
export function nameTooLong(name: string, savedName?: string): string | null {
  return name.length > MOST_NAME ? named(savedName ?? name, TOO_LONG) : null;
}

/**
 * What a refused row is named in: `"Art": Must be 1 or more.`, unless the message already names it
 * (ScreenErrors.withName). A row with no name is not named.
 */
export function named(name: string, message: string): string {
  return name.trim() === "" || message.includes(`"${name}"`)
    ? message
    : `"${name}": ${message}`;
}

/**
 * A name as setup compares names: spaces and capitals aside (c/importEngine looseKey,
 * SetupNames.loose). A name that is blank once loosened is no name.
 */
export function looseName(name: string): string {
  return name.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * The rows whose name another row also has, ignoring capitals and spacing, within a scope (a
 * group's division). Flagged for a person to see, never refused or merged (editableTable
 * sameNameKeys). `elsewhere`: for each scope, the names of rows in other tables that sit in it (the
 * saved groups of another division, and groups moving into it): a row whose scope holds its name
 * elsewhere is flagged too, so a clash shows on both rows (`program.js namesElsewhere`).
 */
export function sameNameIds(
  rows: readonly { readonly id: string; readonly name: string }[],
  scopeOf: (id: string) => string = () => "",
  elsewhere: Readonly<Record<string, readonly string[]>> = {}
): ReadonlySet<string> {
  const byName = new Map<string, string[]>();
  const flagged = new Set<string>();
  for (const { id, name } of rows) {
    const key = looseName(name);
    if (key === "") {
      continue;
    }
    const scope = scopeOf(id);
    const scoped = `${scope}|${key}`;
    byName.set(scoped, [...(byName.get(scoped) ?? []), id]);
    if ((elsewhere[scope] ?? []).some((other) => looseName(other) === key)) {
      flagged.add(id);
    }
  }
  for (const ids of byName.values()) {
    if (ids.length > 1) {
      ids.forEach((id) => flagged.add(id));
    }
  }
  return flagged;
}
