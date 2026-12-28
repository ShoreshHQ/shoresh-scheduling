/**
 * A week changed by hand does what today's week editor does. The same made-up actions, one after
 * another and faster than they save, with someone else changing the week and saves going wrong, go to
 * today's own editor (lwc/weekEditor, through todays.ts) and to the new open week; after each, what
 * was sent, the week, its locks, Undo and Redo, the question asked and what is said are the same.
 *
 * Both keep their week in the stand-in for camp records (by-hand.ts): the server's half is held to its
 * own rules by the shared cases (by-hand-records.test.ts). What differs on purpose is in
 * docs/conversion/register.md, rows 160 to 167, and is left out or named here.
 */
import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import type {
  CampWeek,
  Day,
  HandEdit,
  Item,
  LockChange
} from "../../screens/records/records.ts";
import type { CellAt } from "../../screens/records/edited.ts";
import {
  marksIn,
  saysByHand,
  saysLocked,
  type Mark
} from "../../screens/records/slots.ts";
import { keyOf } from "../../screens/week/conflict.ts";
import type { HandAction } from "../../screens/week/open-week.ts";
import {
  CHUGIM,
  dayOf,
  handCamp,
  HandRecords,
  MONDAY,
  NO_ANSWER,
  rowsOf,
  TUESDAY
} from "./by-hand.ts";
import { Screen, until } from "./hand-screen.ts";
import { daysForToday, openedToday } from "./opened-today.ts";
import { LWC, todays, todaysCode, type Todays } from "./todays.ts";

interface Slot {
  readonly day: number;
  readonly group: number;
  readonly block: number;
}
interface TodaysRun {
  readonly day: string;
  readonly groupId: string;
  readonly blockIds: string[];
  readonly before: string[];
  readonly after: string[];
  readonly locksBefore: Mark[];
  readonly locksAfter?: Mark[];
  readonly items?: Item[];
}
interface GridCell {
  readonly key: string;
  readonly slot: Slot | null;
  readonly length?: number;
  readonly colSpan?: number | null;
}
type Picked =
  | { readonly kind: "activity" | "elective"; readonly id: string }
  | {
      readonly kind: "cell" | "resize";
      readonly slot: Slot;
      readonly key: string;
    };
/** Today's editor, as far as a person and its page use it here. */
interface Editor {
  terms: object;
  setup: object;
  weekName: string;
  locks: ReadonlySet<string>;
  dayIndex: number;
  saveRuns: (edits: { runs: TodaysRun[] }[]) => Promise<object>;
  dispatchEvent: (event: {
    type: string;
    detail?: { message?: string | null };
  }) => void;
  template: object;
  focusAfterQuestion: () => void;
  lockChosen: (keys: readonly string[]) => void;
  show: (draft: object, fresh: boolean) => void;
  announce: (text: string) => void;
  putDown: (what: Picked, cell: GridCell, at?: number) => void;
  removeAt: (slot: Slot) => void;
  handleClearCell: (event: { detail: { key: string } }) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  handleKeepTheirs: () => void;
  handleUseYours: () => void;
  editor: object | null;
  readonly editorOptions: readonly {
    kind: string;
    label: string;
    tag?: string;
  }[];
  readonly editGrid: { readonly cells: readonly GridCell[] };
  readonly draft: {
    readonly activities: readonly { readonly id: string }[];
    readonly schedule: { readonly days: ReturnType<typeof daysForToday> };
  };
  readonly liveLocks: ReadonlySet<string>;
  readonly queue: readonly object[];
  readonly history: Record<
    "undos" | "redos",
    readonly { readonly label: string }[]
  >;
  notice: string | null | undefined;
  readonly conflict:
    | {
        readonly rows: readonly {
          where: string;
          theirs: string;
          yours: string;
        }[];
      }
    | null
    | undefined;
}
interface LockOffer {
  readonly label: string;
  readonly change: {
    action: string;
    dateValue?: string;
    groupId?: string;
    blockId?: string;
  };
  readonly keys: readonly string[];
}
interface EditorCode {
  readonly WeekEditor: new () => Editor;
  readonly LOCK: string;
  readonly weekCells: (
    days: object,
    locked: ReadonlySet<string>,
    isAway: () => boolean
  ) => object;
  readonly lockChoices: (cells: object, where: object) => LockOffer[];
  readonly lockedText: (choice: LockOffer) => string;
}

