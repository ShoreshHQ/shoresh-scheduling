/**
 * Makes the rulebook's seat cases (rulebook/README.md, "A seat case"): the elective seat solver
 * (`c/electiveEngine` assignSeats, ADR 0016) given an input, and the seats it answers. Run by
 * `npm run rulebook:seats`; never by CI, which only checks them (__tests__/seats.test.js).
 *
 * 1. With RULEBOOK_HARVEST_OUT set to the folder `npm run rulebook:seats:harvest` wrote: every
 *    seat run the elective engine's own tests made (one case per distinct input in a test
 *    file) becomes cases/seats/<test file>.json.
 * 2. Always: cases/seats/synthetic.json, made-up camps written here: random camps
 *    (randomElectiveCamp, larger than the property test's) and the paths no test's camp reaches.
 *
 * A made-up camp with linked choices also holds what is said of them (`linkedGiven`, ELECT-6.9).
 *
 * Every case is run again from its JSON alone and must give exactly the answer recorded, or the
 * make fails, so a case holds nothing JSON can't carry.
 */
import { assignSeats, linkedGiven } from "c/electiveEngine";
import { randomElectiveCamp } from "../../force-app/main/default/lwc/electiveEngine/__tests__/data/electiveCamp";
import { canonical } from "../js/canonical";

const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "..", "cases", "seats");
const ENGINE = "force-app/main/default/lwc/electiveEngine/__tests__/";

function write(file, from, cases) {
  const lines = cases.map((c) => JSON.stringify(c));
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(
    path.join(OUT, file),
    `{"from":${JSON.stringify(from)},"cases":[\n${lines.join(",\n")}\n]}\n`
  );
}

/** The case, or null (failing the make) if its JSON alone doesn't give the answer recorded. */
function kept(id, from, input, answer) {
  const again = JSON.parse(JSON.stringify(input));
  const seats = JSON.parse(JSON.stringify(answer));
  if (canonical(assignSeats(again)) !== canonical(seats)) {
    return null;
  }
  return { id, from, input: again, seats };
}

