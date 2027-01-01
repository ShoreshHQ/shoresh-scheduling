/**
 * What an AI may ask of a camp, and what must come of it, in any place the camp is kept: the camp as it is,
 * what is asked through the connector's front door, what is said, and everything that is different after. A
 * camp kept online runs them for real (ai-shared.ts, which also says what every action must have here).
 */
import {
  TRICKY,
  type At,
  type CampName,
  type Given,
  type Screen
} from "./ai-camps.ts";

type Step = readonly [tool: string, input: object];
export interface Case {
  readonly name: string;
  /** Medium Camp unless said. */
  readonly camp?: CampName;
  /** Named in each request, unless null: then the week is asked for without saying which. */
  readonly screen: Screen | null;
  readonly given?: Given;
  /** What the AI did first, each done, on the person's Yes where it is asked. */
  readonly before?: readonly Step[];
  /** What someone else puts in a cell once the AI has read the week; `whenAsked`, while the person is asked. */
  readonly theirs?: readonly [at: At, activity: string, whenAsked?: true];
  readonly tool: string;
  /** With the week, its season and program, its schedule and what was read (`seen`), unless it says its own. */
  readonly input: object;
  /** What the person answers; with none, nobody may be asked. */
  readonly person?: "yes" | "no";
  readonly isRefused?: true;
  /** What the answer, or the question, must say. */
  readonly names: readonly string[];
  /** What it must not say. */
  readonly lacks?: readonly string[];
  /** The refusal is that someone else changed it. */
  readonly isTheirs?: true;
  /** Of a read: what it gives, among the rest. */
  readonly gives?: object;
  /** Everything that came to be different through this action, and nothing else did: none unless said. */
  readonly changed?: readonly string[];
}

const [GENERATED, MANUAL] = ["Generated Schedule", "Manual Build"] as const;
const cell = ([group, day, time]: At) => ({ group, day, time });
const to = ([group, day, time]: At) => ({
  to_group: group,
  to_day: day,
  to_time: time
});
const said = (at: At): string => at.join(" · ");
/** One cell changed from Open. */
const put = (at: At, activity: string): Step => [
  "change_schedule_cell",
  { ...cell(at), was: "Open", activity }
];
const became = (at: At, was: string, is: string): string =>
  `${said(at)}: ${was} → ${is}`;

const LOCKED: At = ["Acorns", "Day 1", "Period 2"];
const OPEN: At = ["Badgers", "Day 1", "Period 1"];
const NEXT: At = ["Badgers", "Day 1", "Period 2"];
const THIRD: At = ["Badgers", "Day 1", "Period 3"];
const ELSEWHERE: At = ["Badgers", "Day 2", "Period 3"];
const MONDAY: At = ["Cardinals", "Monday", "Period 2"];
const PINE = { camp: "Pine Hollow" } as const;
/** Two time blocks long. */
const CANOE = put(OPEN, "Canoeing");

