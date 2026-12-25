/**
 * What a change to a season's setup makes of it, or why it is refused: worked out whole before
 * anything is written, from the setup as it is and nothing else.
 *
 * The rules of one row are `setup/`'s, and `REFUSALS` is the only place they are called. What is
 * here is what holds between rows: what goes with a deleted row, what stops a delete, and that no
 * row points at nothing.
 */
import { refused, type Answer, type Failure } from "./failure.ts";
import {
  KINDS,
  LIST_KINDS,
  type Kind,
  type RowOf,
  type SeasonSetup,
  type SentChange,
  type SetupChange
} from "./setup.ts";
import type { CampWordsNow } from "./setup-words.ts";
import { activityRefusals } from "../setup/activities.ts";
import { emptyHolders } from "../setup/groups.ts";
import { daysRefusal } from "../setup/program.ts";
import { seasonSaveRefusal } from "../setup/season.ts";
import {
  nameAfterTimesChange,
  newTimeBlock,
  timeBlockRefusal
} from "../setup/time-blocks.ts";
import { weeksFollow, type WeeksFollowed } from "../setup/weeks-follow.ts";
import { WEEKDAYS } from "../setup/weekdays.ts";
import { weekRefusal } from "../setup/weeks.ts";

type AnyRow = Readonly<Record<string, unknown>>;
type Rows = { readonly [K in Kind]: Map<string, RowOf<K>> };

interface Link {
  readonly from: Kind;
  readonly field: string;
  readonly to: Kind;
  /**
   * What deleting the row it points at does: takes this row with it, or is refused because of it
   * (Apex `InUse`, `SetTimeInUse` and `ElectivesInUse` for what refuses; `WeekExceptions`
   * deleteWithWeeks and the master-detail fields for what goes).
   */
  readonly onDelete: "goes" | "refuses";
  /** Whether this row is part of the one it points at, and so never moves to another. */
  readonly partOf?: true;
}

/**
 * Every link between setup's rows, each kind's after those of the kinds it points at. Salesforce blanks an off time's time block and a leader's staff
 * member when those are deleted, and then reads neither row again (`ActivityOffTimes.of`,
 * `ActivityLeaders.of`); here the row goes, since an off time with a day alone means the whole day.
 */
const LINKS: readonly Link[] = [
  {
    from: "divisions",
    field: "program",
    to: "programs",
    onDelete: "goes",
    partOf: true
  },
  { from: "groups", field: "division", to: "divisions", onDelete: "goes" },
  {
    from: "timeBlocks",
    field: "program",
    to: "programs",
    onDelete: "goes",
    partOf: true
  },
  {
    from: "activities",
    field: "location",
    to: "locations",
    onDelete: "refuses"
  },
  {
    from: "activities",
    field: "rainPlan",
    to: "activities",
    onDelete: "refuses"
  },
  {
    from: "eligibilities",
    field: "activity",
    to: "activities",
    onDelete: "goes",
    partOf: true
  },
  {
    from: "eligibilities",
    field: "division",
    to: "divisions",
    onDelete: "refuses"
  },
  { from: "eligibilities", field: "group", to: "groups", onDelete: "refuses" },
  {
    from: "offTimes",
    field: "activity",
    to: "activities",
    onDelete: "goes",
    partOf: true
  },
  { from: "offTimes", field: "timeBlock", to: "timeBlocks", onDelete: "goes" },
  {
    from: "leaders",
    field: "activity",
    to: "activities",
    onDelete: "goes",
    partOf: true
  },
  {
    from: "leaders",
    field: "staffMember",
    to: "staffMembers",
    onDelete: "goes"
  },
  {
    from: "fixedActivities",
    field: "program",
    to: "programs",
    onDelete: "refuses",
    partOf: true
  },
  {
    from: "fixedActivities",
    field: "location",
    to: "locations",
    onDelete: "refuses"
  },
  {
    from: "recurringActivities",
    field: "program",
    to: "programs",
    onDelete: "refuses",
    partOf: true
  },
  {
    from: "recurringActivities",
    field: "location",
    to: "locations",
    onDelete: "refuses"
  },
  {
    from: "offerings",
    field: "electiveSet",
    to: "electiveSets",
    onDelete: "goes",
    partOf: true
  },
  {
    from: "offerings",
    field: "activity",
    to: "activities",
    onDelete: "refuses"
  },
  {
    from: "weekExceptions",
    field: "week",
    to: "weeks",
    onDelete: "goes",
    partOf: true
  },
  {
    from: "weekExceptions",
    field: "activity",
    to: "activities",
    onDelete: "goes"
  },
  {
    from: "weekExceptions",
    field: "location",
    to: "locations",
    onDelete: "goes"
  },
  { from: "weekExceptions", field: "group", to: "groups", onDelete: "goes" },
  {
    from: "weekExceptions",
    field: "fixedActivity",
    to: "fixedActivities",
    onDelete: "goes"
  },
  {
    from: "weekExceptions",
    field: "recurringActivity",
    to: "recurringActivities",
    onDelete: "goes"
  }
];