const EDITOR = `
export { default as WeekEditor } from "${LWC}/weekEditor/weekEditor.js";
export { LOCK } from "c/generatedWeek";
export { weekCells, lockChoices, lockedText } from "${LWC}/generatedSchedule/locks.js";
`;

let today: Todays;
let code: EditorCode;
before(async () => {
  today = await todays();
  code = (await todaysCode(EDITOR)) as EditorCode;
});

/** The marks as today's screens hold them (c/scheduleViews): a lock's key, and beside it "|hand". */
function locksOf(days: readonly Day[]): Set<string> {
  return new Set(
    days.flatMap((day) =>
      day.groups.flatMap(({ id: group }, g) =>
        marksIn(day, g).flatMap((mark, b) => {
          const timeBlock = day.blocks[b]?.id ?? "";
          const key = keyOf({ date: day.date, group, timeBlock });
          return [
            ...(saysLocked(mark) ? [key] : []),
            ...(saysByHand(mark) ? [`${key}|hand`] : [])
          ];
        })
      )
    )
  );
}

/** A thing noted by its name alone: today's "S:Color War" is "S=Color War" in the records. */
const asNoted = (slot: string): string =>
  slot.replace(/^(\^?S):(Color War)$/, "$1=$2");

/** What today says of any activity setup no longer has; the new week names it (register row 167). */
const GONE = "That activity was not found. It may have been deleted.";

/** How many saves said so, in all the afternoons. */
let saidGone = 0;

/** Today's editor on a week, and the page around it. */
class TodaysScreen {
  readonly records: HandRecords;
  readonly editor: Editor;
  /** The week's `seen` as this page last had it. */
  seen: string;
  /** Every word said in this step, and ever: the page's error line too. */
  heard: string[] = [];
  readonly everHeard = new Set<string>();

  constructor(records: HandRecords) {
    this.records = records;
    this.seen = records.seen;
    const { terms, setup } = openedToday(today, records.week);
    this.editor = new code.WeekEditor();
    const { editor } = this;
    editor.terms = terms;
    editor.setup = setup;
    editor.weekName = records.week.week.name;
    // Where the keyboard goes next is the drawing's.
    editor.template = { querySelector: () => null };
    editor.focusAfterQuestion = () => undefined;
    const announce = editor.announce.bind(editor);
    editor.announce = (text) => {
      this.hear(text);
      announce(text);
    };
    editor.saveRuns = (edits) => this.#save(edits);
    editor.dispatchEvent = ({ type, detail }) => {
      if (type === "errorchange") {
        // A code to look a failure up by is Salesforce's.
        const words = detail?.message?.replace(/ For support: [\w-]+\./, "");
        this.hear(...(words === undefined ? [] : [words]));
      }
      if (type === "reload") {
        this.#show(false);
      }
    };
    this.#show(true);
  }

  hear(...words: string[]): void {
    this.heard.push(...words);
    words.forEach((one) => this.everHeard.add(one));
  }

