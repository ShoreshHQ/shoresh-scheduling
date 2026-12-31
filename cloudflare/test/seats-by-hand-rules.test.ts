/**
 * A seat changed by hand on Elective Seats, Undo and Redo (`screens/seats/by-hand.ts`, `saves.ts`), from the
 * rules in docs/protocol: ELECT-5.16, 5.12 and 4.13, CORE-6.25.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readRun, type Seat } from "../../screens/seats/reading.ts";
import { isSameSeat, seatIn, whyNotBack } from "../../screens/seats/by-hand.ts";
import { ONE, onWeekOne, TWO, viewOf } from "./seats-saves-page.ts";

const IVY = { camperId: "ivy", day: "2027-07-06", blockId: "b1" };
const seat = (offeringId: string, more: Partial<Seat> = {}): Seat => ({
  id: "x1",
  ...IVY,
  offeringId,
  locked: false,
  byHand: false,
  linkedChoiceId: null,
  ...more
});
const held = (offeringId: string | null, more: object = {}) => ({
  offeringId,
  locked: false,
  byHand: false,
  linkedChoiceId: null,
  ...more
});
const NONE = held(null);
const LOCKED = { locked: true, byHand: true };
/** Week 1's draft, offering both electives, at a revision with these seats. */
const draft = (revision: number, seats: readonly Seat[], more: object = {}) => {
  const view = viewOf(ONE, { revision, seats });
  return {
    ...view,
    times: view.times.map((time) => ({
      ...time,
      offeringIds: ["archery", "drama"]
    })),
    ...more
  };
};

describe("ELECT-5.16: a seat as Undo knows it", () => {
  it("is where the camper is then, its lock and its linked choice; or none", () => {
    const view = draft(4, [
      seat("drama", { ...LOCKED, linkedChoiceId: "k1" }),
      seat("archery", { id: "x2", camperId: "maya" })
    ]);
    assert.deepEqual(
      seatIn(view, IVY),
      held("drama", { ...LOCKED, linkedChoiceId: "k1" })
    );
    assert.deepEqual(seatIn(view, { ...IVY, day: "2027-07-07" }), NONE);
  });

  it("is another once its elective, lock, by-hand mark or linked choice is", () => {
    const seatNow = held("drama", { ...LOCKED, linkedChoiceId: "k1" });
    assert.ok(isSameSeat(seatNow, { ...seatNow }));
    for (const other of [
      { offeringId: "archery" },
      { locked: false },
      { byHand: false },
      { linkedChoiceId: null }
    ]) {
      assert.ok(!isSameSeat(seatNow, { ...seatNow, ...other }));
    }
  });

  it("is by hand only while it is locked", () => {
    const view = draft(4, [seat("drama", { byHand: true })]);
    assert.equal(seatIn(view, IVY).byHand, false);
  });
});

describe("ELECT-5.16: why a seat can't go back as setup is now", () => {
  const why = (to: object, view: object = {}, from = held("drama")) =>
    whyNotBack(
      readRun(draft(4, [], view)),
      IVY,
      { from, to: { ...held("archery"), ...to } },
      ({ linkedChoiceId, offeringId, timeKey }) =>
        [linkedChoiceId, offeringId, timeKey].join() === "k1,archery,tue"
    );
  const GONE = "archery isn't offered then any more.";

  it("nothing stands in its way while its elective is offered then", () => {
    assert.equal(why({}), null);
    assert.equal(why({ linkedChoiceId: "k1" }), null);
  });
  it("its elective isn't offered then, or is closed that week though its time still lists it (ELECT-4.13)", () => {
    assert.equal(why({}, { times: viewOf(ONE).times }), GONE);
    assert.equal(why({}, { closedOfferingIds: ["archery"] }), GONE);
    assert.equal(why({}, { times: [] }), GONE);
    assert.equal(why({}, { campers: [] }), GONE);
  });
  it("an elective no longer in the set has no name to say", () => {
    assert.equal(
      why({ offeringId: "gone" }),
      "It isn't offered then any more."
    );
  });
  it("its linked choice isn't linked the same way", () => {
    assert.equal(
      why({ linkedChoiceId: "k2" }),
      "archery isn't linked the same way any more."
    );
  });
  it("no seat, or the lock alone of the same seat, always can", () => {
    const closed = { closedOfferingIds: ["archery"] };
    assert.equal(why(NONE, closed), null);
    assert.equal(why(LOCKED, closed, held("archery")), null);
  });
});

