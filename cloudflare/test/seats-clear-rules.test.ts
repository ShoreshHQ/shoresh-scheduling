/**
 * End-of-season Clear (`screens/seats/clear.ts`), from the rules in docs/protocol: what is drawn going and
 * staying, what is sent, and what is said of how it ended, and where.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clearShown,
  SEASON,
  seatClear,
  type ClearPanel,
  type SeasonPicture,
  type WeekPicture
} from "../../screens/seats/clear.ts";
import type { SeatWords } from "../../screens/seats/words.ts";
import {
  heard,
  info,
  ONE,
  onWeekOne,
  TWO,
  viewOf,
  words
} from "./seats-saves-page.ts";

const SUMMER = { id: "se1", name: "Summer 2027" };
const [W1, W2] = [
  { id: "w1", name: "Week 1" },
  { id: "w2", name: "Week 2" }
];
const week = (
  { id, name }: { readonly id: string; readonly name: string },
  more: Partial<WeekPicture> = {}
): WeekPicture => ({
  weekId: id,
  name,
  campers: 0,
  campersOnlyHere: 0,
  choices: 0,
  seats: 0,
  runs: 0,
  finals: 0,
  lastFinalized: null,
  working: [],
  workingEarlier: [],
  workingEarlierWhy: [],
  ...more
});
const FULL = week(W1, {
  campers: 1044,
  campersOnlyHere: 4,
  choices: 132,
  seats: 3120,
  runs: 2,
  finals: 2,
  lastFinalized: "2027-07-02"
});
const OTHER = week(W2, {
  campers: 1046,
  campersOnlyHere: 6,
  choices: 138,
  seats: 322,
  runs: 1,
  finals: 1
});
const PICTURE: SeasonPicture = {
  stamp: "abc",
  campers: 1050,
  weeks: [FULL, OTHER, week({ id: "w3", name: "Week 3" })],
  sets: ["Bechirot", "Chugim"],
  offerings: ["Archery"],
  linked: []
};
const shown = (
  picture: SeasonPicture | null,
  more: Partial<ClearPanel> = {},
  says: SeatWords = words
) =>
  clearShown(
    {
      ...{ season: SUMMER, week: W1, isOneWeek: false, problem: null },
      picture,
      ...more
    },
    says,
    (day) => (day === "2027-07-02" ? "Jul 2" : day)
  );
/** Each row as a line: "campers 4 +1,040 | 1,046 | -"; what goes is in brackets. */
const drawn = (now: ReturnType<typeof shown>): readonly string[] =>
  (now.table?.goes ?? []).map(({ key, cells }) =>
    [
      key,
      cells
        .map(({ says, isGoing }) => {
          const text =
            says === null
              ? "-"
              : says.count + (says.stay === null ? "" : ` +${says.stay}`);
          return isGoing ? `[${text}]` : text;
        })
        .join(" | ")
    ].join(" ")
  );

