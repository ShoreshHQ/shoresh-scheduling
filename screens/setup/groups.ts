/**
 * Groups and the divisions that hold them (DIV-1.1). A group is in exactly one division, or in
 * none: "none" is a division record of its own that holds the group alone, flagged `noDivision`
 * and never shown as a division. Only the flag says so, never the name: a group alone in a division
 * called CIT is in a division (DIV-3.1).
 *
 * Today's copies: `c/importEngine` noDivision.js, Apex `NoDivisions`, and Camp Setup's Program
 * screen (program.js `divisions`: a new group starts "AllDay").
 */
import { named } from "./names.ts";
import type { Division, Group } from "./setup.ts";
import type { SetupWords } from "./words.ts";

/** What a new group starts with besides its name and division (program.js `divisions`). */
export const NEW_GROUP_AVAILABILITY: Group["availability"] = "AllDay";

/** How a group in no division is told apart: "Bunk 1 (no division)". */
export const NO_DIVISION_NAME = "no division";

/** Whether a division record only holds a group that has no division. */
export function holdsNoDivision(
  division: Pick<Division, "noDivision">
): boolean {
  return division.noDivision;
}

/** The divisions as a person sees them: not the holding records. */
export function realDivisions<T extends Pick<Division, "noDivision">>(
  divisions: readonly T[]
): T[] {
  return divisions.filter((division) => !holdsNoDivision(division));
}

/** A group's division name: null for a holding record, so its name is never a division. */
export function groupDivisionName(
  division: Division | undefined
): string | null {
  return division !== undefined && !holdsNoDivision(division)
    ? division.name
    : null;
}

/** The division a group's identity is qualified by: "no division" for a holding record. */
export function identityDivision(
  division: Division | undefined
): string | null {
  return division !== undefined && holdsNoDivision(division)
    ? NO_DIVISION_NAME
    : groupDivisionName(division);
}

/**
 * Where a new group goes: the division a person chose, or, when none was chosen, a new holding
 * record of its own, in the program and named as the group (`NoDivisions.hold`; no order of its
 * own). The holding record is made first, in the same save.
 */
export function divisionForNewGroup(
  chosen: string | null,
  groupName: string,
  program: string
): { readonly division: string } | { readonly holder: Omit<Division, "id"> } {
  return chosen !== null
    ? { division: chosen }
    : {
        holder: {
          name: groupName,
          noDivision: true,
          sortOrder: null,
          program
        }
      };
}

/**
 * The holding records left with no group (the group was deleted or moved out): they go too
 * (`NoDivisions.removeEmpty`).
 */
export function emptyHolders(
  divisions: readonly Division[],
  groups: readonly Pick<Group, "division">[]
): Division[] {
  return divisions.filter(
    (division) =>
      holdsNoDivision(division) &&
      !groups.some(({ division: held }) => held === division.id)
  );
}

/** What a group's new division is, as `GroupMoves` reads it. */
export interface MoveTarget {
  readonly program: string;
  /** The division's record holds a group that has no division. */
  readonly noDivision: boolean;
  /** Whether it holds a group other than the one moving. */
  readonly holdsAnotherGroup: boolean;
}

/**
 * Why a group cannot move to this division (`GroupMoves.refuseOtherPrograms`, a before-save trigger on
 * a group whose division changed), said with the group's name, or the name it has saved: no division
 * to join (none found, or another group's holding record, DIV-1.1) is "Pick its division.", and a
 * division of another program than the group's own is "Groups can move only to another division of
 * their own program." `target`: the division, or null when it is not found. `origin`: the program
 * the group is in now.
 */
export function groupMoveRefusal(
  name: string,
  target: MoveTarget | null,
  origin: string,
  words: SetupWords,
  savedName?: string
): string | null {
  const says = (message: string): string => named(savedName ?? name, message);
  if (target === null || (target.noDivision && target.holdsAnotherGroup)) {
    return says(`Pick its ${words.sIn("Division")}.`);
  }
  return target.program === origin
    ? null
    : says(
        `${words.p("Group")} can move only to another ${words.sIn("Division")} of their own ${words.sIn("Program")}.`
      );
}
