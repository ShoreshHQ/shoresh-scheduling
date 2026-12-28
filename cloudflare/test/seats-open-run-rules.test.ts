/** Which run Elective Seats has open (`screens/seats/open-run.ts`), from the rules: what a page is told. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openRun,
  type OpenRun,
  type SeatsState
} from "../../screens/seats/open-run.ts";
import type {
  RunInfo,
  SeatsSetup,
  SentTo
} from "../../screens/seats/start-at.ts";
import type { SeatTerm, SeatWords } from "../../screens/seats/words.ts";

interface View {
  readonly run: { readonly id: string };
  readonly seats: string;
}
const SETUP: SeatsSetup = {
  seasonId: "se1",
  sets: [
    { id: "chugim", name: "Chugim" },
    { id: "swim", name: "Swim" }
  ],
  weeks: [
    { id: "w1", name: "Week 1" },
    { id: "w2", name: "Week 2" }
  ],
  schedules: [
    { id: "gen1", weekId: "w1", name: "Generated Schedule · Published" },
    { id: "man1", weekId: "w1", name: "Manual Build" },
    { id: "gen2", weekId: "w2", name: "Generated Schedule" }
  ]
};
const info = (
  id: string,
  setId: string,
  scheduleId: string,
  status: RunInfo["status"] = "Committed"
): RunInfo => ({
  id,
  setId,
  scheduleId,
  weekId: scheduleId.endsWith("1") ? "w1" : "w2",
  status
});
/** Chugim: Week 1 final, then a draft, then final again; Week 2 a draft, the latest made. */
const RUNS = [
  info("final", "chugim", "gen1", "Final"),
  info("draft", "chugim", "gen1"),
  info("later", "chugim", "gen1", "Final"),
  info("two", "chugim", "gen2")
];
const said = (term: SeatTerm): string =>
  term === "Elective" ? "Chug" : `${term.toLowerCase()}s`;
const words: SeatWords = {
  s: said,
  p: said,
  sIn: said,
  pIn: said,
  aIn: said,
  sFirst: said,
  pFirst: said
};

interface Asked<Answer> {
  readonly of: string;
  readonly answer: (answer: Answer) => Promise<void>;
  readonly fail: (why: string) => Promise<void>;
}
const heard = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));
/** Answers a read when the test says. */
function asking<Answer>(asked: Asked<Answer>[]) {
  return (of: string): Promise<Answer> =>
    new Promise((resolve, reject) => {
      asked.push({
        of,
        answer: (answer) => {
          resolve(answer);
          return heard();
        },
        fail: (why) => {
          reject(new Error(why));
          return heard();
        }
      });
    });
}
interface Page {
  setup: SeatsSetup | null;
  sentTo: SentTo | null;
  readonly open: OpenRun<RunInfo, View>;
  readonly lists: Asked<readonly RunInfo[]>[];
  readonly reads: Asked<View>[];
}
function page(sentTo: SentTo | null = null): Page {
  const lists: Page["lists"] = [];
  const reads: Page["reads"] = [];
  const made: Page = {
    setup: SETUP,
    sentTo,
    lists,
    reads,
    open: openRun<RunInfo, View>(
      {
        runs: asking(lists),
        run: asking(reads),
        why: (error) => (error instanceof Error ? error.message : "")
      },
      {
        setup: () => made.setup,
        words: () => words,
        sentTo: () => made.sentTo
      }
    )
  };
  return made;
}
const view = (id: string, seats = "as read"): View => ({ run: { id }, seats });
/** On the page with the season's runs read; the run it starts on is still being read. */
async function started(
  sentTo: SentTo | null = null,
  runs: readonly RunInfo[] = RUNS
): Promise<Page> {
  const made = page(sentTo);
  void made.open.read();
  await made.lists[0]?.answer(runs);
  return made;
}
const WEEK_1: SentTo = { setId: "chugim", weekId: "w1" };
type Open = Extract<SeatsState<RunInfo, View>, { is: "open" }>;
function opened({ open: { state } }: Page): Open {
  assert.ok(state.is === "open", state.is);
  return state;
}

