/**
 * Saves a list imported on a setup screen (Apex ImportListSaves): the rows it adds and the fields the
 * person chose to change, the answers they gave, and what Undo needs, all in one step or none of it.
 */
import type { About, CampInTab, KeptWeek } from "../shared/camp.ts";
import { refusalFromServer } from "../shared/errors.ts";
import { wordRows, wordsSaved, type Saves } from "../shared/camp-words.ts";
import { answersKept, rememberedIn } from "./import-answers.ts";
import {
  changedSince,
  Keys,
  rowsOfKind,
  type Planned
} from "./import-entry.ts";
import { LIST_ORDER, WORKSHEET_ORDER, type SavedTerm } from "./import-kinds.ts";
import {
  importsOf,
  keptImport,
  recordOf,
  type Imported
} from "./import-log.ts";
import { filesKept } from "./import-files.ts";
import { leftBy, untouchedIn } from "./import-standing.ts";
import {
  planIn,
  unreadable,
  type Entry,
  type ImportPlan
} from "./import-plan.ts";
import { askerOf } from "../shared/learned-core.ts";
import { fillWeeks, followDays } from "./import-weeks.ts";
import { isMarked, itemOf } from "./import-marks.ts";
import {
  hasWho,
  rowsFor,
  targetsOf,
  whoRowsIn,
  whoTerm,
  type Owner
} from "./import-who.ts";
import { Writer, type Saving } from "./import-writer.ts";
import { changing, newId, type Whole } from "../shared/setup-edit.ts";
import { Draft } from "../shared/setup-draft.ts";
import { specialDayStart, type Seeded } from "../special/special-start.ts";
import { fullSetup, type FullSetup } from "../shared/setup-rows.ts";
import { printOf } from "../../../../screens/records/setup-store.ts";
import { schedulesIn } from "./import-versions.ts";

/** ImportSetupSaves.Result: what the screen says was done. */
export interface ImportSaved {
  readonly added: Readonly<Record<string, number>>;
  readonly changed: Readonly<Record<string, number>>;
  readonly removed: Readonly<Record<string, number>>;
  readonly leftAsIs: readonly string[];
  readonly openNotKept: number;
  readonly importId: string;
  readonly weeksFollowed: string | null;
  /** What new special days started from; none when it added none. */
  readonly seeded: Seeded | null;
}

const NO_WORDS: Saves = { added: [], changed: [], removed: [] };

/** The season's weeks that are built or changed by hand. */
export async function weeksIn(
  camp: CampInTab,
  season: unknown
): Promise<KeptWeek[]> {
  const { id } = (await camp.setup(season)).season;
  return (await camp.weeks()).filter((one) => one.season === id);
}

/** All a review reads: the setup, the camp's answers, and which imports there are. */
const reviewed = (camp: CampInTab, now: FullSetup): string =>
  JSON.stringify([
    now,
    rememberedIn(camp),
    importsOf(camp, now.season.id).map(({ id, undoneAt }) => [id, undoneAt])
  ]);

/** And for last year's files, every schedule: which weeks and cells there are (withSchedules). */
export const reviewedLastYear = (
  camp: CampInTab,
  now: FullSetup,
  built: readonly KeptWeek[]
): string =>
  JSON.stringify([reviewed(camp, now), built, schedulesIn(camp, now)]);

/** The stamp of the setup as it is, which a review's save sends back (AgentImportStamp). */
export const stampNow = async (
  camp: CampInTab,
  season: unknown
): Promise<string> =>
  printOf(reviewed(camp, fullSetup(await camp.setup(season), camp)));
export const stampLastYear = async (
  camp: CampInTab,
  season: unknown
): Promise<string> =>
  printOf(
    reviewedLastYear(
      camp,
      fullSetup(await camp.setup(season), camp),
      await weeksIn(camp, season)
    )
  );

/** An import is into the season this copy holds, and no other. */
export const seasonOf = ({
  seasonId
}: Pick<ImportPlan, "seasonId">): About => ({
  // None sent is a season not found, never the one the screens open on.
  of: seasonId === "" ? "none" : seasonId,
  gone: refusalFromServer(
    "That season was not found, or you do not have access to it."
  )
});

/** An import's record, with all its Undo needs, or its refusal when that is too much to keep. */
export function recorded(
  camp: CampInTab,
  { draft, made, changes }: Pick<Writer, "draft" | "made" | "changes">,
  untouched: ReadonlySet<string>,
  {
    tooBig,
    ...more
  }: Pick<Imported, "files" | "createdAt" | "versions" | "open"> & {
    readonly tooBig: string;
  }
): Imported {
  return recordOf(
    camp,
    {
      ...more,
      season: draft.now.season.id,
      made,
      changed: changes,
      left: leftBy(draft, made, untouched)
    },
    tooBig
  );
}

