/**
 * Elective Seats, open on one run: which set, week, schedule and version, and that run as it was read.
 *
 * `openRun` gives `state`, what a page shows now, and `onChange`, called at every change of it. A page
 * tells it when the season's setup is there or another one (`read`), and where the person goes (`pick`,
 * `goTo`). It hides which read is the latest: an answer that comes after the person has gone elsewhere
 * shows nothing and says nothing (ELECT-5.11), and as soon as another run is opened the one before is
 * gone, however long the other's read takes and when it fails (ELECT-5.12).
 *
 * What is saved says here what it left: saves.ts (`took`, `readRuns`) and clear.ts (`closed`).
 */
import {
  NOWHERE,
  onRun,
  schedulesIn,
  setAndWeek,
  settled,
  versionsAt,
  type Named,
  type RunInfo,
  type Season,
  type SeatsSetup,
  type SentTo,
  type Spot,
  type WeekSchedule
} from "./start-at.ts";
import type { SeatWords } from "./words.ts";

/** A season's runs as read, with whether it still has campers: both kept or dropped together. */
export type Read<Info> = readonly Info[] & { readonly hasCampers?: boolean };

/** Where a camp's runs are read. A read that fails rejects. */
export interface RunsPlace<Info, View> {
  /** The first made first. */
  readonly runs: (seasonId: string) => Promise<Read<Info>>;
  readonly run: (runId: string) => Promise<View>;
  /** Why a read failed, for the person: "Try again." */
  readonly why: (error: unknown) => string;
}
/** What the page has now, asked for each time. */
export interface PageNow {
  /** Null until a season is there. */
  readonly setup: () => SeatsSetup | null;
  readonly words: () => SeatWords;
  /** Where another screen sent the person, when it opened this one. */
  readonly sentTo: () => SentTo | null;
}

/** A read that failed. Each failure is another one, though it says the same. */
export interface Problem {
  readonly words: string;
  /** The run it is about; null: the season's runs. */
  readonly run: string | null;
}
export type RunState<View> =
  /** Nothing to open there: whose choices aren't imported. */
  | { readonly is: "none"; readonly words: string }
  | { readonly is: "reading"; readonly id: string }
  | { readonly is: "notRead"; readonly id: string }
  /** It stays while it is read again. */
  | { readonly is: "open"; readonly id: string; readonly view: View };
export type SeatsState<Info, View> =
  | { readonly is: "reading" }
  | { readonly is: "notRead"; readonly problem: Problem }
  | {
      readonly is: "open";
      readonly sets: readonly Named[];
      readonly weeks: readonly Named[];
      /** The week's. */
      readonly schedules: readonly WeekSchedule[];
      readonly at: Omit<Spot, "runId">;
      /** What to do first, in a season with no elective set. */
      readonly noSets: string | null;
      /** The set's runs on that schedule, the newest first. */
      readonly versions: readonly Info[];
      readonly run: RunState<View>;
      /**
       * The last read that failed. A run's, until its seats are read or another run is opened; the
       * season's runs', until they are read or the person goes somewhere.
       */
      readonly problem: Problem | null;
    };
export type Picked =
  | { readonly set: string }
  | { readonly week: string }
  | { readonly schedule: string }
  /** Of the runs in `versions`; the one that couldn't be read again reads it again. */
  | { readonly version: string };

export interface OpenRun<Info, View> {
  readonly state: SeatsState<Info, View>;
  /** Goes up each time a run is opened or read again: what was asked for before is about an earlier visit. */
  readonly visit: number;
  /** Gives what stops it. */
  readonly onChange: (listener: () => void) => () => void;
  /** The season still has campers, as the runs last kept say (Clear is offered for them with no run). */
  readonly hasCampers: boolean;
  /**
   * The season's runs, then the one to show; again whenever setup changed. `unshown`: read after a save
   * that was done, so what can't be read says that in place of its own words, never "Try again"
   * (CORE-6.25), until a run is read or the person goes somewhere.
   */
  readonly read: (unshown?: (error: unknown) => string) => Promise<void>;
  readonly pick: (picked: Picked) => Promise<void>;
  /** Moves to a set and week, and the run named when it is still there. Stays when they are gone. */
  readonly goTo: (sent: SentTo) => Promise<void>;
  /** The run as a save of it left it, or the version it started: newer than any read under way. */
  readonly took: (view: View) => void;
  /** The season's runs after a save. Rejects as `RunsPlace.runs` does. */
  readonly readRuns: () => Promise<void>;
  /** The run's seats were cleared: none is open until `read`. */
  readonly closed: () => void;
}