describe("what Clear draws", () => {
  it("the whole season: everything goes, every camper counted once", () => {
    const now = shown(PICTURE);
    assert.deepEqual(drawn(now), [
      "campers [1,044] | [1,046] | -",
      "choices [132] | [138] | -",
      "seats [3,120] | [322] | -",
      "runs [Final · Jul\u00a02] | [Final] | -"
    ]);
    assert.deepEqual(
      now.scopes.map(({ key, label, isOn }) => [key, label, isOn]),
      [
        [SEASON, "Whole Season · 3 week · 1,050 camper", true],
        ["w1", "Week 1 · 4 camper", false]
      ]
    );
    assert.equal(now.canClear, true);
  });
  it("one week: only its own goes, and of its campers only those no other week has", () => {
    const now = shown(PICTURE, { isOneWeek: true });
    assert.deepEqual(drawn(now), [
      "campers [4 +1,040] | 1,046 | -",
      "choices [132] | 138 | -",
      "seats [3,120] | 322 | -",
      "runs [Final · Jul\u00a02] | Final | -"
    ]);
    const [campers, , , runs] = now.table?.goes ?? [];
    assert.deepEqual(
      campers?.cells.map(({ says }) => says?.spoken),
      [
        "Week 1, camper: 4, goes; 1040 stay",
        "Week 2, camper: 1046, stays",
        undefined
      ]
    );
    // The day is only seen.
    assert.equal(runs?.cells[0]?.says?.spoken, "Week 1, spots: Final, goes");
  });
  it("a week never assigned or finalized is not called Final: its Draft / Final is empty", () => {
    const unbuilt = week(W2, { campers: 12, choices: 36 });
    const now = shown({ ...PICTURE, weeks: [FULL, unbuilt] });
    assert.equal(
      drawn(now).find((row) => row.startsWith("runs")),
      "runs [Final · Jul\u00a02] | -"
    );
    // With none in any week, the row is left out.
    const none = shown({ ...PICTURE, weeks: [unbuilt] });
    assert.deepEqual(drawn(none), ["campers [12]", "choices [36]"]);
  });
  it("not yet drawn, the season's choice says no count of weeks", () => {
    assert.deepEqual(
      shown(null).scopes.map(({ what, label }) => [what, label]),
      [
        ["", "Whole Season"],
        ["", "Week 1"]
      ]
    );
  });
  it("Shoresh's own words label what stays with each word capitalized", () => {
    const label = (says: SeatWords) =>
      shown(PICTURE, {}, says).table?.stays[0]?.label;
    const standard: SeatWords = {
      ...words,
      p: (term) => (term === "ElectiveSet" ? "Elective Sets" : "Electives"),
      pFirst: (term) => (term === "ElectiveSet" ? "Elective sets" : "Electives")
    };
    assert.equal(label(standard), "Elective Sets");
    const linked = shown(
      { ...PICTURE, linked: ["Archery double"] },
      {},
      {
        ...words,
        p: (term) => (term === "LinkedChoice" ? "Linked Choices" : term),
        pFirst: (term) => (term === "LinkedChoice" ? "Linked choices" : term)
      }
    ).table?.stays.find(({ key }) => key === "linked")?.label;
    assert.equal(linked, "Linked Choices");
    const chug = (): string => "Chug";
    assert.equal(
      label({ ...words, s: chug, p: chug, pFirst: chug }),
      "Chug Sets"
    );
  });
  it("sets, electives and linked choices stay, each with how many; none is left out", () => {
    const stays = (says?: SeatWords) =>
      shown(PICTURE, {}, says).table?.stays.map(({ label, spoken }) => [
        label,
        spoken
      ]);
    assert.deepEqual(stays(), [
      ["ElectiveSet", "ElectiveSet: 2, stay"],
      ["Elective", "Elective: 1, stay"]
    ]);
    // A camp whose word for both is the same can still tell them apart.
    const chug = (): string => "Chug";
    assert.equal(
      stays({ ...words, s: chug, p: chug, pFirst: chug })?.[0]?.[0],
      "Chug Sets"
    );
  });
  it("a row that is 0 in every week is left out, but not for campers that stay", () => {
    const picture = {
      ...PICTURE,
      weeks: [{ ...FULL, campersOnlyHere: 0, choices: 0, seats: 0 }]
    };
    assert.deepEqual(drawn(shown(picture, { isOneWeek: true })), [
      "campers [0 +1,044]",
      "runs [Final · Jul\u00a02]"
    ]);
  });
  it("API-1.181: seats still being worked on, where it would go: why is said, and it can't be pressed", () => {
    const picture = {
      ...PICTURE,
      weeks: [
        FULL,
        { ...OTHER, working: ["Chugim · Week 2", "Bechirot · Week 2"] }
      ]
    };
    const all = shown(picture);
    assert.equal(
      all.why,
      '"Bechirot · Week 2", "Chugim · Week 2" are still being worked on. Finalize first, then clear.'
    );
    assert.equal(all.canClear, false);
    assert.equal(drawn(all)[3], "runs [Final · Jul\u00a02] | [Draft]");
    // Another week's don't stop this one.
    const one = shown(picture, { isOneWeek: true });
    assert.deepEqual([one.why, one.canClear], [null, true]);
  });
  it("ELECT-2.12: and those on a schedule published before, in the camp's words", () => {
    const now = shown({
      ...PICTURE,
      weeks: [
        {
          ...FULL,
          working: ["Chugim · Week 1"],
          workingEarlier: ["Old"],
          workingEarlierWhy: ["Publish Week 1, then finalize."]
        }
      ]
    });
    assert.equal(
      now.why,
      '"Chugim · Week 1" is still being worked on. Finalize first, then clear. Publish Week 1, then finalize.'
    );
    const only = shown({
      ...PICTURE,
      weeks: [{ ...FULL, workingEarlier: ["Old"], workingEarlierWhy: ["Why."] }]
    });
    assert.deepEqual([only.why, only.canClear], ["Why.", false]);
    assert.match(drawn(only)[3] ?? "", /Draft/);
  });
  it("nothing there: it can't be pressed; campers in no week still go with the season", () => {
    const empty = { ...PICTURE, campers: 0, weeks: [week(W1)] };
    assert.equal(shown(empty).canClear, false);
    assert.equal(shown(null).canClear, false);
    assert.equal(shown({ ...empty, campers: 2 }).canClear, true);
    assert.equal(
      shown({ ...empty, campers: 2 }, { isOneWeek: true }).canClear,
      false
    );
  });
});

