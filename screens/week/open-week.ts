/**
 * One program's week, open on a screen: Shoresh's part of the week screen, whatever draws it.
 *
 * `openWeek` starts reading at once. `state` is always what the screen should show, whole and in the
 * camp's words; `onChange` says when it is another one. `do` takes one of the actions in
 * `state.can`, and ignores any other, so a second click or a late key does nothing.
 *
 * What it keeps to:
 * - A built week is shown only as what the core gave, and says so until it is saved.
 * - A save is made from the week as it was opened. If that changed since, nothing is written, and
 *   the way on is Reload.
 * - Once a week is built and saved, a person changes it by hand (`changeByHand`): shown at once, and
 *   saved in order behind the screen (save-queue.ts).
 * - Nothing is thrown, and nothing is drawn from here.
 */
import type { CellAt } from "../records/edited.ts";
import type { Failure } from "../records/failure.ts";
import {
  generateRequest,
  saveOf,
  whyOfBuilt,
  whyOfKept,
  type BuiltWeek
} from "../records/generate.ts";
import type {
  CampRecords,
  CampWeek,
  BuiltWeekSave,
  Notes,
  OpenedWeek,
  WhatToRead
} from "../records/records.ts";
import {
  campWordsIn,
  campWordsRequest,
  type CampWordsAnswer
} from "./camp-words.ts";
import { ByHand, type Placeable, type Step } from "./by-hand.ts";
import { checksOf, type Checks, type WhyAnswer } from "./checks.ts";
import { dayNamesOf } from "./days.ts";
import {
  DONE_UNSHOWN,
  needsFreshPage,
  notGenerated,
  notOpened,
  notSaved
} from "./failures.ts";
import type { AtCamp } from "./cells.ts";
import { shownDays, type ShownDay } from "./grid.ts";
import { namedApart, namedNow } from "./names.ts";
import { newsOf } from "./news.ts";
import { offersAt, type CellOffers, type LockChoice } from "./offers.ts";
import { progressLines, type Now } from "./progress.ts";
import type { Spot } from "./runs.ts";
import { SaveQueue, type Question } from "./save-queue.ts";
import { setupChanged } from "./setup-changed.ts";
import type { Week } from "./week.ts";

/** The Rust core, working where it can't hold the screen up. */
export interface CoreAtWork {
  /**
   * The core's reply to a request, both as JSON text (core/engine/src/door.rs). While a week is
   * built, `heard` is told how far it is, 0 to 1, and now and then what it is doing, also as JSON.
   * Rejects when the core can't answer, and when `stop` stops it; with `CoreNotStarted` when it
   * couldn't be started, which may not be known at once but always is in the end.
   */
  ask(
    request: string,
    heard?: (part: number, now: string | null) => void
  ): Promise<string>;
  /** Stops whatever it is doing. It can be asked again. */
  stop(): void;
}

/** The core couldn't be started, and why: the sign-in ended, or nothing answered. */
export class CoreNotStarted extends Error {
  readonly failure: Failure;
  constructor(failure: Failure) {
    super("the core could not be started");
    this.failure = failure;
  }
}

/** Why asking the core failed, for the person. */
function failureOf(error: unknown): Failure {
  return error instanceof CoreNotStarted
    ? error.failure
    : { kind: "unexplained" };
}

export type Action =
  /** Build the week, and save it. */
  | "generate"
  /** Stop building; the week stays as it was. */
  | "cancel"
  /** Send the same built week to be saved again. */
  | "saveAgain"
  /** Read the week again, as it is saved now. */
  | "reload";

/** What a person changes by hand on a built week. Its cells are told by their ids. */
export type HandAction =
  /** Give a cell something, or, with nothing, empty it. */
  | {
      readonly do: "place";
      readonly at: CellAt;
      readonly item: Placeable | null;
    }
  /** Put what a cell holds on another: moved to an Open one, swapped with a filled one. */
  | { readonly do: "move"; readonly from: CellAt; readonly to: CellAt }
  /** Take what a cell holds out of the week. */
  | { readonly do: "takeOut"; readonly at: CellAt }
  /** Make what a cell holds end at another cell of its group's day. */
  | { readonly do: "resize"; readonly at: CellAt; readonly to: CellAt }
  | { readonly do: "lock"; readonly choice: LockChoice }
  | { readonly do: "undo" }
  | { readonly do: "redo" }
  /** The answers to `question`. */
  | { readonly do: "keepTheirs" }
  | { readonly do: "useYours" };