it("ELECT-6.5: starts on the schedule of the set's latest run that week, and on its draft over a newer final run", async () => {
  const at = await started();
  assert.deepEqual(opened(at).run, { is: "reading", id: "two" });
  void at.open.pick({ week: "w1" });
  assert.deepEqual(opened(at).run, { is: "reading", id: "draft" });
  assert.deepEqual(
    opened(at).versions.map(({ id }) => id),
    ["later", "draft", "final"]
  );
  const newer = await started(WEEK_1, [
    ...RUNS,
    info("other", "chugim", "man1", "Final")
  ]);
  assert.equal(opened(newer).at.scheduleId, "man1");
});

it("ELECT-6.5: with no run that week, the week's first schedule; the one picked is not remembered", async () => {
  const at = await started({ setId: "swim", weekId: "w1" });
  assert.equal(opened(at).at.scheduleId, "gen1");
  void at.open.pick({ schedule: "man1" });
  assert.equal(opened(at).at.scheduleId, "man1");
  assert.deepEqual(opened(at).run, {
    is: "none",
    words: "No choices imported for Swim on Week 1's Manual Build yet."
  });
  void at.open.pick({ week: "w2" });
  assert.deepEqual(opened(at).run, {
    is: "none",
    words: "No choices imported for Swim in Week 2 yet."
  });
  void at.open.pick({ week: "w1" });
  assert.equal(opened(at).at.scheduleId, "gen1");
  assert.deepEqual(opened(at).run, {
    is: "none",
    words: "No choices imported for Swim on Week 1's Generated Schedule yet."
  });
});

it("ELECT-6.5: sent by a Roots card, it starts on that card's run and schedule, once", async () => {
  const card = { ...WEEK_1, scheduleId: "gen1", runId: "final" };
  const at = await started(card);
  assert.deepEqual(opened(at).run, { is: "reading", id: "final" });
  // Later, the season read again leaves the person where they have gone since (ELECT-5.12).
  void at.open.pick({ week: "w2" });
  void at.open.read();
  await at.lists[1]?.answer(RUNS);
  assert.deepEqual(opened(at).run, { is: "reading", id: "two" });
});

it("ELECT-6.5: a card whose run is on another schedule since starts on the set's own latest", async () => {
  const at = await started({ ...WEEK_1, scheduleId: "man1", runId: "final" });
  assert.deepEqual(opened(at).run, { is: "reading", id: "draft" });
});

it("sent somewhere before the season's runs are read: that run is the one opened", async () => {
  const at = page();
  void at.open.read();
  await at.open.goTo({ ...WEEK_1, scheduleId: "gen1", runId: "final" });
  assert.deepEqual(at.open.state, { is: "reading" });
  await at.lists[0]?.answer(RUNS);
  assert.deepEqual(opened(at).run, { is: "reading", id: "final" });
});

it("ELECT-5.12: another run opened, the seats before are gone at once, and stay gone when it can't be read", async () => {
  const at = await started();
  await at.reads[0]?.answer(view("two"));
  assert.deepEqual(opened(at).run, {
    is: "open",
    id: "two",
    view: view("two")
  });
  void at.open.pick({ week: "w1" });
  assert.deepEqual(opened(at).run, { is: "reading", id: "draft" });
  await at.reads[1]?.fail("Try again.");
  assert.deepEqual(opened(at).run, { is: "notRead", id: "draft" });
  // ELECT-5.11: said over that run, with the versions still there, and gone at the next pick.
  assert.equal(
    opened(at).problem?.words,
    "Couldn't open these Chug seatss. Try again."
  );
  assert.equal(opened(at).versions.length, 3);
  void at.open.pick({ version: "draft" });
  assert.deepEqual(opened(at).run, { is: "reading", id: "draft" });
  assert.equal(opened(at).problem, null);
});

it("ELECT-5.12: the same run read again keeps its seats meanwhile, and when that fails", async () => {
  const at = await started();
  await at.reads[0]?.answer(view("two"));
  void at.open.read();
  await at.lists[1]?.answer(RUNS);
  assert.equal(opened(at).run.is, "open");
  await at.reads[1]?.fail("Try again.");
  assert.equal(opened(at).run.is, "open");
  assert.notEqual(opened(at).problem, null);
});

