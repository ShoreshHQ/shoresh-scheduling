/**
 * What a seats board must show and say (`screens/seats/`), from the rules in docs/protocol themselves. That it
 * is the board it was is `seat-boards.test.ts`'s.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { boardOf, type Board, type Told } from "../../screens/seats/board.ts";
import {
  readRun,
  type Offering,
  type RunView,
  type Seat
} from "../../screens/seats/reading.ts";
import {
  ordinal,
  rankWords,
  timeLabel,
  timeWords,
  type SeatTerm,
  type SeatWords
} from "../../screens/seats/words.ts";

const TERMS: Readonly<Record<SeatTerm, readonly [string, string]>> = {
  Activity: ["activity", "activities"],
  Camper: ["kid", "kids"],
  Division: ["unit", "units"],
  Elective: ["chug", "chugim"],
  ElectiveSet: ["chug set", "chug sets"],
  Group: ["cabin", "cabins"],
  LinkedChoice: ["linked choice", "linked choices"],
  Seats: ["spot", "spots"],
  TimeBlock: ["hour", "hours"],
  Week: ["session", "sessions"]
};
const first = (word: string): string =>
  word.charAt(0).toUpperCase() + word.slice(1);
const words: SeatWords = {
  s: (term) => first(TERMS[term][0]),
  p: (term) => first(TERMS[term][1]),
  sIn: (term) => TERMS[term][0],
  pIn: (term) => TERMS[term][1],
  aIn: (term) => `a ${TERMS[term][0]}`,
  sFirst: (term) => first(TERMS[term][0]),
  pFirst: (term) => first(TERMS[term][1])
};
const dayName = (date: string) =>
  date === "2027-07-06"
    ? { long: "Tuesday", short: "Tue" }
    : { long: "Wednesday", short: "Wed" };

const TUESDAY = "2027-07-06";
const time = (
  key: string,
  groupIds: readonly string[],
  over: Partial<RunView["times"][number]> = {}
): RunView["times"][number] => ({
  key,
  day: TUESDAY,
  blockId: "b1",
  blockName: "Period 1",
  startTime: "12:30:00",
  blockOrder: 1,
  divisionId: "d1",
  divisionOrder: 1,
  groupIds,
  offeringIds: ["archery", "drama"],
  ...over
});
const offering = (id: string, over: Partial<Offering> = {}): Offering => ({
  id,
  activityId: `${id}-activity`,
  name: first(id),
  seats: 2,
  noLimit: false,
  limit: 2,
  minimum: null,
  proposed: false,
  ...over
});
const camper = (
  id: string,
  groupId: string | null
): RunView["campers"][number] => ({
  id,
  name: first(id),
  groupId,
  choices: "[]"
});
const seat = (
  camperId: string,
  offeringId: string,
  over: Partial<Seat> = {}
): Seat => ({
  id: `${camperId}-${offeringId}`,
  camperId,
  day: TUESDAY,
  blockId: "b1",
  offeringId,
  locked: false,
  ...over
});
const VIEW: RunView = {
  times: [time("t1", ["cedar"])],
  closedOfferingIds: [],
  offerings: [offering("archery"), offering("drama")],
  linkedChoices: [{ id: "k1", name: "Big show", offeringId: "drama" }],
  groups: [
    { id: "cedar", name: "Cedar", divisionId: "d1", divisionName: "Juniors" }
  ],
  campers: [camper("ivy", "cedar"), camper("maya", "cedar")],
  seats: [seat("ivy", "archery"), seat("maya", "archery")],
  dropped: []
};
const TOLD: Told = {
  known: true,
  rankAt: () => ({ rank: 1, kind: "ranked" }),
  isUnreadable: () => false,
  unmatched: [],
  uncovered: [],
  linked: [],
  split: [],
  unchecked: false,
  stray: [],
  unread: "Choices couldn't be read"
};
const board = (view: Partial<RunView> = {}, told: Partial<Told> = {}): Board =>
  boardOf(readRun({ ...VIEW, ...view }), { ...TOLD, ...told }, words, dayName);
const cell = (of: Board, key: string) => {
  const found = of.offeringRows
    .flatMap(({ cells }) => cells)
    .find((one) => one.key === key);
  assert.ok(found, key);
  return found;
};
/** The counter's list as it reads: each heading, then its lines. */
const list = ({ sections }: Board): unknown[] =>
  sections.map(({ head, rows }) => [
    head,
    ...rows.map(({ text, aside }) => (aside === "" ? text : [text, aside]))
  ]);

