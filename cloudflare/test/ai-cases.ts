/**
 * What an AI may ask of a camp, and what must come of it, in any place the camp is kept: the week as it is,
 * what is asked through the connector's front door, what is said, and what is left. A camp kept online runs
 * them for real (ai-cells.test.ts). Each changing action has a case of its own and a refusal of its own.
 *
 * The made-up camp is the trial's medium one, its days numbered: Acorns have Swim locked on Day 1, Period 2.
 */
export type Screen = "Generated Schedule" | "Manual Build";
/** A cell: its group, day and time block, as the week's screen names them. */
export type At = readonly [group: string, day: string, time: string];
export interface Cell {
  readonly at: At;
  readonly holds: string;
  readonly isLocked?: boolean;
}

export interface Case {
  readonly name: string;
  readonly screen: Screen;
  /** What the AI did first, each done, on the person's Yes where it is asked. */
  readonly before?: readonly (readonly [tool: string, input: object])[];
  /** What someone else puts in a cell once the AI has read the week. */
  readonly theirs?: readonly [at: At, activity: string];
  readonly tool: string;
  /** With the week, its schedule and what was read (`seen`), unless it says its own. */
  readonly input: object;
  /** What the person answers; with none, nobody may be asked. */
  readonly person?: "yes" | "no";
  readonly isRefused?: boolean;
  /** What the answer, or the question, must name. */
  readonly names: readonly string[];
  /** The refusal is that someone else changed it. */
  readonly isTheirs?: boolean;
  readonly left: readonly Cell[];
}

const [GENERATED, MANUAL] = ["Generated Schedule", "Manual Build"] as const;
const cell = ([group, day, time]: At): object => ({ group, day, time });
const to = ([group, day, time]: At): object => ({
  to_group: group,
  to_day: day,
  to_time: time
});
/** One cell changed from Open. */
const put = (at: At, activity: string): readonly [string, object] => [
  "change_schedule_cell",
  { ...cell(at), was: "Open", activity }
];

const LOCKED: At = ["Acorns", "Day 1", "Period 2"];
const OPEN: At = ["Badgers", "Day 1", "Period 1"];
const ELSEWHERE: At = ["Badgers", "Day 2", "Period 3"];
const SWIM = { at: LOCKED, holds: "Swim", isLocked: true };