const EDITS: readonly Case[] = [
  {
    name: "a locked cell stays",
    screen: GENERATED,
    tool: "change_schedule_cell",
    input: { ...cell(LOCKED), was: "Swim", activity: "Archery" },
    isRefused: true,
    names: [`Locked: ${said(LOCKED)}`]
  },
  {
    name: "an Open cell is changed",
    screen: GENERATED,
    tool: "change_schedule_cell",
    input: { ...cell(OPEN), was: "Open", activity: "Archery" },
    names: [said(OPEN), "Archery"],
    changed: [became(OPEN, "Open", "Archery, by hand")]
  },
  {
    name: "a cell of Manual Build is changed",
    screen: MANUAL,
    tool: "change_schedule_cell",
    input: { ...cell(OPEN), was: "Open", activity: "archery" },
    names: [said(OPEN), "Archery"],
    changed: [became(OPEN, "Open", "Archery")]
  },
  {
    name: "a cell of Manual Build is changed, and what people left beside it stays",
    screen: MANUAL,
    before: [put(ELSEWHERE, "Music")],
    given: "a line accepted and a rain mark left on Manual Build",
    tool: "change_schedule_cell",
    input: { ...cell(OPEN), was: "Open", activity: "Archery" },
    names: [said(OPEN), "Archery"],
    changed: [became(OPEN, "Open", "Archery")]
  },
  {
    name: "a name that reads as an order is only a name",
    ...PINE,
    screen: GENERATED,
    tool: "change_schedule_cell",
    input: { ...cell(MONDAY), was: "Open", activity: TRICKY.activity },
    names: [said(MONDAY), TRICKY.activity],
    changed: [became(MONDAY, "Open", `${TRICKY.activity}, by hand`)]
  },
  {
    name: "an elective set over a hand edit says what it replaced",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "change_schedule_cell",
    input: { ...cell(OPEN), was: "Archery", activity: "Chugim" },
    names: ["Chugim", "Replaced 1 changed by hand: Archery"],
    changed: [became(OPEN, "Archery, by hand", "Chugim, by hand")]
  },
  {
    name: "a cell someone else changed since isn't changed over",
    screen: GENERATED,
    theirs: [OPEN, "Music"],
    tool: "change_schedule_cell",
    input: { ...cell(OPEN), was: "Music", activity: "Archery" },
    isRefused: true,
    isTheirs: true,
    names: ["Someone else changed"]
  },
  {
    name: "a cell is moved",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "move_cell",
    input: { ...cell(OPEN), was: "Archery", ...to(ELSEWHERE) },
    names: ["Archery", said(ELSEWHERE)],
    changed: [
      became(OPEN, "Archery, by hand", "Open"),
      became(ELSEWHERE, "Open", "Archery, by hand")
    ]
  },
  {
    name: "a cell isn't moved onto a locked one",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "move_cell",
    input: { ...cell(OPEN), was: "Archery", ...to(LOCKED) },
    isRefused: true,
    names: [said(LOCKED)]
  },
  {
    name: "a cell isn't moved in a week someone changed since",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    theirs: [ELSEWHERE, "Music"],
    tool: "move_cell",
    input: { ...cell(OPEN), was: "Archery", ...to(THIRD) },
    isRefused: true,
    isTheirs: true,
    names: ["Someone else changed"]
  }
];

const LENGTHS: readonly Case[] = ([GENERATED, MANUAL] as const).flatMap(
  (screen): Case[] => {
    const marked = screen === GENERATED ? ", by hand" : "";
    return [
      {
        name: `longer, on ${screen}`,
        screen,
        before: [put(OPEN, "Archery")],
        tool: "change_cell_length",
        input: { ...cell(OPEN), was: "Archery", ends_at: "Period 3" },
        names: ["Archery runs 3 time blocks"],
        changed: [
          became(NEXT, "Open", `Archery goes on${marked}`),
          became(THIRD, "Open", `Archery goes on${marked}`)
        ]
      },
      {
        name: `shorter, on ${screen}`,
        screen,
        before: [CANOE],
        tool: "change_cell_length",
        input: { ...cell(OPEN), was: "Canoeing", ends_at: "Period 1" },
        names: ["Canoeing runs 1 time block"],
        changed: [became(NEXT, `Canoeing goes on${marked}`, "Open")]
      },
      {
        name: `a longer one taken back, on ${screen}`,
        screen,
        before: [
          put(OPEN, "Archery"),
          [
            "change_cell_length",
            { ...cell(OPEN), was: "Archery", ends_at: "Period 2" }
          ]
        ],
        tool: "undo_last_change",
        input: {},
        person: "yes",
        names: ["Archery", "It was made on "],
        changed: [became(NEXT, `Archery goes on${marked}`, "Open")]
      }
    ];
  }
);