describe("the seats board", () => {
  it("says nothing of a run with nothing to look at", () => {
    const calm = board();
    assert.deepEqual(list(calm), []);
    assert.equal(calm.needsLook, false);
    assert.deepEqual(calm.counter, { placed: 2, total: 2 });
  });

  it("ELECT-4.5: shows an elective a person put over its seats", () => {
    const over = board({
      offerings: [offering("archery", { limit: 1 }), offering("drama")]
    });
    assert.deepEqual(list(over), [
      ["1 over spots", ["Archery", "Tue 12:30 · 2 of 1"]]
    ]);
    assert.equal(cell(over, "t1|archery").over, true);
    assert.equal(over.needsLook, true);
  });

  it("ELECT-4.1: says seats aren't chosen, where the core gives no limit and nobody said there is none", () => {
    const open = board({
      offerings: [
        offering("archery", { seats: 0, limit: null }),
        offering("drama", { seats: null, limit: null, noLimit: true })
      ]
    });
    assert.deepEqual(list(open), [
      [
        "1 needs its spots chosen",
        ["Archery", 'Choose how many spots "Archery" has']
      ]
    ]);
    assert.deepEqual(
      open.offeringRows.map(({ subs }) => subs),
      [["Choose spots"], ["No limit"]]
    );
    assert.equal(cell(open, "t1|archery").over, false);
  });

  it("ELECT-6.1: lists what was dropped with what it had, and what was kept below its minimum", () => {
    const run = board({
      offerings: [
        offering("archery", { minimum: 3 }),
        offering("drama", { minimum: 4 })
      ],
      dropped: [{ t: "t1", a: "drama-activity", h: 2, m: 4 }]
    });
    assert.deepEqual(list(run), [
      ["1 dropped below minimum", ["Drama", "Tue 12:30 · 2 of 4"]],
      ["1 kept below minimum", ["Archery", "Tue 12:30 · 2 of 3"]]
    ]);
    assert.deepEqual(run.offeringRows[0]?.subs, ["2 spots", "at least 3"]);
  });

  it("ELECT-6.1: no longer calls an elective dropped once someone is in it", () => {
    const run = board({
      dropped: [{ t: "t1", a: "archery-activity", h: 2, m: 4 }]
    });
    assert.deepEqual(list(run), []);
  });

  it("ELECT-4.11: counts two divisions in one time block apart", () => {
    const run = board({
      times: [
        time("t1", ["cedar"]),
        time("t2", ["oak"], { divisionId: "d2", divisionOrder: 2 })
      ],
      groups: [
        ...VIEW.groups,
        { id: "oak", name: "Oak", divisionId: "d2", divisionName: "Seniors" }
      ],
      offerings: [offering("archery", { limit: 1 }), offering("drama")],
      campers: [camper("ivy", "cedar"), camper("noa", "oak")],
      seats: [seat("ivy", "archery"), seat("noa", "archery")]
    });
    assert.deepEqual(list(run), []);
    assert.deepEqual(
      run.columns.map(({ label }) => label),
      ["Tue 12:30 · Juniors", "Tue 12:30 · Seniors"]
    );
    // By camper, it is one column.
    assert.deepEqual(run.camperTimes, [
      { key: `${TUESDAY}|b1`, label: "Tue 12:30" }
    ]);
  });

  it("ELECT-4.10: names the bunks of a time that no division holds", () => {
    const run = board({
      times: [
        time("t1", ["cedar"]),
        time("t2", ["oak", "elm"], { divisionId: "own" })
      ],
      groups: [
        ...VIEW.groups,
        { id: "oak", name: "Oak", divisionId: "own", divisionName: null },
        { id: "elm", name: "Elm", divisionId: "own", divisionName: null }
      ]
    });
    assert.deepEqual(
      run.columns.map(({ groups, heading, words: said }) => [
        groups,
        heading,
        said
      ]),
      [
        ["", null, "Tuesday 12:30, Juniors"],
        ["Oak, Elm", "Tue 12:30", "Tuesday 12:30, Oak, Elm"]
      ]
    );
  });

  it("ELECT-4.13: a seat in something closed counts for nothing, and its camper isn't placed", () => {
    const run = board({
      closedOfferingIds: ["archery"],
      times: [time("t1", ["cedar"], { offeringIds: ["drama"] })],
      seats: [seat("ivy", "archery"), seat("maya", "drama")]
    });
    assert.deepEqual(list(run), [
      ["1 couldn't be placed", ["Ivy", "Tue 12:30"]]
    ]);
    assert.equal(cell(run, "t1|archery").offered, false);
    assert.deepEqual(run.counter, { placed: 1, total: 2 });
  });

  it("CORE-6.1: says a lock no longer applies, and doesn't seat its camper by it", () => {
    const stray = seat("ivy", "archery", { locked: true });
    const run = board(
      { seats: [stray, seat("maya", "archery")] },
      { stray: [stray] }
    );
    assert.deepEqual(list(run), [
      ["1 couldn't be placed", ["Ivy", "Tue 12:30"]],
      ["1 lock no longer applies", "Ivy's lock no longer applies."]
    ]);
  });

  it("CORE-6.1: says a time with nothing offered", () => {
    const run = board({
      times: [time("t1", ["cedar"], { offeringIds: [] })],
      campers: [],
      seats: []
    });
    assert.deepEqual(list(run), [
      [
        "1 with nothing offered",
        [
          "Tue 12:30",
          "Nothing is offered in this hour, so nobody was placed in it."
        ]
      ]
    ]);
  });

  it("ELECT-6.9: says why a camper isn't given their linked choice whole, once for each reason", () => {
    const one = { camperId: "ivy", linkedChoiceId: "k1", name: "Big show" };
    const run = board(
      {},
      {
        split: [
          { ...one, reason: "absent" },
          { ...one, reason: "locked" },
          { ...one, reason: "shared", keptName: "Hike", timeKey: "t1" }
        ]
      }
    );
    assert.deepEqual(list(run), [
      [
        "3 given their linked choice one hour at a time",
        ["Ivy", `Asked for "Big show" but doesn't attend every hour it covers`],
        [
          "Ivy",
          `Asked for "Big show" but has a locked spot in one of its hours`
        ],
        [
          "Ivy",
          `Asked for "Big show", which shares Tue 12:30 with "Hike", kept as a set`
        ]
      ]
    ]);
    assert.equal(
      new Set(run.sections[0]?.rows.map(({ key }) => key)).size,
      3,
      "each line has a key of its own"
    );
  });

  it("CORE-6.1: says a linked choice isn't for a camper's division", () => {
    const run = board(
      {},
      { uncovered: [{ camperId: "ivy", linkedChoiceId: "k1" }] }
    );
    assert.deepEqual(list(run), [
      [
        "1 asked for a linked choice not for their unit",
        ["Ivy", `"Big show" doesn't cover Juniors, so it counts as Drama`]
      ]
    ]);
  });

  it('CORE-6.1: says "them" for a camper whose division has no name, or who is in no bunk', () => {
    const [cedar] = VIEW.groups;
    assert.ok(cedar);
    const uncovered = [
      { camperId: "ivy", linkedChoiceId: "k1" },
      { camperId: "zev", linkedChoiceId: "k1" }
    ];
    const run = board(
      {
        groups: [{ ...cedar, divisionName: "" }],
        campers: [camper("ivy", "cedar"), camper("zev", null)]
      },
      { uncovered }
    );
    const says = `"Big show" doesn't cover them, so it counts as Drama`;
    assert.deepEqual(
      run.problems.uncovered.map(({ text }) => text),
      [says, says]
    );
  });

  it("CORE-6.1: still lists who asked for a linked choice the run no longer has, naming nothing", () => {
    const run = board(
      {},
      { uncovered: [{ camperId: "ivy", linkedChoiceId: "gone" }] }
    );
    assert.deepEqual(list(run), [
      ["1 asked for a linked choice not for their unit", "Ivy"]
    ]);
  });

  it("counts linked choices, not their lines", () => {
    const line = { ids: ["k1"], name: "Big show", text: "why" };
    const run = board(
      {},
      {
        linked: [
          { ...line, key: "a" },
          { ...line, key: "b" }
        ]
      }
    );
    assert.equal(run.sections[0]?.head, "1 linked choice not given in full");
    assert.equal(run.sections[0].rows.length, 2);
  });

  it("ELECT-2.10, ELECT-2.13: says choices that can't be read, and once each that name no time here", () => {
    const run = board(
      {},
      {
        isUnreadable: () => true,
        unmatched: [
          { camperId: "ivy", text: "No session Friday" },
          { camperId: "maya", text: "No session Friday" }
        ]
      }
    );
    assert.deepEqual(list(run), [
      ["Also", ["Choices couldn't be read", "2"], "No session Friday"]
    ]);
    assert.equal(run.needsLook, true);
  });

  it("CORE-6.1: never calls a seat not chosen when the core gave no answer", () => {
    const run = board(
      {},
      { known: false, rankAt: () => null, unchecked: true }
    );
    assert.deepEqual(list(run), [
      ["Also", "Linked choices couldn't be checked"]
    ]);
    assert.equal(run.camperSections[0]?.rows[0]?.cells[0]?.words, "");
  });

  it("says how many didn't get their first choice, which alone needs no look", () => {
    const run = board(
      {
        campers: ["a", "b", "c", "d", "e"].map((id) => camper(id, "cedar")),
        seats: ["a", "b", "c", "d", "e"].map((id) => seat(id, "drama")),
        offerings: [offering("archery"), offering("drama", { limit: 9 })]
      },
      {
        rankAt: (id) =>
          ({
            a: { rank: 6, kind: "ranked" },
            b: { rank: 2, kind: "ranked" },
            c: { rank: 1, kind: "ranked" },
            d: { rank: 1, kind: "unordered-set" }
          })[id] ?? null
      }
    );
    assert.deepEqual(list(run), [
      [
        "4 not their first choice",
        ["Second choice", "1"],
        ["6th choice", "1"],
        ["One of their choices", "1"],
        ["Not one they chose", "1"]
      ]
    ]);
    assert.equal(run.needsLook, false);
  });

  it("says nothing of ranks when everyone got their first choice", () => {
    const run = board();
    assert.equal(
      run.sections.some(({ key }) => key === "ranks"),
      false
    );
  });

  it("lists two campers of one name in the order of their ids, however they came", () => {
    const run = board({
      campers: ["b", "a", "c"].map((id) => ({
        ...camper(id, "cedar"),
        name: id === "a" ? "sam" : "Sam"
      })),
      seats: []
    });
    assert.deepEqual(
      run.camperSections[0]?.rows.map(({ key }) => key),
      ["a", "b", "c"]
    );
  });

  it("lists a bunk's campers by name, whatever their ids", () => {
    const run = board({
      campers: [
        { ...camper("c", "cedar"), name: "abe" },
        { ...camper("b", "cedar"), name: "Zoe" },
        { ...camper("a", "cedar"), name: "Maya" }
      ],
      seats: []
    });
    assert.deepEqual(
      run.camperSections[0]?.rows.map(({ camper: { name } }) => name),
      ["abe", "Maya", "Zoe"]
    );
  });

  it("DIV-1.5: a section for each bunk, two of one name told apart, and those in none last", () => {
    const run = board({
      times: [
        time("t1", ["cedar"]),
        time("t2", ["other"], { divisionId: "d2" })
      ],
      groups: [
        ...VIEW.groups,
        {
          id: "other",
          name: "Cedar",
          divisionId: "d2",
          divisionName: "Seniors"
        }
      ],
      campers: [
        camper("zev", null),
        camper("noa", "other"),
        camper("maya", "cedar"),
        camper("ivy", "cedar")
      ],
      seats: []
    });
    assert.deepEqual(
      run.camperSections.map(({ name, noBunk, rows }) => [
        name,
        noBunk,
        ...rows.map((row) => row.camper.name)
      ]),
      [
        ["Cedar (Juniors)", false, "Ivy", "Maya"],
        ["Cedar (Seniors)", false, "Noa"],
        ["No cabin", true, "Zev"]
      ]
    );
    assert.deepEqual(list(run).at(-1), [
      "Also",
      ["No cabin on the sheet", "1"]
    ]);
  });

  it("says a bunk has no electives this week, and counts its campers out", () => {
    const run = board({
      groups: [
        ...VIEW.groups,
        { id: "oak", name: "Oak", divisionId: "d2", divisionName: "Seniors" }
      ],
      campers: [...VIEW.campers, camper("noa", "oak")]
    });
    assert.deepEqual(list(run), [
      ["Also", ["Cabin has no chug set this session", "1"]]
    ]);
    assert.deepEqual(run.counter, { placed: 2, total: 2 });
  });
});

describe("the seats board's words", () => {
  it("says a time by its start, or by its time block where it has none", () => {
    const [at] = VIEW.times;
    assert.ok(at);
    const unnamed = { ...at, startTime: null };
    assert.deepEqual(
      [
        timeLabel(at, dayName),
        timeWords(at, dayName),
        timeLabel(unnamed, dayName)
      ],
      ["Tue 12:30", "Tuesday 12:30", "Tue Period 1"]
    );
  });
  it("says a rank only where the choices were in order", () => {
    assert.deepEqual(
      [
        rankWords(null),
        rankWords({ rank: 1, kind: null }),
        rankWords({ rank: 2, kind: null }),
        rankWords({ rank: 2, kind: "unordered-set" })
      ],
      ["Not chosen", "", "2nd", "One of their choices"]
    );
    assert.deepEqual(
      [1, 3, 4, 11, 12, 13, 21, 101, 111, 122, 1211].map(ordinal),
      [
        "1st",
        "3rd",
        "4th",
        "11th",
        "12th",
        "13th",
        "21st",
        "101st",
        "111th",
        "122nd",
        "1211th"
      ]
    );
  });
});