/** What can be done to the week by hand, and how its saving goes. */
export interface ByHandState {
  /** What Undo and Redo would take back or make again: "Placed Swim · …"; null when nothing. */
  readonly undo: string | null;
  readonly redo: string | null;
  /** How many changes aren't saved yet. */
  readonly unsaved: number;
  /** "Keep theirs or use yours": what is still to save waits for the answer. */
  readonly question: Question | null;
}

export interface OpenedState {
  readonly is: "open";
  readonly season: string;
  readonly program: string;
  readonly week: string;
  readonly days: readonly ShownDay[];
  /** Whether it has been built: until then there is nothing of it to show, whatever is set in it. */
  readonly isBuilt: boolean;
  /** The week's checks; null until it is built. */
  readonly checks: Checks | null;
  /** What stays true of the week as it is, and has no place in its grid or its checks. */
  readonly notice: string | null;
  /** Null while it can't be changed by hand: not built and saved yet, or being read. */
  readonly byHand: ByHandState | null;
  /** Under way: how far, 0 to 1 (null until known), and what it is doing now (null: nothing to say). */
  readonly busy: {
    readonly doing: "building" | "saving";
    readonly part: number | null;
    readonly line: string | null;
  } | null;
  /** The last thing to tell the person. A problem stays until it is acted on. */
  readonly said: {
    readonly tone: "done" | "problem" | "changedSince";
    readonly words: string;
    /** Only the whole page loaded again helps: the sign-in ended, or Shoresh is newer now. */
    readonly needsFreshPage: boolean;
  } | null;
  readonly can: readonly Action[];
}

export type WeekState =
  | { readonly is: "opening"; readonly can: readonly Action[] }
  | {
      readonly is: "notOpened";
      readonly words: string;
      readonly needsFreshPage: boolean;
      readonly can: readonly Action[];
    }
  | OpenedState;

export interface OpenWeek {
  readonly state: WeekState;
  /** Calls back at each change; gives how to stop that. */
  onChange(listener: () => void): () => void;
  /** Settles once everything the action started is done. */
  do(action: Action): Promise<void>;
  /** The same for a change by hand. Ignored while `byHand` is null. */
  changeByHand(action: HandAction): Promise<void>;
  /** What a cell offers, by what was typed in it; null when nothing can be changed there. */
  offers(at: CellAt, typed?: string): CellOffers | null;
}

/** The first build of a week is Option 1. */
const OPTION = 1;

function done(words: string): NonNullable<OpenedState["said"]> {
  return { tone: "done", words, needsFreshPage: false };
}

/** The week as it is once this save is done. */
function withSaved(opened: OpenedWeek, change: BuiltWeekSave): OpenedWeek {
  return {
    ...opened,
    schedule: {
      option: change.option,
      notes: change.notes,
      days: opened.schedule.days.map((day, d) => ({
        ...day,
        ...change.days[d]
      }))
    }
  };
}