it("ELECT-5.12: an answer after the person went elsewhere shows nothing, and ELECT-5.11: says nothing", async () => {
  const at = await started();
  void at.open.pick({ week: "w1" });
  await at.reads[0]?.answer(view("two"));
  assert.deepEqual(opened(at).run, { is: "reading", id: "draft" });
  void at.open.pick({ week: "w2" });
  await at.reads[1]?.fail("Try again.");
  assert.equal(opened(at).problem, null);
  await at.reads[2]?.answer(view("two", "newest"));
  assert.deepEqual(opened(at).run, {
    is: "open",
    id: "two",
    view: view("two", "newest")
  });
});

it("ELECT-5.12: a read sent before a save's answer never puts older seats back, nor says it failed", async () => {
  for (const ends of ["answers", "fails"]) {
    const at = await started();
    at.open.took(view("new", "just saved"));
    await (ends === "answers"
      ? at.reads[0]?.answer(view("two", "older"))
      : at.reads[0]?.fail("Try again."));
    assert.deepEqual(opened(at).run, {
      is: "open",
      id: "new",
      view: view("new", "just saved")
    });
    assert.equal(opened(at).problem, null);
  }
});

it("ELECT-5.11: the season's runs keep what they found though a week was picked meanwhile", async () => {
  const at = await started();
  void at.open.read();
  void at.open.pick({ week: "w1" });
  await at.lists[1]?.answer([...RUNS, info("new", "chugim", "gen1")]);
  assert.equal(opened(at).versions[0]?.id, "new");
  assert.deepEqual(opened(at).run, { is: "reading", id: "draft" });
});

it("ELECT-5.11: an older read of the season's runs says nothing and changes nothing after a newer", async () => {
  const at = page();
  void at.open.read();
  void at.open.read();
  await at.lists[0]?.fail("Try again.");
  assert.deepEqual(at.open.state, { is: "reading" });
  await at.lists[1]?.answer(RUNS);
  assert.equal(opened(at).problem, null);
  void at.open.read();
  void at.open.read();
  await at.lists[3]?.answer(RUNS);
  await at.lists[2]?.answer([]);
  assert.equal(opened(at).versions.length, 1);
});

it("ELECT-5.11: the season's runs that can't be read are said, until the next try reads them", async () => {
  const at = page();
  void at.open.read();
  await at.lists[0]?.fail("Try again.");
  assert.deepEqual(at.open.state, {
    is: "notRead",
    problem: { words: "Couldn't open Chug seatss. Try again.", run: null }
  });
  void at.open.read();
  await at.lists[1]?.answer(RUNS);
  assert.deepEqual(opened(at).run, { is: "reading", id: "two" });
  assert.equal(opened(at).problem, null);
});

it("ELECT-5.11: seats that couldn't be read again and were deleted since: nothing is said over those opened instead", async () => {
  const at = await started();
  await at.reads[0]?.answer(view("two"));
  void at.open.read();
  await at.lists[1]?.answer(RUNS);
  await at.reads[1]?.fail("Try again.");
  assert.notEqual(opened(at).problem, null);
  at.setup = { ...SETUP, weeks: SETUP.weeks.slice(0, 1) };
  void at.open.read();
  await at.lists[2]?.answer(RUNS.slice(0, 3));
  assert.deepEqual(opened(at).run, { is: "reading", id: "draft" });
  assert.equal(opened(at).problem, null);
  await at.reads[2]?.answer(view("draft"));
  assert.equal(opened(at).problem, null);
});

it("ELECT-5.11: a save's answer is its seats too: that they couldn't be read again goes", async () => {
  const at = await started();
  await at.reads[0]?.fail("Try again.");
  at.open.took(view("two", "just saved"));
  assert.equal(opened(at).problem, null);
});