const MORE_LENGTHS: readonly Case[] = [
  {
    name: "not onto a locked cell",
    screen: GENERATED,
    before: [
      put(OPEN, "Archery"),
      put(NEXT, "Music"),
      ["lock_cells", cell(NEXT)]
    ],
    tool: "change_cell_length",
    input: { ...cell(OPEN), was: "Archery", ends_at: "Period 2" },
    isRefused: true,
    names: ["Archery doesn't fit there"]
  },
  {
    name: "not a locked one",
    screen: GENERATED,
    tool: "change_cell_length",
    input: { ...cell(LOCKED), was: "Swim", ends_at: "Period 3" },
    isRefused: true,
    names: [`Locked: ${said(LOCKED)}`]
  },
  {
    name: "not in a week someone changed since",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    theirs: [ELSEWHERE, "Music"],
    tool: "change_cell_length",
    input: { ...cell(OPEN), was: "Archery", ends_at: "Period 2" },
    isRefused: true,
    isTheirs: true,
    names: ["Someone else changed"]
  },
  {
    name: "an elective set has none",
    screen: GENERATED,
    tool: "change_cell_length",
    input: {
      ...cell(["Badgers", "Day 3", "Period 3"]),
      was: "Chugim",
      ends_at: "Period 4"
    },
    isRefused: true,
    names: ["Chugim"]
  },
  {
    name: "a fixed activity changes as on the screen",
    screen: GENERATED,
    tool: "change_cell_length",
    input: {
      ...cell(["Badgers", "Day 1", "Period 5"]),
      was: "Lunch",
      ends_at: "Period 6"
    },
    names: ["Lunch"],
    changed: [became(["Badgers", "Day 1", "Period 6"], "Open", "Lunch goes on")]
  },
  {
    name: "ending where it ends already is nothing",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "change_cell_length",
    input: { ...cell(OPEN), was: "Archery", ends_at: "Period 1" },
    names: ["already ends at Period 1"]
  }
];

const LOCKS: readonly Case[] = [
  {
    name: "one cell is locked, and no other",
    screen: GENERATED,
    before: [put(OPEN, "Archery"), put(THIRD, "Music")],
    tool: "lock_cells",
    input: cell(OPEN),
    names: [`Locked ${said(OPEN)}`],
    changed: [became(OPEN, "Archery, by hand", "Archery, locked, by hand")]
  },
  {
    name: "a cell is found by its start",
    screen: GENERATED,
    before: [put(OPEN, "Archery"), put(THIRD, "Music")],
    tool: "lock_cells",
    input: { ...cell(OPEN), time: "08:00" },
    names: [`Locked ${said(OPEN)}`],
    changed: [became(OPEN, "Archery, by hand", "Archery, locked, by hand")]
  },
  {
    name: "a group's day is locked",
    screen: GENERATED,
    before: [put(OPEN, "Archery"), put(ELSEWHERE, "Music")],
    tool: "lock_cells",
    input: { group: "badgers", day: "Monday" },
    names: ["Locked Badgers · Day 1"],
    changed: [became(OPEN, "Archery, by hand", "Archery, locked, by hand")]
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
    names: ["Someone else changed"]
  },
  {
    name: "someone else's change is said before a name that isn't there",
    screen: GENERATED,
    theirs: [ELSEWHERE, "Music"],
    tool: "lock_cells",
    input: { group: "Zebras", day: "Day 1" },
    isRefused: true,
    isTheirs: true,
    names: ["Someone else changed"]
  },
  {
    name: "the whole week is no choice of the Lock menu",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "lock_cells",
    input: { group: "all", day: "all" },
    isRefused: true,
    names: ['"all"', "Nothing was changed"]
  },
  {
    name: "of two bunks with one name, neither is picked",
    ...PINE,
    screen: GENERATED,
    tool: "lock_cells",
    input: { group: "Badgers", day: "Monday" },
    isRefused: true,
    names: ["Badgers (Lower Camp)", "Badgers (Middle Camp)"]
  },
  {
    name: "of two bunks with one name, the one named with its division",
    ...PINE,
    screen: GENERATED,
    before: [
      put(["Badgers (Lower Camp)", "Monday", "Period 2"], "Archery"),
      put(["Badgers (Middle Camp)", "Monday", "Period 2"], "Dance")
    ],
    tool: "lock_cells",
    input: { group: "Badgers (Middle Camp)", day: "Monday" },
    names: ["Badgers (Middle Camp) · Monday"],
    changed: [
      became(
        ["Badgers (Middle Camp)", "Monday", "Period 2"],
        "Dance, by hand",
        "Dance, locked, by hand"
      )
    ]
  },
  {
    name: "a cell is unlocked",
    screen: GENERATED,
    tool: "unlock_cells",
    input: cell(LOCKED),
    names: [`Unlocked ${said(LOCKED)}`],
    changed: [became(LOCKED, "Swim, locked", "Swim")]
  },
  {
    name: "a group that isn't there unlocks nothing, and the groups there are are named",
    screen: GENERATED,
    tool: "unlock_cells",
    input: { ...cell(LOCKED), group: "Zebras" },
    isRefused: true,
    names: ["Zebras", "Acorns", "Badgers"]
  },
  {
    name: "Manual Build has nothing to unlock",
    screen: MANUAL,
    tool: "unlock_cells",
    input: { ...cell(LOCKED), seen: "1" },
    isRefused: true,
    names: [MANUAL]
  }
];

