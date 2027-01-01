/**
 * A setup table's row, saved: added, or changed only where it is still as the person saw it (Apex
 * RowSaves, SeenSaves, ScreenSaves), with what a screen sends beside it (ScreenSaveExtras).
 */
import { FIELD, OBJECT } from "c/schema";
import { setupKind } from "c/setupKinds";
import { locationTypeRefusal } from "../../../../screens/setup/locations.ts";
import type { Sent } from "../shared/calls.ts";
import type { CampInTab } from "../shared/camp.ts";
import {
  changedFromServer,
  refusalFromServer,
  refuseTheRest,
  shownAfter
} from "../shared/errors.ts";
import type { DoneUnshown } from "../../../../screens/records/failure.ts";
import { nameCamp, newSeason } from "./seasons.ts";
import {
  asRecord,
  changesIn,
  comparable,
  keptFields,
  named,
  termOf,
  type Row,
  type Term
} from "../shared/fields.ts";
import { specialDayStart } from "../special/special-start.ts";
import { SEASON_STATUS } from "../shared/translate.ts";
import {
  blankRow,
  cantSave,
  changing,
  found,
  idsIn,
  newId,
  notFound,
  rowsOf,
  sameIds,
  whoIn,
  whoNow,
  whoRowsOf,
  type Now,
  type Whole
} from "../shared/setup-edit.ts";

/** What a save answers: its id, or what someone else changed since (RowSaves.Result). */
export type Saved = Row & { readonly id: string | null };

/** A record as a screen sends it, once it is one the screens may save. */
interface Record_ {
  readonly term: Term;
  readonly id: string | null;
  readonly fields: Row;
}

function recordIn(sent: unknown): Record_ {
  if (typeof sent !== "object" || sent === null) {
    throw cantSave();
  }
  const { sobjectType, Id: id, ...fields } = sent as Row;
  const kind = setupKind(sobjectType);
  const term = termOf(sobjectType);
  if (kind === undefined) {
    throw cantSave();
  }
  if (term === undefined) {
    throw refusalFromServer("This copy can't save that yet.");
  }
  const shown = new Set([
    ...(kind.named ? ["Name"] : []),
    kind.order,
    ...kind.saves,
    ...(typeof id === "string" ? [] : [kind.parent])
  ]);
  if (Object.keys(fields).some((name) => !shown.has(name))) {
    throw refusalFromServer("These screens can't change that.");
  }
  const status = named(FIELD, "Season", "Status");
  refuseTheRest(fields, [
    kind.parent ?? "",
    ...keptFields(term),
    ...(fields[status] === SEASON_STATUS ? [status] : [])
  ]);
  return { term, id: typeof id === "string" ? id : null, fields };
}

/** What a new row is made under, by the field that says so: a group in no division, its program. */
const parentOf = ({ term, fields }: Record_): unknown =>
  fields[setupKind(OBJECT[term])?.parent ?? ""];
const nameOf = ({ fields }: Record_): string =>
  typeof fields["Name"] === "string" ? fields["Name"] : "";

const same = (term: Term, api: string, one: unknown, other: unknown): boolean =>
  comparable(term, api, one) === comparable(term, api, other);

/** What someone else changed of a row since it was seen, or null when this may be saved. */
export function changedByOthers(
  now: Now["now"],
  at: { readonly term: Term; readonly row: Whole },
  sent: Row,
  seen: Row,
  who: { readonly seen: unknown; readonly wanted: readonly string[] | null }
): Saved | null {
  const { term, row } = at;
  const theirs = asRecord(term, row);
  const compared = Object.keys(seen).filter(
    (name) =>
      name !== "Id" && name !== "sobjectType" && Object.hasOwn(sent, name)
  );
  const changed = compared.filter(
    (name) =>
      !same(term, name, seen[name], theirs[name]) &&
      !same(term, name, sent[name], theirs[name])
  );
  const whoIs = whoNow(now, at);
  const isTheirWho =
    Array.isArray(who.seen) &&
    !sameIds(idsIn(who.seen), whoIs) &&
    (who.wanted === null || !sameIds(who.wanted, whoIs));
  if (changed.length === 0 && !isTheirWho) {
    return null;
  }
  return {
    id: null,
    changed,
    theirs: Object.fromEntries(
      Object.entries(theirs).filter(
        ([name]) => name === "Id" || name === "Name" || compared.includes(name)
      )
    ),
    ...(isTheirWho && { theirWho: whoIs })
  };
}