/** Clear on that page, all it was told, and its panel. */
async function clearing() {
  const at = await onWeekOne();
  let panel: ClearPanel | null = null;
  let season: typeof SUMMER | null = SUMMER;
  const told: unknown[] = [];
  const elsewhere: unknown[] = [];
  const clear = seatClear(
    at.open,
    { picture: at.asks("picture"), clear: at.asks("clear") },
    {
      words: () => words,
      season: () => season,
      notDrawn: (error) => `Not drawn. ${String(error)}`,
      failed: (what, error, whether) => `${what} [${whether}] ${String(error)}`,
      unshown: () => "Done, not shown.",
      sends: (sent, { work, done, failed }) => {
        elsewhere.push([work, done, failed("no")]);
        return sent;
      },
      changed: (now) => {
        panel = now;
      },
      started: () => told.push("started"),
      says: (what) => told.push(what),
      cleared: (isHere) => told.push(["cleared", isHere]),
      problem: (what) => told.push(what),
      ended: (how) => told.push(["ended", how])
    }
  );
  void clear.open();
  await at.next("picture").answer(PICTURE);
  return {
    ...at,
    clear,
    elsewhere,
    panel: () => panel,
    told: () => told.splice(0),
    goesToSeason: (to: typeof SUMMER | null) => {
      season = to;
    }
  };
}
const FAILED = "Nothing was cleared. [these spots were cleared] Error: No.";
const CLEARED = "Cleared these spots and 4 camper.";