it("ELECT-5.11: the same seats read again keep what is said of them until they are read", async () => {
  const at = await started();
  await at.reads[0]?.fail("Try again.");
  const { problem } = opened(at);
  assert.equal(problem?.run, "two");
  void at.open.read();
  await at.lists[1]?.answer(RUNS);
  assert.equal(opened(at).problem, problem);
  await at.reads[1]?.answer(view("two"));
  assert.equal(opened(at).problem, null);
  // The season not read again is still so when its seats, asked for before, come.
  void at.open.read();
  await at.lists[2]?.answer(RUNS);
  void at.open.read();
  await at.lists[3]?.fail("Try again.");
  await at.reads[2]?.answer(view("two", "newest"));
  assert.equal(opened(at).problem?.run, null);
});

it("a run made here while the season is read: it is read again, with that run in it", async () => {
  const at = await started(WEEK_1);
  void at.open.read();
  at.open.took(view("new"));
  const again = at.open.readRuns();
  await at.lists[2]?.answer([...RUNS, info("new", "chugim", "gen1")]);
  await again;
  await at.lists[1]?.answer(RUNS);
  assert.equal(at.lists.length, 4);
  assert.equal(opened(at).versions[0]?.id, "new");
  await at.lists[3]?.answer([...RUNS, info("new", "chugim", "gen1")]);
  assert.deepEqual(opened(at).run, {
    is: "open",
    id: "new",
    view: view("new")
  });
});

it("a set, week or run deleted meanwhile: the person is moved to one that is there", async () => {
  const at = await started(WEEK_1);
  at.setup = {
    ...SETUP,
    weeks: SETUP.weeks.slice(1),
    schedules: SETUP.schedules.slice(2)
  };
  void at.open.read();
  await at.lists[1]?.answer(RUNS.slice(3));
  assert.deepEqual(opened(at).run, { is: "reading", id: "two" });
  assert.equal(opened(at).at.weekId, "w2");
});

it("sent to what is gone, or to where they are: they stay, and nothing is read", async () => {
  const at = await started();
  const { visit } = at.open;
  await at.open.goTo({ setId: "gone", weekId: "gone", runId: "gone" });
  await at.open.goTo({ setId: "chugim", weekId: "w2", runId: "two" });
  assert.equal(at.open.visit, visit);
  assert.equal(at.reads.length, 1);
});

it("no season yet: nothing is asked; no elective set: what to do first; cleared: none is open", async () => {
  const none = page();
  none.setup = null;
  await none.open.read();
  assert.deepEqual(none.open.state, { is: "reading" });
  assert.equal(none.lists.length, 0);
  none.setup = { ...SETUP, sets: [] };
  void none.open.read();
  await none.lists[0]?.answer([]);
  assert.equal(
    opened(none).noSets,
    "No electivesets yet. Make one on Chug first."
  );
  const at = await started();
  await at.reads[0]?.answer(view("two"));
  at.open.closed();
  assert.equal(opened(at).run.is, "none");
});

it("Clear left the seats that were open: what opens again is the draft, as on coming there", async () => {
  const at = await started({ ...WEEK_1, scheduleId: "gen1", runId: "final" });
  await at.reads[0]?.answer(view("final"));
  at.open.closed();
  void at.open.read();
  await at.lists[1]?.answer(RUNS);
  assert.deepEqual(opened(at).run, { is: "reading", id: "draft" });
});

it("tells every change until it is stopped", async () => {
  const at = await started();
  let told = 0;
  const stop = at.open.onChange(() => {
    told += 1;
  });
  void at.open.pick({ week: "w1" });
  assert.equal(told, 1);
  await at.reads[1]?.answer(view("draft"));
  assert.equal(told, 2);
  // The version already open is not read again.
  void at.open.pick({ version: "draft" });
  assert.equal(told, 2);
  stop();
  void at.open.pick({ week: "w2" });
  assert.equal(told, 2);
});

it("ELECT-5.12: seats just cleared stay gone when a read of them sent before is answered, or fails, after", async () => {
  for (const ends of ["answers", "fails"]) {
    const at = await started();
    at.open.closed();
    await (ends === "answers"
      ? at.reads[0]?.answer(view("two"))
      : at.reads[0]?.fail("Try again."));
    assert.equal(opened(at).run.is, "none");
    assert.equal(opened(at).problem, null);
  }
});
