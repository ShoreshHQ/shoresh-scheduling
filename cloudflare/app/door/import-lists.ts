/**
 * Saves a list imported on a setup screen (Apex ImportListSaves): the rows it adds and the fields the
 * person chose to change, the answers they gave, and what Undo needs, all in one step or none of it.
 */
import type { CampInTab } from "./camp.ts";
import { refusalFromServer } from "./errors.ts";
import { answersKept, rememberedIn } from "./import-answers.ts";
import {
  changedSince,
  Keys,
  rowsOfKind,
  type Planned
} from "./import-entry.ts";
import { LIST_ORDER, NOT_KEPT_YET, type ListTerm } from "./import-kinds.ts";
import { importsOf, keptImport, recordOf } from "./import-log.ts";
import {
  planIn,
  unreadable,
  type Entry,
  type ImportPlan
} from "./import-plan.ts";
import { followDays } from "./import-weeks.ts";
import { isMarked, itemOf } from "./import-marks.ts";
import {
  hasWho,
  rowsFor,
  targetsOf,
  whoRowsIn,
  whoTerm,
  type Owner
} from "./import-who.ts";
import { Writer } from "./import-writer.ts";
import { changing, newId, type Whole } from "./setup-edit.ts";
import { Draft } from "./setup-draft.ts";
import { fullSetup, type FullSetup } from "./setup-rows.ts";
import { printOf } from "../../../screens/records/setup-store.ts";
import type { Words } from "./words.ts";

/** ImportSetupSaves.Result: what the screen says was done. */
export interface ImportSaved {
  readonly added: Readonly<Record<string, number>>;
  readonly changed: Readonly<Record<string, number>>;
  readonly removed: Readonly<Record<string, number>>;
  readonly leftAsIs: readonly string[];
  readonly openNotKept: number;
  readonly importId: string;
  readonly weeksFollowed: string | null;
  readonly seeded: null;
}

const TOO_LONG =
  "This list is too long to be undone later, so nothing was saved. Split it into two files and import each one.";

/** All a review reads: the setup, the camp's answers, and which imports there are. */
const reviewed = (camp: CampInTab, now: FullSetup): string =>
  JSON.stringify([
    now,
    rememberedIn(camp),
    importsOf(camp).map(({ id, undoneAt }) => [id, undoneAt])
  ]);

/** The stamp of the setup as it is, which a review's save sends back (AgentImportStamp). */
export const stampNow = async (camp: CampInTab): Promise<string> =>
  printOf(reviewed(camp, fullSetup(await camp.setup(), camp)));

const quoted = (name: unknown): string => `“${String(name)}”`;
const MOST_NAMES = 6;
/** Refuses a list with a kind of row this copy can't keep yet, naming each, so it can be left out. */
function refuseNotKept({ records }: ImportPlan, words: Words): void {
  const kinds = NOT_KEPT_YET.filter((term) =>
    records.some(({ kind }) => kind === term)
  );
  if (kinds.length === 0) {
    return;
  }
  const names = records
    .filter(({ kind }) => kinds.some((term) => term === kind))
    .map(({ fields }) => quoted(fields["Name"] ?? ""));
  const more = names.length - MOST_NAMES;
  throw refusalFromServer(
    `Nothing was saved: this copy can't keep ${kinds.map((term) => words.pIn(term)).join(" or ")} yet. Leave out ${names.slice(0, MOST_NAMES).join(", ")}${more > 0 ? ` and ${String(more)} more` : ""}, and save again.`
  );
}

function byKind(records: readonly Entry[]): Map<ListTerm, Entry[]> {
  const kinds = new Map<ListTerm, Entry[]>();
  for (const entry of records) {
    const term = LIST_ORDER.find((one) => one === entry.kind);
    if (term === undefined) {
      throw unreadable();
    }
    kinds.set(term, [...(kinds.get(term) ?? []), entry]);
  }
  return kinds;
}

/** A save under way: setup as it leaves it, what its keys name, and what is said of it. */
interface Saving {
  readonly draft: Draft;
  readonly keys: Keys;
  readonly writer: Writer;
}

/** Who each is for: a new one's rows are the import's own, an older one's list is replaced. */
function saveWho(
  { draft, keys, writer }: Saving,
  owner: Owner,
  { entry, was }: Planned
): void {
  if (entry.who === null) {
    return;
  }
  const targets = [
    ...new Set(
      entry.who.map((key) => {
        const target = keys.of(key, "Division", "Group");
        if (target === null) {
          throw unreadable();
        }
        return target;
      })
    )
  ].sort();
  const term = whoTerm(owner);
  const rows = rowsFor(draft, owner, was.id, targets);
  if (entry.id === null) {
    rows.forEach((row) => {
      writer.add(term, { id: newId() }, row);
    });
    return;
  }
  const old = whoRowsIn(draft, owner, was.id);
  writer.changeWho({
    term: owner,
    id: was.id,
    name: String(was["name"]),
    before: targetsOf(old),
    after: targets
  });
  old.forEach(({ id }) => {
    draft.takeOut(term, id);
  });
  rows.forEach((row) => draft.put(term, { ...row, id: newId() }));
}