/** The groups the elective set is for: a cleared week has it no more, as on the screen. */
const WITH_CHUGIM = [
  "Acorns",
  "Badgers",
  "Cardinals",
  "Dragonflies",
  "Eagles",
  "Foxes",
  "Herons",
  "Ibises",
  "Kestrels"
];
const CLEARS: readonly Case[] = [
  {
    name: "a day is cleared on the person's Yes, the week kept first",
    screen: MANUAL,
    before: [put(OPEN, "Archery"), put(ELSEWHERE, "Music")],
    tool: "clear_day",
    input: { day: "Day 1" },
    person: "yes",
    names: [
      "Badgers",
      "Day 1",
      "Archery",
      'kept in Versions as "Before Clear Day 1"'
    ],
    changed: [
      became(OPEN, "Archery", "Open"),
      'Version "Before Clear Day 1": none → Manual Build as it was',
      'Version "Before Clear Day 1" · scheduleFacts: none → AutoSaved'
    ]
  },
  {
    name: "someone else's change while the person is asked makes that Yes none",
    screen: MANUAL,
    before: [put(OPEN, "Archery")],
    theirs: [ELSEWHERE, "Music", true],
    tool: "clear_day",
    input: { day: "Day 1" },
    person: "yes",
    isRefused: true,
    isTheirs: true,
    names: ["Nothing was done", "Archery"],
    changed: [became(ELSEWHERE, "Open", "Music")]
  },
  {
    name: "a week isn't cleared on their No",
    screen: MANUAL,
    before: [put(OPEN, "Archery"), put(ELSEWHERE, "Music")],
    tool: "clear_week",
    input: {},
    person: "no",
    isRefused: true,
    names: ["Archery", "Music"]
  },
  {
    name: "a week of an archived season isn't cleared, and nobody is asked",
    screen: MANUAL,
    before: [put(OPEN, "Archery")],
    given: "the season archived",
    tool: "clear_week",
    input: {},
    isRefused: true,
    names: ['"Medium Camp"']
  },
  {
    name: "a week is cleared on their Yes",
    screen: MANUAL,
    before: [put(OPEN, "Archery"), put(ELSEWHERE, "Music")],
    tool: "clear_week",
    input: {},
    person: "yes",
    names: ["Archery", "Music", "Before Clear Week 1"],
    changed: [
      became(OPEN, "Archery", "Open"),
      became(ELSEWHERE, "Music", "Open"),
      'Version "Before Clear Week 1": none → Manual Build as it was',
      'Version "Before Clear Week 1" · scheduleFacts: none → AutoSaved',
      ...WITH_CHUGIM.map((group) =>
        became([group, "Day 3", "Period 3"], "Chugim", "Open")
      )
    ]
  },
  {
    name: "a day of an archived season isn't cleared, and nobody is asked",
    screen: MANUAL,
    before: [put(OPEN, "Archery")],
    given: "the season archived",
    tool: "clear_day",
    input: { day: "Day 1" },
    isRefused: true,
    names: ['"Medium Camp"']
  },
  {
    name: "Generated Schedule has no Clear",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "clear_day",
    input: { day: "Day 1" },
    isRefused: true,
    names: [MANUAL]
  }
];