const gone = (name: unknown): ReturnType<typeof refusalFromServer> =>
  refusalFromServer(
    typeof name === "string"
      ? `"${name}" was deleted by someone else.`
      : "This was deleted by someone else."
  );

/** What a screen sends beside a row, each only about that row (RowExtras). */
interface Extras {
  readonly weeksOff: readonly string[];
  readonly weeksBackOn: readonly string[];
  readonly who: readonly string[] | null;
  readonly seenWho: unknown;
  readonly noDivisionProgram: string | null;
  readonly around: readonly Piece[];
}
interface Piece {
  readonly target?: string | null;
  readonly timeBlock?: string | null;
  readonly length?: number | null;
  readonly seenName?: string | null;
  readonly seenTimeBlock?: string | null;
  readonly seenLength?: number | null;
}
const listIn = (sent: unknown): readonly Row[] =>
  Array.isArray(sent) ? (sent as readonly Row[]) : [];

function extrasIn(sent: unknown, id: string | null): Extras {
  const extras = (sent ?? {}) as Row;
  refuseTheRest(extras, [
    "weeksOff",
    "weeksBackOn",
    "who",
    "seenWho",
    "noDivisionProgram",
    "around"
  ]);
  const weeksOff = listIn(extras["weeksOff"]);
  const who = listIn(extras["who"]);
  const isThisRow = ({ target, row }: Row): boolean =>
    id === null
      ? (target ?? null) === null && row === 0
      : target === id && (row ?? null) === null;
  const weeksBackOn = idsIn(extras["weeksBackOn"]);
  if (
    ![...weeksOff, ...who].every(isThisRow) ||
    (id === null && weeksBackOn.length > 0)
  ) {
    throw cantSave();
  }
  const program = extras["noDivisionProgram"];
  return {
    weeksOff: idsIn(weeksOff.map(({ week }) => week)),
    weeksBackOn,
    who: who[0] === undefined ? null : idsIn(who[0]["targets"]),
    seenWho: extras["seenWho"],
    noDivisionProgram: typeof program === "string" ? program : null,
    around: listIn(extras["around"])
  };
}

/** Which weeks it doesn't run in, by the field of a mark that points at it. */
const MARKED: Partial<Record<Term, string>> = {
  Group: "group",
  Activity: "activity",
  Location: "location",
  FixedActivity: "fixedActivity",
  RecurringActivity: "recurringActivity"
};
const NO_MARK = {
  activity: null,
  location: null,
  group: null,
  fixedActivity: null,
  recurringActivity: null
};

function weekTicks(
  { now, edit }: Now,
  term: Term,
  id: string,
  { weeksOff, weeksBackOn }: Extras
): void {
  const field = MARKED[term];
  if (field === undefined) {
    if (weeksOff.length + weeksBackOn.length > 0) {
      throw refusalFromServer("These screens can't save week ticks for that.");
    }
    return;
  }
  for (const mark of now.weekExceptions.filter((one) =>
    weeksBackOn.includes(one.id)
  )) {
    if ((mark as Row)[field] !== id) {
      throw cantSave();
    }
    edit.delete("WeekException", mark.id);
  }
  for (const week of weeksOff) {
    edit.put("add", "WeekException", {
      ...NO_MARK,
      id: newId(),
      week,
      [field]: id
    });
  }
}

function whoItIsFor(
  { now, words, edit }: Now,
  term: Term,
  id: string,
  who: readonly string[] | null
): void {
  if (who === null) {
    return;
  }
  if (term !== "RecurringActivity" && term !== "ElectiveSet") {
    throw cantSave();
  }
  const its = {
    recurringActivity: term === "RecurringActivity" ? id : null,
    electiveSet: term === "ElectiveSet" ? id : null
  };
  const wanted = whoIn(now, who, () =>
    refusalFromServer(
      `Who it covers can only name ${words.pIn("Division")} and ${words.pIn("Group")}.`
    )
  );
  edit.replace(
    "Coverage",
    whoRowsOf(now, id),
    wanted.map((one) => ({ ...its, ...one }))
  );
}

