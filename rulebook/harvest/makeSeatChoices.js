/**
 * Makes the rulebook's seat choice cases (rulebook/cases/seatChoices/cases.json; rulebook/README.md, "A
 * rules case"): campers' choices as the camp keeps them, which time each is for, how each activity is
 * ranked then, each linked choice for each division, and the seats that follow (ELECT-2.10, 2.13, 4.2, 6.9;
 * ADR 0018 choice 30; ADR 0016 "Slice E8"). Written here: the ways a choice can be written, each read as
 * __tests__/seatChoices.test.js says it must be. Then runs from differential/choiceCamps.js. Run by
 * `npm run rulebook:seatChoices`; never by CI, which only checks them.
 */
import { runOfSeed } from "../differential/choiceCamps";
import { canonical } from "../js/canonical";
import { answerOf } from "../js/seatChoiceCalls";

const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "..", "cases", "seatChoices");
const RANDOM = 30;
const cases = [];

function add(id, name, protocol, input) {
  for (const call of ["linkedGiven", "assignSeats"]) {
    const ask = JSON.parse(JSON.stringify({ call, input }));
    cases.push({
      id: `${id}-${call}`,
      name,
      protocol,
      ask,
      reply: { answer: JSON.parse(canonical(answerOf(ask))) }
    });
  }
}

const MONDAY = "2027-07-05";
const TUESDAY = "2027-07-06";
const WEDNESDAY = "2027-07-07";
const DAY_NUMBERS = {
  [MONDAY]: "Day 2",
  [TUESDAY]: "Day 3",
  [WEDNESDAY]: "Day 4"
};
const BLOCKS = {
  p1: ["Period 1", "09:00"],
  p2: ["Period 2", "12:30"],
  b2: ["Block 2", "13:05"],
  three: ["3", "00:15"],
  chugim: ["חוגים", null]
};

/**
 * A run over these days and time blocks: one camper for each list of choices, in turn in each division,
 * every activity offered at every time but those closed.
 */
function run({
  days = [MONDAY, TUESDAY],
  blocks = ["p1", "p2"],
  divisions = ["d1"],
  numbered = false,
  closed = [],
  linkedChoices = [],
  choices
}) {
  const times = days.flatMap((day) =>
    blocks.flatMap((blockId, blockOrder) =>
      divisions.map((divisionId, divisionOrder) => ({
        time: {
          id: `${day} ${blockId} ${divisionId}`,
          day,
          dayNumber: numbered ? DAY_NUMBERS[day] : null,
          blockId,
          blockName: BLOCKS[blockId][0],
          startTime: BLOCKS[blockId][1],
          divisionId
        },
        order: { blockOrder, divisionOrder }
      }))
    )
  );
  const activities = ["archery", "drama", "pottery"];
  const campers = choices.map((list, i) => ({
    id: `c${i + 1}`,
    choices: typeof list === "string" || !list ? list : JSON.stringify(list),
    times: times
      .filter(({ time }) => time.divisionId === divisions[i % divisions.length])
      .map(({ time }) => time.id)
  }));
  return {
    campers: campers.map(({ id }) => ({ id })),
    times: times.map(({ time: { id, day }, order }) => ({
      id,
      date: day,
      ...order
    })),
    offerings: times.flatMap(({ time }) =>
      activities
        .filter((name) => !closed.includes(`${time.id} ${name}`))
        .map((name) => ({
          timeId: time.id,
          activityId: name,
          offeringId: `of ${name}`,
          key: name,
          name,
          seats: 2,
          noLimit: false,
          minimum: null
        }))
    ),
    attendance: Object.fromEntries(campers.map((one) => [one.id, one.times])),
    locks: [],
    saved: {
      times: times.map(({ time }) => time),
      campers,
      offerings: activities.map((name) => ({
        id: `of ${name}`,
        activityId: name
      })),
      linkedChoices
    }
  };
}

const at = (d, p) => ({ n: "Archery", a: "archery", r: 1, k: "cell", d, p });
const ranked = (a, r, more = {}) => ({ n: a, a, r, k: "ranked", ...more });

