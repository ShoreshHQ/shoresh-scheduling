/**
 * Everything a person changes by hand on an open week, and its saving: shown at once, kept in order,
 * and sent one at a time, each made from what the one before it left.
 *
 * - Nothing waiting is lost: one that can't be made is said, and the rest go on (LOCK-4.4). Only
 *   when a save fails, or can't be told from one that didn't, are those after it not sent; that is
 *   said too, and the week is read again (CORE-6.25).
 * - A save answered as done is done, though its answer or the week can't be read: that is said, it is
 *   never sent again, and the changes behind it are sent (CORE-6.25). One whose
 *   answer can't be read isn't offered for Undo, as it may be someone else's too (LOCK-5.2).
 * - A cell someone else changed is asked about, never written over (LOCK-4.4). A cell they locked
 *   stays (LOCK-4.13).
 * - A Lock or Unlock is about cells the person sees, all at once. One that waited while someone
 *   else's change was read isn't sent: it would reach what they never saw (LOCK-4.4).
 * - Undo and Redo are changes like any other. Each puts back the locks of its step, but not where the
 *   person chose a lock since (LOCK-5.2).
 *
 * Today's: weekEditor/saveQueue.js.
 */
import {
  withLockChange,
  withMarks,
  withRuns,
  notesAfter
} from "../records/edited.ts";
import type { Failure, Saving } from "../records/failure.ts";
import type {
  Change,
  Day,
  HandEdit,
  Item,
  LockChange,
  MarkFound,
  OpenedWeek,
  Run,
  Saved
} from "../records/records.ts";
import {
  markOf,
  marksIn,
  saysByHand,
  saysLocked,
  slotsIn,
  type Mark
} from "../records/slots.ts";
import { ByHand, type Step } from "./by-hand.ts";
import {
  cellsOf,
  intentOf,
  keyOf,
  notThere,
  planOn,
  withSeen,
  type Intent,
  type Plan
} from "./conflict.ts";
import {
  DONE_UNSHOWN,
  notChanged,
  notLocked,
  notLockedUnread,
  notChangedUnread
} from "./failures.ts";
import { History, undone, type KeptStep, type KeptStretch } from "./history.ts";
import type { LockChoice } from "./offers.ts";
import { takenBack, type Stretch } from "./runs.ts";
import type { Week } from "./week.ts";

/** "Keep theirs or use yours": each cell someone else changed. */
export interface Question {
  readonly words: string;
  readonly rows: readonly {
    readonly where: string;
    readonly theirs: string;
    readonly yours: string;
  }[];
}

/** The last thing to say: a problem stays until the person's next change. */
export interface Said {
  readonly tone: "done" | "problem";
  readonly words: string;
  readonly failure?: Failure;
  /** A save was done and can't be shown: only the page loaded again helps (CORE-6.25). */
  readonly unshown?: boolean;
}

export interface QueueNeeds {
  readonly save: (change: Change) => Promise<Saving<Saved>>;
  /** The week as it is saved now, or null when it can't be read. */
  readonly read: () => Promise<Week | null>;
  /** What the checks say of `after` and didn't of `before`, in a line; null for nothing. */
  readonly news: (before: Week, after: Week) => Promise<string | null>;
  /** The week, what is said or what is asked is another. */
  readonly changed: () => void;
}

interface HandChange {
  readonly kind: "edit" | "undo" | "redo";
  readonly stepId: number;
  /** "Placed Swim · …", and for an Undo of it "Undone: Placed Swim · …". */
  readonly step: string;
  readonly label: string;
  readonly changes: readonly Stretch[];
  readonly items: readonly Item[];
  readonly intent: Intent;
  /** The marks the person saw when they made it: never a newer lock, which must stop it. */
  readonly locksSeen: MarkedCells;
  /** For an Undo or Redo, the marks it leaves on its own cells. */
  readonly leaves: MarkedCells | null;
  /** For an Undo or Redo, its step's locks, as it turns them. */
  readonly turns: readonly KeptStretch[] | null;
  /** The week it was made on, for the name of a cell that has gone since. */
  readonly madeOn: ByHand;
  readonly news: Promise<string | null>;
  readonly note: string | null;
  readonly sentAgain: number;
  /**
   * Made as if an Undo or Redo would be sent that wasn't, on its cells or on a change so made: refused as changed, it
   * may be the person's own save that stands in the way, so nobody is asked about it (CORE-6.25).
   */
  readonly behindUnsent?: boolean;
}