  #show(fresh: boolean): void {
    const { week } = this.records;
    this.seen = this.records.seen;
    const { draft } = openedToday(today, week);
    this.editor.show(
      { ...draft, schedule: { days: daysForToday(week) }, away: [] },
      fresh
    );
    this.editor.locks = locksOf(week.schedule.days);
  }

  /** What the page and its server do with a save. */
  async #save(edits: { runs: TodaysRun[] }[]): Promise<object> {
    const { season, program, week } = this.records.week;
    const runs = edits.flatMap((edit) => edit.runs);
    const change: HandEdit = {
      what: "handEdit",
      season: season.id,
      program: program.id,
      week: week.id,
      seen: this.records.seen,
      runs: runs.map((run) => ({
        date: run.day,
        group: run.groupId,
        timeBlocks: run.blockIds,
        before: run.before.map(asNoted),
        after: run.after.map(asNoted),
        locked: run.locksBefore,
        leaves: run.locksAfter ?? null
      })),
      items: []
    };
    const reply = await this.records.save(change);
    if ("failure" in reply) {
      const { failure } = reply;
      if (failure.kind === "noAnswer") {
        throw new Error("no answer");
      }
      if (failure.kind === "refused") {
        // An activity setup no longer has: SlotRules.seasonActivity's sentence.
        const isGone = failure.problem.says === "notSetUp";
        saidGone += Number(isGone);
        return {
          status: "refused",
          message: isGone ? GONE : "It was refused."
        };
      }
    }
    const { days } = this.records.week.schedule;
    this.seen = this.records.seen;
    return {
      status: "saved",
      conflicts: "failure" in reply ? [{}] : [],
      marksFound:
        "failure" in reply
          ? []
          : reply.answer.marksFound.map(({ date, group, timeBlock, mark }) => ({
              dateValue: date,
              groupId: group,
              blockId: timeBlock,
              mark
            })),
      schedule: { days: daysForToday(this.records.week) },
      locks: [...locksOf(days)]
    };
  }

  cell({ day, group, block }: Slot): GridCell {
    this.editor.dayIndex = day;
    const cell = this.editor.editGrid.cells.find(
      ({ slot, length, colSpan }) =>
        slot !== null &&
        slot.group <= group &&
        group < slot.group + (colSpan ?? 1) &&
        slot.block <= block &&
        block < slot.block + (length ?? 1)
    );
    assert.ok(cell);
    return cell;
  }

  /** Whether its list still has an activity: read with the week, not with a save's answer. */
  lists(id: string): boolean {
    return this.editor.draft.activities.some((one) => one.id === id);
  }

  /** What can go in a cell, by what was typed in it. */
  choices(slot: Slot, text: string): object[] {
    this.editor.editor = { slot, text, highlight: 0 };
    const options = this.editor.editorOptions;
    this.editor.editor = null;
    return options
      .filter(({ kind }) => kind !== "add")
      .map(({ label, tag }) => ({ label, note: tag ?? null }));
  }

  offers({ day, group, block }: Slot): LockOffer[] {
    const { days } = this.editor.draft.schedule;
    const { dateValue, groups, blocks } = days[day] ?? {
      dateValue: "",
      groups: [],
      blocks: []
    };
    const [
      { id: groupId = "", name: groupName = "" } = {},
      { id: blockId = "", name = "" } = {}
    ] = [groups[group], blocks[block]];
    const { label } = today.dayLabel(dateValue);
    return code.lockChoices(
      code.weekCells(days, this.editor.liveLocks, () => false),
      {
        cell: {
          dateValue,
          groupId,
          blockId,
          groupName,
          where: `${groupName} · ${label} · ${name}`
        },
        day: { dateValue, name: label },
        group: { groupId, name: groupName }
      }
    );
  }

  /** Lock and Unlock are the page's own, made while nothing else saves. */
  async lock(choice: LockOffer): Promise<void> {
    const { season, program, week } = this.records.week;
    const { action, dateValue, groupId, blockId } = choice.change;
    const change: LockChange = {
      what: "locks",
      season: season.id,
      program: program.id,
      week: week.id,
      seen: this.records.seen,
      lock: action === code.LOCK,
      date: dateValue ?? null,
      group: groupId ?? null,
      timeBlock: blockId ?? null
    };
    const reply = await this.records.save(change);
    assert.ok("answer" in reply);
    this.#show(false);
    this.editor.notice = null;
    this.editor.lockChosen(choice.keys);
    this.hear(code.lockedText(choice));
  }
}