const EMPTY: Omit<Season, "runs"> = { sets: [], weeks: [], schedules: [] };
type Kept<View> = Exclude<RunState<View>, { is: "none" }> | null;

export function openRun<
  Info extends RunInfo,
  View extends { readonly run: { readonly id: string } }
>(place: RunsPlace<Info, View>, page: PageNow): OpenRun<Info, View> {
  const listeners = new Set<() => void>();
  let runs: Read<Info> | null = null;
  let spot = NOWHERE;
  /** The run at `spot`; null when there is none. */
  let run: Kept<View> = null;
  let problem: Problem | null = null;
  /** Sent somewhere before the season's runs were read. */
  let early: SentTo | null = null;
  let visit = 0;
  /** What a failed read says after a save that was done; null: its own words. */
  let afterSave: ((error: unknown) => string) | null = null;
  /** Counts what makes an earlier read out of date: reads of the runs, saves and Clear, and the runs after a save. */
  let asked = 0;
  let saves = 0;
  let refreshes = 0;

  const changed = (): void => {
    listeners.forEach((listener) => {
      listener();
    });
  };
  const failed = (of: string | null, what: string, error: unknown): void => {
    const words = afterSave?.(error) ?? `${what} ${place.why(error)}`;
    // What is on screen is from before that save: it goes, so nothing is offered on it again.
    if (afterSave !== null && run?.is === "open") {
      run = { is: "notRead", id: run.id };
    }
    problem = { words, run: of };
    changed();
  };
  const season = (): Season => ({
    ...(page.setup() ?? EMPTY),
    runs: runs ?? []
  });

  function seatsIn(view: View): void {
    run = { is: "open", id: view.run.id, view };
    // The season's stays: its runs are no more read than before.
    if (problem !== null && problem.run !== null) {
      problem = null;
    }
    changed();
  }

  /** Goes there, and reads its run. */
  async function open(to: Spot): Promise<void> {
    spot = to;
    const id = to.runId;
    visit += 1;
    const [mine, before] = [visit, saves];
    if (id === null) {
      run = null;
      afterSave = null;
    } else if (run?.is !== "open" || run.id !== id) {
      run = { is: "reading", id };
    }
    changed();
    if (id === null) {
      return;
    }
    const isLate = (): boolean => mine !== visit || before !== saves;
    try {
      const view = await place.run(id);
      if (!isLate()) {
        afterSave = null;
        seatsIn(view);
      }
    } catch (error) {
      if (!isLate()) {
        if (run?.is !== "open") {
          run = { is: "notRead", id };
        }
        const words = page.words();
        failed(
          id,
          `Couldn't open these ${words.sIn("Elective")} ${words.pIn("Seats")}.`,
          error
        );
      }
    }
  }

  async function read(unshown?: (error: unknown) => string): Promise<void> {
    afterSave = unshown ?? afterSave;
    const setup = page.setup();
    if (setup === null) {
      return;
    }
    asked += 1;
    const [mine, before] = [asked, refreshes];
    let found: Read<Info>;
    try {
      found = await place.runs(setup.seasonId);
    } catch (error) {
      if (mine === asked) {
        const words = page.words();
        failed(
          null,
          `Couldn't open ${words.s("Elective")} ${words.p("Seats")}.`,
          error
        );
      }
      return;
    }
    if (mine !== asked) {
      return;
    }
    if (before !== refreshes) {
      // A save here added or changed a run since: read again, with that run in it.
      await read();
      return;
    }
    const isFirst = runs === null;
    runs = found;
    const now = season();
    const sent = page.sentTo() ?? {};
    const start = setAndWeek(spot, sent, now);
    // Only at first: later, the person stays where they have gone since.
    const named = isFirst ? onRun(start, early ?? sent, now) : null;
    const to = settled(named ?? start, now);
    // The same run's stays until its seats are read, so a second failure isn't read aloud twice.
    if (problem?.run !== to.runId || to.runId === null) {
      problem = null;
    }
    await open(to);
  }

  /** The person goes somewhere: what was said of the place before goes with it. */
  function go(to: Spot): Promise<void> {
    problem = null;
    afterSave = null;
    return open(to);
  }

  function pick(picked: Picked): Promise<void> {
    if ("version" in picked) {
      return picked.version === run?.id && run.is === "open"
        ? Promise.resolve()
        : go({ ...spot, runId: picked.version });
    }
    const to =
      "set" in picked
        ? { setId: picked.set }
        : "week" in picked
          ? { weekId: picked.week, scheduleId: null }
          : { scheduleId: picked.schedule };
    return go(settled({ ...spot, ...to, runId: null }, season()));
  }

  async function goTo(sent: SentTo): Promise<void> {
    const now = season();
    const idIn = (rows: readonly Named[], id: string | null | undefined) =>
      rows.find((row) => row.id === id)?.id;
    const there = {
      setId: idIn(now.sets, sent.setId) ?? spot.setId,
      weekId: idIn(now.weeks, sent.weekId) ?? spot.weekId,
      scheduleId: null,
      runId: null
    };
    const named = onRun(there, sent, now);
    if (runs === null) {
      early = sent;
    }
    if (
      there.setId !== spot.setId ||
      there.weekId !== spot.weekId ||
      (named !== null && named.runId !== spot.runId)
    ) {
      await go(settled(named ?? there, now));
    }
  }

  /** "No choices imported for Chugim in Week 1 yet." */
  function noRun({ sets, weeks }: Season, schedules: readonly Named[]): string {
    const nameIn = (rows: readonly Named[], id: string | null): string =>
      rows.find((row) => row.id === id)?.name ?? "";
    const [set, week] = [nameIn(sets, spot.setId), nameIn(weeks, spot.weekId)];
    // With more than one schedule, the one picked: the choices may be on the other one.
    const schedule =
      schedules.length > 1 ? nameIn(schedules, spot.scheduleId) : "";
    return schedule === "" || week === ""
      ? `No choices imported for ${set} in ${week} yet.`
      : `No choices imported for ${set} on ${week}'s ${schedule.replace(" · Published", "")} yet.`;
  }

  function stateNow(): SeatsState<Info, View> {
    if (runs === null) {
      return problem === null ? { is: "reading" } : { is: "notRead", problem };
    }
    const now = season();
    const schedules = schedulesIn(now, spot.weekId);
    const words = page.words();
    return {
      is: "open",
      sets: now.sets,
      weeks: now.weeks,
      schedules,
      at: spot,
      noSets:
        now.sets.length === 0
          ? `No ${words.pIn("ElectiveSet")} yet. Make one on ${words.p("Elective")} first.`
          : null,
      versions: versionsAt(runs, spot),
      run: run ?? { is: "none", words: noRun(now, schedules) },
      problem
    };
  }

  return {
    get state() {
      return stateNow();
    },
    get visit() {
      return visit;
    },
    get hasCampers() {
      return runs?.hasCampers ?? false;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read,
    pick,
    goTo,
    took(view) {
      const { id } = view.run;
      saves += 1;
      spot = { ...spot, runId: id };
      seatsIn(view);
    },
    async readRuns() {
      const setup = page.setup();
      if (setup !== null) {
        refreshes += 1;
        runs = await place.runs(setup.seasonId);
        changed();
      }
    },
    closed() {
      saves += 1;
      spot = { ...spot, runId: null };
      run = null;
      changed();
    }
  };
}
