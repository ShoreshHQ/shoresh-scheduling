/**
 * The rulebook's seat choice cases (cases/seatChoices/cases.json), run against today's Elective Seats
 * code: each case's ask must give exactly its reply, byte for byte (rulebook/README.md, "A rules case").
 * The Rust core answers the same cases (core/engine/src/bin/rulebook.rs, scripts/engine-wasm-check.mjs).
 * And what those written by hand must say, from the rule itself: a choice for a day and a time block is
 * matched by the day's name and the block's name, number or start; one this schedule lacks counts for the
 * whole week and is said (ELECT-2.13, ADR 0018 choice 30).
 */
import { canonical } from "../js/canonical";
import { answerOf } from "../js/seatChoiceCalls";

const fs = require("fs");
const path = require("path");

const { cases } = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "..", "cases", "seatChoices", "cases.json"),
    "utf8"
  )
);
const answered = (id) =>
  cases.find((one) => one.id === `${id}-linkedGiven`).reply.answer;

it.each(cases.map((c) => [c.id, c]))("%s", (id, c) => {
  expect(canonical({ answer: answerOf(c.ask) })).toBe(canonical(c.reply));
});

const MONDAY = "2027-07-05";
const TUESDAY = "2027-07-06";
const LACKS = "notOnSchedule";
const HALF = "halfSaid";

/** One field of each of the first camper's choices, with the time it is for or why it has none. */
const times = (id, field) =>
  answered(id).campers[0].choices.map(({ choice, timeId, away }) => [
    choice[field],
    timeId ?? away ?? "the week"
  ]);

it("ELECT-2.13: a choice's day is read by its name, and by its number only where days are numbered", () => {
  const tuesday = `${TUESDAY} p1 d1`;
  expect(times("days", "d")).toEqual([
    ["Tuesday", tuesday],
    ["Tue", tuesday],
    ["TUESDAY", tuesday],
    [" tues-day ", tuesday],
    ["Tues", LACKS],
    ["Day 3", LACKS],
    ["Friday", LACKS]
  ]);
  expect(times("numbered-days", "d")).toEqual([
    ["Day 3", tuesday],
    ["day3", tuesday],
    ["Tuesday", tuesday],
    ["Tue", tuesday],
    ["3", LACKS],
    ["Day 1", LACKS]
  ]);
});

it("ELECT-2.13: a choice's time block is read by its name, its number or its start", () => {
  const on = (block) => `${MONDAY} ${block} d1`;
  expect(times("blocks", "p")).toEqual([
    ["Period 2", on("p2")],
    ["period2", on("p2")],
    ["2", on("p2")],
    ["Block 2", on("b2")],
    ["12:30", on("p2")],
    ["1:05", on("b2")],
    ["13:05", LACKS],
    ["3", on("three")],
    ["Period 3", on("three")],
    ["BLOCK 3", on("three")],
    ["12:15", on("three")],
    ["חוגים", on("chugim")],
    ["Period 9", LACKS]
  ]);
  expect(times("half-a-time", "n").map(([, time]) => time)).toEqual([
    HALF,
    HALF,
    "the week",
    "the week",
    "the week",
    HALF
  ]);
});

it("ELECT-2.10: choices that can't be read are never taken for none", () => {
  expect(answered("not-a-list").campers.map(({ read }) => read)).toEqual([
    "none",
    "none",
    "none",
    "none",
    "unreadable",
    "unreadable",
    "unreadable",
    "some"
  ]);
});

it("ranks an activity by the choice for that time, else by the best for the week", () => {
  const here = `${MONDAY} p1 d1`;
  const rest = [`${MONDAY} p2 d1`, `${TUESDAY} p1 d1`, `${TUESDAY} p2 d1`];
  const row = (activityId, rank, kind, timeIds) => ({
    activityId,
    rank,
    kind,
    timeIds
  });
  const [first, second] = answered("ranks").campers;
  expect(first.ranks).toEqual([
    row("archery", 2, "ordered-fallback", [here]),
    row("archery", 3, "ordered-fallback", rest),
    row("drama", 1, "ordered-fallback", [here, ...rest]),
    row("pottery", 1, "unordered-set", [here, ...rest])
  ]);
  expect(second.ranks).toEqual([
    row("archery", 2, "ordered-fallback", [here, ...rest]),
    row("drama", 1, "ordered-fallback", [here, ...rest]),
    row("pottery", 3, null, [here, ...rest])
  ]);
});

it("ELECT-4.2, 6.9: a linked choice is for the divisions it applies to, and says what it can't give them", () => {
  const { uncovered, linked, gaps, campers } = answered("linked");
  expect(uncovered).toEqual([
    { camperId: "c2", linkedChoiceId: "except" },
    { camperId: "c3", linkedChoiceId: "only" }
  ]);
  const at = (division) =>
    [MONDAY, TUESDAY].map((day) => `${day} p1 ${division}`);
  expect(linked).toEqual([
    { id: "all", timeIds: [...at("d1"), ...at("d2")] },
    { id: "only", timeIds: at("d2") },
    { id: "except", timeIds: [`${MONDAY} p2 d1`] }
  ]);
  const gap = (id, divisionId, weekday, blockId, why) => ({
    id,
    divisionId,
    weekday,
    blockId,
    why
  });
  expect(gaps).toEqual([
    gap("all", "d2", "Tuesday", "p1", "closed"),
    gap("only", "d2", "Tuesday", "p1", "closed"),
    gap("except", "d1", "Friday", "p2", "missing")
  ]);
  // What was saved beside a linked choice doesn't matter: its own activity is what is ranked.
  expect(campers[5].ranks).toEqual([
    {
      activityId: "drama",
      rank: 1,
      kind: "ordered-fallback",
      timeIds: at("d2")
    }
  ]);
});