const lengthOf = (length: number | null | undefined): number =>
  Math.max(length ?? 1, 1);

/**
 * The recurring activities a new fixed one is put in the middle of (SetTimeAround): each keeps its
 * first piece, and every other piece is a copy of it, for the same people and weeks.
 */
function splitAround(
  { now, edit }: Now,
  term: Term,
  pieces: readonly Piece[]
): void {
  if (pieces.length === 0) {
    return;
  }
  if (term !== "FixedActivity") {
    throw cantSave();
  }
  const byTarget = Map.groupBy(pieces, ({ target }) => target);
  for (const [target, runs] of byTarget) {
    const [first] = runs;
    if (
      typeof target !== "string" ||
      first === undefined ||
      runs.some(({ timeBlock }) => typeof timeBlock !== "string")
    ) {
      throw cantSave();
    }
    const item = now.recurringActivities.find(({ id }) => id === target);
    if (item === undefined) {
      const name = first.seenName ?? "";
      throw refusalFromServer(
        `${name.trim() === "" ? "That" : `"${name}"`} is no longer there. Nothing was saved. Reload the page.`
      );
    }
    if (
      item.timeBlock !== (first.seenTimeBlock ?? null) ||
      (item.length ?? 1) !== first.seenLength
    ) {
      throw changedFromServer(
        `"${item.name}" was changed by someone else since you saw it. Nothing was saved. Reload the page.`
      );
    }
    runs.forEach(({ timeBlock, length }, i) => {
      const id = i === 0 ? item.id : newId();
      edit.put(i === 0 ? "change" : "add", "RecurringActivity", {
        ...item,
        id,
        timeBlock,
        length: lengthOf(length)
      });
      if (i === 0) {
        return;
      }
      for (const row of whoRowsOf(now, item.id)) {
        edit.put("add", "Coverage", {
          ...row,
          id: newId(),
          recurringActivity: id
        });
      }
      for (const mark of now.weekExceptions.filter(
        ({ recurringActivity }) => recurringActivity === item.id
      )) {
        edit.put("add", "WeekException", {
          ...mark,
          id: newId(),
          recurringActivity: id
        });
      }
    });
  }
}

/**
 * A group in no division is alone in one of its own (NoDivisions). `program`: which program a group
 * with none is put in; an undo may instead name the holder it had, which went when it left.
 */
function heldAlone(
  { now, edit }: Now,
  row: Whole,
  program: string | null
): Whole {
  const { division } = row;
  const wasIn = now.divisions.find(
    ({ id }) => id === now.groups.find((one) => one.id === row.id)?.division
  );
  if (wasIn?.noDivision === true && division !== wasIn.id) {
    edit.letGo(wasIn.id);
  }
  const inProgram =
    division === null
      ? program
      : typeof division === "string" && now.goneHolders.has(division)
        ? (wasIn?.program ?? null)
        : null;
  if (inProgram === null) {
    return row;
  }
  const holder = blankRow("Division");
  edit.put("add", "Division", {
    ...holder,
    program: inProgram,
    name: row["name"],
    noDivision: true
  });
  return { ...row, division: holder.id };
}

/** The row sent with everything a new or changed row of its kind has, put in the edit. */
function putRow(
  at: Now,
  { term, id, fields }: Record_,
  noDivisionProgram: string | null,
  /** What Shoresh itself puts in it, beside what was sent. */
  more: Row | null = null
): string {
  const { now, words, edit } = at;
  const was =
    id === null
      ? blankRow(term)
      : rowsOf(now, term).find((one) => one.id === id);
  if (was === undefined) {
    throw notFound();
  }
  let row: Whole = { ...was, ...changesIn(term, fields, was), ...more };
  if (term === "LocationType") {
    row = { ...row, season: now.season.id };
  }
  if (term === "Group") {
    row = heldAlone(at, row, noDivisionProgram);
  }
  if (term === "LocationType") {
    const name = String(row["name"]);
    const others = now.locationTypes.filter((one) => one.id !== row.id);
    const why =
      name === ""
        ? "Something required is blank. Fill it in and save again."
        : locationTypeRefusal(
            name,
            others.map((one) => one.name),
            words,
            id === null ? undefined : String(was["name"])
          );
    if (why !== null) {
      throw refusalFromServer(why);
    }
  }
  const { locationType } = row;
  if (
    term === "Location" &&
    locationType !== null &&
    !now.locationTypes.some((one) => one.id === locationType)
  ) {
    throw notFound();
  }
  edit.put(id === null ? "add" : "change", term, row);
  return row.id;
}

