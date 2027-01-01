/**
 * Assign Seats, Finalize, starting a new version, and a seat changed by hand with its Undo and Redo: each
 * sent for the run that is open, and what is said of how it ended.
 *
 * It hides where the person has gone meanwhile (ELECT-5.12): an answer for seats no longer on screen
 * changes nothing there, and a failure is said by those seats' own name. What was done is never said as
 * not done (CORE-6.25). One at a time is the page's to hold: Clear waits for it too.
 */
import { isDoneUnshown } from "../records/failure.ts";
import {
  seating,
  type AskedView,
  type AssignRequest,
  type Moved,
  type Placed,
  type Question
} from "./asking.ts";
import {
  isSameSeat,
  seatIn,
  whyNotBack,
  type HandStep,
  type HeldSeat,
  type IsStillLinked,
  type SeatAt
} from "./by-hand.ts";
import type { OpenRun } from "./open-run.ts";
import { readRun, type Run, type RunView } from "./reading.ts";
import type { RunInfo } from "./start-at.ts";
import { History } from "../week/history.ts";
import type { SeatWords } from "./words.ts";

/** A run as it is saved; its name is its set and week, "Chugim · Week 1". */
interface SavedView<Info extends RunInfo> extends AskedView {
  readonly run: Info & { readonly name: string };
}
/** Its elective, always locked there; or its lock alone. */
export type HandChange =
  { readonly offeringId: string } | { readonly locked: boolean };
export type ChangeRequest = SeatAt & {
  readonly runId: string;
  readonly revision: number;
} & (HandChange | { readonly putBack: HeldSeat });
/** Where a camp's seats are placed and saved. What fails rejects. */
export interface SavesPlace<View extends RunView> {
  /** The core's. */
  readonly seats: (question: Question) => Promise<Placed>;
  readonly assign: (request: AssignRequest) => Promise<View>;
  readonly finalize: (run: {
    readonly runId: string;
    readonly revision: number;
  }) => Promise<View>;
  /** The draft it started. */
  readonly newVersion: (runId: string) => Promise<View>;
  readonly change: (request: ChangeRequest) => Promise<View>;
  readonly run: (runId: string) => Promise<View>;
  /** The run's choices as they are kept, for the core to read. */
  readonly saved: (view: View) => object;
  readonly isStillLinked: (
    run: Run<View>,
    ...seat: Parameters<IsStillLinked>
  ) => boolean;
}
export interface SaveProblem {
  readonly words: string;
  /** Never said over what is said already. */
  readonly yields: boolean;
  readonly offersAssign: boolean;
}
/** What a save can say once its screen has gone, naming its seats (CORE-6.39). */
export interface SaveTold {
  /** Which work it is: what was said of it goes once it is done again. */
  readonly work: string;
  readonly done: string;
  readonly failed: (error: unknown) => string;
}
export interface SavesPage<Info, View> {
  readonly words: () => SeatWords;
  /**
   * Why it wasn't done, or that it can't be told (CORE-6.25). `sent`: false when it never left the screen.
   * `whether`: what may have been done, "Chugim · Week 1 was finalized".
   */
  readonly failed: (
    notDone: string,
    error: unknown,
    of: { readonly sent: boolean; readonly whether: string }
  ) => string;
  /** That it was done, and couldn't be shown. */
  readonly unshown: (error: unknown) => string;
  /** Whether what failed is known not to have been done: not so while it may still be on its way. */
  readonly known: (error: unknown) => boolean;
  readonly counted: (view: View) => {
    readonly placed: number;
    readonly total: number;
  };
  /** Of the run now open: "Final · Jul 2". */
  readonly stateLabel: () => string;
  /** Tells the page around this one of a save sent. */
  readonly sends: (save: Promise<View>, told: SaveTold) => Promise<View>;
  /** What was said before goes, and nothing else can be started. */
  readonly started: () => void;
  readonly says: (status: string) => void;
  /** Whom the run's Assign moved out of something closed (ELECT-4.13), once it is saved. */
  readonly moved: (runId: string, moved: readonly Moved[]) => void;
  readonly problem: (problem: SaveProblem) => void;
  /** The week was kept as a version (WEEK-6.7). */
  readonly finalized: (run: Info) => void;
  /** `isHere`: its seats are on screen, so the cursor goes back to them. */
  readonly ended: (isHere: boolean, isDone: boolean) => void;
}
export interface SeatSaves {
  /** Each ends once all of it is said, and does nothing with no run open. */
  readonly assign: () => Promise<void>;
  readonly finalize: () => Promise<void>;
  readonly newVersion: () => Promise<void>;
  /** One seat; `label` is what Undo then calls it. */
  readonly change: (change: {
    readonly at: SeatAt;
    readonly to: HandChange;
    readonly said: string;
    readonly label: string;
  }) => Promise<void>;
  readonly undo: () => Promise<void>;
  readonly redo: () => Promise<void>;
  /** What Undo would take back; null while these seats aren't as the last change by hand left them (ELECT-5.16). */
  readonly undoes: string | null;
  readonly redoes: string | null;
}

