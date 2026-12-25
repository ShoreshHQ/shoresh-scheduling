/**
 * What a change to a season's setup makes of it, or why it is refused: worked out whole before
 * anything is written, from the setup as it is and nothing else.
 *
 * Why one row is refused is setup-refusals.ts's. What is here is what holds between rows: what goes
 * with a deleted row, what stops a delete, and that no row points at nothing.
 */
import { refused, type Answer, type Failure } from "./failure.ts";
import {
  KINDS,
  LIST_KINDS,
  rowKinds,
  type Kind,
  type RowChange,
  type RowOf,
  type SeasonSetup,
  type SentChange,
  type SetupChange
} from "./setup.ts";
import { LINKS } from "./setup-links.ts";
import {
  refusedAtOnce,
  refusedByRule,
  type RowRefused
} from "./setup-refusals.ts";
import type { CampWord, CampWordsNow } from "./setup-words.ts";
import { readAs } from "./shape.ts";
import { blocksOf } from "./start.ts";
import { emptyHolders } from "../setup/groups.ts";
import { lastBlockCovered } from "../setup/set-times.ts";
import { nameAfterTimesChange, newTimeBlock } from "../setup/time-blocks.ts";
import { marksToAdd } from "../setup/week-exceptions.ts";
import {
  weeksCouldNotFollow,
  weeksFollow,
  type WeeksFollowed
} from "../setup/weeks-follow.ts";
import { WEEKDAYS } from "../setup/weekdays.ts";
import { weekRefusal } from "../setup/weeks.ts";

type AnyRow = Readonly<Record<string, unknown>>;
type Rows = { readonly [K in Kind]: Map<string, RowOf<K>> };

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

/**
 * The row as it is kept: a time block is named, and its part of day chosen, as Shoresh does; a
 * location with a blank area has none; an elective set with no time has no last one either
 * (`ElectiveSetSeasonBlocks`); a special day or event with blank notes has none.
 */
function filledIn(change: SentChange, rows: Rows): object {
  if (change.kind === "locations") {
    const { row } = change;
    return row.area?.trim() === "" ? { ...row, area: null } : row;
  }
  if (change.kind === "electiveSets") {
    const { row } = change;
    return row.timeBlock === null ? { ...row, lastTimeBlock: null } : row;
  }
  if (change.kind === "specialDays" || change.kind === "specialEvents") {
    const { row } = change;
    return row.notes?.trim() === "" ? { ...row, notes: null } : row;
  }
  return change.kind === "timeBlocks"
    ? namedBlock(change.row, rows)
    : change.row;
}