type Page = Awaited<ReturnType<typeof onWeekOne>>;
const MOVE = {
  at: IVY,
  to: { offeringId: "archery" },
  said: "Moved Ivy to Archery, locked.",
  label: "Moved Ivy to Archery · Tue"
};
const LOCK = {
  at: IVY,
  to: { locked: true },
  said: "Locked Ivy.",
  label: "Locked Ivy · Tue"
};
const MOVED = seat("archery", LOCKED);
/** Ivy, in Drama, moved to Archery by hand. */
async function moved(
  before = draft(4, [seat("drama", { linkedChoiceId: "k1" })])
) {
  const at = await onWeekOne(before);
  void at.saves.change(MOVE);
  await at.next("change").answer(draft(5, [MOVED]));
  at.news();
  return at;
}
const offers = ({ saves }: Page) => [saves.undoes, saves.redoes];

describe("a seat changed by hand", () => {
  it("is sent for the seats on screen, shown, and said; and can be undone", async () => {
    const at = await onWeekOne(draft(4, [seat("drama")]));
    assert.deepEqual(offers(at), [null, null]);
    void at.saves.change(MOVE);
    const change = at.next("change");
    assert.deepEqual(change.sent, {
      runId: "one",
      revision: 4,
      ...IVY,
      offeringId: "archery"
    });
    await change.answer(draft(5, [MOVED]));
    assert.deepEqual(at.shown(), ["one", 5]);
    // No version is another for it: the runs aren't read again.
    assert.deepEqual(at.calls, []);
    assert.deepEqual(at.news(), ["started", MOVE.said, ["ended", true]]);
    assert.deepEqual(offers(at), [MOVE.label, null]);
  });

  it("CORE-6.25: refused, says so of that seat, and there is nothing to undo", async () => {
    const at = await onWeekOne(draft(4, [seat("drama")]));
    void at.saves.change(LOCK);
    await at.next("change").fail("Lost.");
    assert.deepEqual(at.problems, [
      {
        words:
          "That spots wasn't changed. [sent, the change to Chugim · Week 1 was saved] Lost.",
        yields: false,
        offersAssign: false
      }
    ]);
    assert.deepEqual(at.news(), ["started", ["ended", true, "not done"]]);
    assert.deepEqual(offers(at), [null, null]);
  });

  it("CORE-6.39: the page around names the seats and which one", async () => {
    const at = await moved();
    assert.equal(at.elsewhere[0]?.work, "seat one ivy 2027-07-06 b1");
    assert.equal(at.elsewhere[0].done, `Chugim · Week 1: ${MOVE.said}`);
  });

  it("ELECT-5.12: answered on Week 2, that stays as it is; back on Week 1 it can be undone", async () => {
    const at = await onWeekOne(draft(4, [seat("drama")]));
    void at.saves.change(MOVE);
    const change = at.next("change");
    await at.goesToWeekTwo();
    at.news();
    await change.answer(draft(5, [MOVED]));
    assert.deepEqual(at.shown(), ["two", 4]);
    assert.deepEqual(at.news(), [["ended", false]]);
    assert.deepEqual(offers(at), [null, null]);
    await at.goesBack(draft(5, [MOVED]));
    assert.deepEqual(offers(at), [MOVE.label, null]);
  });
});

