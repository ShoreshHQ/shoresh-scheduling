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
 * - Nothing is thrown, and nothing is drawn from here.
 */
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
  Change,
  Notes,
  OpenedWeek,
  WhatToRead
} from "../records/records.ts";
import {
  campWordsIn,
  campWordsRequest,
  type CampWords,
  type CampWordsAnswer
} from "./camp-words.ts";
import { checksOf, type Checks, type WhyAnswer } from "./checks.ts";
import { dayNamesOf, type DayName } from "./days.ts";
import {
  needsFreshPage,
  notGenerated,
  notOpened,
  notSaved
} from "./failures.ts";
import type { AtCamp } from "./cells.ts";
import { shownDays, type ShownDay } from "./grid.ts";
import { namedApart, namedNow } from "./names.ts";
import { progressLines, type Now } from "./progress.ts";
import { setupChanged } from "./setup-changed.ts";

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
}

/** The first build of a week is Option 1. */
const OPTION = 1;

function done(words: string): NonNullable<OpenedState["said"]> {
  return { tone: "done", words, needsFreshPage: false };
}

/** A week and everything needed to say it. */
interface Week {
  readonly opened: OpenedWeek;
  readonly words: CampWords;
  readonly dayName: (date: string) => DayName;
  readonly atCamp: AtCamp;
}

/** The week as it is once this save is done. */
function withSaved(opened: OpenedWeek, change: Change): OpenedWeek {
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
  /** The week last built, as Save Again sends it. */
  let unsaved: Change | undefined;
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

  /** An open week as it is on the screen, with nothing under way. */
  async function opened(
    { opened: now, words, dayName, atCamp }: Week,
    ask: (named: CampWeek) => Promise<WhyAnswer | null>,
    rest: Pick<OpenedState, "said" | "can">
  ): Promise<OpenedState> {
    const named = namedNow(now);
    const isBuilt = now.schedule.option !== null;
    let checks: Checks | null = null;
    let notice: string | null = null;
    if (isBuilt) {
      const why = await ask(namedApart(named));
      const { problem, reasons } = setupChanged(named, words, atCamp);
      checks = checksOf(named, why, reasons, words, dayName, atCamp);
      // Said once: what is wrong with the week's own setup comes before having nothing to place.
      notice =
        why === null
          ? `This ${words.oneIn("Week")}'s checks couldn't be worked out. ${problem ?? (await whyNoChecks(now))}`.trim()
          : problem;
    }
    return {
      is: "open",
      season: now.season.name,
      program: now.program.name,
      week: now.week.name,
      days: shownDays(named, words, dayName, atCamp),
      isBuilt,
      checks,
      notice,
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

  // Nothing else can be started while this or a save goes on, so neither is ever late.
  async function read(): Promise<void> {
    const again = state.is === "open";
    // A week already on the screen stays there until its newer self is read.
    show(
      state.is === "open" ? { ...state, can: [] } : { is: "opening", can: [] }
    );
    const failed = (failure: Failure): void => {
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
    const { answer } = reply;
    try {
      const words = campWordsIn(
        await askCore<CampWordsAnswer>(campWordsRequest(answer))
      );
      const atCamp = await atCampIn(answer);
      week = { opened: answer, words, dayName: dayNamesOf(answer), atCamp };
      show(
        await opened(week, (named) => askCore(whyOfKept(named)), {
          said: again ? done(`${answer.week.name} as saved now.`) : null,
          can: answer.schedule.option === null ? ["generate"] : []
        })
      );
    } catch (error) {
      failed(failureOf(error));
    }
  }

  async function save(
    from: Week,
    change: Change,
    built: OpenedState
  ): Promise<void> {
    show({
      ...built,
      busy: { doing: "saving", part: 1, line: null },
      said: null,
      can: []
    });
    const reply = await records.save(change);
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
    const { placed, total } = built.checks?.filled ?? { placed: 0, total: 0 };
    show({
      ...built,
      said: done(
        `${from.opened.week.name} generated. ${String(placed)} of ${String(total)} placed.`
      ),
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
    let change: Change;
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
        () => Promise.resolve(why),
        { said: null, can: [] }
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
    do: act
  };
}