describe("a Clear", () => {
  it("sends just what was drawn, then says what went and reads what is left", async () => {
    const at = await clearing();
    at.clear.pick("w1");
    void at.clear.clear();
    assert.deepEqual(at.told(), ["started"]);
    const sent = at.next("clear");
    assert.deepEqual(sent.sent, {
      seasonId: "se1",
      weekId: "w1",
      stamp: "abc"
    });
    assert.deepEqual(at.elsewhere, [
      [
        "clear seats se1 w1",
        "Cleared these spots.",
        "Nothing was cleared. [these spots were cleared] no"
      ]
    ]);
    await sent.answer({ campers: 4 });
    assert.deepEqual(at.told(), [CLEARED, ["cleared", true]]);
    assert.equal(at.panel(), null);
    // Gone from the screen at once, not once the rest is read.
    assert.equal(at.shown(), null);
    await at.next("runs").answer([TWO]);
    assert.deepEqual(at.told(), [["ended", { isDone: true, wasOpen: true }]]);
  });
  it("says thousands of campers that went as its other counts are said", async () => {
    const at = await clearing();
    void at.clear.clear();
    await at.next("clear").answer({ campers: 1500 });
    assert.equal(at.told()[1], "Cleared these spots and 1,500 camper.");
  });
  it("the whole season's names no week", async () => {
    const at = await clearing();
    void at.clear.clear();
    const sent = at.next("clear");
    assert.equal((sent.sent as { weekId: unknown }).weekId, null);
    await sent.answer({ campers: 0 });
    assert.equal(at.told()[1], "Cleared these spots.");
  });
  it("pressed again while it is sent, or before the season is drawn, sends nothing more", async () => {
    const at = await clearing();
    void at.clear.clear();
    void at.clear.clear();
    at.next("clear");
    assert.equal(at.calls.length, 0);
    // Nor is it opened over the one being sent.
    at.clear.leave();
    void at.clear.open();
    assert.equal(at.calls.length, 0);
    assert.equal(at.panel(), null);

    const unread = await clearing();
    void unread.clear.open();
    void unread.clear.clear();
    unread.next("picture");
    assert.equal(unread.calls.length, 0);
  });
  it("refused: why is said, and the season is drawn again as it now is, to look at and clear", async () => {
    const at = await clearing();
    void at.clear.clear();
    await at.next("clear").fail("No.");
    assert.equal(at.panel()?.problem, FAILED);
    // Held until it is drawn again.
    assert.deepEqual(at.told(), ["started"]);
    await at.next("picture").answer({ ...PICTURE, stamp: "def" });
    assert.equal(at.panel()?.problem, FAILED);
    assert.deepEqual(at.told(), [["ended", { isDone: false, wasOpen: true }]]);
    assert.deepEqual(at.shown(), ["one", 4]);
    void at.clear.clear();
    assert.equal(at.panel()?.problem, null);
    assert.equal((at.next("clear").sent as { stamp: string }).stamp, "def");
  });
  it("refused, and the season can't be drawn again: why it was refused stays", async () => {
    const at = await clearing();
    void at.clear.clear();
    await at.next("clear").fail("No.");
    await at.next("picture").fail("Gone.");
    assert.equal(at.panel()?.problem, FAILED);
  });
  it("ELECT-5.12: left while it is sent, the seats screen says how it ended", async () => {
    const at = await clearing();
    at.clear.pick("w1");
    void at.clear.clear();
    at.clear.leave();
    at.told();
    await at.next("clear").fail("No.");
    assert.deepEqual(at.told(), [
      { words: FAILED, isElsewhere: false },
      ["ended", { isDone: false, wasOpen: false }]
    ]);
    assert.equal(at.calls.length, 0);
  });
  it("ELECT-5.12: once another week is open, it names its own, and that week's seats stay", async () => {
    const at = await clearing();
    at.clear.pick("w1");
    void at.clear.clear();
    at.clear.leave();
    const sent = at.next("clear");
    await at.goesToWeekTwo();
    at.told();
    await sent.answer({ campers: 4 });
    assert.deepEqual(at.told(), [`Week 1: ${CLEARED}`, ["cleared", false]]);
    assert.deepEqual(at.shown(), ["two", 4]);
  });
  it("ELECT-5.12: failed then, it is said after what that week says", async () => {
    const at = await clearing();
    at.clear.pick("w1");
    void at.clear.clear();
    at.clear.leave();
    const sent = at.next("clear");
    await at.goesToWeekTwo();
    at.told();
    await sent.fail("No.");
    assert.deepEqual(at.told()[0], {
      words: `Week 1: ${FAILED}`,
      isElsewhere: true
    });
  });
  it("of the whole season, takes whichever week is open by then", async () => {
    const at = await clearing();
    void at.clear.clear();
    at.clear.leave();
    const sent = at.next("clear");
    await at.goesToWeekTwo();
    at.told();
    await sent.answer({ campers: 1050 });
    assert.deepEqual(at.told()[1], ["cleared", true]);
    assert.equal(at.shown(), null);
  });
  it("another season is open by then: named, and what is on screen stays", async () => {
    const at = await clearing();
    void at.clear.clear();
    at.clear.leave();
    at.goesToSeason({ id: "se2", name: "Summer 2028" });
    at.told();
    await at.next("clear").answer({ campers: 0 });
    assert.deepEqual(at.told(), [
      "Summer 2027: Cleared these spots.",
      ["cleared", false]
    ]);
    assert.deepEqual(at.shown(), ["one", 4]);
  });
});

