/**
 * The seam to `setup/`: every reason a row added or changed is refused, in today's words and the
 * order today's app gives them. Nothing else here calls those rules on a save.
 *
 * A row can only point into its own season (another season's row is simply not there), so where a
 * rule asks which season a link is in, it is told this one. The two rules that ask nothing else, an
 * off time's (`offTimeSeasonRefusal`) and a leader's (`leaderRefusal`), have nothing left to refuse.
 */
import {
  KINDS,
  MOST_NOTES,
  type Kind,
  type SeasonSetup,
  type SentChange,
  type SentRow
} from "./setup.ts";
import type { CampWordsNow } from "./setup-words.ts";
import { activityRefusals } from "../setup/activities.ts";
import { activityLinkRefusal, ownRainPlan } from "../setup/activity-links.ts";
import { campWordRefusal } from "../setup/camp-words.ts";
import {
  electiveSetRefusals,
  offeringRefusals,
  type SetBlock
} from "../setup/electives.ts";
import { groupMoveRefusal } from "../setup/groups.ts";
import { groupsThatFitRefusal } from "../setup/locations.ts";
import {
  MOST_NAME,
  named,
  nameTooLong,
  REQUIRED_BLANK,
  TOO_LONG
} from "../setup/names.ts";
import { daysRefusal } from "../setup/program.ts";
import {
  nameTaken,
  seasonNameTaken,
  seasonSaveRefusal
} from "../setup/season.ts";
import { setTimeRefusals } from "../setup/set-times.ts";
import {
  specialDateRefusal,
  specialItemRefusal
} from "../setup/special-items.ts";
import { timeBlockRefusal } from "../setup/time-blocks.ts";
import { weekExceptionRefusal } from "../setup/week-exceptions.ts";
import { weekRefusal } from "../setup/weeks.ts";
import { eligibilityRefusal } from "../setup/who-can-do.ts";
import { whoRowRefusal } from "../setup/who-rows.ts";

export interface About {
  /** The names of the camp's other seasons. */
  readonly otherSeasons: readonly string[];
  /** The setup before the change; null for a new season. */
  readonly was: SeasonSetup | null;
  /** The setup as the change leaves it. */
  readonly next: SeasonSetup;
  /** The ids of the who rows added or changed. */
  readonly whoSent: ReadonlySet<string>;
  /** The ids of the activities that keep the rain plan sent, a copy's or an Undo's (setup.ts). */
  readonly keepRainPlans: ReadonlySet<string>;
  readonly words: () => CampWordsNow;
}

export interface Refusal {
  /** Which field, when the rule says. */
  readonly about?: string;
  /** The sentence, in today's words. */
  readonly words: string;
}

/**
 * What a row breaks. Salesforce runs its triggers first, then refuses a blank name, then runs its
 * validation rules; so what the triggers say comes `first`, and the rest `then`.
 */
interface Broken {
  readonly first?: readonly (Refusal | null)[];
  readonly then?: readonly (Refusal | null)[];
}

const one = (words: string | null): [Refusal | null] => [
  words === null ? null : { words }
];
const each = (
  refusals: readonly { readonly field: string; readonly says: string }[]
): Refusal[] =>
  refusals.map(({ field, says }) => ({ about: field, words: says }));

const byId = <T extends { readonly id: string }>(
  rows: readonly T[] | undefined,
  id: string | null
): T | undefined => rows?.find((row) => row.id === id);

const programOfDivision = (
  setup: SeasonSetup | null,
  division: string | undefined
): string | null => byId(setup?.divisions, division ?? null)?.program ?? null;

/** The program a who row's division or group is in. */
function programOfTarget(
  setup: SeasonSetup,
  row: { readonly division: string | null; readonly group: string | null }
): string | null {
  return programOfDivision(
    setup,
    row.division ?? byId(setup.groups, row.group)?.division
  );
}

function blocksOf(setup: SeasonSetup): Record<string, SetBlock> {
  return Object.fromEntries(
    setup.timeBlocks.map(({ id, program, startTime, sortOrder }) => [
      id,
      {
        program,
        programName: byId(setup.programs, program)?.name ?? "",
        season: setup.season.id,
        startTime,
        sortOrder
      }
    ])
  );
}

/** A fixed or a recurring activity: `setTimeRefusals` gives the links first, then the fields. */
function setTimeBroken(
  kind: "FixedActivity" | "RecurringActivity",
  row: SentRow<"fixedActivities"> | SentRow<"recurringActivities">,
  { next, words }: About,
  savedName: string | undefined
): Broken {
  const season = next.season.id;
  const all = setTimeRefusals(row, savedName, {
    kind,
    program: row.program,
    programSeason: season,
    timeBlockProgram: byId(next.timeBlocks, row.timeBlock)?.program ?? null,
    locationSeason: season,
    words: words().words
  });
  const fields = setTimeRefusals(row, savedName);
  return {
    first: each(all.slice(0, all.length - fields.length)),
    then: each(fields)
  };
}