export function openWeek(
  records: CampRecords,
  core: CoreAtWork,
  what: WhatToRead
): OpenWeek {
  const listeners = new Set<() => void>();
  let state: WeekState = { is: "opening", can: [] };
  let week: Week | undefined;
  /** The changes made by hand, once the week is built and saved. */
  let queue: SaveQueue | undefined;
  /** The checks of a week as changed by hand, worked out once for each. */
  const checked = new WeakMap<Week, ReturnType<typeof checksNow>>();
  /** The week last built, as Save Again sends it. */
  let unsaved: BuiltWeekSave | undefined;
  /** Whether the week is being read, so nothing starts that a second time. */
  let isReading = false;
  /** Counts the builds started and stopped, so what one finds out after Cancel is dropped. */
  let latest = 0;

  const show = (next: WeekState): void => {
    state = next;
    listeners.forEach((listener) => {
      listener();
    });
  };

  async function askCore<T>(
    request: string,
    heard?: (part: number, now: string | null) => void
  ): Promise<T> {
    const reply = JSON.parse(await core.ask(request, heard)) as {
      readonly answer?: T;
    };
    if (reply.answer === undefined) {
      throw new Error("the core refused the request");
    }
    return reply.answer;
  }

  /** Who is at camp when, for the groups and times of day this week has, or had: null is unknown. */
  async function atCampIn({ groups, timeBlocks }: OpenedWeek): Promise<AtCamp> {
    const known = new Map<string, boolean>();
    for (const availability of new Set(groups.map((one) => one.availability))) {
      for (const partOfDay of new Set([
        null,
        ...timeBlocks.map((one) => one.partOfDay)
      ])) {
        known.set(
          `${availability}|${partOfDay ?? ""}`,
          await askCore<boolean>(
            JSON.stringify({ call: "atCamp", availability, partOfDay })
          )
        );
      }
    }
    return (availability, partOfDay) =>
      known.get(`${availability}|${partOfDay ?? ""}`) ?? true;
  }

  /** What a week's checks say, and what else stays true of it. */
  async function checksNow(
    { opened: now, words, dayName, atCamp }: Week,
    ask: (named: CampWeek) => Promise<WhyAnswer | null> = (named) =>
      askCore(whyOfKept(named))
  ): Promise<Pick<OpenedState, "checks" | "notice">> {
    if (now.schedule.option === null) {
      return { checks: null, notice: null };
    }
    const named = namedNow(now);
    const why = await ask(namedApart(named));
    const { problem, reasons } = setupChanged(named, words, atCamp);
    return {
      checks: checksOf(named, why, reasons, words, dayName, atCamp),
      // Said once: what is wrong with the week's own setup comes before having nothing to place.
      notice:
        why === null
          ? `This ${words.oneIn("Week")}'s checks couldn't be worked out. ${problem ?? (await whyNoChecks(now))}`.trim()
          : problem
    };
  }

  function daysOf({ opened: now, words, dayName, atCamp }: Week): ShownDay[] {
    return shownDays(namedNow(now), words, dayName, atCamp);
  }

  /** An open week as it is on the screen, with nothing under way. */
  async function opened(
    from: Week,
    rest: Pick<OpenedState, "said" | "can">,
    ask?: (named: CampWeek) => Promise<WhyAnswer | null>
  ): Promise<OpenedState> {
    const now = from.opened;
    return {
      is: "open",
      season: now.season.name,
      program: now.program.name,
      week: now.week.name,
      days: daysOf(from),
      isBuilt: now.schedule.option !== null,
      ...(await checksNow(from, ask)),
      byHand: null,
      busy: null,
      ...rest
    };
  }

  /** What stops the core checking this week, in its own words: the same as stops it building one. */
  async function whyNoChecks(now: CampWeek): Promise<string> {
    const { error } = await askCore<{ readonly error?: string }>(
      generateRequest(now, OPTION)
    );
    return error ?? "";
  }

  /** What was read, with the camp's words for it. */
  async function weekFrom(answer: OpenedWeek): Promise<Week> {
    const words = campWordsIn(
      await askCore<CampWordsAnswer>(campWordsRequest(answer))
    );
    return {
      opened: answer,
      words,
      dayName: dayNamesOf(answer),
      atCamp: await atCampIn(answer)
    };
  }

  /** The checks of a week changed by hand; as they were when the core can't say. */
  function checksByHand(now: Week): ReturnType<typeof checksNow> {
    let found = checked.get(now);
    if (found === undefined) {
      found = checksNow(now);
      checked.set(now, found);
    }
    return found;
  }

  function byHandNow({
    undoes,
    redoes,
    unsaved,
    question
  }: SaveQueue): ByHandState {
    return { undo: undoes, redo: redoes, unsaved, question };
  }

  /** From now this week is changed by hand. Read again, it keeps its Undo and Redo. */
  function takeByHand(now: Week): ByHandState {
    if (queue === undefined) {
      queue = new SaveQueue(
        {
          save: (change) => records.save(change),
          read: async () => {
            const reply = await records.read(what);
            try {
              return "answer" in reply ? await weekFrom(reply.answer) : null;
            } catch {
              return null;
            }
          },
          news: async (before, after) => {
            try {
              const [was, is] = await Promise.all(
                [before, after].map(checksByHand)
              );
              return newsOf(was?.checks ?? null, is?.checks ?? null, after);
            } catch {
              return null;
            }
          },
          changed: showByHand
        },
        now
      );
    } else {
      queue.reopen(now);
    }
    return byHandNow(queue);
  }

  /** The week as changed by hand, at once; its checks as soon as the core has them. */
  function showByHand(): void {
    if (queue === undefined || state.is !== "open") {
      return;
    }
    const { said, isLost } = queue;
    const isUnshown = said?.unshown === true;
    const now = queue.week;
    const isAnother = now !== week;
    week = now;
    show({
      ...state,
      days: isAnother ? daysOf(now) : state.days,
      byHand: isLost || isReading ? null : byHandNow(queue),
      said: said && {
        tone: said.tone,
        words: said.words,
        needsFreshPage:
          isUnshown ||
          (said.failure !== undefined && needsFreshPage(said.failure))
      },
      // After `unshown` Reload loads the whole page, so not while a change is still to be sent.
      can:
        (isUnshown ? queue.unsaved === 0 : isLost) && !isReading
          ? ["reload"]
          : []
    });
    if (isAnother) {
      checksByHand(now).then(
        (checks) => {
          if (week === now && state.is === "open") {
            show({ ...state, ...checks });
          }
        },
        () => undefined
      );
    }
  }

  // Nothing else can be started while this or a save goes on, so neither is ever late.
  async function read(
    saying = (now: OpenedState): string => `${now.week} as saved now.`,
    /** Shown if it can't be read, in place of saying the week couldn't be opened. */
    instead?: () => void
  ): Promise<void> {
    isReading = true;
    try {
      await readNow(saying, instead);
    } finally {
      isReading = false;
    }
  }

  async function readNow(
    saying: (now: OpenedState) => string,
    instead?: () => void
  ): Promise<void> {
    const again = state.is === "open";
    // A week already on the screen stays there until its newer self is read.
    show(
      state.is === "open"
        ? { ...state, byHand: null, can: [] }
        : { is: "opening", can: [] }
    );
    // Changes by hand still on their way are in what is read.
    await queue?.settled();
    const failed = (failure: Failure): void => {
      if (instead !== undefined) {
        instead();
        return;
      }
      show({
        is: "notOpened",
        words: notOpened(failure),
        needsFreshPage: needsFreshPage(failure),
        can: ["reload"]
      });
    };
    const reply = await records.read(what);
    if ("failure" in reply) {
      failed(reply.failure);
      return;
    }
    try {
      const now = await weekFrom(reply.answer);
      week = now;
      const isBuilt = now.opened.schedule.option !== null;
      const open = await opened(now, {
        said: null,
        can: isBuilt ? [] : ["generate"]
      });
      const next = { ...open, said: again ? done(saying(open)) : null };
      show(isBuilt ? { ...next, byHand: takeByHand(now) } : next);
    } catch (error) {
      failed(failureOf(error));
    }
  }

  async function save(
    from: Week,
    change: BuiltWeekSave,
    built: OpenedState
  ): Promise<void> {
    show({
      ...built,
      busy: { doing: "saving", part: 1, line: null },
      said: null,
      can: []
    });
    const reply = await records.save(change);
    /** Done, but not to be shown: what was built stays on the screen, and nothing sends it again. */
    const unshown = (): void => {
      show({
        ...built,
        said: {
          tone: "problem",
          words: DONE_UNSHOWN,
          needsFreshPage: true
        },
        can: ["reload"]
      });
    };
    if ("unshown" in reply) {
      unshown();
      return;
    }
    if ("failure" in reply) {
      const { failure } = reply;
      const changed = failure.kind === "changedSince";
      show({
        ...built,
        said: {
          tone: changed ? "changedSince" : "problem",
          words: notSaved(failure, from.opened, from.words, from.dayName),
          needsFreshPage: needsFreshPage(failure)
        },
        can: changed ? ["reload"] : ["saveAgain", "reload"]
      });
      return;
    }
    const generated = ({ week: name, checks }: OpenedState): string => {
      const { placed, total } = checks?.filled ?? { placed: 0, total: 0 };
      return `${name} generated. ${String(placed)} of ${String(total)} placed.`;
    };
    if (reply.answer.seen === change.seen) {
      // It was there already, and may have locks on it since that aren't on this screen.
      await read(generated, unshown);
      return;
    }
    const now = withSaved(from.opened, change);
    week = { ...from, opened: { ...now, seen: reply.answer.seen } };
    show({
      ...built,
      byHand: takeByHand(week),
      said: done(generated(built)),
      can: []
    });
  }

  async function generate(from: Week, before: OpenedState): Promise<void> {
    const mine = ++latest;
    const isLatest = (): boolean => mine === latest;
    const { opened: asOpened, words, dayName } = from;
    const say = progressLines(asOpened, words, dayName);
    let line: string | null = null;
    const building = (part: number | null): void => {
      show({
        ...before,
        busy: { doing: "building", part, line },
        said: null,
        can: ["cancel"]
      });
    };
    building(null);
    const stopped = (
      said: string,
      can: readonly Action[] = ["generate"],
      fresh = false
    ): void => {
      if (isLatest()) {
        show({
          ...before,
          said: { tone: "problem", words: said, needsFreshPage: fresh },
          can
        });
      }
    };
    let change: BuiltWeekSave;
    let built: OpenedState;
    try {
      const answer = await askCore<
        | ({ readonly ok: true } & BuiltWeek)
        | { readonly ok: false; readonly error: string }
      >(generateRequest(asOpened, OPTION), (part, now) => {
        if (isLatest()) {
          line = (now && say(JSON.parse(now) as Now)) ?? line;
          building(part);
        }
      });
      if (!answer.ok) {
        stopped(`${asOpened.week.name} wasn't generated. ${answer.error}`);
        return;
      }
      const why = await askCore<WhyAnswer & { readonly notes: Notes | null }>(
        whyOfBuilt(namedApart(namedNow(asOpened)), OPTION, answer)
      );
      change = saveOf(asOpened, OPTION, answer, why.notes);
      built = await opened(
        { ...from, opened: withSaved(asOpened, change) },
        { said: null, can: [] },
        () => Promise.resolve(why)
      );
    } catch (error) {
      const failure = failureOf(error);
      const fresh = needsFreshPage(failure);
      stopped(
        notGenerated(failure, asOpened.week.name),
        fresh
          ? ["reload"]
          : error instanceof CoreNotStarted
            ? ["reload", "generate"]
            : ["generate"],
        fresh
      );
      return;
    }
    if (isLatest()) {
      unsaved = change;
      await save(from, change, built);
    }
  }

  async function act(action: Action): Promise<void> {
    if (!state.can.includes(action)) {
      return;
    }
    if (action === "reload") {
      await read();
      return;
    }
    if (state.is !== "open" || week === undefined) {
      return;
    }
    switch (action) {
      case "generate":
        await generate(week, state);
        return;
      case "saveAgain":
        if (unsaved !== undefined) {
          await save(week, unsaved, state);
        }
        return;
      case "cancel":
        latest += 1;
        core.stop();
        show({
          ...state,
          busy: null,
          said: done(`Stopped. ${week.opened.week.name} wasn't changed.`),
          can: ["generate"]
        });
        return;
    }
  }

  /** A change by hand worked out on the week as it is shown now. */
  function stepOf(
    byHand: ByHand,
    action: Extract<
      HandAction,
      { readonly do: "place" | "move" | "takeOut" | "resize" }
    >
  ): Step {
    const on = (at: CellAt, work: (spot: Spot) => Step): Step => {
      const spot = byHand.spot(at);
      return spot === null ? null : work(spot);
    };
    switch (action.do) {
      case "place":
        return on(action.at, (at) =>
          action.item === null
            ? byHand.clear(at)
            : byHand.place(at, action.item)
        );
      case "move":
        return on(action.from, (from) =>
          on(action.to, (to) => byHand.move(from, to))
        );
      case "takeOut":
        return on(action.at, (at) => byHand.takeOut(at));
      case "resize":
        return on(action.at, (at) =>
          on(action.to, (to) => byHand.resize(at, to))
        );
    }
  }

  async function changeByHand(action: HandAction): Promise<void> {
    if (queue === undefined || state.is !== "open" || state.byHand === null) {
      return;
    }
    switch (action.do) {
      case "lock":
        queue.lock(action.choice);
        break;
      case "undo":
        queue.undo();
        break;
      case "redo":
        queue.redo();
        break;
      case "keepTheirs":
        queue.keepTheirs();
        break;
      case "useYours":
        queue.useYours();
        break;
      case "place":
      case "move":
      case "takeOut":
      case "resize": {
        const step = stepOf(new ByHand(queue.week), action);
        if (step !== null) {
          queue.make(step);
        } else if (
          action.do === "move" ||
          (action.do === "place" && action.item?.kind === "E")
        ) {
          queue.sayDone("Put back.");
        }
        break;
      }
    }
    await queue.settled();
    // Its checks are on the screen too, or can't be worked out.
    await checksByHand(queue.week).catch(() => undefined);
  }

  void read();
  return {
    get state() {
      return state;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    do: act,
    changeByHand,
    offers: (at, typed) =>
      queue === undefined || state.is !== "open" || state.byHand === null
        ? null
        : offersAt(queue.week, at, typed)
  };
}