export const CASES: readonly Case[] = [
  {
    name: "a locked cell stays",
    screen: GENERATED,
    tool: "change_schedule_cell",
    input: { ...cell(LOCKED), was: "Swim", activity: "Archery" },
    isRefused: true,
    names: LOCKED,
    left: [SWIM]
  },
  {
    name: "an Open cell is changed",
    screen: GENERATED,
    tool: "change_schedule_cell",
    input: { ...cell(OPEN), was: "Open", activity: "Archery" },
    names: [...OPEN, "Archery"],
    left: [{ at: OPEN, holds: "Archery" }, SWIM]
  },
  {
    name: "a cell of Manual Build is changed",
    screen: MANUAL,
    tool: "change_schedule_cell",
    input: { ...cell(OPEN), was: "Open", activity: "archery" },
    names: [...OPEN, "Archery"],
    left: [{ at: OPEN, holds: "Archery" }]
  },
  {
    name: "a cell someone else changed since isn't changed over",
    screen: GENERATED,
    theirs: [OPEN, "Music"],
    tool: "change_schedule_cell",
    input: { ...cell(OPEN), was: "Music", activity: "Archery" },
    isRefused: true,
    isTheirs: true,
    names: [],
    left: [{ at: OPEN, holds: "Music" }]
  },
  {
    name: "a cell is moved",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "move_cell",
    input: { ...cell(OPEN), was: "Archery", ...to(ELSEWHERE) },
    names: ["Archery"],
    left: [
      { at: OPEN, holds: "Open" },
      { at: ELSEWHERE, holds: "Archery" },
      SWIM
    ]
  },
  {
    name: "a cell isn't moved onto a locked one",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "move_cell",
    input: { ...cell(OPEN), was: "Archery", ...to(LOCKED) },
    isRefused: true,
    names: LOCKED,
    left: [{ at: OPEN, holds: "Archery" }, SWIM]
  },
  {
    name: "a group's day is locked",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "lock_cells",
    input: { group: "badgers", day: "Monday" },
    names: ["Badgers", "Day 1"],
    left: [{ at: OPEN, holds: "Archery", isLocked: true }, SWIM]
  },
  {
    name: "nothing is locked in a week someone changed since",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    theirs: [ELSEWHERE, "Music"],
    tool: "lock_cells",
    input: cell(OPEN),
    isRefused: true,
    isTheirs: true,
    names: [],
    left: [
      { at: OPEN, holds: "Archery" },
      { at: ELSEWHERE, holds: "Music" }
    ]
  },
  {
    name: "the whole week is no choice of the Lock menu",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "lock_cells",
    input: { group: "all", day: "all" },
    isRefused: true,
    names: ['"all"', "Nothing was changed"],
    left: [{ at: OPEN, holds: "Archery" }]
  },
  {
    name: "a cell is unlocked",
    screen: GENERATED,
    tool: "unlock_cells",
    input: cell(LOCKED),
    names: LOCKED,
    left: [{ at: LOCKED, holds: "Swim" }]
  },
  {
    name: "a group that isn't there unlocks nothing, and the groups there are are named",
    screen: GENERATED,
    tool: "unlock_cells",
    input: { ...cell(LOCKED), group: "Zebras" },
    isRefused: true,
    names: ["Zebras", "Acorns", "Badgers"],
    left: [SWIM]
  },
  {
    name: "Manual Build has nothing to unlock",
    screen: MANUAL,
    tool: "unlock_cells",
    input: { ...cell(LOCKED), seen: "1" },
    isRefused: true,
    names: [MANUAL],
    left: []
  },
  {
    name: "a day is cleared on the person's Yes",
    screen: MANUAL,
    before: [put(OPEN, "Archery"), put(ELSEWHERE, "Music")],
    tool: "clear_day",
    input: { day: "Day 1" },
    person: "yes",
    names: ["Badgers", "Day 1", "Archery"],
    left: [
      { at: OPEN, holds: "Open" },
      { at: ELSEWHERE, holds: "Music" }
    ]
  },
  {
    name: "a week isn't cleared on their No",
    screen: MANUAL,
    before: [put(OPEN, "Archery"), put(ELSEWHERE, "Music")],
    tool: "clear_week",
    input: {},
    person: "no",
    isRefused: true,
    names: ["Archery", "Music"],
    left: [
      { at: OPEN, holds: "Archery" },
      { at: ELSEWHERE, holds: "Music" }
    ]
  },
  {
    name: "a week is cleared on their Yes",
    screen: MANUAL,
    before: [put(OPEN, "Archery"), put(ELSEWHERE, "Music")],
    tool: "clear_week",
    input: {},
    person: "yes",
    names: ["Archery", "Music"],
    left: [
      { at: OPEN, holds: "Open" },
      { at: ELSEWHERE, holds: "Open" }
    ]
  },
  {
    name: "Generated Schedule has no Clear",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "clear_day",
    input: { day: "Day 1" },
    isRefused: true,
    names: [MANUAL],
    left: [{ at: OPEN, holds: "Archery" }, SWIM]
  },
  {
    name: "a change is undone on the person's Yes",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "undo_last_change",
    input: {},
    person: "yes",
    names: ["Archery", ...OPEN],
    left: [{ at: OPEN, holds: "Open" }, SWIM]
  },
  {
    name: "a clear is undone",
    screen: MANUAL,
    before: [put(OPEN, "Archery"), ["clear_day", { day: "Day 1" }]],
    tool: "undo_last_change",
    input: {},
    person: "yes",
    names: ["Day 1"],
    left: [{ at: OPEN, holds: "Archery" }]
  },
  {
    name: "with nothing changed through the AI, there is nothing to undo",
    screen: GENERATED,
    tool: "undo_last_change",
    input: {},
    isRefused: true,
    names: ["Week 1", GENERATED],
    left: [SWIM]
  },
  {
    name: "Undo never goes over what someone did since, and nobody is asked",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    theirs: [OPEN, "Music"],
    tool: "undo_last_change",
    input: {},
    isRefused: true,
    isTheirs: true,
    names: [],
    left: [{ at: OPEN, holds: "Music" }]
  },
  {
    name: "a week that isn't there is read as no week, and the weeks there are are named",
    screen: GENERATED,
    tool: "read_week_draft",
    input: { week: "Week 9" },
    isRefused: true,
    names: ["Week 9", "Week 1"],
    left: [SWIM]
  }
];