/** Kinds that say one thing about one of several others: how many of these fields must be given. */
const TARGETS: readonly {
  readonly kind: Kind;
  readonly fields: readonly string[];
  readonly most: number;
}[] = [
  { kind: "eligibilities", fields: ["division", "group"], most: 1 },
  { kind: "offTimes", fields: ["day", "timeBlock"], most: 2 },
  {
    kind: "weekExceptions",
    fields: [
      "activity",
      "location",
      "group",
      "fixedActivity",
      "recurringActivity"
    ],
    most: 1
  }
];

interface About {
  /** The names of the camp's other seasons. */
  readonly otherSeasons: readonly string[];
  /** The setup as the change leaves it. */
  readonly next: SeasonSetup;
  readonly words: () => CampWordsNow;
}

interface Refusal {
  /** Which field, when the rule says. */
  readonly about?: string;
  /** The sentence, in today's words. */
  readonly words: string;
}

const one = (words: string | null): Refusal[] =>
  words === null ? [] : [{ words }];

/**
 * The seam to `setup/`: why one row added or changed is refused, by its kind. Today's app has rules
 * `setup/` doesn't yet, and each joins here when it does (register 185):
 * - a location that fits no group (validation rule `GroupsThatFitAtLeastOne`);
 * - a rain plan that is outdoors itself (`ActivityTriggerHandler.refuseOutdoorRainPlans`);
 * - an elective set with a name another has, and an activity offered twice in one
 *   (`ElectiveSetupTriggers`);
 * - a second mark for the same thing and week, which is left out (CLOSE-1.1);
 * - how a camp word may be written (`CampLabelSaves`; the core's `campWordsSave`).
 */
const REFUSALS: {
  readonly [K in Kind]?: (
    row: RowOf<K>,
    about: About,
    /** The name it is saved under now, which a refused rename is said with. */
    savedName: string | undefined
  ) => Refusal[];
} = {
  seasons: (row, { otherSeasons, words }, savedName) => {
    const wrong = seasonSaveRefusal(
      row,
      otherSeasons,
      words().words,
      savedName
    );
    return wrong === null ? [] : [{ about: wrong.field, words: wrong.says }];
  },
  programs: ({ days, name }, _about, savedName) =>
    one(daysRefusal(days, name, savedName)),
  weeks: (row, { next, words }, savedName) =>
    one(
      weekRefusal(
        row,
        next.weeks.filter(({ id }) => id !== row.id),
        words().words,
        savedName
      )
    ),
  timeBlocks: (row, _about, savedName) => one(timeBlockRefusal(row, savedName)),
  activities: (row, _about, savedName) =>
    activityRefusals(row, savedName).map(({ field, says }) => ({
      about: field,
      words: says
    }))
};

export interface PlanFrom {
  /** The setup now; null for a season that isn't there yet. */
  readonly now: SeasonSetup | null;
  /** The camp's words now, for a season that isn't there yet. */
  readonly campWords: SeasonSetup["campWords"];
  readonly otherSeasons: readonly string[];
  /** Every date the season's schedules hold. */
  readonly scheduled: () => readonly {
    readonly week: string;
    readonly date: string;
  }[];
  readonly words: () => CampWordsNow;
}

export interface Planned {
  /** The setup as the change leaves it; null when it deletes the season. */
  readonly next: SeasonSetup | null;
  readonly weeksFollowed: WeeksFollowed | null;
}

type Refused = { readonly failure: Failure } | null;

export function keyOf(kind: Kind, row: object): string {
  const key = (row as AnyRow)[kind === "campWords" ? "term" : "id"];
  if (typeof key !== "string") {
    throw new Error(`a row of ${kind} has no key`);
  }
  return key;
}

function rowsOf(
  setup: SeasonSetup | null,
  campWords: SeasonSetup["campWords"]
): Rows {
  const lists: Partial<SeasonSetup> = setup ?? { campWords };
  const held = (kind: Kind): readonly object[] =>
    kind === "seasons"
      ? setup === null
        ? []
        : [setup.season]
      : (lists[kind] ?? []);
  return Object.fromEntries(
    KINDS.map((kind) => [
      kind,
      new Map(held(kind).map((row) => [keyOf(kind, row), row]))
    ])
  ) as unknown as Rows;
}

/** One kind's rows, whichever kind it is: for what is done alike to all. */
function anyRows(rows: Rows, kind: Kind): Map<string, AnyRow> {
  return rows[kind];
}