function namedBlock(
  row: Extract<SentChange, { kind: "timeBlocks" }>["row"],
  rows: Rows
): object {
  if (row.startTime === "" || row.endTime === "") {
    // Nothing to name it by: its rule refuses it.
    return row;
  }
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

/**
 * The last time block each fixed or recurring activity sent covers, once every time block is in
 * place (`SetTimeItemTriggerHandler.rememberLastBlocks`): worked out when it is new or its time
 * changed, and otherwise left, so what it covered when it was set can still be told from what it
 * covers now. An Undo puts back what it covered then.
 */
function fillInLastBlocks(
  sent: readonly SentChange[],
  was: Rows,
  rows: Rows
): void {
  for (const one of sent) {
    const { kind, row } = one;
    if (
      (kind !== "fixedActivities" && kind !== "recurringActivities") ||
      isUndone(one)
    ) {
      continue;
    }
    const before = was[kind].get(row.id);
    if (
      before?.timeBlock === row.timeBlock &&
      before.length === row.length &&
      before.lastTimeBlock === row.lastTimeBlock
    ) {
      continue;
    }
    const day = blocksOf([...rows.timeBlocks.values()], row.program);
    const lastTimeBlock = lastBlockCovered(
      day.map(({ id }) => id),
      row
    );
    anyRows(rows, kind).set(row.id, { ...row, lastTimeBlock });
  }
}

/**
 * A second mark for the same thing and week is left out, unsaid, as today (CLOSE-1.1): what was
 * marked before the change counts, even when this change takes that mark away.
 */
function withoutSecondMarks(change: SetupChange, was: Rows): SetupChange {
  const added = change.rows.flatMap((one) =>
    one.do === "add" && one.kind === "weekExceptions" ? [one.row] : []
  );
  const kept = new Set<object>(
    marksToAdd([...was.weekExceptions.values()], added)
  );
  return {
    ...change,
    rows: change.rows.filter(
      (one) =>
        one.do !== "add" || one.kind !== "weekExceptions" || kept.has(one.row)
    )
  };
}

/**
 * One row for each division or group a recurring activity or an elective set is for: a second is
 * left out, unsaid, as today (Apex `SetTimeWho.rowsFor`).
 */
function withoutSecondWho(change: SetupChange, was: Rows): SetupChange {
  const nameOf = (row: RowOf<"whoRows">): string =>
    JSON.stringify([
      row.recurringActivity,
      row.electiveSet,
      row.division,
      row.group
    ]);
  const touched = new Set(
    change.rows.flatMap((one) =>
      one.kind !== "whoRows" ? [] : [one.do === "delete" ? one.id : one.row.id]
    )
  );
  const first = new Map(
    [...was.whoRows.values()]
      .filter(({ id }) => !touched.has(id))
      .map((row) => [nameOf(row), row.id])
  );
  return {
    ...change,
    rows: change.rows.flatMap((one): RowChange[] => {
      if (one.do === "delete" || one.kind !== "whoRows") {
        return [one];
      }
      const { id } = one.row;
      const name = nameOf(one.row);
      const same = first.get(name) ?? id;
      first.set(name, same);
      if (same === id) {
        return [one];
      }
      return one.do === "add" ? [] : [{ do: "delete", kind: "whoRows", id }];
    })
  };
}

/**
 * Camp words as the core would keep them: tidied, or taken away where what was typed is Shoresh's
 * own word (CORE-1.34 to 1.37).
 */
function withWordsAsKept(
  change: SetupChange,
  words: () => CampWordsNow
): Answer<SetupChange> {
  const sent = campWordsSent(change);
  if (sent.length === 0) {
    return { answer: change };
  }
  const unknown = sent.find(({ term }) => !words().isTerm(term));
  if (unknown !== undefined) {
    return refused("noSuchTerm", { kind: "campWords", id: unknown.term });
  }
  const asKept = words().asKept(sent);
  if ("failure" in asKept) {
    return asKept;
  }
  const kept = new Map(asKept.answer.map((word) => [word.term, word]));
  return {
    answer: {
      ...change,
      rows: change.rows.flatMap((one): RowChange[] => {
        if (one.do === "delete" || one.kind !== "campWords") {
          return [one];
        }
        const { term } = one.row;
        const row = kept.get(term);
        if (row !== undefined) {
          return [{ ...one, row }];
        }
        return one.do === "add"
          ? []
          : [{ do: "delete", kind: "campWords", id: term }];
      })
    }
  };
}

/** The camp words a change adds or changes: the core is asked about them. */
export function campWordsSent({ rows }: SetupChange): CampWord[] {
  return rows.flatMap((one) =>
    one.do !== "delete" && one.kind === "campWords" ? [one.row] : []
  );
}

const NEEDS_IT_THERE: Readonly<Record<SentChange["do"], boolean>> = {
  add: false,
  copy: false,
  bringBack: false,
  change: true,
  putBack: true
};
/** Whether an Undo sent it: what a person's own change would redo is kept as sent. */
const isUndone = ({ do: how }: SentChange): boolean =>
  how === "putBack" || how === "bringBack";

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
    const isThere = held.has(id);
    if (NEEDS_IT_THERE[change.do] !== isThere) {
      return refused(isThere ? "alreadyThere" : "noSuchRow", about);
    }
    held.set(id, { ...filledIn(change, rows) });
  }
  return null;
}

/**
 * Takes out every row that goes with one no longer there, and blanks a link that may point at none.
 * Once through is enough: `LINKS` has each kind after the kinds it points at.
 */