/** A special day or a special event. */
function specialItemBroken(
  term: "SpecialDay" | "SpecialEvent",
  { id, name, notes }: SentRow<"specialDays"> | SentRow<"specialEvents">,
  { next, words }: About,
  savedName: string | undefined
): Broken {
  if (notes !== null && notes.length > MOST_NOTES) {
    return {
      first: [{ about: "notes", words: named(savedName ?? name, TOO_LONG) }]
    };
  }
  const rows = term === "SpecialDay" ? next.specialDays : next.specialEvents;
  const others = rows.filter((row) => row.id !== id).map((row) => row.name);
  const taken = specialItemRefusal(
    term,
    name,
    others,
    words().words,
    savedName
  );
  return { first: taken === null ? [] : [{ about: "name", words: taken }] };
}

const REFUSALS: {
  readonly [K in Kind]: (
    row: SentRow<K>,
    about: About,
    /** The name it is saved under now, which a refused rename is said with. */
    savedName: string | undefined
  ) => Broken;
} = {
  seasons: (row, { otherSeasons, words }, savedName) => {
    const wrong = seasonSaveRefusal(
      row,
      otherSeasons,
      words().words,
      savedName
    );
    return { first: wrong === null ? [] : each([wrong]) };
  },
  // How a word may be written is the core's (`CampWordsNow.asKept`), asked before the change is made.
  campWords: () => ({}),
  programs: ({ days, name }, _about, savedName) => ({
    then: one(daysRefusal(days, name, savedName))
  }),
  weeks: (row, { next, words }, savedName) => ({
    first: one(
      weekRefusal(
        row,
        next.weeks.filter(({ id }) => id !== row.id),
        words().words,
        savedName
      )
    )
  }),
  divisions: () => ({}),
  groups: ({ id, name, division }, { was, next, words }, savedName) => {
    const before = byId(was?.groups, id)?.division;
    const origin = programOfDivision(was, before);
    const to = byId(next.divisions, division);
    if (origin === null || before === division) {
      return {};
    }
    const target = to && {
      program: to.program,
      noDivision: to.noDivision,
      holdsAnotherGroup: next.groups.some(
        (group) => group.division === division && group.id !== id
      )
    };
    return {
      first: one(
        groupMoveRefusal(name, target ?? null, origin, words().words, savedName)
      )
    };
  },
  timeBlocks: (row, _about, savedName) => ({
    first: one(
      timeBlockRefusal(
        { ...row, name: row.name ?? "", partOfDay: row.partOfDay ?? "" },
        savedName
      )
    )
  }),
  // A location's type is its area, a text of its own: there is no type to have a name or a season.
  locations: ({ name, area, groupsThatFit }, _about, savedName) => ({
    first: [
      area !== null && area.length > MOST_NAME
        ? { about: "area", words: named(savedName ?? name, TOO_LONG) }
        : null
    ],
    then: one(groupsThatFitRefusal(name, groupsThatFit, savedName))
  }),
  activities: (row, { was, next, words, keepRainPlans }, savedName) => {
    const season = next.season.id;
    const before = byId(was?.activities, row.id);
    const links = activityLinkRefusal(
      { ...row, season },
      {
        locationSeason: season,
        rainPlanSeason: season,
        rainPlanOutdoor: byId(next.activities, row.rainPlan)?.outdoor === true
      },
      words().words,
      {
        ...(savedName !== undefined && { savedName }),
        editing: before === undefined || !isSame(before, row),
        keepsRainPlans: keepRainPlans.has(row.id)
      }
    );
    return {
      first: links === null ? [] : each([links]),
      then: each(activityRefusals(row, savedName))
    };
  },
  eligibilities: (row, { next, words }) => {
    const season = next.season.id;
    return {
      then: one(
        eligibilityRefusal(
          row,
          { activity: season, target: season },
          words().words
        )
      )
    };
  },
  offTimes: () => ({}),
  staffMembers: () => ({}),
  leaders: () => ({}),
  fixedActivities: (row, about, savedName) =>
    setTimeBroken("FixedActivity", row, about, savedName),
  recurringActivities: (row, about, savedName) =>
    setTimeBroken("RecurringActivity", row, about, savedName),
  electiveSets: (row, { was, next, whoSent, words }, savedName) => {
    const before = byId(was?.electiveSets, row.id);
    // Moved, it must still suit who it is for; who is sent with it is checked by its own row.
    const isMoved = before !== undefined && before.timeBlock !== row.timeBlock;
    return {
      first: each(
        electiveSetRefusals(
          {
            ...row,
            season: next.season.id,
            others: next.electiveSets
              .filter(({ id }) => id !== row.id)
              .map(({ name }) => name),
            blocks: blocksOf(next),
            whoPrograms: isMoved
              ? next.whoRows
                  .filter(
                    ({ id, electiveSet }) =>
                      electiveSet === row.id && !whoSent.has(id)
                  )
                  .flatMap((who) => programOfTarget(next, who) ?? [])
              : null,
            ...(savedName !== undefined && { savedName })
          },
          words().words
        )
      )
    };
  },
  offerings: (row, { next, words }) => {
    const season = next.season.id;
    return {
      first: each(
        offeringRefusals(row, {
          setSeason: season,
          activitySeason: season,
          alreadyOffered: next.offerings.some(
            ({ id, electiveSet, activity }) =>
              id !== row.id &&
              electiveSet === row.electiveSet &&
              activity === row.activity
          ),
          words: words().words
        })
      )
    };
  },
  whoRows: (row, { next, words }) => {
    const season = next.season.id;
    const set = byId(next.electiveSets, row.electiveSet);
    const owner =
      byId(next.recurringActivities, row.recurringActivity) ??
      byId(next.timeBlocks, set?.timeBlock ?? null);
    return {
      first: one(
        whoRowRefusal(
          { ...row, season, linkedChoice: null },
          {
            ownerSeason: season,
            ownerProgram: owner?.program ?? null,
            targetSeason: season,
            targetProgram: programOfTarget(next, row)
          },
          words().words
        )
      )
    };
  },
  weekExceptions: (row, { next, words }) => {
    const season = next.season.id;
    return {
      first: one(weekExceptionRefusal(row, season, () => season, words().words))
    };
  },
  specialDays: (row, about, savedName) =>
    specialItemBroken("SpecialDay", row, about, savedName),
  specialEvents: (row, about, savedName) =>
    specialItemBroken("SpecialEvent", row, about, savedName),
  specialDates: (row, { next, words }) => ({
    first: one(specialDateRefusal(row, next, words().words))
  })
};