add(
  "days",
  "a day by its name, short, in any capitals; a number means nothing where days have names",
  ["ELECT-2.13"],
  run({
    choices: [
      [
        "Tuesday",
        "Tue",
        "TUESDAY",
        " tues-day ",
        "Tues",
        "Day 3",
        "Friday"
      ].map((day) => at(day, "Period 1"))
    ]
  })
);
add(
  "numbered-days",
  "a day by its number where days are numbered, and still by its name",
  ["ELECT-2.13"],
  run({
    numbered: true,
    choices: [
      ["Day 3", "day3", "Tuesday", "Tue", "3", "Day 1"].map((day) =>
        at(day, "Period 1")
      )
    ]
  })
);
add(
  "blocks",
  "a time block by its name, its number, its start; a number is the first of that number",
  ["ELECT-2.13"],
  run({
    blocks: ["p1", "p2", "b2", "three", "chugim"],
    choices: [
      [
        "Period 2",
        "period2",
        "2",
        "Block 2",
        "12:30",
        "1:05",
        "13:05",
        "3",
        "Period 3",
        "BLOCK 3",
        "12:15",
        "חוגים",
        "Period 9"
      ].map((block) => at("Monday", block))
    ]
  })
);
add(
  "half-a-time",
  "a day alone, a time block alone, neither, and blanks for either",
  ["ELECT-2.13"],
  run({
    choices: [
      [
        at("Monday"),
        at(undefined, "Period 1"),
        at(),
        at(null, null),
        at("", ""),
        at("Monday", "")
      ]
    ]
  })
);
add(
  "not-a-list",
  "no choices, choices that name nothing, and what can't be read",
  ["ELECT-2.10"],
  run({
    choices: [
      null,
      " \n",
      "[]",
      '[null,{"n":"Gone"}]',
      "{}",
      "[1]",
      "Archery, Drama",
      [ranked("archery", 1)]
    ]
  })
);
add(
  "ranks",
  "a choice for a time beats the week's there; the best of two alike; no order is a tie; no rank is first",
  ["ELECT-2.13"],
  run({
    choices: [
      [
        ranked("archery", 3),
        ranked("archery", 2, { d: "Monday", p: "1" }),
        ranked("drama", 2),
        ranked("drama", 1),
        { n: "Pottery", a: "pottery", k: "unordered", r: 5 },
        { n: "Pottery", a: "pottery", k: "ranked", r: 1 }
      ],
      [
        ranked("archery", "2"),
        { n: "Drama", a: "drama", k: "ranked" },
        { n: "Pottery", a: "pottery", k: "odd", r: 3 }
      ]
    ]
  })
);

const linked = (id, more) => ({
  id,
  name: `Linked ${id}`,
  offeringId: "of drama",
  appliesTo: "All",
  divisionIds: [],
  periods: [
    { weekday: "Monday", blockId: "p1" },
    { weekday: "Tuesday", blockId: "p1" }
  ],
  ...more
});
const LINKED = {
  divisions: ["d1", "d2"],
  linkedChoices: [
    linked("all"),
    linked("only", { appliesTo: "OnlyThese", divisionIds: ["d2"] }),
    linked("except", {
      appliesTo: "AllExcept",
      divisionIds: ["d2"],
      offeringId: "of pottery",
      periods: [
        { weekday: "Monday", blockId: "p2" },
        { weekday: "Monday", blockId: "p2" },
        { weekday: "Friday", blockId: "p2" }
      ]
    }),
    linked("no-periods", { periods: [] }),
    linked("not-confirmed", { offeringId: "of ceramics" })
  ]
};
add(
  "linked",
  "a linked choice for all divisions, only one, all but one; one for a camper it isn't for; one that can't be used",
  ["ELECT-4.2", "ELECT-6.9"],
  run({
    ...LINKED,
    closed: [`${TUESDAY} p1 d2 drama`],
    choices: [
      [ranked("drama", 1, { l: "all" }), ranked("pottery", 2, { l: "except" })],
      [
        ranked("drama", 1, { l: "only" }),
        ranked("pottery", 2, { l: "except" })
      ],
      [ranked("drama", 1, { l: "only" }), ranked("drama", 2, { l: "only" })],
      [
        ranked("drama", 1, { l: "no-periods" }),
        ranked("archery", 2, { l: "gone" })
      ],
      [
        ranked("drama", 2, { l: "all", d: "Tuesday", p: "9:00" }),
        ranked("archery", 1)
      ],
      // Saved as something else than the linked choice is of now.
      [ranked("archery", 1, { l: "all" })]
    ]
  })
);

for (let seed = 1; seed <= RANDOM; seed++) {
  add(
    `run-${String(seed).padStart(2, "0")}`,
    "a random run (differential/choiceCamps.js)",
    ["ELECT-2.10", "ELECT-2.13", "ELECT-4.2"],
    runOfSeed(seed)
  );
}

it("makes the seat choice cases", () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, "cases.json"),
    `{"cases":[\n${cases.map((c) => JSON.stringify(c)).join(",\n")}\n]}\n`
  );
  expect(cases.length).toBeGreaterThan(70);
});