/** The same numbers every time, from a seed. */
function numbers(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

/** What a person may have typed in a cell so far. */
const TYPED = ["", "s", "Sw im", "swsw", "Archry", "chug", "hkie", "zzzzzz"];

const NAMES = [
  "",
  "",
  "",
  "Swim",
  "Art",
  "Hike",
  "Chugim",
  "Lunch",
  "Flag",
  "Color War"
];

function madeUpRow(next: (below: number) => number): string {
  const cells: string[] = [];
  while (cells.length < 5) {
    const name = NAMES[next(NAMES.length)] ?? "";
    const marked = ["Lunch", "Flag"].includes(name) ? 0 : next(12);
    const lock = ["", "*", "*", "+", "+", "*+"][marked] ?? "";
    cells.push(`${name}${lock}`);
    if (name === "Hike" && cells.length < 5) {
      cells.push(`^${lock}`);
    }
  }
  return cells.join(", ");
}

function madeUpCamp(next: (below: number) => number): CampWeek {
  const camp = handCamp([0, 1, 2, 3].map(() => madeUpRow(next)));
  const { days } = camp.schedule;
  return {
    ...camp,
    schedule: {
      ...camp.schedule,
      // Wednesday keeps one of each set time: today's Undo can't put back one no day has any more
      // (register row 160).
      days: days.map((day, d) =>
        d === 2
          ? dayOf(day, [
              "Lunch, Flag, Color War, , ",
              ...[1, 2, 3].map(() => ", , , , ")
            ])
          : d === 1
            ? dayOf(
                day,
                [0, 1, 2, 3].map(() => madeUpRow(next))
              )
            : day
      )
    }
  };
}

/** Both, given the same things to do. */
class Both {
  readonly theirs: TodaysScreen;
  readonly ours: Screen;
  isHeld = false;
  /** Someone else changed the week while saves were held: rows of theirs under what still waits. */
  isMixed = false;
  /** The activity someone else deleted from setup, if any. */
  deleted: string | null = null;

  constructor(camp: CampWeek) {
    this.theirs = new TodaysScreen(new HandRecords(structuredClone(camp)));
    this.ours = new Screen(new HandRecords(structuredClone(camp)));
  }

  get #records(): HandRecords[] {
    return [this.theirs.records, this.ours.records];
  }

  each(work: (records: HandRecords) => void): void {
    this.#records.forEach(work);
  }

  /** Today refuses to cover a set time the person saw there, once someone else changed the row; now
   * they are asked (register row 162). From there the two weeks differ, so the afternoon ends. */
  get partsHere(): boolean {
    const refusal = "stays where it is set up";
    const { said } = this.ours;
    return (
      this.theirs.heard.some((one) => one.includes(refusal)) &&
      said?.includes(refusal) !== true
    );
  }

  /** Today's lists keep a deleted activity until the week is read again; the new ones, only until
   * the next save (register row 167). */
  get listsDiffer(): boolean {
    const { deleted } = this;
    return (
      deleted !== null && this.theirs.lists(deleted) !== this.#lists(deleted)
    );
  }

  /** Whether the new screen still offers an activity. */
  #lists(id: string): boolean {
    const { offers } = this.ours.offers(at({ day: 0, group: 0, block: 0 })) ?? {
      offers: []
    };
    return offers.some(({ item }) => item?.id === id);
  }

  get isQuiet(): boolean {
    const { queue, conflict } = this.theirs.editor;
    return !this.isHeld && queue.length === 0 && !conflict;
  }

  letGo(all: boolean): void {
    this.isHeld &&= !all;
    this.each((records) => {
      records.letGo(all);
    });
  }

  /** Something happens: mostly an action by hand; at times the save's own luck, or someone else. */
  async step(next: (below: number) => number, story: string[]): Promise<void> {
    this.theirs.heard = [];
    const what = next(21);
    if (what === 0 && !this.isHeld) {
      this.isHeld = true;
      this.each((records) => {
        records.hold();
      });
      story.push("saves are slow from here");
    } else if (what <= 2 && this.isHeld) {
      story.push("a save goes through");
      this.letGo(what === 1);
    } else if (what === 3) {
      const [d, g, row] = [next(2), next(4), madeUpRow(next)];
      this.each((records) => {
        records.byAnother((days) =>
          days.map((day, i) =>
            i === d ? dayOf(day, rowsOf(day).with(g, row)) : day
          )
        );
      });
      this.isMixed ||= this.isHeld;
      story.push(`someone else: day ${String(d)}, bunk ${String(g)}: ${row}`);
    } else if (what === 4) {
      const wrong = next(2) === 0 ? "reply lost" : NO_ANSWER;
      this.each((records) => {
        records.next.push(wrong);
      });
      story.push(`next save: ${JSON.stringify(wrong)}`);
    } else if (what === 20 && this.deleted === null) {
      const { id, name } = this.ours.records.week.activities[next(4)] ?? {};
      this.deleted = id ?? null;
      this.each((records) => {
        records.changeSetup({
          activities: records.week.activities.filter((one) => one.id !== id)
        });
      });
      story.push(`someone else deletes ${name ?? ""} from setup`);
      if (id !== undefined && next(4) > 0) {
        // Before either screen can know.
        const to = { day: next(2), group: next(4), block: next(5) };
        story.push(this.#place(id, this.theirs.cell(to), to));
      }
    } else if (
      // From an older week a Lock is refused in both, each in its own way (register row 164).
      what === 5 &&
      this.theirs.seen === this.theirs.records.seen &&
      this.isQuiet &&
      this.ours.records.next.length === 0
    ) {
      const cell = { day: next(2), group: next(4), block: next(5) };
      for (const typed of this.listsDiffer ? [] : TYPED) {
        assert.deepEqual(
          this.ours
            .offers(at(cell), typed)
            ?.offers.map(({ label, note }) => ({ label, note })),
          this.theirs.choices(cell, typed),
          typed
        );
      }
      const theirs = this.theirs.offers(cell);
      const ours = this.ours.offers(at(cell))?.locks ?? [];
      assert.deepEqual(
        ours.map(({ label, cells, done }) => ({
          label,
          cells: cells.toSorted(),
          done
        })),
        theirs.map((one) => ({
          label: one.label,
          cells: [...one.keys].sort(),
          done: code.lockedText(one)
        })),
        story.join("\n")
      );
      const pick = next(Math.max(1, ours.length));
      const [their, our] = [theirs[pick], ours[pick]];
      if (their && our) {
        story.push(our.label);
        await Promise.all([
          this.theirs.lock(their),
          this.ours.do({ do: "lock", choice: our })
        ]);
      }
    } else {
      story.push(this.act(next));
    }
    await rest();
  }

  /** What a cell on the screen holds, by name. */
  #held({ day, group, block }: Slot): string {
    const cells = this.ours.shows(group, day).replaceAll("*", "").split(", ");
    return cells.slice(0, block + 1).findLast((one) => one !== "^") ?? "";
  }

  /** An activity from both screens' lists, put in a cell. */
  #place(id: string, cell: GridCell, from: Slot): string {
    if (![this.theirs.lists(id), this.#lists(id)].every(Boolean)) {
      return `${id} is gone from the list`;
    }
    this.theirs.editor.putDown({ kind: "activity", id }, cell);
    const action: HandAction = {
      do: "place",
      at: at(cell.slot ?? from),
      item: { kind: "A", id }
    };
    void this.ours.do(action);
    return JSON.stringify(action);
  }

  /** One made-up action, by hand. */
  act(next: (below: number) => number): string {
    const { editor } = this.theirs;
    const { question } = this.ours.now.byHand ?? {};
    if (question && next(3) > 0) {
      const isTheirs = next(2) === 0;
      if (isTheirs) {
        editor.handleKeepTheirs();
      } else {
        editor.handleUseYours();
      }
      const answer = isTheirs ? "keepTheirs" : "useYours";
      void this.ours.do({ do: answer });
      return answer;
    }
    const slot = (): Slot => ({ day: next(2), group: next(4), block: next(5) });
    const cell = this.theirs.cell(slot());
    const from = cell.slot ?? slot();
    const ourAt = at(from);
    const ours = (action: HandAction): string => {
      void this.ours.do(action);
      return JSON.stringify(action);
    };
    const what = next(10);
    if ([5, 6].includes(what) && this.ours.offers(ourAt)?.movable !== true) {
      return "nothing there to pick up";
    }
    switch (what) {
      case 0:
      case 1:
      case 2: {
        const id = ["swim", "art", "hike", "archery"][next(4)] ?? "";
        return this.#place(id, cell, from);
      }
      case 3:
        editor.putDown({ kind: "elective", id: CHUGIM }, cell);
        return ours({
          do: "place",
          at: ourAt,
          item: { kind: "E", id: CHUGIM }
        });
      case 4:
        editor.handleClearCell({ detail: { key: cell.key } });
        return ours({ do: "place", at: ourAt, item: null });
      case 5: {
        const to = this.theirs.cell(slot());
        const holds = [from, to.slot ?? from].map((one) => this.#held(one));
        if (holds[0] === holds[1]) {
          // Swapping two of the same is a step that changes nothing today (register row 163).
          return "nothing to swap";
        }
        editor.putDown({ kind: "cell", slot: from, key: cell.key }, to);
        return ours({ do: "move", from: ourAt, to: at(to.slot ?? from) });
      }
      case 6: {
        const to = this.theirs.cell({
          ...from,
          block: next(5),
          group: next(8) === 0 ? next(4) : from.group
        });
        editor.putDown({ kind: "resize", slot: from, key: cell.key }, to, 1);
        const end = to.slot ?? from;
        return ours({
          do: "resize",
          at: ourAt,
          to: at({ ...end, block: end.block + (to.length ?? 1) - 1 })
        });
      }
      case 7:
        editor.removeAt(from);
        return ours({ do: "takeOut", at: ourAt });
      case 8:
        editor.handleUndo();
        return ours({ do: "undo" });
      default:
        if (editor.history.redos.length > 0) {
          editor.handleRedo();
        }
        return ours({ do: "redo" });
    }
  }
}

