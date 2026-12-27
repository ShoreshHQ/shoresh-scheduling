/**
 * The counter's list: who couldn't be placed and what was dropped first, then what else needs a look,
 * then how many didn't get their first choice. Everything a run needs a look at is in it, in the camp's
 * words (ELECT-6.2), or nobody is told of it (CORE-6.1).
 */
import type { Column, Problems } from "./board.ts";
import type { Offering } from "./reading.ts";
import {
  isInOrder,
  ordinal,
  type Ranked,
  type SeatWords,
  type SeatTerm
} from "./words.ts";

/** Where a line leads: a camper (null: those in no group), or an elective at a time. */
type Target =
  | { readonly view: "camper"; readonly camperId: string | null }
  | { readonly view: "offering"; readonly cell: string };
interface Line {
  readonly key: string;
  readonly text: string;
  /** At its end: when, how many, or why. */
  readonly aside: string;
  readonly target: Target | null;
}
export interface Section {
  readonly key: string;
  readonly head: string;
  readonly rows: readonly Line[];
}

/** What the list says beside the problems. */
interface Also {
  /** How each seat was ranked by who has it; null: not one they chose. */
  readonly ranked: readonly (Ranked | null)[];
  /** How many campers are in no group, and how many have no time that week. */
  readonly noGroup: number;
  readonly notOnSchedule: number;
  readonly unchecked: boolean;
  /** "Choices couldn't be read" */
  readonly unread: string;
}

const toCamper = (camperId: string | null): Target => ({
  view: "camper",
  camperId
});
/** A line about an elective at a time; `said`: "4 of 6". */
const atTime = (
  kind: string,
  {
    offering,
    column
  }: { readonly offering: Offering; readonly column: Column },
  said: string
): Line => ({
  key: `${kind}|${offering.id}|${column.key}`,
  text: offering.name,
  aside: `${column.label} · ${said}`,
  target: { view: "offering", cell: `${column.key}|${offering.id}` }
});
const outOf = (n: number, of: number | null): string =>
  `${String(n)} of ${String(of)}`;

const RANKS: Readonly<Record<number, string>> = {
  2: "Second",
  3: "Third",
  4: "Fourth",
  5: "Fifth"
};

/** How many have a choice that wasn't their first, each rank by itself. */
function ranksOf(ranked: Also["ranked"]): Section[] {
  const inOrder = ranked.flatMap((one) =>
    one !== null && isInOrder(one) && one.rank !== 1 ? [one.rank] : []
  );
  const lines = [
    ...[...Map.groupBy(inOrder, (rank) => rank)]
      .sort(([a], [b]) => a - b)
      .map(([rank, { length }]) => ({
        key: String(rank),
        text: `${RANKS[rank] ?? ordinal(rank)} choice`,
        count: length
      })),
    {
      key: "oneOf",
      text: "One of their choices",
      count: ranked.filter((one) => one !== null && !isInOrder(one)).length
    },
    {
      key: "not",
      text: "Not one they chose",
      count: ranked.filter((one) => one === null).length
    }
  ].filter(({ count }) => count > 0);
  const total = lines.reduce((sum, { count }) => sum + count, 0);
  return total === 0
    ? []
    : [
        {
          key: "ranks",
          head: `${String(total)} not their first choice`,
          rows: lines.map(({ key, text, count }) => ({
            key: `r|${key}`,
            text,
            aside: String(count),
            target: null
          }))
        }
      ];
}

/** Whole-run lines, each with how many campers where that is counted. */
function alsoOf(
  { unreadable, unmatched }: Problems,
  words: SeatWords,
  { noGroup, notOnSchedule, unchecked, unread }: Also
): Line[] {
  const line = (
    key: string,
    text: string,
    count: number | null = null,
    target: Target | null = null
  ): Line => ({
    key: `x|${key}`,
    text,
    aside: count === null ? "" : String(count),
    target
  });
  return [
    ...(noGroup > 0
      ? [
          line(
            "bunk",
            `No ${words.sIn("Group")} on the sheet`,
            noGroup,
            toCamper(null)
          )
        ]
      : []),
    ...(notOnSchedule > 0
      ? [
          line(
            "off",
            `${words.sFirst("Group")} has no ${words.sIn("ElectiveSet")} this ${words.sIn("Week")}`,
            notOnSchedule
          )
        ]
      : []),
    // It leads to the first of them.
    ...unreadable
      .slice(0, 1)
      .map(({ id }) =>
        line("unreadable", unread, unreadable.length, toCamper(id))
      ),
    ...(unchecked
      ? [
          line(
            "linkedUnchecked",
            `${words.pFirst("LinkedChoice")} couldn't be checked`
          )
        ]
      : []),
    // Many campers' choices can say the same: once is enough here.
    ...[...new Set(unmatched.map(({ text }) => text))].map((text) =>
      line(text, text)
    )
  ];
}