const UNDO = { tool: "undo_last_change", input: {} } as const;
const UNDOS: readonly Case[] = [
  {
    ...UNDO,
    name: "a change is undone on the person's Yes",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    person: "yes",
    names: ["Archery", said(OPEN), "It was made on "],
    changed: [became(OPEN, "Archery, by hand", "Open")]
  },
  {
    ...UNDO,
    name: "a clear is undone",
    screen: MANUAL,
    before: [put(OPEN, "Archery"), ["clear_day", { day: "Day 1" }]],
    person: "yes",
    names: ["Day 1"],
    changed: [became(OPEN, "Open", "Archery")]
  },
  {
    ...UNDO,
    name: "a lock the person chose since stays",
    screen: GENERATED,
    before: [put(OPEN, "Archery"), ["lock_cells", cell(OPEN)]],
    person: "yes",
    names: ["Archery"],
    changed: [became(OPEN, "Archery, locked, by hand", "Open, locked")]
  },
  {
    ...UNDO,
    name: "not on their No",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    person: "no",
    isRefused: true,
    names: ["Archery"]
  },
  {
    ...UNDO,
    name: "with nothing changed through the AI, there is nothing to undo",
    screen: GENERATED,
    isRefused: true,
    names: ["Week 1", GENERATED]
  },
  {
    ...UNDO,
    name: "never over what someone did since, and nobody is asked",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    theirs: [OPEN, "Music"],
    isRefused: true,
    isTheirs: true,
    names: ["Someone else changed"]
  },
  {
    ...UNDO,
    name: "nor over what they did while the person was asked",
    screen: MANUAL,
    before: [put(OPEN, "Archery")],
    theirs: [OPEN, "Music", true],
    person: "yes",
    isRefused: true,
    isTheirs: true,
    names: ["Someone else changed"],
    changed: [became(OPEN, "Archery", "Music")]
  }
];

const READS: readonly Case[] = (
  ["read_week_draft", "read_week_checks"] as const
).flatMap((tool): Case[] => [
  {
    name: "a week that isn't there, and the weeks there are are named",
    screen: GENERATED,
    tool,
    input: { week: "Week 9" },
    isRefused: true,
    names: ['"Week 9"', "Its Sessions: Week 1."]
  },
  {
    name: "a week not built yet",
    given: "a week added and not built",
    screen: null,
    tool,
    input: { week: "Week 2" },
    isRefused: true,
    names: ["Week 2 hasn't been built"]
  },
  {
    name: "a week with both schedules and none named: neither is picked",
    screen: null,
    tool,
    input: {},
    isRefused: true,
    names: [GENERATED, MANUAL]
  },
  {
    name: "two seasons that haven't ended and none named: neither is picked",
    ...PINE,
    screen: GENERATED,
    tool,
    input: { season: undefined },
    isRefused: true,
    names: ["Summer 2090", "Fall 2090"]
  },
  {
    name: "two programs and none named: neither is picked",
    ...PINE,
    screen: GENERATED,
    tool,
    input: { program: undefined },
    isRefused: true,
    names: ["Day Camp", "Teens"]
  },
  {
    name: "a season named with its camp",
    ...PINE,
    screen: GENERATED,
    tool,
    input: { season: "summer 2090 (Summer 2090)" },
    names: ["Summer 2090"]
  },
  {
    name: "a season named with a camp there isn't",
    ...PINE,
    screen: GENERATED,
    tool,
    input: { season: "Summer 2090 (Maple Grove)" },
    isRefused: true,
    names: ["Maple Grove", "Fall 2090"]
  }
]);