interface LockWaiting {
  readonly kind: "lock";
  readonly choice: LockChoice;
  /** The newest step when they chose it. */
  readonly step: number;
  /** How many times someone else's change had been read then (`#theirsRead`). */
  readonly theirsRead: number;
}

type Waiting = HandChange | LockWaiting;

const WEEK_CHANGED: Failure = {
  kind: "changedSince",
  problem: { says: "weekChangedSince" }
};

/** How often one is sent again with nothing new to ask before it is given up. */
const MOST_TIMES = 2;

/** The mark of each cell that has one, by its key. */
type MarkedCells = ReadonlyMap<string, Mark>;

function markedCells(days: readonly Day[]): MarkedCells {
  return new Map(
    days.flatMap((day) =>
      day.groups.flatMap(({ id: group }, g) =>
        marksIn(day, g).flatMap((mark, b) => {
          const timeBlock = day.blocks[b]?.id ?? "";
          return mark === ""
            ? []
            : [[keyOf({ date: day.date, group, timeBlock }), mark] as const];
        })
      )
    )
  );
}

const touched = ({ changes }: HandChange): string[] =>
  changes.flatMap(cellsOf).map(keyOf);

/** `one`, marked `behindUnsent` if it touches a cell `reached`, and its own cells reached then too. */
function carried(one: Waiting, reached: Set<string>): Waiting {
  if (one.kind === "lock" || !touched(one).some((key) => reached.has(key))) {
    return one;
  }
  touched(one).forEach((key) => reached.add(key));
  return { ...one, behindUnsent: true };
}

/** Whether two copies of a week hold the same in the same cells, locks too. */
function sameCells(one: Week, other: Week): boolean {
  const cells = ({ opened }: Week): string =>
    JSON.stringify(
      opened.schedule.days.map((day) => [
        day.date,
        day.blocks.map(({ id }) => id),
        day.groups.map(({ id }, g) => [id, slotsIn(day, g), marksIn(day, g)])
      ])
    );
  return cells(one) === cells(other);
}

function marks(cells: MarkedCells, change: Stretch): Mark[] {
  return cellsOf(change).map((at) => cells.get(keyOf(at)) ?? "");
}

function runsOf({ changes, locksSeen, leaves }: HandChange): Run[] {
  return changes.map(({ date, group, timeBlocks, before, after }) => {
    const change = { date, group, timeBlocks, before, after };
    return {
      ...change,
      locked: marks(locksSeen, change),
      leaves: leaves && marks(leaves, change)
    };
  });
}

function withDays(week: Week, days: readonly Day[]): Week {
  const { opened } = week;
  return {
    ...week,
    opened: { ...opened, schedule: { ...opened.schedule, days: [...days] } }
  };
}

/** The week with one of these made, as the camp's store makes it (edited.ts). */
function made(week: Week, waiting: Waiting): Week {
  const { schedule } = week.opened;
  if (waiting.kind === "lock") {
    return withDays(
      week,
      withLockChange(schedule.days, waiting.choice.change) ?? schedule.days
    );
  }
  const runs = runsOf(waiting);
  const { opened } = withDays(
    week,
    withRuns(schedule.days, runs, waiting.items)
  );
  return {
    ...week,
    opened: {
      ...opened,
      schedule: {
        ...opened.schedule,
        notes: notesAfter(schedule.notes, runs)
      }
    }
  };
}

