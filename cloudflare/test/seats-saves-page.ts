/**
 * The seats screen's saves on a made-up page (`screens/seats/saves.ts`), for the tests from the rules: the
 * camp's place answers when a test says, and which run is open is the real `open-run.ts`.
 */
import assert from "node:assert/strict";
import type { AskedView } from "../../screens/seats/asking.ts";
import { openRun } from "../../screens/seats/open-run.ts";
import { seatSaves, type SaveProblem } from "../../screens/seats/saves.ts";
import type { RunInfo } from "../../screens/seats/start-at.ts";
import type { SeatTerm, SeatWords } from "../../screens/seats/words.ts";

export type View = AskedView & {
  readonly run: RunInfo & { readonly name: string };
};
export const heard = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));
export const info = (
  id: string,
  weekId: string,
  status = "Committed"
): RunInfo => ({
  id,
  setId: "chugim",
  weekId,
  scheduleId: `s-${weekId}`,
  status: status as RunInfo["status"]
});
export const ONE = info("one", "w1");
export const TWO = info("two", "w2");
const NAMES = new Map([
  ["w1", "Chugim · Week 1"],
  ["w2", "Chugim · Week 2"]
]);
export const viewOf = (run: RunInfo, more: Partial<View> = {}): View => ({
  run: { ...run, name: NAMES.get(run.weekId) ?? "" },
  revision: 4,
  times: [
    {
      key: "tue",
      day: "2027-07-06",
      blockId: "b1",
      blockName: "Period 1",
      startTime: null,
      blockOrder: 1,
      divisionId: null,
      divisionOrder: 1,
      groupIds: [],
      offeringIds: ["drama"]
    }
  ],
  closedOfferingIds: [],
  offerings: ["archery", "drama"].map((id) => ({
    id,
    activityId: `${id}-activity`,
    name: id,
    seats: 5,
    noLimit: false,
    limit: 5,
    minimum: null,
    proposed: false
  })),
  linkedChoices: [],
  groups: [],
  campers: [{ id: "ivy", name: "Ivy", groupId: null, choices: "[]" }],
  seats: [],
  dropped: [],
  ...more
});
const say = (term: SeatTerm): string => (term === "Seats" ? "Spots" : term);
const sayIn = (term: SeatTerm): string => say(term).toLowerCase();
export const words: SeatWords = {
  s: say,
  p: say,
  sIn: sayIn,
  pIn: sayIn,
  aIn: sayIn,
  sFirst: say,
  pFirst: say
};

/** A call to the camp's place, to be answered. */
interface Call {
  readonly of: string;
  readonly sent: unknown;
  readonly answer: (answer: unknown) => Promise<void>;
  readonly fail: (why: string) => Promise<void>;
  /** With what isn't an error of words. */
  readonly reject: (with_: object) => Promise<void>;
}
/** The page on Week 1's draft, all it was told since, and its calls not looked at yet. */
export async function onWeekOne(
  view: View = viewOf(ONE),
  breaks: { counts?: boolean; finalized?: boolean } = {}
) {
  const breaksIf = (does: boolean | undefined): void => {
    if (does === true) {
      throw new Error("Couldn't draw.");
    }
  };
  const calls: Call[] = [];
  const asks =
    (of: string) =>
    (sent?: unknown): Promise<never> =>
      new Promise((resolve, reject) => {
        calls.push({
          of,
          sent,
          answer: (answer) => {
            resolve(answer as never);
            return heard();
          },
          fail: (why) => {
            reject(new Error(why));
            return heard();
          },
          reject: (with_) => {
            reject(Object.assign(new Error(), with_));
            return heard();
          }
        });
      });
  const next = (of: string): Call => {
    const call = calls.shift();
    assert.equal(call?.of, of);
    assert.ok(call);
    return call;
  };
  const open = openRun<RunInfo, View>(
    {
      runs: asks("runs"),
      run: asks("run"),
      why: String
    },
    {
      setup: () => ({
        seasonId: "se1",
        sets: [{ id: "chugim", name: "Chugim" }],
        weeks: [
          { id: "w1", name: "Week 1" },
          { id: "w2", name: "Week 2" }
        ],
        schedules: ["w1", "w2"].map((weekId) => ({
          id: `s-${weekId}`,
          weekId,
          name: "Generated Schedule"
        }))
      }),
      words: () => words,
      sentTo: () => ({ setId: "chugim", weekId: "w1" })
    }
  );
  const told: unknown[] = [];
  const problems: SaveProblem[] = [];
  /** By run, whom its last Assign moved. */
  const moved: Record<string, readonly string[]> = {};
  /** What the page around it says once the screen has gone. */
  const elsewhere: { done: string; failed: string; work: string }[] = [];
  const saves = seatSaves<RunInfo, View>(
    open,
    {
      seats: asks("seats"),
      assign: asks("assign"),
      finalize: asks("finalize"),
      newVersion: asks("newVersion"),
      change: asks("change"),
      run: asks("run"),
      isStillLinked: (_, { linkedChoiceId }) => linkedChoiceId === "k1",
      saved: () => ({ saved: "choices" })
    },
    {
      words: () => words,
      failed: (what, error, { sent, whether }) =>
        `${what} [${sent ? "sent" : "not sent"}, ${whether}] ${error instanceof Error ? error.message : ""}`,
      unshown: () => "Done, not shown.",
      // No reply ("Lost…") is no known outcome.
      known: (error) =>
        !(error instanceof Error && error.message.startsWith("Lost")),
      counted: () => {
        breaksIf(breaks.counts);
        return { placed: 1, total: 1 };
      },
      stateLabel: () => "Final · Jul 2",
      sends: (save, { work, done, failed }) => {
        elsewhere.push({ work, done, failed: failed(new Error("No.")) });
        return save;
      },
      started: () => told.push("started"),
      says: (what) => told.push(what),
      problem: (what) => problems.push(what),
      moved: (runId, campers) => {
        moved[runId] = campers.map(({ camperId }) => camperId);
      },
      finalized: ({ id }) => {
        breaksIf(breaks.finalized);
        told.push(["finalized", id]);
      },
      ended: (isHere, isDone) =>
        told.push(["ended", isHere, ...(isDone ? [] : ["not done"])])
    }
  );
  void open.read();
  await next("runs").answer([ONE, TWO]);
  await next("run").answer(view);
  const shown = (): unknown => {
    const { state } = open;
    return state.is === "open" && state.run.is === "open"
      ? [state.run.id, state.run.view.revision]
      : null;
  };
  const goesToWeekTwo = async (): Promise<void> => {
    void open.pick({ week: "w2" });
    await next("run").answer(viewOf(TWO));
  };
  const goesBack = async (as: View = view): Promise<void> => {
    void open.pick({ week: "w1" });
    await next("run").answer(as);
  };
  /** What was said since it was last asked. */
  const news = (): unknown[] => told.splice(0);
  return {
    open,
    saves,
    calls,
    asks,
    next,
    problems,
    moved,
    elsewhere,
    shown,
    goesToWeekTwo,
    goesBack,
    news
  };
}
export const SAVED = viewOf(ONE, { revision: 5 });