function saveRows(saving: Saving, term: ListTerm, entries: Entry[]): void {
  const { draft, keys, writer } = saving;
  const planned = rowsOfKind(term, entries, draft, keys);
  for (const { entry, was, wrote } of planned) {
    if (entry.id === null) {
      writer.add(term, was, wrote);
    } else if (Object.keys(wrote).length > 0) {
      writer.change(term, was, wrote);
    }
  }
  if (hasWho(term)) {
    planned.forEach((one) => {
      saveWho(saving, term, one);
    });
  }
}

/** The rows of a kind that is only added or taken out, by the ids of the ones to take out. */
function takenOut(
  { draft }: Saving,
  term: ListTerm,
  entries: readonly Entry[]
): Whole[] {
  return [...new Set(entries.map(({ id }) => id))].map((id) => {
    const row = draft.row(term, id);
    if (row === undefined) {
      throw unreadable();
    }
    return row;
  });
}

/** The weeks an item is off: a mark for each it is newly off, and none for one it is back on. */
function saveWeeksOff(saving: Saving, entries: readonly Entry[]): void {
  const { draft, keys, writer } = saving;
  const [back, off] = parted(entries);
  for (const { was, wrote } of rowsOfKind("WeekException", off, draft, keys)) {
    const mark = { ...was, ...wrote };
    if (!isMarked(draft, mark)) {
      writer.add("WeekException", was, wrote);
    }
  }
  for (const mark of takenOut(saving, "WeekException", back)) {
    const item = itemOf(draft, mark);
    const week = draft.row("Week", mark["week"]);
    writer.takeOut(
      "WeekException",
      mark,
      `${String(item?.row["name"])} (${String(week?.["name"])})`
    );
    if (item !== undefined) {
      writer.countChanged(item.term, item.row.id);
    }
  }
}

/** When an activity can't run: its boxes taken off, then those put back. */
function saveOffTimes(saving: Saving, entries: readonly Entry[]): void {
  const { draft, keys, writer } = saving;
  const [back, off] = parted(entries);
  for (const { was, wrote } of rowsOfKind(
    "ActivityOffTime",
    off,
    draft,
    keys
  )) {
    writer.add("ActivityOffTime", was, wrote);
    writer.countChanged("Activity", String(wrote["activity"]));
  }
  for (const row of takenOut(saving, "ActivityOffTime", back)) {
    const activity = draft.row("Activity", row["activity"]);
    writer.takeOut("ActivityOffTime", row, String(activity?.["name"]));
    writer.countRemoved("ActivityOffTime");
    writer.countChanged("Activity", String(row["activity"]));
  }
}
const parted = (entries: readonly Entry[]): [back: Entry[], off: Entry[]] => [
  entries.filter(({ isRemoved }) => isRemoved),
  entries.filter(({ isRemoved }) => !isRemoved)
];

function saveRecords(saving: Saving, records: readonly Entry[]): void {
  const kinds = byKind(records);
  for (const term of LIST_ORDER) {
    const entries = kinds.get(term) ?? [];
    if (term === "WeekException") {
      saveWeeksOff(saving, entries);
    } else if (term === "ActivityOffTime") {
      saveOffTimes(saving, entries);
    } else {
      saveRows(saving, term, entries);
    }
  }
}

export async function saveList(
  camp: CampInTab,
  clock: () => Date,
  sent: unknown
): Promise<ImportSaved> {
  const plan = planIn(sent);
  const read = reviewed(camp, fullSetup(await camp.setup(), camp));
  const isAsSeen = (await printOf(read)) === plan.seen;
  const { answer } = await changing(camp, ({ now, built, words, edit }) => {
    if (plan.seasonId !== now.season.id) {
      throw refusalFromServer(
        "That season was not found, or you do not have access to it."
      );
    }
    refuseNotKept(plan, words);
    // As the review read it, and nothing changed while this waited its turn.
    if (!isAsSeen || reviewed(camp, now) !== read) {
      throw changedSince();
    }
    const draft = new Draft(now);
    const writer = new Writer(draft);
    saveRecords({ draft, keys: new Keys(draft, words), writer }, plan.records);
    const weeksFollowed = followDays(
      writer,
      [...built, ...camp.kept("schedules")],
      words
    );
    const record = recordOf(
      camp,
      {
        files: plan.files,
        createdAt: clock().toISOString(),
        made: writer.made,
        changed: writer.changes
      },
      TOO_LONG
    );
    draft.into(edit, words);
    edit.beside.push(keptImport(record), ...answersKept(camp, plan, clock));
    const { added, changed, removed } = writer;
    return {
      added,
      changed,
      removed,
      leftAsIs: [],
      openNotKept: 0,
      importId: record.id,
      weeksFollowed,
      seeded: null
    };
  });
  return answer;
}