const at = ({ day, group, block }: Slot): CellAt => ({
  date: [MONDAY, TUESDAY][day] ?? "",
  group: `g0${String(group)}`,
  timeBlock: `b${String(block)}`
});

/** Every bunk's day on today's screen, as `Screen.shows` says ours: any lock locks a placement. */
function theirRows({ editor }: TodaysScreen): string[] {
  const locks = editor.liveLocks;
  return editor.draft.schedule.days.slice(0, 2).flatMap((day) =>
    day.rows.map((row, g) => {
      const cells = row.split(",");
      const isLocked = cells.map((_, b) =>
        locks.has(
          keyOf({
            date: day.dateValue,
            group: day.groups[g]?.id ?? "",
            timeBlock: day.blocks[b]?.id ?? ""
          })
        )
      );
      return cells
        .map((cell, b) => {
          const item = day.items[Number(cell) - 1];
          // A thing noted by its name alone, undone back to a day that lists it no more: today the cell
          // has no name until it is saved (register row 160).
          const isNameless = item?.kind === "S" && item.name === "";
          const name = isNameless ? "Color War" : (item?.name ?? cell);
          const first = cells.findLastIndex((one, i) => i <= b && one !== "^");
          const next = cells.findIndex((one, i) => i > b && one !== "^");
          const isWhole = isLocked
            .slice(first, next === -1 ? cells.length : next)
            .includes(true);
          return `${name === "Chugim" ? "Chugim (2)" : name}${isWhole ? "*" : ""}`;
        })
        .join(", ");
    })
  );
}

