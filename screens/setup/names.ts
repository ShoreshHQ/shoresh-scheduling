/**
 * Names in setup: how a refused row is named, and which rows are flagged as the same.
 */

/** Something required is left blank: the platform's plain words (ScreenErrors, REQUIRED_FIELD_MISSING). */
export const REQUIRED_BLANK =
  "Something required is blank. Fill it in and save again.";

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