function setupOf(rows: Rows): SeasonSetup | null {
  const [season] = rows.seasons.values();
  return season === undefined
    ? null
    : ({
        season,
        ...Object.fromEntries(
          LIST_KINDS.map((kind) => [
            kind,
            [...anyRows(rows, kind)]
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([, row]) => row)
          ])
        )
      } as unknown as SeasonSetup);
}

/** The row as it is kept: a time block is named, and its part of day chosen, as Shoresh does. */
function filledIn(change: SentChange, rows: Rows): object {
  if (change.kind !== "timeBlocks") {
    return change.row;
  }
  const { row } = change;
  const block = {
    ...row,
    ...newTimeBlock({
      ...row,
      name: row.name ?? "",
      partOfDay: row.partOfDay ?? ""
    })
  };
  const was = rows.timeBlocks.get(row.id);
  return was === undefined
    ? block
    : { ...block, name: nameAfterTimesChange(was, block) };
}

/** Puts the rows sent in `rows` and takes the deleted out, or says which can't be. */
function apply({ season, rows: changes }: SetupChange, rows: Rows): Refused {
  const named = new Set<string>();
  for (const change of changes) {
    const { kind } = change;
    const id = change.do === "delete" ? change.id : keyOf(kind, change.row);
    const about = { kind, id };
    const name = JSON.stringify([kind, id]);
    if (named.has(name)) {
      return refused("sameRowTwice", about);
    }
    named.add(name);
    const held = anyRows(rows, kind);
    if (kind === "seasons" && id !== season) {
      return refused("anotherSeason", about);
    }
    if (change.do === "delete") {
      if (kind === "seasons" && changes.length > 1) {
        // Everything of the season goes; only a camp word would stay, unsaid.
        return refused("seasonAlone", about);
      }
      held.delete(id);
      continue;
    }
    if (held.has(id) !== (change.do === "change")) {
      return refused(change.do === "add" ? "alreadyThere" : "noSuchRow", about);
    }
    held.set(id, { ...filledIn(change, rows) });
  }
  return null;
}

/**
 * Takes out every row that goes with one no longer there. Once through is enough: `LINKS` has each
 * kind after the kinds it points at.
 */
function takeWhatGoes(was: Rows, rows: Rows): void {
  for (const { from, field, to, onDelete } of LINKS) {
    if (onDelete === "goes") {
      for (const [id, row] of anyRows(rows, from)) {
        const target = row[field];
        if (
          typeof target === "string" &&
          !anyRows(rows, to).has(target) &&
          anyRows(was, to).has(target)
        ) {
          anyRows(rows, from).delete(id);
        }
      }
    }
  }
}

/** The first row left pointing at one that isn't there: deleted by this change, or never there. */
function brokenLink(was: Rows, rows: Rows): Refused {
  for (const { from, field, to } of LINKS) {
    for (const [id, row] of anyRows(rows, from)) {
      const target = row[field];
      if (typeof target === "string" && !anyRows(rows, to).has(target)) {
        return anyRows(was, to).has(target)
          ? refused("inUse", { kind: to, id: target, by: from, row: id })
          : refused("linkToNothing", { kind: from, id, link: field });
      }
    }
  }
  return null;
}

/** A group in no division is held alone in a division of its own (DIV-1.1). */
function wrongHolder(rows: Rows, sent: ReadonlySet<string>): Refused {
  const held = new Map<string, string[]>();
  for (const { id, division } of rows.groups.values()) {
    held.set(division, [...(held.get(division) ?? []), id]);
  }
  for (const [division, groups] of held) {
    if (
      rows.divisions.get(division)?.noDivision === true &&
      groups.length > 1
    ) {
      return refused("heldAlone", {
        division,
        group: groups.find((id) => sent.has(id)) ?? ""
      });
    }
  }
  return null;
}

/** Takes out the holding records left with no group (`NoDivisions.removeEmpty`). */
function takeEmptyHolders(rows: Rows): void {
  emptyHolders([...rows.divisions.values()], [...rows.groups.values()]).forEach(
    ({ id }) => rows.divisions.delete(id)
  );
}