/** What each save would change, by cell, however its cells are grouped into runs. */
function sent({ sent: changes }: HandRecords): object[] {
  return changes.map((change) =>
    change.what === "handEdit"
      ? change.runs
          .flatMap((run) =>
            run.timeBlocks.map((timeBlock, i) =>
              [
                keyOf({ date: run.date, group: run.group, timeBlock }),
                `${run.before[i] ?? ""} > ${run.after[i] ?? ""}`,
                `saw "${run.locked[i] ?? ""}"`,
                run.leaves === null ? "" : `leaves "${run.leaves[i] ?? ""}"`
              ].join(" ")
            )
          )
          .sort()
      : { ...change, seen: "" }
  );
}

/**
 * Today an elective put over a set time doesn't say so (register row 161), and a deleted activity
 * isn't named (row 167).
 */
function asToday(words: string | null): string | null {
  return (
    words
      ?.replace(/(Chugim(?: ·| for|,) [^.]*?) in place of (Lunch|Flag)/, "$1")
      .replace(
        /\b(?:Swim|Art|Hike|Archery) was not found\. It may have been deleted\./,
        GONE
      ) ?? null
  );
}

/**
 * Once an activity is deleted, the new week's checks say so of each cell it is in (WEEK-6.21), so what
 * a change did to them does too; today "Update to match setup" says it, apart from the change's line
 * (register row 167). Where the new line is about that, what the change did to the checks is left out
 * of both; elsewhere only how many more there are. by-hand.test.ts has the new lines word for word.
 * So too where the new line is that a cell was cleared by hand: today the page around the editor works
 * that out (generatedSchedule/week.js), and it isn't here to.
 */
