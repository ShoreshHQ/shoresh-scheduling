/**
 * Two fixed or recurring activities that can't both happen, said in the camp's words: what would go
 * wrong, then how to put it right from the side the change came from (Apex `SetTimeMessages`). Which
 * two, and when, is the core's to find (`setTimeClash`, core/engine/src/set_times/clashes.rs).
 */
import type { SetupWords } from "./words.ts";

/** What a change was made to: what to change instead depends on it. */
export type ClashSide = "item" | "location" | "other";

interface Named {
  readonly name: string;
}
/** A fixed or a recurring activity. */
interface SetTime extends Named {
  readonly isFixed: boolean;
}
interface Moment {
  readonly block: string;
  readonly day: string;
  /** Null when the season has no weeks yet. */
  readonly week: string | null;
}

/** The first clash, with every record by its name. */
export type SetTimeClash =
  | {
      readonly says: "pastEnd";
      readonly item: SetTime;
      readonly length: number;
      readonly program: string;
    }
  | {
      readonly says: "closedDay";
      readonly item: SetTime;
      readonly program: string;
      readonly day: string;
    }
  | (Moment & {
      readonly says: "sameGroup";
      readonly item: SetTime;
      readonly other: SetTime;
      readonly group: string;
    })
  | (Moment & {
      readonly says: "overLocation";
      readonly item: SetTime;
      /** Everything there then, each name once. */
      readonly items: readonly Named[];
      readonly location: string;
      readonly fits: number;
      readonly count: number;
    });

const quoted = ({ name }: Named): string => `"${name}"`;

/** " in Period 1 on Monday in Week 2". */
const moment = ({ block, day, week }: Moment): string =>
  ` in ${block} on ${day}${week === null ? "" : ` in ${week}`}`;

function what(clash: SetTimeClash, { sIn, pIn }: SetupWords): string {
  const block = sIn("TimeBlock");
  switch (clash.says) {
    case "pastEnd": {
      const { item, length, program } = clash;
      const long = `${String(length)} ${length === 1 ? block : pIn("TimeBlock")}`;
      return `${quoted(item)} takes ${long}, which would run past the last ${block} of ${program}.`;
    }
    case "closedDay": {
      const { item, day, program } = clash;
      return `${quoted(item)} is ticked for ${day}, but ${program} does not run on ${day}s.`;
    }
    case "sameGroup": {
      const { item, other, group } = clash;
      return `${quoted(other)} and ${quoted(item)} would both have ${group}${moment(clash)}.`;
    }
    case "overLocation": {
      const { items, location, fits, count } = clash;
      const groups = `${String(fits)} ${fits === 1 ? sIn("Group") : pIn("Group")}`;
      const those = items.map(quoted).join(" and ");
      return `"${location}" fits ${groups} at once, but ${those} would have ${String(count)} there${moment(clash)}.`;
    }
  }
}

/** Each one's own fields: a fixed activity has no days or who to change. */
function sameGroupFix(
  one: SetTime,
  other: SetTime,
  { sIn, pIn, aIn }: SetupWords
): string {
  const [block, length, weeks] = [sIn("TimeBlock"), sIn("Length"), pIn("Week")];
  const fixedFields = `${block}, ${length}, or ${weeks}`;
  if (one.isFixed === other.isFixed) {
    const fields = one.isFixed
      ? fixedFields
      : `${block}, ${length}, days, who it covers, or ${weeks}`;
    return `Change the ${fields} of one of them.`;
  }
  const [fixed, recurring] = one.isFixed ? [one, other] : [other, one];
  return (
    `Change the ${fixedFields} of ${quoted(fixed)}, or the days, who it covers, or ${weeks} ` +
    `of ${quoted(recurring)} (${aIn("RecurringActivity")}).`
  );
}

function itemFix(clash: SetTimeClash, words: SetupWords): string {
  const { sIn, pIn } = words;
  switch (clash.says) {
    case "pastEnd":
      return `Shorten it, or choose an earlier ${sIn("TimeBlock")}.`;
    case "closedDay":
      return `Untick ${clash.day}.`;
    case "sameGroup":
      return sameGroupFix(clash.item, clash.other, words);
    case "overLocation":
      return `Choose another ${sIn("Location")}, or raise how many ${pIn("Group")} fit at "${clash.location}".`;
  }
}

function fix(clash: SetTimeClash, side: ClashSide, words: SetupWords): string {
  if (side === "item") {
    return itemFix(clash, words);
  }
  const isSeveral =
    clash.says === "sameGroup" ||
    (clash.says === "overLocation" && clash.items.length > 1);
  if (side === "location" && clash.says === "overLocation") {
    const which = isSeveral ? "one of them" : "it";
    return `Keep it at ${String(clash.count)} or more, or move ${which} to another ${words.sIn("Location")} first.`;
  }
  return `Change ${isSeveral ? "one of them" : quoted(clash.item)} first, then try again.`;
}

export function setTimeClashSays(
  clash: SetTimeClash,
  side: ClashSide,
  words: SetupWords
): string {
  return `${what(clash, words)} ${fix(clash, side, words)}`;
}
