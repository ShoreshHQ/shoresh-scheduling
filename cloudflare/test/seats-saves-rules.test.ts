/**
 * Assign Seats, Finalize and a new version (`screens/seats/saves.ts`), from the rules in docs/protocol: what
 * is sent, what is said of how it ended, and where.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Placed } from "../../screens/seats/asking.ts";
import {
  info,
  ONE,
  onWeekOne,
  SAVED,
  TWO,
  viewOf
} from "./seats-saves-page.ts";

const PLACED: Placed = {
  seats: [
    {
      camperId: "ivy",
      timeId: "tue",
      activityId: "drama-activity",
      locked: false
    }
  ],
  dropped: []
};
describe("Assign Seats", () => {
  it("asks the core, saves its answer, shows it, and says how many were placed", async () => {
    const at = await onWeekOne();
    void at.saves.assign();
    assert.deepEqual(at.news(), ["started", "Assigning spots…"]);
    const seats = at.next("seats");
    assert.equal((seats.sent as { saved: string }).saved, "choices");
    await seats.answer(PLACED);
    const assign = at.next("assign");
    assert.deepEqual(assign.sent, {
      runId: "one",
      revision: 4,
      seats: [
        {
          camperId: "ivy",
          day: "2027-07-06",
          blockId: "b1",
          offeringId: "drama",
          linkedChoiceId: null
        }
      ],
      dropped: [],
      closedOfferingIds: []
    });
    assert.deepEqual(at.shown(), ["one", 4]);
    await assign.answer(SAVED);
    assert.deepEqual(at.shown(), ["one", 5]);
    // Said at once: the runs are still being read again.
    assert.deepEqual(at.news(), ["1 of 1 placed."]);
    await at.next("runs").answer([ONE, TWO]);
    assert.deepEqual(at.news(), [["ended", true]]);
    assert.deepEqual(at.problems, []);
  });

  it("CORE-6.25: a core that gave no answer left nothing to be done; a save with none may have been", async () => {
    const at = await onWeekOne();
    void at.saves.assign();
    await at.next("seats").fail("Try again.");
    void at.saves.assign();
    await at.next("seats").answer(PLACED);
    await at.next("assign").fail("Lost.");
    const whether = "Assign spots for Chugim · Week 1 was done";
    assert.deepEqual(at.problems, [
      {
        words: `Spots weren't assigned. [not sent, ${whether}] Try again.`,
        yields: false,
        offersAssign: false
      },
      {
        words: `Spots weren't assigned. [sent, ${whether}] Lost.`,
        yields: false,
        offersAssign: false
      }
    ]);
    assert.deepEqual(at.shown(), ["one", 4]);
    // "Assigning spots…" isn't left there.
    assert.deepEqual(at.news().slice(-2), ["", ["ended", true, "not done"]]);
  });

  it("ELECT-4.13: says whom it moved out of something closed, of that run, until the next time", async () => {
    const closed = viewOf(ONE, {
      closedOfferingIds: ["archery"],
      seats: [
        {
          id: "x1",
          camperId: "ivy",
          day: "2027-07-06",
          blockId: "b1",
          offeringId: "archery",
          locked: false
        }
      ]
    });
    const at = await onWeekOne(closed);
    void at.saves.assign();
    await at.next("seats").answer(PLACED);
    const assign = at.next("assign");
    // Not before it is saved.
    assert.deepEqual(at.moved, {});
    await assign.answer(SAVED);
    assert.deepEqual(at.moved, { one: ["ivy"] });
    await at.next("runs").answer([ONE, TWO]);
    void at.saves.assign();
    await at.next("seats").answer(PLACED);
    await at.next("assign").answer(SAVED);
    assert.deepEqual(at.moved, { one: [] });
  });
});

describe("Finalize", () => {
  const FINAL = viewOf({ ...ONE, status: "Final" }, { revision: 5 });

  it("says it is final, and tells every screen's Versions once the runs are read again (WEEK-6.7)", async () => {
    const at = await onWeekOne();
    void at.saves.finalize();
    const finalize = at.next("finalize");
    assert.deepEqual(finalize.sent, { runId: "one", revision: 4 });
    await finalize.answer(FINAL);
    assert.deepEqual(at.news(), ["started", "Finalized: Final · Jul 2."]);
    await at.next("runs").answer([FINAL.run, TWO]);
    assert.deepEqual(at.news(), [
      ["finalized", "one"],
      ["ended", true]
    ]);
  });

  it("offers Assign Again only when that is what was asked for", async () => {
    const at = await onWeekOne();
    void at.saves.newVersion();
    await at.next("newVersion").fail("Assign Again first.");
    assert.equal(at.problems.pop()?.offersAssign, false);
    void at.saves.finalize();
    await at
      .next("finalize")
      .fail("Schedule changed since spots were assigned. Assign Again first.");
    void at.saves.finalize();
    await at.next("finalize").fail("Drama is over its spots.");
    assert.deepEqual(
      at.problems.map(({ offersAssign }) => offersAssign),
      [true, false]
    );
    assert.match(at.problems[0]?.words ?? "", /^Not finalized\. \[sent/);
  });

  it("ELECT-5.12: done after the person went to another week, it is told, and that week stays as it is", async () => {
    const at = await onWeekOne();
    void at.saves.finalize();
    const finalize = at.next("finalize");
    await at.goesToWeekTwo();
    await finalize.answer(FINAL);
    await at.next("runs").answer([FINAL.run, TWO]);
    assert.deepEqual(at.shown(), ["two", 4]);
    assert.deepEqual(at.news(), [
      "started",
      ["finalized", "one"],
      ["ended", false]
    ]);
  });
});

describe("a new version", () => {
  const DRAFT = viewOf(info("draft", "w1"), { revision: 1 });

  it("opens the draft it started, and says what it keeps", async () => {
    const at = await onWeekOne(viewOf({ ...ONE, status: "Final" }));
    void at.saves.newVersion();
    const call = at.next("newVersion");
    assert.equal(call.sent, "one");
    await call.answer(DRAFT);
    assert.deepEqual(at.shown(), ["draft", 1]);
    assert.deepEqual(at.news(), [
      "started",
      "A new draft of these spots, with the choices, locks and moves made by hand."
    ]);
    await at.next("runs").answer([ONE, TWO, DRAFT.run]);
    assert.deepEqual(at.news(), [["ended", true]]);
  });

  it("CORE-6.25: refused, says these weren't reopened", async () => {
    const at = await onWeekOne();
    void at.saves.newVersion();
    await at.next("newVersion").fail("No.");
    assert.deepEqual(at.problems, [
      {
        words:
          "Spots not reopened. [sent, a new version of Chugim · Week 1 was started] No.",
        yields: false,
        offersAssign: false
      }
    ]);
  });
});

describe("ELECT-5.12: an answer that comes when the person has gone elsewhere", () => {
  it("a failure is said by its own seats' name, and offers nothing there", async () => {
    const at = await onWeekOne();
    void at.saves.finalize();
    const finalize = at.next("finalize");
    await at.goesToWeekTwo();
    await finalize.fail("Assign Again first.");
    const [problem] = at.problems;
    assert.match(problem?.words ?? "", /^Chugim · Week 1: Not finalized\./);
    assert.equal(problem?.yields, true);
    assert.equal(problem.offersAssign, false);
    assert.deepEqual(at.news().at(-1), ["ended", false, "not done"]);
  });

  it("seats assigned for one week never show under another's name, and are there when it is back", async () => {
    const at = await onWeekOne();
    void at.saves.assign();
    await at.next("seats").answer(PLACED);
    const assign = at.next("assign");
    await at.goesToWeekTwo();
    await at.goesBack();
    await assign.answer(SAVED);
    assert.deepEqual(at.shown(), ["one", 5]);
    await at.next("runs").answer([ONE, TWO]);
    assert.deepEqual(at.news().at(-1), ["ended", true]);
  });

  it("ELECT-5.12: the core still working, the save is of the week it was asked for", async () => {
    const at = await onWeekOne();
    void at.saves.assign();
    const seats = at.next("seats");
    await at.goesToWeekTwo();
    await seats.answer(PLACED);
    const assign = at.next("assign");
    assert.equal((assign.sent as { runId: string }).runId, "one");
    await assign.answer(SAVED);
    assert.deepEqual(at.shown(), ["two", 4]);
    await at.next("runs").answer([ONE, TWO]);
    assert.deepEqual(at.news(), [
      "started",
      "Assigning spots…",
      "",
      ["ended", false]
    ]);
  });
});

describe("ELECT-5.11: the runs not read again after a save", () => {
  it("it was done, and that is said, never over what is said already", async () => {
    const at = await onWeekOne();
    void at.saves.finalize();
    await at.next("finalize").answer(SAVED);
    await at.next("runs").fail("No.");
    assert.deepEqual(at.problems, [
      { words: "Done, not shown.", yields: true, offersAssign: false }
    ]);
    // Finalized all the same.
    assert.deepEqual(at.news().slice(-2), [
      ["finalized", "one"],
      ["ended", true]
    ]);
  });

  it("nothing over a run opened since", async () => {
    const at = await onWeekOne();
    void at.saves.finalize();
    await at.next("finalize").answer(SAVED);
    const runs = at.next("runs");
    await at.goesToWeekTwo();
    await runs.fail("No.");
    assert.deepEqual(at.problems, []);
  });
});

describe("CORE-6.25: done, and the screen fails after", () => {
  // Said as not done, it would be asked for a second time.
  const DONE = [
    { words: "Done, not shown.", yields: false, offersAssign: false }
  ];
  it("as the seats are put on screen", async () => {
    const at = await onWeekOne();
    void at.saves.finalize();
    at.open.onChange(() => {
      throw new Error("Couldn't draw.");
    });
    await at.next("finalize").answer(SAVED);
    assert.deepEqual(at.problems, DONE);
    assert.deepEqual(at.news().at(-1), ["ended", true]);
  });

  it("as what was done is said", async () => {
    const at = await onWeekOne(viewOf(ONE), { counts: true });
    void at.saves.assign();
    await at.next("seats").answer(PLACED);
    await at.next("assign").answer(SAVED);
    assert.deepEqual(at.problems, DONE);
    assert.deepEqual(at.news().slice(-2), ["", ["ended", true]]);
  });

  it("as Versions is told", async () => {
    const at = await onWeekOne(viewOf(ONE), { finalized: true });
    void at.saves.finalize();
    await at.next("finalize").answer(SAVED);
    await at.next("runs").answer([ONE, TWO]);
    assert.deepEqual(at.problems, DONE);
    assert.deepEqual(at.news().at(-1), ["ended", true]);
  });
});

it("CORE-6.39: what the page around says once the screen has gone names the seats", async () => {
  const at = await onWeekOne();
  void at.saves.assign();
  await at.next("seats").answer(PLACED);
  await at.next("assign").answer(SAVED);
  await at.next("runs").answer([ONE, TWO]);
  void at.saves.finalize();
  await at.next("finalize").answer(SAVED);
  await at.next("runs").answer([ONE, TWO]);
  void at.saves.newVersion();
  assert.deepEqual(
    at.elsewhere.map(({ work, done }) => [work, done]),
    [
      ["assign one", "Chugim · Week 1: Spots assigned."],
      ["finalize one", "Chugim · Week 1: Finalized."],
      ["reopen one", "Chugim · Week 1: A new draft was started."]
    ]
  );
  at.elsewhere.forEach(({ failed }) => {
    assert.match(failed, /^Chugim · Week 1: .*\[sent/);
  });
});

it("does nothing while no run is open", async () => {
  const at = await onWeekOne();
  const before = at.calls.length;
  await at.goesToWeekTwo();
  void at.saves.assign();
  assert.equal(at.calls.length, before + 1);
});

describe("CORE-6.25: a save the door kept and couldn't read back", () => {
  const unshown = { doneUnshown: true, cause: new Error("The read failed.") };
  /** Done and unread, then the season's runs and the run read again. */
  async function savedAndRead(
    at: Awaited<ReturnType<typeof onWeekOne>>,
    of: string
  ): Promise<void> {
    at.news();
    await at.next(of).reject(unshown);
    await at.next("runs").answer([ONE, TWO]);
    await at.next("run").answer(SAVED);
    assert.deepEqual(at.shown(), ["one", 5]);
  }
  it("CORE-6.25: Finalize, read again, is said as an ordinary one: nothing says it couldn't be shown", async () => {
    const at = await onWeekOne();
    void at.saves.finalize();
    await savedAndRead(at, "finalize");
    assert.deepEqual(at.problems, []);
    assert.deepEqual(at.news(), [
      "Finalized: Final · Jul 2.",
      ["finalized", "one"],
      ["ended", true]
    ]);
  });
  it("CORE-6.25: Assign Seats, read again, says how many were placed", async () => {
    const at = await onWeekOne();
    void at.saves.assign();
    await at.next("seats").answer(PLACED);
    await savedAndRead(at, "assign");
    assert.deepEqual(at.problems, []);
    assert.deepEqual(at.news(), ["1 of 1 placed.", ["ended", true]]);
  });
  // The new draft isn't the run read again: the words stay that it couldn't be shown.
  it("CORE-6.25: a new version is said as done and not shown, and the seats are read again", async () => {
    const at = await onWeekOne();
    void at.saves.newVersion();
    await savedAndRead(at, "newVersion");
    assert.deepEqual(
      at.problems.map(({ words }) => words),
      ["Done, not shown."]
    );
    assert.deepEqual(at.news().at(-1), ["ended", true]);
  });
  it("CORE-6.25: the run can't be read again: the seats from before go, so nothing is offered on them again", async () => {
    const at = await onWeekOne();
    void at.saves.finalize();
    await at.next("finalize").reject(unshown);
    await at.next("runs").answer([ONE, TWO]);
    await at.next("run").fail("No.");
    assert.equal(at.shown(), null);
  });
  it("CORE-6.25: read again fails too: still said as done, never Try again", async () => {
    const at = await onWeekOne();
    void at.saves.finalize();
    await at.next("finalize").reject(unshown);
    await at.next("runs").fail("No.");
    assert.equal(at.shown(), null);
    const { state } = at.open;
    assert.equal(
      state.is === "open" ? state.problem?.words : "",
      "Done, not shown."
    );
  });
});