type Send<View> = () => Promise<View>;
interface Save<View> {
  readonly work: string;
  readonly done: string;
  readonly notDone: string;
  readonly whether: string;
  /** Refused until Assign is done again, it offers that. */
  readonly offersAssign?: true;
  /** Said until it ends. */
  readonly doing?: string;
  /** What sends it, once what to send is worked out; there at once, it leaves with the press. */
  readonly ready: () => Send<View> | Promise<Send<View>>;
  /** Told wherever the person is by then. */
  readonly saved?: (view: View) => void;
  /** Why it was refused, when that is known better than from the answer. */
  readonly refused?: () => Promise<string | null>;
  /** Said when it is on screen. */
  readonly shown: (view: View) => string;
  /** What it made isn't the run on screen, so reading that again doesn't show it. */
  readonly showsAnotherRun?: true;
  /** The season's runs are others for it: read again. */
  readonly changesRuns: boolean;
  /** Told once they are. */
  readonly after?: (view: View) => void;
}

export function seatSaves<Info extends RunInfo, View extends SavedView<Info>>(
  open: OpenRun<Info, View>,
  place: SavesPlace<View>,
  page: SavesPage<Info, View>
): SeatSaves {
  const viewNow = (): View | null => {
    const { state } = open;
    return state.is === "open" && state.run.is === "open"
      ? state.run.view
      : null;
  };

  async function carry({ run }: View, save: Save<View>): Promise<void> {
    const { doing, notDone, whether } = save;
    const { visit } = open;
    const isHere = (): boolean => {
      const { state } = open;
      return (
        visit === open.visit ||
        (state.is === "open" &&
          state.run.is !== "none" &&
          state.run.id === run.id)
      );
    };
    const named = (text: string): string => `${run.name}: ${text}`;
    let sent = false;
    let isDone = false;
    page.started();
    if (doing !== undefined) {
      page.says(doing);
    }
    try {
      const ready = save.ready();
      const send = ready instanceof Promise ? await ready : ready;
      sent = true;
      const view = await page.sends(send(), {
        work: save.work,
        done: named(save.done),
        failed: (error) =>
          named(page.failed(notDone, error, { sent: true, whether }))
      });
      isDone = true;
      save.saved?.(view);
      if (isHere()) {
        open.took(view);
        page.says(save.shown(view));
      } else if (doing !== undefined) {
        page.says("");
      }
      if (save.changesRuns) {
        await readRuns(visit);
      }
      save.after?.(view);
    } catch (error) {
      if (isDoneUnshown(error)) {
        // Done, with nothing to show of it: the seats are read again, and what was done by hand is let go.
        isDone = true;
        history.clear();
        if (isHere()) {
          const before = viewNow();
          await open.read(page.unshown);
          const now = viewNow();
          // Read again, these seats show what was done: said as an ordinary save is.
          if (
            save.showsAnotherRun !== true &&
            now !== null &&
            now !== before &&
            now.run.id === run.id
          ) {
            page.says(save.shown(now));
            save.after?.(now);
            return;
          }
        }
      }
      const words = isDone
        ? page.unshown(error)
        : // Why is asked only of what was refused: asked while it may still be on its way, setup
          // could seem to say it wasn't done (CORE-6.25).
          ((page.known(error) ? await save.refused?.() : null) ??
          page.failed(notDone, error, { sent, whether }));
      page.problem(
        isHere()
          ? {
              words,
              yields: false,
              offersAssign:
                save.offersAssign === true &&
                words.includes("Assign Again first")
            }
          : // With no button: Assign would be of the seats now on screen.
            { words: named(words), yields: true, offersAssign: false }
      );
      if (doing !== undefined) {
        page.says("");
      }
    } finally {
      page.ended(isHere(), isDone);
    }
  }
  /** The seats on screen are right without them; the versions to choose from aren't (ELECT-5.11). */
  async function readRuns(visit: number): Promise<void> {
    try {
      await open.readRuns();
    } catch (error) {
      if (visit === open.visit) {
        page.problem({
          words: page.unshown(error),
          yields: true,
          offersAssign: false
        });
      }
    }
  }

  // Undo and Redo, for this visit.
  const history = new History<HandStep>();
  let steps = 0;
  /** The seats as the last change by hand left them: every save, whoever's it is, makes them other ones. */
  let leftAs: string | null = null;
  const standOf = ({ run, revision }: View): string =>
    [run.id, revision].join("|");
  const asLeft = (): boolean => {
    const view = viewNow();
    return view !== null && standOf(view) === leftAs;
  };

  const notChanged = (): string =>
    `That ${page.words().sIn("Seats")} wasn't changed.`;
  const changing = (
    { run, revision }: View,
    at: SeatAt,
    to: HandChange | { readonly putBack: HeldSeat },
    said: string
  ) => ({
    work: ["seat", run.id, at.camperId, at.day, at.blockId].join(" "),
    changesRuns: false,
    done: said,
    notDone: notChanged(),
    whether: `the change to ${run.name} was saved`,
    ready: () => () => place.change({ runId: run.id, revision, ...at, ...to }),
    shown: () => said
  });

  /**
   * The seat as it was before the change, or after it again, in one save. Refused, the change stays to be
   * tried, but for one setup no longer allows: that is said, and the next press reaches the one before it.
   */
  async function takeBack(which: "undo" | "redo"): Promise<void> {
    const view = viewNow();
    const isUndo = which === "undo";
    const step = isUndo ? history.undoes : history.redoes;
    if (view === null || step === undefined || !asLeft()) {
      return;
    }
    const { at, label } = step;
    const [from, to] = isUndo
      ? [step.after, step.before]
      : [step.before, step.after];
    if (!isSameSeat(seatIn(view, at), from)) {
      // By a change that was passed over.
      page.started();
      page.problem({
        words: `${notChanged()} It was changed again later, and that change can't be ${isUndo ? "undone" : "made again"}.`,
        yields: false,
        offersAssign: false
      });
      page.ended(true, false);
      return;
    }
    await carry(view, {
      ...changing(
        view,
        at,
        { putBack: to },
        `${isUndo ? "Undone" : "Redone"}: ${label}`
      ),
      saved: (now) => {
        history[which]();
        leftAs = standOf(now);
      },
      async refused() {
        const why = await place.run(view.run.id).then(
          (now) => {
            const run = readRun<View>(now);
            // Someone else's change is why, whatever setup says.
            return standOf(now) === standOf(view)
              ? whyNotBack(run, at, { from, to }, (seat) =>
                  place.isStillLinked(run, seat)
                )
              : null;
          },
          () => null
        );
        if (why === null) {
          return null;
        }
        history.forget(step.id);
        return `${notChanged()} ${why}`;
      }
    });
  }

  return {
    get undoes() {
      return (asLeft() ? history.undoes?.label : null) ?? null;
    },
    get redoes() {
      return (asLeft() ? history.redoes?.label : null) ?? null;
    },
    undo: () => takeBack("undo"),
    redo: () => takeBack("redo"),
    async change({ at, to, said, label }) {
      const view = viewNow();
      if (view === null) {
        return;
      }
      if (!asLeft()) {
        history.clear();
      }
      await carry(view, {
        ...changing(view, at, to, said),
        saved(now) {
          steps += 1;
          history.add({
            id: steps,
            label,
            at,
            before: seatIn(view, at),
            after: seatIn(now, at)
          });
          leftAs = standOf(now);
        }
      });
    },
    async assign() {
      const view = viewNow();
      if (view === null) {
        return;
      }
      const { id, name } = view.run;
      const { p, pIn } = page.words();
      let moved: readonly Moved[] = [];
      await carry(view, {
        work: `assign ${id}`,
        changesRuns: true,
        done: `${p("Seats")} assigned.`,
        notDone: `${p("Seats")} weren't assigned.`,
        whether: `Assign ${pIn("Seats")} for ${name} was done`,
        doing: `Assigning ${pIn("Seats")}…`,
        async ready() {
          const asked = seating(readRun<View>(view), place.saved(view));
          const answer = asked.answered(await place.seats(asked.question));
          ({ moved } = answer);
          return () => place.assign(answer.request);
        },
        saved() {
          page.moved(id, moved);
        },
        shown(now) {
          const { placed, total } = page.counted(now);
          return `${String(placed)} of ${String(total)} placed.`;
        }
      });
    },
    async finalize() {
      const view = viewNow();
      if (view === null) {
        return;
      }
      const { run, revision } = view;
      await carry(view, {
        work: `finalize ${run.id}`,
        changesRuns: true,
        done: "Finalized.",
        notDone: "Not finalized.",
        whether: `${run.name} was finalized`,
        offersAssign: true,
        ready: () => () => place.finalize({ runId: run.id, revision }),
        shown: () => `Finalized: ${page.stateLabel()}.`,
        after: (now) => {
          page.finalized(now.run);
        }
      });
    },
    async newVersion() {
      const view = viewNow();
      if (view === null) {
        return;
      }
      const { id, name } = view.run;
      const { p, pIn } = page.words();
      await carry(view, {
        work: `reopen ${id}`,
        changesRuns: true,
        done: "A new draft was started.",
        notDone: `${p("Seats")} not reopened.`,
        whether: `a new version of ${name} was started`,
        ready: () => () => place.newVersion(id),
        showsAnotherRun: true,
        shown: () =>
          `A new draft of these ${pIn("Seats")}, with the choices, locks and moves made by hand.`
      });
    }
  };
}