export function listOf(
  problems: Problems,
  words: SeatWords,
  also: Also
): Section[] {
  const p = problems;
  const oneOrMany = (n: number, term: SeatTerm): string =>
    n === 1 ? words.sIn(term) : words.pIn(term);
  /** `head` follows how many lines there are, unless `count` says how many it is about. */
  const section = (
    key: string,
    head: string,
    rows: readonly Line[],
    count = rows.length
  ): Section => ({ key, head: `${String(count)} ${head}`, rows });
  const linked = new Set(p.linked.flatMap(({ ids }) => ids)).size;
  return [
    section(
      "unplaced",
      "couldn't be placed",
      p.unplaced.map(({ camper, column }) => ({
        key: `u|${camper.id}|${column.key}`,
        text: camper.name,
        aside: column.label,
        target: toCamper(camper.id)
      }))
    ),
    section(
      "dropped",
      "dropped below minimum",
      p.dropped.map((one) => atTime("d", one, outOf(one.had, one.needed)))
    ),
    section(
      "below",
      "kept below minimum",
      p.belowMinimum.map((one) =>
        atTime("b", one, outOf(one.count, one.minimum))
      )
    ),
    section(
      "over",
      `over ${words.pIn("Seats")}`,
      p.overSeats.map((one) => atTime("o", one, outOf(one.count, one.seats)))
    ),
    section(
      "stray",
      p.stray.length === 1 ? "lock no longer applies" : "locks no longer apply",
      p.stray.map(({ camper, seat }) => ({
        key: `l|${seat.id}`,
        text: `${camper.name}'s lock no longer applies.`,
        aside: "",
        target: toCamper(camper.id)
      }))
    ),
    section(
      "noSeats",
      `${p.noSeats.length === 1 ? "needs its" : "need their"} ${words.pIn("Seats")} chosen`,
      p.noSeats.map(({ id, name }) => ({
        key: `s|${id}`,
        text: name,
        aside: `Choose how many ${words.pIn("Seats")} "${name}" has`,
        target: null
      }))
    ),
    // Counted by linked choice: one may have several lines.
    section(
      "linked",
      `${oneOrMany(linked, "LinkedChoice")} not given in full`,
      p.linked.map(({ key, name, text }) => ({
        key: `k|${key}`,
        text: name,
        aside: text,
        target: null
      })),
      linked
    ),
    section(
      "split",
      `given their ${words.sIn("LinkedChoice")} one ${words.sIn("TimeBlock")} at a time`,
      p.split.map(({ camper, linkedChoiceId, reason, text }) => ({
        key: `p|${camper.id}|${linkedChoiceId}|${reason}`,
        text: camper.name,
        aside: text,
        target: toCamper(camper.id)
      }))
    ),
    section(
      "uncovered",
      `asked for ${words.aIn("LinkedChoice")} not for their ${words.sIn("Division")}`,
      p.uncovered.map(({ camper, linkedChoiceId, text }) => ({
        key: `c|${camper.id}|${linkedChoiceId}`,
        text: camper.name,
        aside: text,
        target: toCamper(camper.id)
      }))
    ),
    section(
      "nothing",
      "with nothing offered",
      p.noOfferings.map(({ key, label }) => ({
        key: `n|${key}`,
        text: label,
        aside: `Nothing is offered in this ${words.sIn("TimeBlock")}, so nobody was placed in it.`,
        target: null
      }))
    ),
    ...ranksOf(also.ranked),
    { key: "others", head: "Also", rows: alsoOf(p, words, also) }
  ].filter(({ rows }) => rows.length > 0);
}
