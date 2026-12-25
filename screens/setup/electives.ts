/**
 * Elective sets (`ElectiveSet__c`) and their offerings (`Offering__c`): why a save is refused.
 * Today's copies: `ElectiveSetupTriggers` (a set's name, an offering's set and activity),
 * `ElectiveSetSeasonBlocks` (a set's time blocks), `ElectiveSetMoves` (ELECT-7.4), and the validation
 * rules `MinimumAtLeastOne` and `SeatsNotNegative`.
 *
 * A set's name is used once in a season, ignoring all spaces and capitals (`setKey`: "Chugim" and
 * "chu gim" are one name), and a set that has the name of another is refused, as the trigger does.
 * That differs from the flag every table shows for the same name (`sameNameIds`), which a person
 * sees and may keep: for a set the save is refused. An offering is named by a number, so its
 * refusals are never named; a set is named by its name.
 *
 * The order of a set's save, as Salesforce meets it: its time block (`electiveSetBlockRefusal`),
 * then a time block moved away from who it is for (`electiveSetMoveRefusal`), then the name
 * (`electiveSetNameRefusal`); `electiveSetRefusals` gives them in that order. An offering: its
 * activity's season, then "already offered", then the validation rules (`offeringRefusals`).
 */
import { otherSeason, sameSeason } from "./links.ts";
import { named, nameTooLong } from "./names.ts";
import type { Offering } from "./setup.ts";
import { minutesOf } from "./time-blocks.ts";
import type { SetupWords } from "./words.ts";

export const MINIMUM_ONE = "Must be 1 or more, or blank for no minimum.";
export const SEATS_NOT_NEGATIVE = "Must be 0 or more, or tick No limit.";

/** A set's name as the season compares them (`setKey`): no spaces at all, no capitals. */
export function setNameKey(name: string): string {
  return name.replace(/\s/g, "").toLowerCase();
}

/**
 * Why a set's name is refused: another set of the season has it, ignoring all spaces and capitals.
 * Said with the name trimmed, and the set named by the name it has saved (`savedName`) when it is
 * renamed. `others`: the season's other sets (a set saved in the same change is compared by its
 * new name).
 */
export function electiveSetNameRefusal(
  name: string,
  others: readonly string[],
  words: SetupWords,
  savedName?: string
): string | null {
  const key = setNameKey(name);
  return others.some((other) => setNameKey(other) === key)
    ? named(
        savedName ?? name,
        `Another ${words.sIn("ElectiveSet")} in this ${words.sIn("Season")} is called "${name.trim()}".`
      )
    : null;
}

/** A time block as an elective set's check reads it. */
export interface SetBlock {
  readonly program: string;
  readonly programName: string;
  readonly season: string;
  readonly startTime: string | null;
  readonly sortOrder: number | null;
}

export interface ElectiveSetRefusal {
  readonly field: "timeBlock" | "lastTimeBlock" | "name";
  readonly says: string;
}

/** `ElectiveSetSeasonBlocks.isLater`: after it in the day's order, same program; a block with no start is first. */
function isLater(last: SetBlock | undefined, first: SetBlock): boolean {
  if (last?.program !== first.program) {
    return false;
  }
  const minute = (block: SetBlock): number =>
    block.startTime === null ? -1 : minutesOf(block.startTime);
  return minute(last) !== minute(first)
    ? minute(last) > minute(first)
    : (last.sortOrder ?? 0) > (first.sortOrder ?? 0);
}

/**
 * Why a set's time is refused (`ElectiveSetSeasonBlocks`): a time block of another season, or a last
 * block (a double period, ELECT-7.5) that is not a later block of the same program. A set with no
 * time has none (clearing the time clears the last block). `blocks`: the blocks named, by id; a
 * block not found is not refused.
 */
export function electiveSetBlockRefusal(
  set: {
    readonly season: string;
    readonly timeBlock: string | null;
    readonly lastTimeBlock: string | null;
  },
  blocks: Readonly<Record<string, SetBlock>>,
  words: SetupWords
): ElectiveSetRefusal | null {
  const block = set.timeBlock === null ? undefined : blocks[set.timeBlock];
  if (block === undefined) {
    return null;
  }
  if (block.season !== set.season) {
    return {
      field: "timeBlock",
      says: `That ${words.sIn("TimeBlock")} belongs to another ${words.sIn("Season")}.`
    };
  }
  if (
    set.lastTimeBlock !== null &&
    !isLater(blocks[set.lastTimeBlock], block)
  ) {
    return {
      field: "lastTimeBlock",
      says: `Choose a later ${words.sIn("TimeBlock")} of the same ${words.sIn("Program")}.`
    };
  }
  return null;
}