function newsApart(
  ours: string,
  isDeleted: boolean
): (words: string) => string {
  const isApart = isDeleted
    ? /Deleted from setup|fine now|Cleared by hand/.test(ours)
    : ours.includes("Cleared by hand");
  return (words) =>
    (isApart
      ? words.replace(
          /\. Bunk \d · \w+ · Period \d(?: · [\w ()]+)?: [^.]*/g,
          ""
        )
      : words
    ).replace(/, and \d+ more/g, "");
}

/** Said to a screen reader alone, whatever problem is still on the screen. */
const PUT_BACK = "Put back.";

function compare(
  { theirs, ours, isQuiet, isMixed, deleted }: Both,
  story: readonly string[]
): void {
  const { editor, records } = theirs;
  const { byHand } = ours.now;
  const told = [...story, isQuiet ? "all saved" : "still saving"].join("\n");
  if (isQuiet || !isMixed) {
    // Today a longer activity of theirs can show cut in two while a change over it waits (register
    // row 165).
    assert.deepEqual(
      [0, 1].flatMap((d) => [0, 1, 2, 3].map((g) => ours.shows(g, d))),
      theirRows(theirs),
      told
    );
  }
  assert.deepEqual(sent(ours.records), sent(records), told);
  assert.deepEqual(
    ours.records.week.schedule.days.map(rowsOf),
    records.week.schedule.days.map(rowsOf),
    told
  );
  assert.deepEqual(
    byHand && {
      ...byHand,
      undo: asToday(byHand.undo),
      redo: asToday(byHand.redo)
    },
    {
      undo: editor.history.undos.at(-1)?.label ?? null,
      redo: editor.history.redos.at(-1)?.label ?? null,
      unsaved: editor.queue.length + (editor.conflict ? 1 : 0),
      question: editor.conflict
        ? {
            words:
              editor.conflict.rows.length === 1
                ? `${editor.conflict.rows[0]?.where ?? ""} changed since you opened it.`
                : `${String(editor.conflict.rows.length)} cells changed since you opened it.`,
            rows: editor.conflict.rows.map(({ where, theirs: one, yours }) => ({
              where,
              theirs: one,
              yours
            }))
          }
        : null
    },
    told
  );
  const apart =
    deleted === null && ours.said?.includes("Cleared by hand") !== true
      ? (words: string) => words
      : newsApart(ours.said ?? "", deleted !== null);
  const plain = (words: string): string =>
    // Of two set times in the way, today names one the person saw; the new week, the one put there
    // since (register row 162).
    apart(words).replace(
      /\b(?:Lunch|Flag) stays where/,
      "A set time stays where"
    );
  const words =
    editor.notice === "Already done."
      ? theirs.heard.at(-1)
      : (editor.notice ?? theirs.heard.at(-1));
  if (isQuiet && words !== undefined) {
    // Today a refusal and a save that failed have a line each; now both are in the one (register
    // row 166).
    let left = plain(asToday(ours.said) ?? "");
    assert.ok(
      words === PUT_BACK || left.includes(plain(words)),
      `${told}\n+ ${left}\n- ${words}`
    );
    for (const one of [...theirs.everHeard]
      .map(plain)
      .sort((a, b) => b.length - a.length)) {
      left = left.replace(one, "");
    }
    assert.equal(left.trim(), "", told);
  }
}

/** Everything that can go on without another action has. */
async function rest(): Promise<void> {
  for (let i = 0; i < 40; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** 400 more were run once, when the deleted activity was added. */
const AFTERNOONS = 100;

describe("a week changed by hand, as today's week editor does it", () => {
  for (let seed = 1; seed <= AFTERNOONS; seed += 1) {
    it(`made-up afternoon ${String(seed)}`, async () => {
      const next = numbers(seed * 7919);
      const both = new Both(madeUpCamp(next));
      await until(() => both.ours.isOpen);
      const story: string[] = [];
      compare(both, story);
      for (let i = 0; i < 40; i += 1) {
        await both.step(next, story);
        if (both.partsHere) {
          return;
        }
        compare(both, story);
      }
      while (both.ours.now.byHand?.question) {
        both.theirs.editor.handleUseYours();
        void both.ours.do({ do: "useYours" });
        await rest();
      }
      both.letGo(true);
      await rest();
      if (!both.partsHere) {
        compare(both, story);
      }
    });
  }

  it("in some of them a deleted activity was placed or put back", () => {
    assert.ok(saidGone >= 10, String(saidGone));
  });
});