// Made-up camps for paths the tests' camps don't reach (synthetic data only).
const EDGE = [
  {
    from: "an offering matched by its own id in a linked choice (offeringId)",
    input: {
      campers: [{ id: "c1" }, { id: "c2" }],
      times: [
        { id: "t1", date: "2026-07-06", blockOrder: 1 },
        { id: "t2", date: "2026-07-07", blockOrder: 1 }
      ],
      offerings: [
        {
          timeId: "t1",
          activityId: "a1",
          offeringId: "o1",
          key: "a1",
          name: "Archery",
          seats: 1
        },
        {
          timeId: "t2",
          activityId: "a1",
          offeringId: "o2",
          key: "a1",
          name: "Archery",
          seats: 2
        }
      ],
      choices: [
        {
          camperId: "c1",
          linkedChoiceId: "lc1",
          rank: 1,
          rankKind: "cell-choice"
        },
        { camperId: "c2", key: "a1", rank: 2, rankKind: "cell-choice" }
      ],
      linkedChoices: [{ id: "lc1", key: "a1", name: "Archery twice" }],
      linkedChoiceTimes: [
        {
          linkedChoiceId: "lc1",
          timeId: "t1",
          activityId: "a1",
          offeringId: "o1"
        },
        {
          linkedChoiceId: "lc1",
          timeId: "t2",
          activityId: "a1",
          offeringId: "oX"
        }
      ]
    }
  },
  {
    from: "a rank of 0 and a fractional rank, a lock outside the run, a time listed twice",
    input: {
      campers: [{ id: "c2" }, { id: "c1" }, { id: "c1" }],
      times: [
        { id: "t1", date: "2026-07-06", blockOrder: 2 },
        { id: "t1", date: "2026-07-05", blockOrder: 1 }
      ],
      offerings: [
        {
          timeId: "t1",
          activityId: "a2",
          key: "k",
          name: "Drama",
          seats: 1,
          minimum: 2
        },
        { timeId: "t1", activityId: "a1", key: "k", name: "Art", seats: 0 }
      ],
      choices: [
        { camperId: "c1", key: "k", rank: 0 },
        { camperId: "c2", key: "k", rank: 1.5, rankKind: "ordered-fallback" },
        {
          camperId: "c2",
          key: "k",
          timeId: "t1",
          rank: 1.5,
          rankKind: "unordered-set"
        }
      ],
      locks: [{ camperId: "c1", timeId: "t9", activityId: "a1" }]
    }
  },
  {
    from: "two linked choices sharing a key and a period, one set aside; an unknown linked choice id",
    input: {
      campers: [{ id: "c1" }, { id: "c2" }, { id: "c3" }],
      times: [
        { id: "t1", date: "2026-07-06", blockOrder: 1 },
        { id: "t2", date: "2026-07-07", blockOrder: 1 }
      ],
      offerings: [
        {
          timeId: "t1",
          activityId: "a1",
          key: "a1",
          name: "Swim",
          noLimit: true
        },
        { timeId: "t2", activityId: "a1", key: "a1", name: "Swim", seats: 1 },
        { timeId: "t2", activityId: "a2", key: "a2", name: "Art", seats: 1 }
      ],
      choices: [
        { camperId: "c1", key: "a1", rank: 1, rankKind: "cell-choice" },
        {
          camperId: "c2",
          linkedChoiceId: "nope",
          key: "a1",
          rank: 2,
          rankKind: "cell-choice"
        },
        { camperId: "c3", key: "a2", timeId: "t2", rank: 1 }
      ],
      attendance: { c1: ["t1", "t2"], c2: ["t1", "t2"] },
      locks: [{ camperId: "c3", timeId: "t1", activityId: "a9" }],
      linkedChoices: [
        { id: "lcB", key: "a1", name: "Swim week" },
        { id: "lcA", key: "a1", name: "Swim week" }
      ],
      linkedChoiceTimes: [
        { linkedChoiceId: "lcB", timeId: "t1", activityId: "a1" },
        { linkedChoiceId: "lcB", timeId: "t2", activityId: "a1" },
        { linkedChoiceId: "lcA", timeId: "t1", activityId: "a1" },
        { linkedChoiceId: "lcA", timeId: "t2", activityId: "a1" },
        { linkedChoiceId: "ghost", timeId: "t2", activityId: "a1" }
      ]
    }
  },
  {
    from: "two linked choices holding one period's seats: the second by name is set aside",
    input: {
      campers: [{ id: "c1" }, { id: "c2" }],
      times: [
        { id: "t1", date: "2026-07-06", blockOrder: 1 },
        { id: "t2", date: "2026-07-07", blockOrder: 1 }
      ],
      offerings: [
        { timeId: "t1", activityId: "a1", key: "a1", name: "Canoe", seats: 1 },
        { timeId: "t2", activityId: "a1", key: "a1", name: "Canoe", seats: 1 }
      ],
      choices: [
        { camperId: "c1", linkedChoiceId: "lcB", rank: 1 },
        { camperId: "c2", linkedChoiceId: "lcA", rank: 1 }
      ],
      linkedChoices: [
        { id: "lcA", key: "x", name: "Canoe B" },
        { id: "lcB", key: "y", name: "Canoe A" }
      ],
      linkedChoiceTimes: [
        { linkedChoiceId: "lcA", timeId: "t1", activityId: "a1" },
        { linkedChoiceId: "lcA", timeId: "t2", activityId: "a1" },
        { linkedChoiceId: "lcB", timeId: "t1", activityId: "a1" },
        { linkedChoiceId: "lcB", timeId: "t2", activityId: "a1" }
      ]
    }
  },
  {
    from: "a rank just under an unranked seat's cost takes the last seat",
    input: {
      campers: [{ id: "c1" }, { id: "c2" }],
      times: [{ id: "t1" }],
      offerings: [
        { timeId: "t1", activityId: "a1", key: "a1", name: "Archery", seats: 1 }
      ],
      choices: [{ camperId: "c2", key: "a1", rank: 999.5 }]
    }
  },
  { from: "nothing at all", input: {} }
];