/**
 * ELECT-7.4 (`ElectiveSetMoves`): a saved set given a time block of another program than a division
 * or group its who rows name is refused, unless the same save replaces who it is for. `whoPrograms`:
 * the programs its who rows name, or null when the set is not moved or the save replaces who.
 */
export function electiveSetMoveRefusal(
  block: Pick<SetBlock, "program" | "programName"> | undefined,
  whoPrograms: readonly string[] | null
): ElectiveSetRefusal | null {
  return block !== undefined &&
    whoPrograms?.some((program) => program !== block.program) === true
    ? {
        field: "timeBlock",
        says: `Choose Who for ${block.programName} in the same change.`
      }
    : null;
}

/** Everything a set's save is checked against. */
export interface ElectiveSetSave {
  readonly name: string;
  readonly season: string;
  readonly timeBlock: string | null;
  readonly lastTimeBlock: string | null;
  /** The names of the season's other sets. */
  readonly others: readonly string[];
  readonly blocks: Readonly<Record<string, SetBlock>>;
  /** See `electiveSetMoveRefusal`. */
  readonly whoPrograms?: readonly string[] | null;
  /** The name a saved set has, which a refused rename is said with. */
  readonly savedName?: string;
}

/** Every refusal of a set's save, in the order Salesforce meets them; the first is what is said. */
export function electiveSetRefusals(
  set: ElectiveSetSave,
  words: SetupWords
): ElectiveSetRefusal[] {
  const tooLong = nameTooLong(set.name, set.savedName);
  if (tooLong !== null) {
    return [{ field: "name", says: tooLong }];
  }
  const block = set.timeBlock === null ? undefined : set.blocks[set.timeBlock];
  const says = (refusal: ElectiveSetRefusal): ElectiveSetRefusal => ({
    field: refusal.field,
    says: named(set.savedName ?? set.name, refusal.says)
  });
  const name = electiveSetNameRefusal(
    set.name,
    set.others,
    words,
    set.savedName
  );
  return [
    electiveSetBlockRefusal(set, set.blocks, words),
    electiveSetMoveRefusal(block, set.whoPrograms ?? null)
  ]
    .flatMap((refusal) => (refusal === null ? [] : [says(refusal)]))
    .concat(name === null ? [] : [{ field: "name", says: name }]);
}

export interface OfferingRefusal {
  readonly field: "activity" | "minimumToRun" | "seats";
  readonly says: string;
}

/** What an offering's activity is, against its set. */
export interface OfferingLinks {
  readonly setSeason: string | null;
  readonly activitySeason: string | null;
  /** Whether another offering of this set has the activity. */
  readonly alreadyOffered: boolean;
  readonly words: SetupWords;
}

/**
 * Every rule an offering breaks: its activity first (another season's, else already offered in the
 * set: `ElectiveSetupTriggers.offeringsSaving`), then the fields in order (the validation rules).
 */
export function offeringRefusals(
  offering: Pick<Offering, "minimumToRun" | "seats" | "noSeatLimit">,
  links?: OfferingLinks
): OfferingRefusal[] {
  const found: OfferingRefusal[] = [];
  if (links !== undefined) {
    const { words } = links;
    if (!sameSeason(links.setSeason, links.activitySeason)) {
      found.push({
        field: "activity",
        says: otherSeason(words, "Activity", "ElectiveSet")
      });
    } else if (links.alreadyOffered) {
      found.push({
        field: "activity",
        says: `This ${words.sIn("Activity")} is already offered in this ${words.sIn("ElectiveSet")}.`
      });
    }
  }
  if (offering.minimumToRun !== null && offering.minimumToRun < 1) {
    found.push({ field: "minimumToRun", says: MINIMUM_ONE });
  }
  if (!offering.noSeatLimit && offering.seats !== null && offering.seats < 0) {
    found.push({ field: "seats", says: SEATS_NOT_NEGATIVE });
  }
  return found;
}