/** Whether two rows of a kind say the same, whatever order their fields are in. */
export function isSame(a: object | undefined, b: object): boolean {
  const before = a as Readonly<Record<string, unknown>> | undefined;
  return (
    before !== undefined &&
    Object.entries(b).every(
      ([field, value]) =>
        JSON.stringify(before[field]) === JSON.stringify(value)
    )
  );
}

/** Rows with what they are refused for, for whoever says it. */
export interface RowRefused extends Refusal {
  readonly kind: Kind;
  readonly id: string;
}

/**
 * What today's app refuses before anything is written, whichever row it is in
 * (`ScreenSaves.refuseWhatCannotBeSaved`): an activity that is its own rain plan, a season's name
 * another has. A second word for a term is refused here too: the first is there to be changed.
 */
export function refusedAtOnce(
  sent: readonly SentChange[],
  campWords: SeasonSetup["campWords"],
  otherSeasons: readonly string[],
  words: () => CampWordsNow
): RowRefused | null {
  for (const { kind, row } of sent) {
    if (kind === "activities" && row.rainPlan === row.id) {
      const says = ownRainPlan(words().words);
      return { kind, id: row.id, about: "rainPlan", words: says };
    }
  }
  for (const { kind, row } of sent) {
    if (kind === "seasons" && nameTaken(row.name, otherSeasons)) {
      const says = seasonNameTaken(row.name, words().words);
      return { kind, id: row.id, about: "name", words: says };
    }
  }
  for (const { do: how, kind, row } of sent) {
    if (kind === "campWords" && how === "add") {
      const terms = campWords.map(({ term }) => term);
      const says = campWordRefusal(row.term, terms);
      if (says !== null) {
        return { kind, id: row.term, words: says };
      }
    }
  }
  return null;
}

/** Why one row is refused by its kind's own rules, or null. */
function broken({ kind, row }: SentChange, about: About): Refusal | null {
  const fields = row as { readonly id?: string; readonly name?: string | null };
  const kept =
    kind === "seasons" ? [about.was?.season] : (about.was?.[kind] ?? []);
  const saved = kept.find(
    (one) => (one as typeof fields | undefined)?.id === fields.id
  ) as typeof fields | undefined;
  const savedName = saved?.name ?? undefined;
  const { name } = fields;
  // The one place a name's length is looked at, so that no kind with a name can be forgotten.
  const tooLong =
    typeof name === "string" ? nameTooLong(name, savedName) : null;
  if (tooLong !== null) {
    return { about: "name", words: tooLong };
  }
  const rule = REFUSALS[kind] as (
    row: object,
    about: About,
    savedName: string | undefined
  ) => Broken;
  const { first = [], then = [] } = rule(row, about, savedName);
  const isBlank = kind !== "timeBlocks" && name?.trim() === "";
  const blank = isBlank
    ? { about: "name", words: named(savedName ?? "", REQUIRED_BLANK) }
    : null;
  return [...first, blank, ...then].find((why) => why !== null) ?? null;
}

/** The first row refused by its kind's own rules; a kind's come after those of what it points at. */
export function refusedByRule(
  sent: readonly SentChange[],
  about: About
): RowRefused | null {
  const inOrder = sent.toSorted(
    (a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind)
  );
  for (const change of inOrder) {
    const why = broken(change, about);
    if (why !== null) {
      const { kind, row } = change;
      return { kind, id: kind === "campWords" ? row.term : row.id, ...why };
    }
  }
  return null;
}