export class SaveQueue {
  readonly #needs: QueueNeeds;
  /** The week as last saved, and with everything waiting made on it. */
  #saved: Week;
  #shown: Week;
  #waiting: readonly Waiting[] = [];
  readonly #history = new History();
  #steps = 0;
  /** The newest step when a person last chose each cell's lock, by those that were made. */
  readonly #lockChosen = new Map<string, number>();
  /** How many times the week was read with something in it someone else had changed. */
  #theirsRead = 0;
  #asking: {
    readonly entry: HandChange;
    readonly plan: Extract<Plan, { is: "possible" }>;
    readonly question: Question;
  } | null = null;
  /** The change refused and not yet dropped: off the queue, and still on the screen. */
  #refused: Waiting | null = null;
  #said: Said | null = null;
  #sending: Promise<void> | null = null;
  /** The week couldn't be read after a save: what is saved isn't known. */
  #isLost = false;
  /** It couldn't after a save that was done, so a waiting Lock would be from an older week. */
  #isUnread = false;

  constructor(needs: QueueNeeds, week: Week) {
    this.#needs = needs;
    this.#saved = week;
    this.#shown = week;
  }

  get week(): Week {
    return this.#shown;
  }

  get said(): Said | null {
    return this.#said;
  }

  get question(): Question | null {
    return this.#asking?.question ?? null;
  }

  get isLost(): boolean {
    return this.#isLost;
  }

  /** How many changes aren't saved yet. */
  get unsaved(): number {
    return this.#waiting.length + (this.#asking === null ? 0 : 1);
  }

  /** What Undo and Redo would take back or make again, in its words. */
  get undoes(): string | null {
    return this.#history.undoes?.label ?? null;
  }

  get redoes(): string | null {
    return this.#history.redoes?.label ?? null;
  }

  /** Once nothing more is on its way: all saved, or waiting for the person's answer. */
  async settled(): Promise<void> {
    while (this.#sending !== null) {
      await this.#sending;
    }
  }

  /** The same week read again. Undo and Redo stay. */
  reopen(week: Week): void {
    this.#saved = week;
    this.#said = null;
    this.#isLost = false;
    this.#isUnread = false;
    this.#showWaiting();
  }

  /** Makes a person's change, or says why it can't be. */
  make(step: Exclude<Step, null>): void {
    if ("refused" in step) {
      this.#say("problem", step.refused);
      return;
    }
    const { changes, label } = step;
    this.#steps += 1;
    const id = this.#steps;
    const entry = this.#entry("edit", { id, label, changes, items: [] });
    this.#history.add(this.#stepOf(entry, this.#shown));
    this.#add(entry);
  }

  undo(): void {
    const step = this.#history.undo();
    if (step !== undefined) {
      this.#again("undo", { ...step, changes: undone(step.changes) });
    }
  }

  redo(): void {
    const step = this.#history.redo();
    if (step !== undefined) {
      this.#again("redo", step);
    }
  }

  lock(choice: LockChoice): void {
    this.#add({
      kind: "lock",
      choice,
      step: this.#steps,
      theirsRead: this.#theirsRead
    });
  }

  /** Their change stands: this one never happened. */
  keepTheirs(): void {
    const asking = this.#asking;
    if (asking !== null) {
      this.#asking = null;
      this.#said = null;
      this.#drop(asking.entry);
      this.#go();
    }
  }

  /** Exactly what the question showed. */
  useYours(): void {
    const asking = this.#asking;
    if (asking !== null) {
      this.#asking = null;
      this.#said = null;
      this.#sendAgain(asking.entry, asking.plan);
      this.#go();
    }
  }

  #say(
    tone: Said["tone"],
    words: string,
    failure?: Failure,
    unshown = false
  ): void {
    this.#said = {
      tone,
      words,
      ...(failure !== undefined && { failure }),
      ...(unshown && { unshown })
    };
    this.#needs.changed();
  }

  /** Queue news a person hasn't acted on is added to, never talked over. */
  #tell(words: string, failure?: Failure, unshown = false): void {
    const before = this.#said?.tone === "problem" ? this.#said : null;
    this.#say(
      "problem",
      before === null ? words : `${before.words} ${words}`,
      failure ?? before?.failure,
      unshown || before?.unshown
    );
  }

  #tellOnce(words: string): void {
    if (this.#said?.words.includes(words) !== true) {
      this.#tell(words);
    }
  }

  /** Said once, however many of them there are. */
  #tellUnshown(): void {
    if (this.#said?.unshown !== true) {
      this.#tell(DONE_UNSHOWN, undefined, true);
    }
  }

  #entry(
    kind: HandChange["kind"],
    {
      id,
      label,
      changes,
      items
    }: Omit<KeptStep, "changes"> & {
      readonly changes: readonly Stretch[];
    }
  ): HandChange {
    const { days } = this.#shown.opened.schedule;
    const madeOn = new ByHand(this.#shown);
    const done = { edit: "", undo: "Undone: ", redo: "Redone: " }[kind];
    return {
      kind,
      stepId: id,
      step: label,
      label: `${done}${label}`,
      changes,
      items: madeOn.itemsOf(changes, items),
      intent: intentOf(days, changes),
      locksSeen: markedCells(days),
      leaves: null,
      turns: null,
      madeOn,
      news: Promise.resolve(null),
      note: null,
      sentAgain: 0
    };
  }

  /** An Undo or Redo. `changes`: as it makes them, its step's locks turned to match. */
  #again(kind: "undo" | "redo", step: KeptStep): void {
    if (notThere(this.#shown.opened.schedule.days, step.changes) !== null) {
      this.#history.forget(step.id);
      this.#say(
        "problem",
        `Can't ${kind} ${step.label}: the ${this.#shown.words.oneIn("Week")} has changed.`
      );
      return;
    }
    const entry = this.#entry(kind, step);
    this.#add(this.#leaving({ ...entry, turns: step.changes }));
  }

  /**
   * The marks an Undo or Redo leaves. Whether a cell was changed by hand goes back with its step; its
   * lock only where the step changed it and the person hasn't chosen it since; everywhere else, both
   * are as they are now (LOCK-5.2).
   */
  #leaving(entry: HandChange): HandChange {
    if (entry.turns === null) {
      return entry;
    }
    const chosen = new Map(this.#lockChosen);
    for (const one of this.#waiting) {
      if (one.kind === "lock") {
        one.choice.cells.forEach((cell) => chosen.set(cell, one.step));
      }
    }
    const leaves = new Map(entry.locksSeen);
    for (const change of entry.turns) {
      cellsOf(change).forEach((at, i) => {
        const key = keyOf(at);
        const now = leaves.get(key) ?? "";
        const found = change.locksBefore[i] ?? "";
        const left = change.locksAfter[i] ?? "";
        const isChosen = (chosen.get(key) ?? -1) >= entry.stepId;
        const turned = (
          says: (mark: Mark) => boolean,
          stays = false
        ): boolean => says(!stays && says(found) !== says(left) ? left : now);
        leaves.set(
          key,
          markOf(turned(saysLocked, isChosen), turned(saysByHand))
        );
      });
    }
    return { ...entry, leaves };
  }

  /** A change as Undo and Redo need it: its cells' locks, and what it put in and took out. */
  #stepOf(entry: HandChange, on: Week): KeptStep {
    const after = markedCells(made(on, entry).opened.schedule.days);
    const { stepId: id, step: label, changes, items } = entry;
    return {
      id,
      label,
      changes: changes.map((change) => ({
        ...change,
        locksBefore: marks(entry.locksSeen, change),
        locksAfter: marks(after, change)
      })),
      items: [...items, ...new ByHand(on).itemsOf(takenBack(changes))]
    };
  }

  /**
   * The marks an edit found that weren't as its person saw them go with its step, and into an Undo or
   * Redo of it already waiting, so that Undo puts them back (LOCK-5.2).
   */
  #noteMarks(entry: HandChange, found: readonly MarkFound[]): void {
    const locksSeen = new Map(entry.locksSeen);
    found.forEach((at) => locksSeen.set(keyOf(at), at.mark));
    const { days } = this.#saved.opened.schedule;
    const asFound: Week = withDays(this.#saved, withMarks(days, found));
    const step = this.#stepOf({ ...entry, locksSeen }, asFound);
    this.#history.note(step);
    this.#waiting = this.#waiting.map((one) =>
      one.kind === "lock" || one.stepId !== entry.stepId || one.turns === null
        ? one
        : this.#leaving({
            ...one,
            turns: one.kind === "undo" ? undone(step.changes) : step.changes
          })
    );
  }

  #add(entry: Waiting): void {
    const before = this.#shown;
    this.#shown = made(before, entry);
    // Made on top of what is on the screen, so it carries the mark of what is there.
    const onScreen = [this.#refused, ...this.#waiting];
    const reached = new Set(
      onScreen.flatMap((one) =>
        one !== null && one.kind !== "lock" && one.behindUnsent === true
          ? touched(one)
          : []
      )
    );
    this.#waiting = [
      ...this.#waiting,
      carried(
        entry.kind === "lock"
          ? entry
          : { ...entry, news: this.#needs.news(before, this.#shown) },
        reached
      )
    ];
    this.#said = null;
    this.#needs.changed();
    this.#go();
  }

  /** Shows the week as saved, with everything still waiting made on it. */
  #showWaiting(): void {
    this.#shown = this.#waiting.reduce(made, this.#saved);
    this.#needs.changed();
  }

  /** A change that won't be made, with any waiting Undo or Redo of it. */
  #drop({ stepId }: HandChange): void {
    this.#history.forget(stepId);
    this.#waiting = this.#waiting.filter(
      (one) => one.kind === "lock" || one.stepId !== stepId
    );
    this.#showWaiting();
  }

  #go(): void {
    this.#sending ??= this.#sendAll().finally(() => {
      this.#sending = null;
      this.#needs.changed();
      if (this.#waiting.length > 0 && this.#asking === null) {
        this.#go();
      }
    });
  }

  async #sendAll(): Promise<void> {
    for (;;) {
      const [entry] = this.#waiting;
      if (entry === undefined || this.#asking !== null) {
        return;
      }
      if (entry.kind === "lock" && entry.theirsRead !== this.#theirsRead) {
        this.#waiting = this.#waiting.slice(1);
        this.#showWaiting();
        this.#tell(notLocked(entry.choice, WEEK_CHANGED));
        continue;
      }
      if (entry.kind === "lock" && this.#isUnread) {
        this.#waiting = this.#waiting.slice(1);
        this.#showWaiting();
        this.#tell(notLockedUnread(entry.choice));
        continue;
      }
      const change = this.#changeOf(entry);
      const reply = await this.#needs.save(change);
      this.#waiting = this.#waiting.slice(1);
      if ("unshown" in reply) {
        await this.#wasUnshown(entry);
      } else if ("answer" in reply) {
        await this.#wasSaved(entry, change, reply.answer);
      } else {
        this.#refused = entry;
        await this.#wasNot(entry, reply.failure);
        this.#refused = null;
      }
    }
  }

  #changeOf(entry: Waiting): HandEdit | LockChange {
    const { season, program, week, seen } = this.#saved.opened;
    const about = {
      season: season.id,
      program: program.id,
      week: week.id,
      seen
    };
    return entry.kind === "lock"
      ? { what: "locks", ...about, ...entry.choice.change }
      : {
          what: "handEdit",
          ...about,
          runs: runsOf(entry),
          items: [...entry.items]
        };
  }

  async #wasSaved(
    entry: Waiting,
    change: Change,
    { seen, marksFound, nothingWritten }: Saved
  ): Promise<void> {
    if ((entry.kind === "edit" || entry.kind === "redo") && nothingWritten) {
      // An edit or Redo the week already held, made by someone else: its Undo would take off what
      // they made (LOCK-5.2). Read, so it is on the screen and in the next save.
      this.#drop(entry);
      await this.#readAfterDone();
      this.#showWaiting();
      this.sayDone("Already done.", entry.note);
      return;
    }
    if (entry.kind === "edit" && marksFound.length > 0) {
      this.#noteMarks(entry, marksFound);
    }
    const week = made(this.#saved, entry);
    const opened: OpenedWeek = { ...week.opened, seen };
    this.#saved = { ...week, opened };
    this.#noteLockChosen(entry);
    if (seen === change.seen) {
      // Someone else's change went in between: read, so it is on the screen and in the next save.
      await this.#readAfterDone();
    }
    this.#showWaiting();
    if (entry.kind === "lock") {
      this.sayDone(entry.choice.done);
      return;
    }
    const news = await entry.news;
    this.sayDone(
      [entry.label, news].filter((one) => one !== null).join(". "),
      entry.note
    );
  }

  #noteLockChosen(entry: Waiting): void {
    if (entry.kind === "lock") {
      const { choice, step } = entry;
      choice.cells.forEach((cell) => this.#lockChosen.set(cell, step));
    }
  }

  /** Reads the week after a save that was done, or says it can't be shown (CORE-6.25). */
  async #readAfterDone(perhaps?: Week): Promise<void> {
    if (!(await this.#readAgain(perhaps))) {
      this.#isUnread = true;
      this.#tellUnshown();
    }
  }

  /**
   * An edit or Redo done, and not known to have written anything: someone else may have made the
   * same, so it isn't offered for Undo, nor is what Undo would reach through it (LOCK-5.2).
   */
  #noUndoOf({ stepId, changes }: HandChange): void {
    const keys = (of: readonly Stretch[]): string[] =>
      of.flatMap(cellsOf).map(keyOf);
    const gone = this.#history.forgetUnsure(stepId, keys(changes), (step) =>
      keys(step.changes)
    );
    const isGone = (one: Waiting): boolean =>
      (one.kind === "undo" || one.kind === "redo") && gone.has(one.stepId);
    const dropped = this.#waiting.filter(isGone);
    const unsent = new Set(dropped.map(({ kind }) => kind));
    const reached = new Set(
      dropped.flatMap((one) => (one.kind === "lock" ? [] : touched(one)))
    );
    this.#waiting = this.#waiting
      .filter((one) => !isGone(one))
      .map((one) => carried(one, reached));
    this.#showWaiting();
    for (const kind of unsent) {
      this.#tellOnce(`${kind === "undo" ? "Undo" : "Redo"} wasn't made.`);
    }
  }

  /**
   * Done, with an answer that says nothing this page can read: the week is taken to hold it, as sent,
   * until it is read.
   */
  async #wasUnshown(entry: Waiting): Promise<void> {
    const asSent = made(this.#saved, entry);
    this.#saved = asSent;
    this.#noteLockChosen(entry);
    await this.#readAfterDone(asSent);
    this.#showWaiting();
    this.#tellUnshown();
    if (entry.kind === "edit" || entry.kind === "redo") {
      this.#noUndoOf(entry);
    }
    if (entry.kind !== "lock" && entry.note !== null) {
      this.#tellOnce(entry.note);
    }
  }

  /** Something done is said, but never over a problem the person hasn't acted on. */
  sayDone(words: string, note: string | null = null): void {
    const { tone, words: before } = this.#said ?? { tone: "done", words: "" };
    if (tone === "problem") {
      if (note !== null && !before.includes(note)) {
        this.#say("problem", `${before} ${note}`);
      }
      return;
    }
    this.#say("done", note === null ? words : `${words}. ${note}`);
  }

  /**
   * The week as it is saved now; false when it can't be read, and what is saved isn't known.
   * `perhaps`: how it is if a save that wasn't answered was made all the same.
   */
  async #readAgain(perhaps: Week = this.#saved): Promise<boolean> {
    const week = await this.#needs.read();
    this.#isLost = week === null;
    this.#isUnread &&= week === null;
    if (
      week !== null &&
      ![this.#saved, perhaps].some((mine) => sameCells(mine, week))
    ) {
      this.#theirsRead += 1;
    }
    this.#saved = week ?? this.#saved;
    return week !== null;
  }

  async #wasNot(entry: Waiting, failure: Failure): Promise<void> {
    if (failure.kind === "changedSince" && (await this.#readAgain())) {
      this.#showWaiting();
      if (entry.kind === "lock") {
        this.#tell(notLocked(entry.choice, failure));
      } else {
        this.#settle(entry);
      }
      return;
    }
    if (
      failure.kind === "refused" &&
      failure.problem.says === "cellLocked" &&
      entry.kind !== "lock"
    ) {
      const { day = "", group = "", timeBlock = "" } = failure.problem;
      this.#stopAtLock(entry, { date: day, group, timeBlock });
      return;
    }
    const after = this.#waiting.length;
    // Refused as changed, on a week not read since a done save of this screen's own: the change
    // may well be that one, so nobody is named (CORE-6.25). No Lock is sent on such a week.
    const words =
      entry.kind === "lock"
        ? notLocked(entry.choice, failure)
        : failure.kind === "changedSince" && this.#isUnread
          ? notChangedUnread(entry.label)
          : notChanged(entry.label, failure, entry.items);
    this.#waiting = [];
    // What is saved isn't known here any more: undoing could only guess.
    this.#history.clear();
    await this.#readAgain(made(this.#saved, entry));
    // Whatever was changed while it was read again still waits.
    this.#showWaiting();
    this.#tell(
      after === 0
        ? words
        : `${words} ${String(after)} more ${after === 1 ? "change after it wasn't" : "changes after it weren't"} sent.`,
      failure
    );
  }

  /** A lock keeps a cell this touches: it isn't made, and the lock is named (LOCK-4.13). */
  #stopAtLock(entry: HandChange, at: Parameters<ByHand["spot"]>[0]): void {
    this.#drop(entry);
    const byHand = new ByHand(this.#saved);
    const spot = byHand.spot(at);
    this.#tell(
      spot === null
        ? notChanged(entry.label, { kind: "unexplained" }, entry.items)
        : byHand.lockedWords(spot)
    );
  }

  /** Someone changed a cell this touches, or its lock. `#saved` is the week as they left it. */
  #settle(entry: HandChange): void {
    const { days } = this.#saved.opened.schedule;
    const byHand = new ByHand(this.#saved);
    const now = markedCells(days);
    const saw = (key: string): Mark => entry.locksSeen.get(key) ?? "";
    const isLocked = (key: string): boolean => saysLocked(now.get(key) ?? "");
    const touched = entry.changes.flatMap(cellsOf);
    const lockedSince = touched.find(
      (at) => isLocked(keyOf(at)) && !saysLocked(saw(keyOf(at)))
    );
    if (lockedSince !== undefined) {
      this.#stopAtLock(entry, lockedSince);
      return;
    }
    const plan = planOn(days, entry.intent);
    if (plan.is !== "possible") {
      this.#drop(entry);
      this.#tell(this.#whyNot(entry, plan));
      return;
    }
    if (plan.changes.length === 0) {
      // Nothing of this edit was saved: an Undo of it would take the other person's change out (LOCK-5.2).
      this.#drop(entry);
      this.sayDone("Already done.", entry.note);
      return;
    }
    if (plan.clashes.length === 0) {
      const marked = touched
        .map(keyOf)
        .filter((key) => saw(key) !== (now.get(key) ?? ""));
      if (marked.length > 0) {
        // Someone only took a lock off, or put in what is there already: nothing of theirs is
        // covered. The marks are seen now, so the next time it isn't this.
        const locksSeen = new Map(entry.locksSeen);
        marked.forEach((key) => locksSeen.set(key, now.get(key) ?? ""));
        this.#waiting = [
          this.#leaving({ ...entry, locksSeen }),
          ...this.#waiting
        ];
        this.#showWaiting();
      } else if (entry.sentAgain >= MOST_TIMES) {
        this.#drop(entry);
        this.#tell(
          `Your change wasn't saved: ${entry.label}. The ${this.#saved.words.oneIn("Week")} kept changing while it was saved. Try again.`
        );
      } else {
        this.#sendAgain(entry, plan);
      }
      return;
    }
    if (entry.behindUnsent === true) {
      this.#drop(entry);
      this.#tell(
        `Your change wasn't made: ${entry.label}. The ${this.#saved.words.oneIn("Week")} is shown as it is now.`
      );
      return;
    }
    const rows = plan.clashes.map((clash) => {
      const spot = byHand.spot(clash);
      return {
        where: spot === null ? "" : byHand.cellName(spot),
        theirs: byHand.itemName(clash.theirs, spot?.d ?? 0),
        yours: byHand.itemName(clash.yours, spot?.d ?? 0, entry.items)
      };
    });
    const [only] = rows;
    this.#asking = {
      entry,
      plan,
      question: {
        words:
          rows.length === 1 && only !== undefined
            ? `${only.where} changed since you opened it.`
            : `${String(rows.length)} cells changed since you opened it.`,
        rows
      }
    };
    this.#needs.changed();
  }

  #whyNot(
    { kind, madeOn, step }: HandChange,
    plan: Exclude<Plan, { is: "possible" }>
  ): string {
    const then = madeOn.spot(plan.at);
    const now = new ByHand(this.#saved);
    const thisWeek = this.#saved.words.oneIn("Week");
    const why = {
      gone: () =>
        `${then === null ? this.#saved.opened.week.name : madeOn.cellName(then)} isn't in the ${thisWeek} any more`,
      apart: () => `${then === null ? "" : madeOn.rowName(then)} has changed`,
      setTime: () =>
        `${now.itemName(plan.is === "setTime" ? plan.slot : "", now.spot(plan.at)?.d ?? 0)} stays where it is set up`
    }[plan.is]();
    if (kind !== "edit") {
      return `Can't ${kind} ${step}: ${why}.`;
    }
    return plan.is === "apart" ? `${why}. Try again.` : `${why}.`;
  }

  /** Sends a change as planned on the week as it is now, before those that waited behind it. */
  #sendAgain(entry: HandChange, plan: Extract<Plan, { is: "possible" }>): void {
    const { kind, stepId } = entry;
    // An Undo or Redo of it still waiting was made from what the person saw, not from this.
    const isOfStep = (one: Waiting): one is HandChange =>
      one.kind !== "lock" && one.stepId === stepId;
    const dropped = this.#waiting.filter(isOfStep);
    const again = { ...entry, changes: plan.changes };
    let { turns } = entry;
    if (kind === "undo") {
      this.#history.forget(stepId);
    } else {
      // From now it is what is really saved that Undo takes back.
      const now = this.#stepOf({ ...again, leaves: null }, this.#saved);
      if (dropped.some((one) => one.kind === "undo")) {
        this.#history.putBack(stepId);
      }
      this.#history.replace(now);
      turns = turns && now.changes;
    }
    this.#waiting = [
      this.#leaving({
        ...again,
        turns,
        intent: withSeen(entry.intent, plan.clashes),
        note: dropped.some((one) => one.kind === "redo")
          ? "Redo wasn't made."
          : entry.note,
        sentAgain: entry.sentAgain + 1
      }),
      ...this.#waiting.filter((one) => !isOfStep(one))
    ];
    this.#showWaiting();
  }
}