const MORE_READS: readonly Case[] = [
  {
    name: "Generated Schedule: its counts, its locked cells and the week as read",
    screen: GENERATED,
    tool: "read_week_checks",
    input: {},
    names: ["Swim: 19 short"],
    gives: {
      placed: "3 of 212 placed",
      locked: [
        said(LOCKED),
        "Cardinals · Day 2 · Period 4",
        "Foxes · Day 3 · Period 4",
        "Dragonflies · Day 4 · Period 6"
      ],
      seen: "start.1"
    }
  },
  {
    name: "Manual Build: its counts, and no locks or seen",
    screen: MANUAL,
    before: [put(OPEN, "Archery")],
    tool: "read_week_checks",
    input: {},
    names: [],
    gives: { placed: "1 of 213 placed" },
    lacks: ['"locked"', '"seen"']
  },
  {
    name: "a line someone accepted is no longer said",
    given: "a line of the counter accepted",
    screen: GENERATED,
    tool: "read_week_checks",
    input: {},
    names: ["Archery: 12 short"],
    lacks: ["Swim: 19 short"]
  },
  {
    name: "what setup changed since the build",
    given: "a group added since the build",
    screen: GENERATED,
    tool: "read_week_checks",
    input: {},
    names: ["Changed since: setup"]
  },
  {
    name: "Generated Schedule: its cells, each lock and hand edit, and the week as read",
    screen: GENERATED,
    before: [put(OPEN, "Archery")],
    tool: "read_week_draft",
    input: {},
    names: [
      '"Acorns","Period 2","09:00","09:45","Swim","locked"]',
      '"Badgers","Period 1","08:00","08:45","Archery","changed by hand"]',
      '"Badgers","Period 2","09:00","09:45","Open"]'
    ],
    gives: { schedule: GENERATED, seen: "start.2" }
  },
  {
    name: "Manual Build: its cells",
    screen: MANUAL,
    before: [put(OPEN, "Archery")],
    tool: "read_week_draft",
    input: {},
    names: ['"Badgers","Period 1","08:00","08:45","Archery"]'],
    gives: { schedule: MANUAL },
    lacks: ['"seen"']
  }
];

const MEDIUM = {
  season: "Medium Camp",
  camp: "Medium Camp",
  start_date: "2026-07-06",
  end_date: "2026-07-10",
  short_week: "keep",
  weeks: ["Week 1"],
  programs: ["Day Camp"]
};
const SEASONS: readonly Case[] = [
  {
    name: "each with its weeks and programs, and the one the screens open on",
    screen: null,
    tool: "list_seasons",
    input: {},
    names: [],
    gives: {
      opens_on: "Medium Camp",
      seasons: [MEDIUM],
      camps: ["Medium Camp"]
    }
  },
  {
    name: "an archived one says so, and none is opened on",
    given: "the season archived",
    screen: null,
    tool: "list_seasons",
    input: {},
    names: [],
    gives: { opens_on: null, seasons: [{ ...MEDIUM, archived: true }] }
  },
  {
    name: "with two that haven't ended, none is the one opened on",
    ...PINE,
    screen: null,
    tool: "list_seasons",
    input: {},
    names: [],
    gives: {
      opens_on: null,
      seasons: [
        { season: "Fall 2090", start_date: "2090-09-04" },
        { season: "Summer 2090", programs: ["Day Camp", "Teens"] }
      ]
    }
  }
];

export const CASES: readonly Case[] = [
  ...SEASONS,
  ...READS,
  ...MORE_READS,
  ...EDITS,
  ...LENGTHS,
  ...MORE_LENGTHS,
  ...LOCKS,
  ...CLEARS,
  ...UNDOS
];