// Added after the random camps, so the cases before them keep their ids (review of #764).
const EDGE_LATER = [
  {
    from: "a camper lists one elective twice, the worse rank second, for one time and for the whole week",
    input: {
      campers: [{ id: "c1" }],
      times: [
        { id: "t1", date: "2026-07-06", blockOrder: 1 },
        { id: "t2", date: "2026-07-07", blockOrder: 1 }
      ],
      offerings: [
        {
          timeId: "t1",
          activityId: "a1",
          key: "a1",
          name: "Archery",
          seats: 5
        },
        { timeId: "t2", activityId: "a2", key: "a2", name: "Drama", seats: 5 }
      ],
      choices: [
        {
          camperId: "c1",
          key: "a1",
          timeId: "t1",
          rank: 1,
          rankKind: "cell-choice"
        },
        {
          camperId: "c1",
          key: "a1",
          timeId: "t1",
          rank: 3,
          rankKind: "cell-choice"
        },
        { camperId: "c1", key: "a2", rank: 2, rankKind: "cell-choice" },
        { camperId: "c1", key: "a2", rank: 4, rankKind: "cell-choice" }
      ]
    }
  },
  {
    from: "a linked choice with no key or name, holding two periods at one time, and one named by its key",
    input: {
      campers: [{ id: "c1" }, { id: "c2" }],
      times: [
        { id: "t1", date: "2026-07-06", blockOrder: 1 },
        { id: "t2", date: "2026-07-07", blockOrder: 1 }
      ],
      offerings: [
        { timeId: "t1", activityId: "a2", key: "a2", name: "Drama", seats: 3 },
        {
          timeId: "t1",
          activityId: "a1",
          key: "a1",
          name: "Archery",
          seats: 3
        },
        { timeId: "t2", activityId: "a1", key: "a1", name: "Archery", seats: 3 }
      ],
      choices: [
        { camperId: "c1", linkedChoiceId: "lcZ", rank: 1 },
        { camperId: "c2", linkedChoiceId: "lcA", rank: 1 }
      ],
      linkedChoices: [{ id: "lcZ" }, { id: "lcA", key: "zz" }],
      linkedChoiceTimes: [
        { linkedChoiceId: "lcZ", timeId: "t1", activityId: "a2" },
        { linkedChoiceId: "lcZ", timeId: "t2", activityId: "a1" },
        { linkedChoiceId: "lcZ", timeId: "t1", activityId: "a1" },
        { linkedChoiceId: "lcA", timeId: "t1", activityId: "a1" },
        { linkedChoiceId: "lcA", timeId: "t2", activityId: "a1" }
      ]
    }
  },
  {
    from: "a rank of 1500 costs more than an unranked seat: seated unasked, with no reason (register 105)",
    input: {
      campers: [{ id: "c1" }],
      times: [{ id: "t1" }],
      offerings: [
        {
          timeId: "t1",
          activityId: "a1",
          key: "a1",
          name: "Archery",
          seats: 5
        },
        { timeId: "t1", activityId: "a2", key: "a2", name: "Drama", seats: 5 }
      ],
      choices: [{ camperId: "c1", key: "a1", rank: 1500 }]
    }
  },
  {
    from: "ELECT-6.9: a camper in no bunk is given one division's copy of a linked choice whole, and isn't told of the other; one locked out of it is (register 203)",
    input: {
      campers: [{ id: "c1" }, { id: "c2" }],
      times: [
        { id: "wed|1", date: "2026-07-08", blockOrder: 1, divisionOrder: 1 },
        { id: "wed|2", date: "2026-07-08", blockOrder: 1, divisionOrder: 2 },
        { id: "fri|2", date: "2026-07-10", blockOrder: 1, divisionOrder: 2 }
      ],
      offerings: ["wed|1", "wed|2", "fri|2"].map((timeId) => ({
        timeId,
        activityId: "a1",
        key: "a1",
        name: "Archery",
        seats: 5
      })),
      choices: ["c1", "c2"].flatMap((camperId) => [
        { camperId, key: "linked|both", rank: 1, rankKind: "ordered-fallback" },
        ...["wed|1", "fri|2"].map((timeId) => ({
          camperId,
          key: "a1",
          timeId,
          rank: 1,
          rankKind: "ordered-fallback"
        }))
      ]),
      attendance: { c1: ["wed|1", "fri|2"], c2: ["wed|1", "fri|2"] },
      locks: [{ camperId: "c2", timeId: "wed|1", activityId: "a1" }],
      linkedChoices: [
        { id: "both|1", key: "linked|both", name: "Archery both days" },
        { id: "both|2", key: "linked|both", name: "Archery both days" }
      ],
      linkedChoiceTimes: [
        { linkedChoiceId: "both|1", timeId: "wed|1", activityId: "a1" },
        { linkedChoiceId: "both|1", timeId: "missing|fri|1", activityId: "a1" },
        { linkedChoiceId: "both|2", timeId: "wed|2", activityId: "a1" },
        { linkedChoiceId: "both|2", timeId: "fri|2", activityId: "a1" }
      ]
    }
  }
];

it("makes the rulebook's seat cases", () => {
  const harvest = process.env.RULEBOOK_HARVEST_OUT;
  if (harvest) {
    const dir = path.join(harvest, "seats");
    for (const name of fs.readdirSync(dir).sort()) {
      const file = name.replace(/\.jsonl$/, "");
      const stem = file.replace(/\.test\.js$/, "");
      const cases = [];
      for (const line of fs
        .readFileSync(path.join(dir, name), "utf8")
        .split("\n")) {
        if (!line) {
          continue;
        }
        const r = JSON.parse(line);
        const id = `${stem}-${String(cases.length + 1).padStart(3, "0")}`;
        const c = kept(id, [`${file} › ${r.name}`], r.input, r.result);
        expect(c).not.toBeNull();
        cases.push(c);
      }
      write(`${stem}.json`, ENGINE + file, cases);
    }
  }
  const synthetic = [];
  const add = (from, input) => {
    const id = `synthetic-${String(synthetic.length + 1).padStart(3, "0")}`;
    const c = kept(id, [from], input, assignSeats(input));
    expect(c).not.toBeNull();
    synthetic.push(c);
  };
  const addEdge = ({ from, input }) => {
    add(from, input);
    if (input.linkedChoices) {
      synthetic.at(-1).linkedGiven = linkedGiven(input);
    }
  };
  EDGE.forEach(addEdge);
  // Bigger random camps than the property test's (seeds 1-300, up to 30 campers).
  for (let seed = 1001; seed <= 1060; seed++) {
    add(
      `random camp ${seed}, up to 80 campers`,
      randomElectiveCamp(seed, { maxCampers: 80 })
    );
  }
  EDGE_LATER.forEach(addEdge);
  write("synthetic.json", "rulebook/harvest/makeSeats.js", synthetic);
});
