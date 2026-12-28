/** What stands over a run of Elective Seats (`screens/seats/heading.ts`), from the rules. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { cutFrom, SEATS_HTML } from "../app/build.ts";
import { headingOf } from "../../screens/seats/heading.ts";
import type { SeatsState } from "../../screens/seats/open-run.ts";
import type { SeatTerm, SeatWords } from "../../screens/seats/words.ts";

type State = SeatsState<unknown, unknown>;
type Open = Extract<State, { is: "open" }>;
const one = (term: SeatTerm): string =>
  ({ Elective: "Chug", ElectiveSet: "Chug set", Week: "Session" })[
    term as string
  ] ?? term;
const many = (term: SeatTerm): string => (term === "Seats" ? "Spots" : term);
const words: SeatWords = {
  s: one,
  p: many,
  sIn: one,
  pIn: many,
  aIn: one,
  sFirst: one,
  pFirst: many
};
const CHUGIM = { id: "chugim", name: "Chugim" };
const SWIM = { id: "swim", name: "Swim" };
const BUILT = { id: "gen", weekId: "w1", name: "Generated Schedule" };
const BY_HAND = { id: "man", weekId: "w1", name: "Manual Build" };
const WEEKS = [
  { id: "w1", name: "Week 1" },
  { id: "w2", name: "Week 2" }
];
const opened = (more: Partial<Open> = {}): State => ({
  is: "open",
  noSets: null,
  at: { setId: "chugim", weekId: "w1", scheduleId: "gen" },
  sets: [CHUGIM],
  weeks: WEEKS,
  schedules: [BUILT],
  versions: [],
  run: { is: "none", words: "" },
  problem: null,
  ...more
});

it("names the screen in the camp's words before anything is read", () => {
  assert.deepEqual(headingOf({ is: "reading" }, words), {
    title: "Chug Spots",
    where: null
  });
});

it("has nothing to choose in a season with no elective set", () => {
  assert.equal(headingOf(opened({ noSets: "None yet." }), words).where, null);
});

it("only names the one set there is, and asks no schedule of a week with one", () => {
  assert.deepEqual(headingOf(opened(), words).where, {
    week: { label: "Session", chosen: "w1", from: WEEKS },
    set: "Chugim",
    schedule: null
  });
});

it("asks which set and which schedule where there are more", () => {
  const state = opened({ sets: [CHUGIM, SWIM], schedules: [BUILT, BY_HAND] });
  const { where } = headingOf(state, words);
  assert.deepEqual(where?.set, {
    label: "Chug set",
    chosen: "chugim",
    from: [CHUGIM, SWIM]
  });
  assert.deepEqual(where.schedule, {
    label: "Schedule",
    chosen: "gen",
    from: [BUILT, BY_HAND]
  });
});

it("takes today's own name and pickers off the page, and stops the build when it can't tell where they are", () => {
  const today = readFileSync(SEATS_HTML, "utf8");
  const page = cutFrom(SEATS_HTML, today);
  for (const gone of ["screenTitle", "weekId", "asksSet", "asksSchedule"]) {
    assert.ok(today.includes(`{${gone}}`), gone);
    assert.ok(!page.includes(`{${gone}}`), gone);
  }
  assert.ok(page.includes('data-id="view-picker"'));
  for (const mark of ["heading", "where"]) {
    assert.equal(page.split(`data-id="${mark}"`).length, 2, mark);
    const unmarked = today.replace(`<!-- /${mark} -->`, "");
    assert.throws(() => cutFrom(SEATS_HTML, unmarked), /no longer marks/);
  }
  assert.equal(cutFrom(path.join(SEATS_HTML, "../other.html"), today), today);
});