/** Why one row sent can't be, whatever its kind's own rules say. */
function misplaced({ kind, row }: SentChange, was: Rows, rows: Rows): Refused {
  const id = keyOf(kind, row);
  const about = { kind, id };
  const fields = row as AnyRow;
  if (!anyRows(rows, kind).has(id)) {
    // It went with something deleted in the same change, or holds a group that isn't there.
    const cut = LINKS.find(
      ({ from, field, to }) =>
        from === kind &&
        typeof fields[field] === "string" &&
        !anyRows(rows, to).has(fields[field])
    );
    return cut === undefined
      ? refused("holdsNoGroup", about)
      : refused("linkToNothing", { ...about, link: cut.field });
  }
  const targets = TARGETS.find((one) => one.kind === kind);
  if (targets !== undefined) {
    const given = targets.fields.filter((field) => fields[field] !== null);
    if (given.length < 1 || given.length > targets.most) {
      return refused("wrongTargets", about);
    }
  }
  const before = anyRows(was, kind).get(id);
  if (before === undefined) {
    return null;
  }
  const moved = LINKS.find(
    ({ from, field, partOf }) =>
      from === kind && partOf === true && before[field] !== fields[field]
  );
  if (moved !== undefined) {
    return refused("cantMove", { ...about, link: moved.field });
  }
  // A group moves only inside its own program (DIV-1.2).
  const programOf = (all: Rows, group: AnyRow): string | undefined =>
    all.divisions.get(String(group["division"]))?.program;
  return kind === "groups" && programOf(was, before) !== programOf(rows, fields)
    ? refused("cantMove", { ...about, link: "program" })
    : null;
}

/** Why one row sent is refused by its kind's own rules, in today's words. */
function refusedByRule(
  { kind, row }: SentChange,
  was: Rows,
  about: About
): Refused {
  const id = keyOf(kind, row);
  if (kind === "campWords" && !about.words().isTerm(id)) {
    return refused("noSuchTerm", { kind, id });
  }
  const rule = REFUSALS[kind] as
    ((row: object, about: About, savedName: unknown) => Refusal[]) | undefined;
  const kept: readonly object[] =
    kind === "seasons" ? [about.next.season] : about.next[kind];
  const [first] =
    rule?.(
      kept.find((one) => keyOf(kind, one) === id) ?? row,
      about,
      anyRows(was, kind).get(id)?.["name"]
    ) ?? [];
  return first === undefined
    ? null
    : refused("notAllowed", { kind, id, ...first });
}

export function planChange(
  from: PlanFrom,
  change: SetupChange
): Answer<Planned> {
  const was = rowsOf(from.now, from.campWords);
  const rows = rowsOf(from.now, from.campWords);
  const unapplied = apply(change, rows);
  if (unapplied !== null) {
    return unapplied;
  }
  if (from.now !== null && rows.seasons.size === 0) {
    return { answer: { next: null, weeksFollowed: null } };
  }
  const sent = change.rows.filter((row) => row.do !== "delete");
  takeWhatGoes(was, rows);
  takeEmptyHolders(rows);
  const next = setupOf(rows);
  if (next === null) {
    return refused("noSuchSeason", { season: change.season });
  }
  const groups = new Set(
    sent.flatMap(({ kind, row }) => (kind === "groups" ? [row.id] : []))
  );
  const about: About = {
    otherSeasons: from.otherSeasons,
    next,
    words: from.words
  };
  const problem =
    firstOf(sent, (row) => misplaced(row, was, rows)) ??
    brokenLink(was, rows) ??
    wrongHolder(rows, groups) ??
    firstOf(sent, (row) => refusedByRule(row, was, about));
  if (problem !== null) {
    return problem;
  }
  const followed = followDays(sent, was, next, from);
  return {
    answer: {
      next:
        followed !== null && "moved" in followed ? moved(next, followed) : next,
      weeksFollowed: followed
    }
  };
}

function firstOf(
  sent: readonly SentChange[],
  why: (row: SentChange) => Refused
): Refused {
  for (const row of sent) {
    const problem = why(row);
    if (problem !== null) {
      return problem;
    }
  }
  return null;
}

/** WEEK-2.7: a program's days changed, and the change doesn't write the weeks itself. */
function followDays(
  sent: readonly SentChange[],
  was: Rows,
  next: SeasonSetup,
  { scheduled }: PlanFrom
): WeeksFollowed | null {
  const changed = sent.some(({ kind, row }) => {
    if (kind !== "programs") {
      return false;
    }
    const days = was.programs.get(row.id)?.days;
    return (
      days !== undefined &&
      WEEKDAYS.some((day) => days.includes(day) !== row.days.includes(day))
    );
  });
  return changed && !sent.some(({ kind }) => kind === "weeks")
    ? weeksFollow(next.season, next.weeks, next.programs, scheduled)
    : null;
}

function moved(
  setup: SeasonSetup,
  { moved: weeks }: Extract<WeeksFollowed, { moved: unknown }>
): SeasonSetup {
  const to = new Map(weeks.map((week) => [week.week, week]));
  return {
    ...setup,
    weeks: setup.weeks.map((week) => {
      const { startDate, endDate } = to.get(week.id) ?? week;
      return { ...week, startDate, endDate };
    })
  };
}