function takeWhatGoes(was: Rows, rows: Rows): void {
  for (const { from, field, to, onDelete } of LINKS) {
    if (onDelete === "refuses") {
      continue;
    }
    for (const [id, row] of anyRows(rows, from)) {
      const target = row[field];
      if (
        typeof target !== "string" ||
        anyRows(rows, to).has(target) ||
        !anyRows(was, to).has(target)
      ) {
        continue;
      }
      if (onDelete === "goes") {
        anyRows(rows, from).delete(id);
      } else {
        anyRows(rows, from).set(id, { ...row, [field]: null });
      }
    }
  }
  // A set with no time has no last one either.
  for (const [id, set] of rows.electiveSets) {
    if (set.timeBlock === null && set.lastTimeBlock !== null) {
      rows.electiveSets.set(id, { ...set, lastTimeBlock: null });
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

/**
 * Whether what an Undo puts back would end at a time block of another program. One that now comes
 * before where it starts is put back all the same, as today, and setup shows the note that its time
 * blocks changed.
 */
function endsElsewhere(change: SentChange, rows: Rows): boolean {
  return (
    isUndone(change) &&
    (change.kind === "fixedActivities" ||
      change.kind === "recurringActivities") &&
    change.row.lastTimeBlock !== null &&
    rows.timeBlocks.get(change.row.lastTimeBlock)?.program !==
      change.row.program
  );
}

/** Why one row sent can't be, whatever its kind's own rules say. */
function misplaced(change: SentChange, was: Rows, rows: Rows): Refused {
  const { kind, row } = change;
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
  // Deleted in the same change: said, not quietly left with none.
  const blanked = LINKS.find(
    ({ from, field, to, onDelete }) =>
      from === kind &&
      onDelete === "blanks" &&
      typeof fields[field] === "string" &&
      !anyRows(rows, to).has(fields[field])
  );
  if (blanked !== undefined) {
    return refused("linkToNothing", { ...about, link: blanked.field });
  }
  if (endsElsewhere(change, rows)) {
    return refused("endsElsewhere", { ...about, link: "lastTimeBlock" });
  }
  const before = anyRows(was, kind).get(id);
  if (before === undefined) {
    return null;
  }
  const moved = LINKS.find(
    ({ from, field, partOf }) =>
      from === kind && partOf === true && before[field] !== fields[field]
  );
  return moved === undefined
    ? null
    : refused("cantMove", { ...about, link: moved.field });
}

/**
 * Why a row can't be kept as it is: something in it is no value of its field. The rules have said
 * what they have to say by now, so this is only what they let by.
 */
function unkeepable({ kind, row }: SentChange, rows: Rows): Refused {
  const id = keyOf(kind, row);
  const read = readAs<unknown>(rowKinds[kind], anyRows(rows, kind).get(id));
  return "answer" in read || read.failure.kind !== "refused"
    ? null
    : refused(read.failure.problem.says, {
        kind,
        id,
        field: read.failure.problem.field ?? ""
      });
}

const said = (why: RowRefused | null): Refused =>
  why === null ? null : refused("notAllowed", { ...why });

export function planChange(
  from: PlanFrom,
  asked: SetupChange
): Answer<Planned> {
  const was = rowsOf(from.now, from.campWords);
  const rows = rowsOf(from.now, from.campWords);
  const first = refusedAtOnce(
    sentIn(asked),
    from.campWords,
    from.otherSeasons,
    from.words
  );
  if (first !== null) {
    return refused("notAllowed", { ...first });
  }
  const worded = withWordsAsKept(
    withoutSecondWho(withoutSecondMarks(asked, was), was),
    from.words
  );
  if ("failure" in worded) {
    return worded;
  }
  const change = worded.answer;
  const unapplied = apply(change, rows);
  if (unapplied !== null) {
    return unapplied;
  }
  if (from.now !== null && rows.seasons.size === 0) {
    return { answer: { next: null, weeksFollowed: null } };
  }
  const sent = sentIn(change);
  fillInLastBlocks(sent, was, rows);
  takeWhatGoes(was, rows);
  takeEmptyHolders(rows);
  const next = setupOf(rows);
  if (next === null) {
    return refused("noSuchSeason", { season: change.season });
  }
  const idsSent = (of: Kind): Set<string> =>
    new Set(
      sent.flatMap(({ kind, row }) => (kind === of ? [keyOf(kind, row)] : []))
    );
  const problem =
    firstOf(sent, (row) => misplaced(row, was, rows)) ??
    brokenLink(was, rows) ??
    said(
      refusedByRule(sent, {
        otherSeasons: from.otherSeasons,
        was: from.now,
        next,
        whoSent: idsSent("whoRows"),
        keepRainPlans: new Set(
          sent.flatMap((one) =>
            (one.do === "copy" && from.now === null) ||
            (isUndone(one) && one.kind === "activities")
              ? [one.row.id]
              : []
          )
        ),
        words: from.words
      })
    ) ??
    wrongHolder(rows, idsSent("groups")) ??
    firstOf(sent, (row) => unkeepable(row, rows));
  return problem ?? followed(sent, was, next, from);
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

const sentIn = ({ rows }: SetupChange): SentChange[] =>
  rows.filter((row) => row.do !== "delete");

/** The program whose days this change changes, unless it writes the weeks itself (WEEK-2.7). */
function programWithNewDays(
  sent: readonly SentChange[],
  was: Rows
): string | null {
  if (sent.some(({ kind }) => kind === "weeks")) {
    return null;
  }
  for (const { kind, row } of sent) {
    const days = kind === "programs" ? was.programs.get(row.id)?.days : null;
    if (
      kind === "programs" &&
      days != null &&
      WEEKDAYS.some((day) => days.includes(day) !== row.days.includes(day))
    ) {
      return row.id;
    }
  }
  return null;
}

/**
 * The setup with its weeks on a program's new days. They are saved with the days or not at all: a
 * week that can't be saved refuses the days too, saying so before why (`WeeksFollowSave`).
 */
function followed(
  sent: readonly SentChange[],
  was: Rows,
  next: SeasonSetup,
  { scheduled, words }: PlanFrom
): Answer<Planned> {
  const program = programWithNewDays(sent, was);
  const weeksFollowed =
    program === null
      ? null
      : weeksFollow(next.season, next.weeks, next.programs, scheduled);
  if (
    program === null ||
    weeksFollowed === null ||
    !("moved" in weeksFollowed)
  ) {
    return { answer: { next, weeksFollowed } };
  }
  const to = new Map(weeksFollowed.moved.map((week) => [week.week, week]));
  const weeks = next.weeks.map((week) => {
    const { startDate, endDate } = to.get(week.id) ?? week;
    return { ...week, startDate, endDate };
  });
  for (const week of weeks.filter(({ id }) => to.has(id))) {
    const others = weeks.filter(({ id }) => id !== week.id);
    const why = weekRefusal(week, others, words().words, week.name);
    if (why !== null) {
      return refused("notAllowed", {
        kind: "programs",
        id: program,
        words: weeksCouldNotFollow(why, words().words)
      });
    }
  }
  return { answer: { next: { ...next, weeks }, weeksFollowed } };
}