it("setup taken away while a Clear is sent: how it ended is said by the season's name", async () => {
  for (const isDone of [true, false]) {
    const at = await clearing();
    void at.clear.clear();
    at.clear.leave();
    at.goesToSeason(null);
    at.told();
    const sent = at.next("clear");
    await (isDone ? sent.answer({ campers: 0 }) : sent.fail("No."));
    assert.deepEqual(
      at.told()[0],
      isDone
        ? "Summer 2027: Cleared these spots."
        : { words: `Summer 2027: ${FAILED}`, isElsewhere: true }
    );
  }
});

describe("ELECT-5.17: a Clear too large for one request, with no seats to carry it on", () => {
  const PART = { campers: 3000, campersLeft: 1500 };
  const MORE = "Cleared 3,000 of 4,500 camper. Press Clear again for the rest.";

  it("says how far it got, draws the season again, and Clear is pressed for the rest", async () => {
    const at = await clearing();
    void at.clear.clear();
    at.told();
    await at.next("clear").answer(PART);
    assert.equal(at.panel()?.problem, MORE);
    await at.next("picture").answer({ ...PICTURE, stamp: "def" });
    assert.equal(at.panel()?.problem, MORE);
    assert.deepEqual(at.told(), [["ended", { isDone: false, wasOpen: true }]]);
    void at.clear.clear();
    assert.equal((at.next("clear").sent as { stamp: string }).stamp, "def");
  });
  it("what went belongs to the scope it was said of: another picked, it neither stays nor returns", async () => {
    const at = await clearing();
    at.clear.pick("w1");
    void at.clear.clear();
    await at.next("clear").answer(PART);
    at.clear.pick(SEASON);
    assert.equal(at.panel()?.problem, null);
    await at.next("picture").answer(PICTURE);
    assert.equal(at.panel()?.problem, null);
  });
  it("left meanwhile, the seats screen says it, by the season's name once elsewhere", async () => {
    const at = await clearing();
    void at.clear.clear();
    at.clear.leave();
    at.goesToSeason({ id: "se2", name: "Summer 2028" });
    at.told();
    await at.next("clear").answer(PART);
    assert.deepEqual(at.told(), [
      { words: `Summer 2027: ${MORE}`, isElsewhere: true },
      ["ended", { isDone: false, wasOpen: false }]
    ]);
    assert.equal(at.panel(), null);
  });
});

describe("the season's picture", () => {
  it("read for one opened before is dropped, however it ends", async () => {
    const at = await clearing();
    at.clear.leave();
    void at.clear.open();
    const first = at.next("picture");
    at.clear.leave();
    await first.answer(PICTURE);
    assert.equal(at.panel(), null);
    void at.clear.open();
    const second = at.next("picture");
    at.clear.leave();
    void at.clear.open();
    await second.fail("No.");
    assert.deepEqual([at.panel()?.picture, at.panel()?.problem], [null, null]);
    await at.next("picture").answer(PICTURE);
    assert.equal(at.panel()?.picture, PICTURE);
  });
  it("that can't be read says so, until another scope is picked", async () => {
    const at = await clearing();
    void at.clear.open();
    await at.next("picture").fail("No.");
    assert.equal(at.panel()?.problem, "Not drawn. Error: No.");
    at.clear.pick("w1");
    assert.equal(at.panel()?.problem, null);
    assert.equal(at.panel()?.isOneWeek, true);
    at.clear.pick(SEASON);
    assert.equal(at.panel()?.isOneWeek, false);
  });
  it("with no season there, nothing opens", async () => {
    const at = await clearing();
    at.clear.leave();
    at.goesToSeason(null);
    void at.clear.open();
    await heard();
    assert.equal(at.panel(), null);
    assert.equal(at.calls.length, 0);
  });
  it("is of the week that was open, whatever is opened or read since", async () => {
    const at = await clearing();
    void at.open.read();
    await at.next("runs").answer([ONE, info("three", "w1")]);
    assert.deepEqual(at.panel()?.week, W1);
  });
});