export async function saveRow(
  camp: CampInTab,
  sent: Sent
): Promise<Saved | DoneUnshown> {
  refuseTheRest(sent, ["record", "seen", "extras"]);
  const record = recordIn(sent["record"]);
  const { term, id, fields } = record;
  const seen = (sent["seen"] ?? {}) as Row;
  const extras = extrasIn(sent["extras"], id);
  if (
    id !== null &&
    Object.keys(fields).some((name) => !Object.hasOwn(seen, name))
  ) {
    throw cantSave();
  }
  const about =
    id === null
      ? {
          of: parentOf(record) ?? extras.noDivisionProgram,
          named: nameOf(record)
        }
      : { of: id, gone: gone(fields["Name"] ?? seen["Name"]) };
  let weeksBefore: readonly { readonly id: string; readonly name: string }[] =
    [];
  const { answer, weeksFollowed } = await changing<Saved>(
    camp,
    about,
    async (at) => {
      weeksBefore = at.now.weeks;
      if (id !== null) {
        const there = found(at.now, id);
        if (there === null) {
          throw gone(fields["Name"] ?? seen["Name"]);
        }
        if (there.term !== term) {
          throw cantSave();
        }
        const theirs = changedByOthers(at.now, there, fields, seen, {
          seen: extras.seenWho,
          wanted: extras.who
        });
        if (theirs !== null) {
          return theirs;
        }
      }
      splitAround(at, term, extras.around);
      const start =
        term === "SpecialDay" && id === null
          ? await specialDayStart(camp, at.now)
          : null;
      const saved = putRow(
        at,
        record,
        extras.noDivisionProgram,
        start && { plan: start.plan }
      );
      weekTicks(at, term, saved, extras);
      whoItIsFor(at, term, saved, extras.who);
      return {
        id: saved,
        changed: [],
        ...(start !== null && { seeded: start.seeded })
      };
    }
  );
  const { id: kept } = answer;
  if (kept === null || weeksFollowed === null) {
    return answer;
  }
  const followedIn = (weeks: typeof weeksBefore): Saved => {
    const { said, ...followed } = weeksFollowed;
    return {
      ...answer,
      weeksFollowed: {
        said,
        moved: ("moved" in followed ? followed.moved : []).map(
          ({ week, ...dates }) => ({
            weekId: week,
            name: weeks.find((one) => one.id === week)?.name,
            ...dates
          })
        )
      }
    };
  };
  // A save of days renames no week, so the answer is whole without reading them back.
  return shownAfter(followedIn(weeksBefore), async () =>
    followedIn((await camp.setup(kept)).weeks)
  );
}

/** New rows only, all or none: one already there is saved with what was seen of it (SeenRequired). */
export async function saveRecords(
  camp: CampInTab,
  sent: Sent
): Promise<string[]> {
  refuseTheRest(sent, ["records"]);
  const [first, ...more] = listIn(sent["records"]);
  if (
    first !== undefined &&
    first["sobjectType"] === OBJECT["Camp"] &&
    more.length === 0
  ) {
    return [nameCamp(camp, first["Name"])];
  }
  const records = listIn(sent["records"]).map(recordIn);
  if (records.some(({ id }) => id !== null)) {
    throw cantSave();
  }
  const [one] = records;
  if (one?.term === "Season" && records.length === 1) {
    return [await newSeason(camp, changesIn("Season", one.fields, {}))];
  }
  const about = {
    of: one === undefined ? null : parentOf(one),
    named: one === undefined ? "" : nameOf(one)
  };
  const { answer } = await changing(camp, about, (at) =>
    records.map((one) => putRow(at, one, null))
  );
  return answer;
}