describe("ELECT-5.16: Undo and Redo", () => {
  it("Undo puts the seat back as it was in one save, its lock and linked choice with it; Redo makes it again", async () => {
    const at = await moved();
    void at.saves.undo();
    const undo = at.next("change");
    assert.deepEqual(undo.sent, {
      runId: "one",
      revision: 5,
      ...IVY,
      putBack: held("drama", { linkedChoiceId: "k1" })
    });
    await undo.answer(draft(6, [seat("drama", { linkedChoiceId: "k1" })]));
    assert.deepEqual(at.news(), [
      "started",
      `Undone: ${MOVE.label}`,
      ["ended", true]
    ]);
    assert.deepEqual(offers(at), [null, MOVE.label]);
    void at.saves.redo();
    const redo = at.next("change");
    assert.deepEqual(
      (redo.sent as { putBack: object }).putBack,
      held("archery", LOCKED)
    );
    await redo.answer(draft(7, [MOVED]));
    assert.equal(at.news()[1], `Redone: ${MOVE.label}`);
    assert.deepEqual(offers(at), [MOVE.label, null]);
  });

  it("a camper who had no seat has none again", async () => {
    const at = await moved(draft(4, []));
    void at.saves.undo();
    assert.deepEqual(
      (at.next("change").sent as { putBack: object }).putBack,
      NONE
    );
  });

  it("the last first; and a new change leaves nothing to redo", async () => {
    const at = await moved();
    void at.saves.change({ ...LOCK, to: { locked: false }, label: "Unlocked" });
    await at.next("change").answer(draft(6, [seat("archery")]));
    assert.equal(at.saves.undoes, "Unlocked");
    void at.saves.undo();
    await at.next("change").answer(draft(7, [MOVED]));
    assert.deepEqual(offers(at), [MOVE.label, "Unlocked"]);
    void at.saves.change(LOCK);
    await at.next("change").answer(draft(8, [MOVED]));
    assert.deepEqual(offers(at), [LOCK.label, null]);
  });

  it("once the seats are read again as someone else left them, there is nothing to undo, then or later", async () => {
    const at = await moved();
    void at.open.read();
    await at.next("runs").answer([ONE, TWO]);
    await at.next("run").answer(draft(6, [MOVED]));
    assert.deepEqual(offers(at), [null, null]);
    void at.saves.undo();
    assert.deepEqual(at.calls, []);
    void at.saves.change(LOCK);
    await at.next("change").answer(draft(7, [MOVED]));
    void at.saves.undo();
    await at.next("change").answer(draft(8, [MOVED]));
    assert.equal(at.saves.undoes, null);
  });

  it("someone else's change since: refused in the camp's words, and it stays to be tried", async () => {
    const at = await moved();
    void at.saves.undo();
    await at.next("change").fail("These have changed since.");
    // Read to see whether setup is why: it isn't.
    await at
      .next("run")
      .answer(draft(9, [MOVED], { closedOfferingIds: ["drama"] }));
    assert.match(
      at.problems[0]?.words ?? "",
      /\[sent, .*These have changed since\.$/
    );
    assert.deepEqual(offers(at), [MOVE.label, null]);
  });

  it("CORE-6.25: Undo or Redo with no answer may still be on its way: setup is not asked why, so nothing says it wasn't changed", async () => {
    const at = await moved();
    void at.saves.undo();
    at.news();
    await at.next("change").fail("Lost.");
    // Nothing is read that would explain a refusal there was none of.
    assert.deepEqual(at.calls, []);
    assert.equal(
      at.problems[0]?.words,
      "That spots wasn't changed. [sent, the change to Chugim · Week 1 was saved] Lost."
    );
    assert.deepEqual(offers(at), [MOVE.label, null]);
  });

  const WORDS = "That spots wasn't changed.";
  const LATER = `${WORDS} It was changed again later, and that change can't be undone.`;
  it("setup no longer allows it: said, and the next press reaches the change before, refused where that seat changed later", async () => {
    const at = await onWeekOne(draft(4, [seat("drama")]));
    void at.saves.change(LOCK);
    await at.next("change").answer(draft(5, [seat("drama", LOCKED)]));
    void at.saves.change(MOVE);
    await at.next("change").answer(draft(6, [MOVED]));
    void at.saves.undo();
    await at.next("change").fail("Not offered.");
    await at
      .next("run")
      .answer(draft(6, [MOVED], { closedOfferingIds: ["drama"] }));
    assert.equal(
      at.problems.pop()?.words,
      `${WORDS} drama isn't offered then any more.`
    );
    assert.deepEqual(offers(at), [LOCK.label, null]);
    at.news();
    for (let press = 0; press < 2; press += 1) {
      void at.saves.undo();
      assert.deepEqual(at.calls, []);
      assert.deepEqual(at.problems.pop(), {
        words: LATER,
        yields: false,
        offersAssign: false
      });
      assert.deepEqual(at.news(), ["started", ["ended", true, "not done"]]);
      assert.deepEqual(offers(at), [LOCK.label, null]);
    }
  });

  it("ELECT-5.12: refused once Week 2 is open, it still says why, naming Week 1's seats", async () => {
    const at = await moved();
    void at.saves.undo();
    const undo = at.next("change");
    await at.goesToWeekTwo();
    await undo.fail("Not offered.");
    const read = at.next("run");
    assert.equal(read.sent, "one");
    await read.answer(draft(5, [MOVED], { closedOfferingIds: ["drama"] }));
    assert.deepEqual(at.problems, [
      {
        words: `Chugim · Week 1: ${WORDS} drama isn't offered then any more.`,
        yields: true,
        offersAssign: false
      }
    ]);
  });
});