describe("CORE-6.25: a Clear that was done, or may have been, is never said as not done", () => {
  const unshown = { doneUnshown: true, cause: new Error("The read failed.") };
  const spoken = (at: Awaited<ReturnType<typeof clearing>>) =>
    JSON.stringify([at.told(), at.open.state]);

  it("CORE-6.25: cleared, and the runs can't be read again: said as done, with no Try again", async () => {
    const at = await clearing();
    void at.clear.clear();
    await at.next("clear").answer({ campers: 4 });
    at.told();
    await at.next("runs").fail("No.");
    const { state } = at.open;
    assert.equal(
      state.is === "open" ? state.problem?.words : "",
      "Done, not shown."
    );
  });
  it("CORE-6.25: cleared, and the run shown next can't be read: said as done", async () => {
    const at = await clearing();
    void at.clear.clear();
    await at.next("clear").answer({ campers: 4 });
    await at.next("runs").answer([ONE]);
    await at.next("run").fail("No.");
    assert.ok(!spoken(at).includes("Couldn't open"), spoken(at));
  });
  it("CORE-6.25: the door says done, unshown: the panel closes and it is not offered again", async () => {
    const at = await clearing();
    void at.clear.clear();
    at.told();
    await at.next("clear").reject(unshown);
    assert.equal(at.panel(), null);
    assert.equal(at.shown(), null);
    await at.next("runs").answer([TWO]);
    for (const call of at.calls.splice(0)) {
      await call.answer(viewOf(TWO));
    }
    const told = JSON.stringify(at.told());
    assert.match(told, /Done, not shown\./);
    assert.match(told, /"isDone":true/);
    assert.doesNotMatch(told, /Nothing was cleared/);
  });
  for (const [name, answer] of [
    ["nothing", null],
    ["no counts", {}],
    ["a word", "ok"]
  ] as const) {
    it(`CORE-6.25: an answer that can't be read (${name}): it says it can't tell, never nothing`, async () => {
      const at = await clearing();
      void at.clear.clear();
      at.told();
      await at.next("clear").answer(answer);
      assert.match(
        at.panel()?.problem ?? "",
        /^Nothing was cleared\. \[these spots were cleared\] TypeError/
      );
    });
  }
});

describe("a season Clear couldn't read", () => {
  it("is read again when a scope is picked, never left waiting on nothing", async () => {
    const at = await onWeekOne();
    let panel: ClearPanel | null = null;
    const clear = seatClear(
      at.open,
      { picture: at.asks("picture"), clear: at.asks("clear") },
      {
        words: () => words,
        season: () => SUMMER,
        notDrawn: () => "Not drawn.",
        failed: () => "",
        unshown: () => "",
        sends: (sent) => sent,
        changed: (now) => {
          panel = now;
        },
        started: () => undefined,
        says: () => undefined,
        cleared: () => undefined,
        problem: () => undefined,
        ended: () => undefined
      }
    );
    void clear.open();
    await at.next("picture").fail("No.");
    for (const scope of ["w1", SEASON]) {
      clear.pick(scope);
      await at.next("picture").fail("No.");
      assert.equal((panel as ClearPanel | null)?.problem, "Not drawn.", scope);
    }
  });
});