function byKind(
  records: readonly Entry[],
  order: readonly SavedTerm[]
): Map<SavedTerm, Entry[]> {
  const kinds = new Map<SavedTerm, Entry[]>();
  for (const entry of records) {
    const term = order.find((one) => one === entry.kind);
    if (term === undefined) {
      throw unreadable();
    }
    kinds.set(term, [...(kinds.get(term) ?? []), entry]);
  }
  return kinds;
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

function saveRows(saving: Saving, term: SavedTerm, entries: Entry[]): void {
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
  term: SavedTerm,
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

/** Special days: each new one starts from the regular day, as one added by hand (SPECIAL-2.6). */
async function saveSpecialDays(
  camp: CampInTab,
  { draft, keys, writer }: Saving,
  entries: readonly Entry[]
): Promise<Seeded | null> {
  const start = entries.some(({ id }) => id === null)
    ? await specialDayStart(camp, draft.asSetup())
    : null;
  for (const one of rowsOfKind("SpecialDay", entries, draft, keys)) {
    if (one.entry.id === null) {
      const plan = start?.plan ?? null;
      writer.add("SpecialDay", { ...one.was, plan }, one.wrote);
    } else {
      writer.change("SpecialDay", one.was, one.wrote);
    }
  }
  return start?.seeded ?? null;
}

/** Saves them, and says what new special days started from. */
async function saveRecords(
  camp: CampInTab,
  saving: Saving,
  records: readonly Entry[],
  order: readonly SavedTerm[]
): Promise<Seeded | null> {
  const kinds = byKind(records, order);
  let seeded: Seeded | null = null;
  for (const term of order) {
    const entries = kinds.get(term) ?? [];
    if (term === "WeekException") {
      saveWeeksOff(saving, entries);
    } else if (term === "ActivityOffTime") {
      saveOffTimes(saving, entries);
    } else if (term === "SpecialDay") {
      seeded = await saveSpecialDays(camp, saving, entries);
    } else {
      saveRows(saving, term, entries);
    }
  }
  return seeded;
}

const HOW = {
  list: {
    order: LIST_ORDER,
    tooBig:
      "This list is too long to be undone later, so nothing was saved. Split it into two files and import each one."
  },
  worksheet: {
    order: WORKSHEET_ORDER,
    tooBig:
      "This worksheet is too big to be undone later, so nothing was saved. Import its sheets on their own screens."
  }
} as const;

/** Saves a setup screen's list, or on Roots a camp worksheet, which also has weeks and camp words. */
export async function saveList(
  camp: CampInTab,
  clock: () => Date,
  sent: unknown,
  which: keyof typeof HOW = "list"
): Promise<ImportSaved> {
  const { order, tooBig } = HOW[which];
  const plan = planIn(sent);
  const about = seasonOf(plan);
  const reviewedNow = fullSetup(await camp.setup(about.of, about.gone), camp);
  const read = reviewed(camp, reviewedNow);
  const isAsSeen = (await printOf(read)) === plan.seen;
  const campWords =
    which === "worksheet" && isAsSeen && plan.campWords.length > 0
      ? await wordsSaved(askerOf(camp), reviewedNow.campWords, plan.campWords)
      : NO_WORDS;
  const { answer } = await changing(
    camp,
    about,
    async ({ now, weeks, words, edit }) => {
      // As the review read it, and nothing changed while this waited its turn.
      if (!isAsSeen || reviewed(camp, now) !== read) {
        throw changedSince();
      }
      const draft = new Draft(now);
      const untouched = untouchedIn(camp, draft);
      const writer = new Writer(draft);
      const saving = { draft, keys: new Keys(draft, words), writer };
      if (which === "worksheet") {
        fillWeeks(saving, plan.fillWeeks, words);
      }
      const seeded = await saveRecords(camp, saving, plan.records, order);
      writer.saveWords(campWords, now.campWords);
      const weeksFollowed = followDays(
        writer,
        [...weeks, ...schedulesIn(camp, now)],
        words
      );
      const record = recorded(camp, writer, untouched, {
        files: plan.files,
        createdAt: clock().toISOString(),
        versions: [],
        open: [],
        tooBig
      });
      draft.into(edit, words);
      edit.rows.push(...wordRows(campWords));
      edit.beside.push(
        keptImport(record),
        ...filesKept(camp, now.season.id),
        ...answersKept(camp, plan, clock)
      );
      const { added, changed, removed } = writer;
      return {
        added,
        changed,
        removed,
        leftAsIs: [],
        openNotKept: 0,
        importId: record.id,
        weeksFollowed,
        seeded
      };
    }
  );
  return answer;
}
