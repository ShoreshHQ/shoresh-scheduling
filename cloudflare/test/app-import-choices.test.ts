/**
 * Campers' choices brought in from a sheet (app/door/choices/choices-import.ts), asked as today's screen asks,
 * over the medium made-up camp. What is expected is what the Apex tests of the same calls expect
 * (ChoicesImportTest, ChoicesSameNameTest, CamperChoicesTest); the sentences are stated here by hand.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import type { LIST_KINDS, RowChange } from "../../screens/records/setup.ts";
import { campWithTimes, type Camp } from "../app/camps.ts";
import type { CampInTab } from "../app/door/shared/camp.ts";
import { fold } from "../app/door/choices/choices-merge.ts";
import {
  answerWith,
  ask,
  campInThisTab,
  doorOver,
  fileOf,
  hereIn,
  OPEN_SEASON,
  tab
} from "./app-doors.ts";
import { generated } from "./engine.ts";
import { says, type Fields } from "./import-asks.ts";

const MEDIUM = campWithTimes("medium");
/** The same camp before anyone chose. */
const NOBODY: Camp = { ...MEDIUM, campers: [] };
const SEASON = MEDIUM.season.id;
const SET = "a0K5g00000Chug1";
const [NATURE, ARCHERY] = ["a8", "a1"];
const HERE = "manual1";

let camp: CampInTab;
let storage: Storage;
const open = (file: Camp = NOBODY): void => {
  camp = campInThisTab(fileOf(file), storage);
  answerWith(doorOver(camp));
};
const keepSchedule = (id: string, more: Fields = {}): void => {
  camp.keep([
    {
      kind: "schedules",
      id,
      row: {
        id,
        program: "p2",
        week: "w2",
        status: "Draft",
        origin: "Manual",
        name: null,
        revision: 1,
        option: null,
        notes: null,
        days: [],
        ...more
      }
    }
  ]);
};
beforeEach(() => {
  storage = tab();
  open();
  keepSchedule(HERE);
});

const ranked = (n: string, a: string | null, r: number, more: Fields = {}) => ({
  n,
  a,
  r,
  k: "ranked",
  ...more
});
const BOTH = [ranked("Nature", NATURE, 1), ranked("Archery", ARCHERY, 2)];
const camper = (
  row: number | null,
  name: string | null,
  camperNumber: string | null = null,
  more: Fields = {}
): Fields => ({ row, name, camperNumber, choices: BOTH, ...more });
const MAYA = camper(2, "Maya Fernwood", "1001", { groupId: "g00" });

const sheet = (campers: readonly Fields[], more: Fields = {}): string =>
  JSON.stringify({
    seasonId: SEASON,
    electiveSetId: SET,
    weekId: "w2",
    scheduleId: HERE,
    fileName: "chugim-week1.xlsx",
    fingerprint: "a1b2c3",
    campers,
    ...more
  });
interface Check {
  readonly runId: string | null;
  readonly runName: string | null;
  readonly runRevision: number | null;
  readonly isFinal: boolean;
  readonly known: number;
  readonly added: number;
  readonly handChanged: readonly number[];
  readonly differs: readonly number[];
  readonly renamed: readonly Fields[];
  readonly notOnSheet: number;
  readonly whichCamper: readonly {
    readonly index: number;
    readonly row: number;
    readonly choices: readonly {
      readonly id: string;
      readonly label: string;
    }[];
  }[];
}
interface Done {
  readonly runId: string;
  readonly runName: string;
  readonly campers: number;
  readonly added: number;
  readonly handKept: number;
  readonly activitiesAdded: number;
}
const checked = (request: string): Promise<Check> =>
  ask("ChoicesImportController.checkChoices", { request }) as Promise<Check>;
const send = (request: string): Promise<Done> =>
  ask("ChoicesImportController.bringInChoices", { request }) as Promise<Done>;
const bring = (campers: readonly Fields[], more: Fields = {}): Promise<Done> =>
  send(sheet(campers, more));
/** Refused in these words, and nothing kept. */
const refused = async (
  asked: () => Promise<unknown>,
  sentence: string | RegExp
): Promise<void> => {
  const before = camp.saves();
  await assert.rejects(asked(), says(sentence));
  assert.equal(camp.saves(), before);
};
const situation = () =>
  ask("ChoicesImportController.choicesSetup", {
    seasonId: SEASON
  }) as Promise<{
    readonly sets: readonly {
      readonly id: string;
      readonly name: string;
      readonly activityIds: readonly string[];
    }[];
    readonly runs: readonly Fields[];
    readonly answers: readonly Fields[];
  }>;
const setUp = async (
  ...rows: readonly {
    readonly do: "add" | "change" | "delete";
    readonly kind: (typeof LIST_KINDS)[number];
    readonly row?: object;
    readonly id?: string;
  }[]
): Promise<void> => {
  await camp.changeSetup(() => ({ rows: rows as readonly RowChange[] }), {
    of: OPEN_SEASON
  });
};
const theOne = <T>(rows: readonly T[]): T => {
  const [first, ...more] = rows;
  assert.ok(first !== undefined && more.length === 0, String(rows.length));
  return first;
};
const saved = (name: string) =>
  theOne(camp.kept("campers").filter((one) => one.name === name));
const chosen = (name: string) => {
  const { id } = saved(name);
  return theOne(camp.kept("camperChoices").filter((one) => one.camper === id));
};
const change = (
  kind: "camperChoices" | "electiveRuns",
  row: Fields & { readonly id: string }
): void => {
  camp.keep([{ kind, id: row.id, row }]);
};
const full = (n: string, a: string | null, r: number, more: Fields = {}) => ({
  n,
  a,
  l: null,
  add: null,
  r,
  k: "ranked",
  d: null,
  p: null,
  ...more
});
const KEPT = [full("Nature", NATURE, 1), full("Archery", ARCHERY, 2)];

describe("a first choices sheet", () => {
  it("makes the campers, one run and their choices", async () => {
    const eli = camper(3, " Eli  Marblecrest ", " 10 02 ", {
      comment: " Loves mornings. ",
      divisionId: "div1",
      groupId: "g01",
      choices: [
        { n: "Archery", a: ARCHERY, k: "cell", d: "Wed", p: "3rd" },
        { n: "?", k: "unordered" }
      ]
    });
    assert.deepEqual(await checked(sheet([MAYA, eli])), {
      runId: null,
      runName: null,
      runRevision: null,
      isFinal: false,
      known: 0,
      added: 2,
      handChanged: [],
      differs: [],
      renamed: [],
      notOnSheet: 0,
      whichCamper: []
    });
    assert.deepEqual(camp.kept("campers"), []);
    const done = await bring([MAYA, eli]);
    const run = theOne(camp.kept("electiveRuns"));
    assert.deepEqual(done, {
      runId: run.id,
      runName: "Chugim · Week 1",
      campers: 2,
      added: 2,
      handKept: 0,
      activitiesAdded: 0
    });
    assert.ok(Math.abs(Date.now() - Date.parse(run.createdAt)) < 60_000);
    assert.deepEqual(run, {
      id: run.id,
      season: SEASON,
      name: "Chugim · Week 1",
      electiveSet: SET,
      week: "w2",
      schedule: HERE,
      status: "Committed",
      revision: 1,
      createdAt: run.createdAt,
      sourceFile: "chugim-week1.xlsx",
      sourceFingerprint: "a1b2c3",
      timesFingerprint: null,
      dropped: [],
      finalSchedule: null,
      finalizedAt: null,
      newVersionOf: null
    });
    const him = saved("Eli  Marblecrest");
    assert.deepEqual(him, {
      id: him.id,
      season: SEASON,
      name: "Eli  Marblecrest",
      camperNumber: "10 02",
      comment: "Loves mornings.",
      withdrawn: false
    });
    const his = chosen("Eli  Marblecrest");
    const cells = [
      full("Archery", ARCHERY, 1, { r: null, k: "cell", d: "Wed", p: "3rd" }),
      full("?", null, 1, { r: null, k: "unordered" })
    ];
    assert.deepEqual(his, {
      id: his.id,
      run: run.id,
      camper: him.id,
      group: "g01",
      choices: cells,
      importedChoices: cells,
      manualChange: false
    });
    // All of it is there after a reload.
    open();
    assert.deepEqual(chosen("Maya Fernwood").choices, KEPT);
  });

  it("is what the seats screen then opens", async () => {
    const { runId } = await bring([MAYA]);
    const view = (await ask("ElectiveSeatsController.openRun", {
      runId
    })) as { campers: readonly Fields[] };
    assert.equal(theOne(view.campers)["name"], "Maya Fernwood");
  });

  it("cuts a file's long name, and keeps none that is blank", async () => {
    await bring([MAYA], { fileName: "x".repeat(300), fingerprint: " " });
    const run = theOne(camp.kept("electiveRuns"));
    assert.equal(run.sourceFile, "x".repeat(255));
    assert.equal(run.sourceFingerprint, null);
  });

  it("lists the sets with what they offer, the runs and the answers about names", async () => {
    await bring([MAYA], {
      remember: {
        "choiceName|potterywheel": "same|Pottery",
        "choiceName|blank": " ",
        "notMine|x": "y"
      }
    });
    const { sets, runs, answers } = await situation();
    assert.deepEqual(theOne(sets), {
      id: SET,
      name: "Chugim",
      activityIds: MEDIUM.offerings.map(({ activity }) => activity)
    });
    const run = theOne(camp.kept("electiveRuns"));
    assert.deepEqual(theOne(runs), {
      id: run.id,
      name: "Chugim · Week 1",
      setId: SET,
      weekId: "w2",
      scheduleId: HERE,
      status: "Committed",
      revision: 1
    });
    const { key, answer } = theOne(answers);
    assert.deepEqual(
      [key, answer],
      ["choiceName|potterywheel", "same|Pottery"]
    );
    assert.equal(camp.kept("learned").length, 1);
  });

  it("adds a name as an activity offered in the set, still to be confirmed (ELECT-2.3)", async () => {
    const { activitiesAdded } = await bring(
      [
        camper(2, "Talia Brightwater", "1017", {
          choices: [
            ranked("Photo-club", null, 1, { add: "photo CLUB" }),
            ranked("Swim", "a0", 2),
            ranked("Pottery & Clay", null, 3, { add: "Pottery & Clay" })
          ]
        })
      ],
      // The same name twice; one the season has; one the set offers.
      {
        addActivities: [
          " Photo club ",
          "PHOTO CLUB",
          "Pottery & Clay",
          "swim",
          "nature-walk",
          " ",
          null
        ]
      }
    );
    assert.equal(activitiesAdded, 2);
    const now = await camp.setup(OPEN_SEASON);
    assert.equal(now.activities.length, MEDIUM.activities.length + 2);
    const photo = theOne(
      now.activities.filter(({ name }) => name === "Photo club")
    );
    assert.deepEqual([photo.timesPerWeekMin, photo.timesPerWeekMax], [0, 0]);
    const pottery = theOne(
      now.activities.filter(({ name }) => name === "Pottery & Clay")
    );
    const before = new Set(MEDIUM.offerings.map(({ id }) => id));
    const fresh = now.offerings.filter(({ id }) => !before.has(id));
    assert.deepEqual(
      fresh.map(({ activity }) => activity).sort(),
      [photo.id, pottery.id, "a0"].sort()
    );
    assert.ok(
      fresh.every(
        ({ electiveSet, proposed }) => electiveSet === SET && proposed
      )
    );
    assert.deepEqual(chosen("Talia Brightwater").choices, [
      full("Photo-club", photo.id, 1),
      full("Swim", "a0", 2),
      full("Pottery & Clay", pottery.id, 3)
    ]);
  });

  it("keeps a linked choice with its own offering's activity", async () => {
    await ask("LinkedChoicesController.saveLinkedChoice", {
      edit: JSON.stringify({ offeringId: "of1", name: "Bows all week" })
    });
    const { id } = theOne(camp.kept("linkedChoices"));
    const linked = (l: string) => [
      camper(2, "Maya Fernwood", "1001", {
        choices: [ranked("Bows all week", NATURE, 1, { l, add: "Bows" })]
      })
    ];
    await bring(linked(id));
    assert.deepEqual(chosen("Maya Fernwood").choices, [
      full("Bows all week", ARCHERY, 1, { l: id })
    ]);
    await refused(
      () => bring(linked("gone"), { runRevision: 1 }),
      "Row 2: a choice names a linked choice that is no longer in this set. Reload the page."
    );
  });
});

describe("another choices sheet", () => {
  const [ELI, ARI] = [
    camper(3, "Eli Marblecrest", "1002", { groupId: "g01" }),
    camper(4, "Ari Quillfield")
  ];
  const again = [
    camper(2, "Maya Fernwod", " 10 01", { comment: "Loves the outdoors." }),
    camper(3, "ari  QUILLFIELD"),
    camper(4, "Noa Oakhollow", "1050", { groupId: "g02" })
  ];

  it("keeps what a person changed, names and comments, and says where it differs (ELECT-2.6)", async () => {
    const { runId } = await bring([
      { ...MAYA, comment: "Prefers mornings." },
      ELI,
      ARI
    ]);
    const hers = [full("Swim", "a0", 1)];
    change("camperChoices", {
      ...chosen("Maya Fernwood"),
      choices: hers,
      manualChange: true
    });
    const check = await checked(sheet(again));
    assert.deepEqual(check, {
      runId,
      runName: "Chugim · Week 1",
      runRevision: 1,
      isFinal: false,
      known: 2,
      added: 1,
      handChanged: [0],
      differs: [0],
      renamed: [{ index: 0, savedName: "Maya Fernwood" }],
      notOnSheet: 1,
      whichCamper: []
    });
    const done = await bring(again, { runRevision: 1, fileName: "two.csv" });
    assert.deepEqual(
      [done.runId, done.campers, done.added, done.handKept],
      [runId, 3, 1, 1]
    );
    const maya = chosen("Maya Fernwood");
    assert.deepEqual(
      [maya.choices, maya.importedChoices, maya.group, maya.manualChange],
      [hers, KEPT, "g00", true]
    );
    assert.equal(
      saved("Maya Fernwood").comment,
      "Prefers mornings.\nLoves the outdoors."
    );
    assert.equal(camp.kept("campers").length, 4);
    assert.equal(camp.kept("camperChoices").length, 4);
    const run = theOne(camp.kept("electiveRuns"));
    assert.deepEqual([run.revision, run.sourceFile], [2, "two.csv"]);
    // The same words again add nothing; no bunk or comment on the sheet takes none away.
    await bring(again, { runRevision: 2 });
    assert.equal(
      saved("Maya Fernwood").comment,
      "Prefers mornings.\nLoves the outdoors."
    );
    assert.equal(chosen("Noa Oakhollow").group, "g02");
  });

  it("takes the sheet's choices and bunk where nobody changed them", async () => {
    await bring([MAYA]);
    const swim = { choices: [ranked("Swim", "a0", 1)], groupId: "g01" };
    const { handKept } = await bring([{ ...MAYA, ...swim }], {
      runRevision: 1
    });
    const { choices, importedChoices, group } = chosen("Maya Fernwood");
    assert.equal(handKept, 0);
    assert.deepEqual(
      [choices, importedChoices, group],
      [[full("Swim", "a0", 1)], [full("Swim", "a0", 1)], "g01"]
    );
  });

  it("tells a change by hand from the choices alone, not from how they were written", async () => {
    await bring([MAYA]);
    const was = chosen("Maya Fernwood");
    // The other way round and by another spelling: the same choices.
    change("camperChoices", {
      ...was,
      choices: [...KEPT].reverse().map((one) => ({ ...one, n: `${one.n}!` }))
    });
    assert.deepEqual((await checked(sheet([MAYA]))).handChanged, []);
    for (const other of [
      { r: 9 },
      { k: "unordered" as const },
      { d: "Mon" },
      { p: "4" },
      { l: "some" },
      { a: "a0" },
      { a: null, n: "Other" }
    ]) {
      change("camperChoices", {
        ...was,
        choices: [{ ...full("Nature", NATURE, 1), ...other }, KEPT[1]]
      });
      const { handChanged, differs } = await checked(sheet([MAYA]));
      assert.deepEqual(
        [handChanged, differs],
        [[0], [0]],
        JSON.stringify(other)
      );
    }
    // Marked as theirs, though it reads the same: kept, and the sheet doesn't differ.
    change("camperChoices", { ...was, manualChange: true });
    const { handChanged, differs } = await checked(sheet([MAYA]));
    assert.deepEqual([handChanged, differs], [[0], []]);
    // Nothing was ever brought in for this one: only the mark says a person made it.
    change("camperChoices", { ...was, importedChoices: null });
    assert.deepEqual((await checked(sheet([MAYA]))).handChanged, []);
  });

  it("is refused when the seats changed since it was checked", async () => {
    const changed =
      "These seats have changed since you started. Choose the file again to see them.";
    await refused(() => bring([MAYA], { runRevision: 1 }), changed);
    await bring([MAYA]);
    await refused(() => bring([MAYA]), changed);
    await refused(() => bring([MAYA], { runRevision: 2 }), changed);
  });

  it("two at once from no run leave one run, the first's (ELECT-2.8)", async () => {
    const two = await Promise.allSettled([
      bring([MAYA]),
      bring([camper(2, "Noa Oakhollow", "1050")])
    ]);
    assert.deepEqual(
      two.map(({ status }) => status),
      ["fulfilled", "rejected"]
    );
    theOne(camp.kept("electiveRuns"));
    assert.equal(theOne(camp.kept("campers")).name, "Maya Fernwood");
  });

  it("adds to the made-up camp's own run once its week is built", async () => {
    open(MEDIUM);
    const week = await hereIn(camp).opened("p2", "w2");
    const built = await camp.records.save({
      ...generated(week, 1),
      season: SEASON
    });
    assert.ok("answer" in built);
    const its = { scheduleId: "generated-p2-w2" };
    const one = [camper(2, "Pickle Moonbeam", "101")];
    const { runRevision, runName, known, notOnSheet } = await checked(
      sheet(one, its)
    );
    assert.deepEqual(
      [runName, runRevision, known, notOnSheet],
      ["Chugim · Week 1", 1, 1, 36]
    );
    const { added } = await bring(one, { ...its, runRevision });
    assert.equal(added, 0);
    assert.equal(camp.kept("campers").length, 37);
    assert.deepEqual(chosen("Pickle Moonbeam").choices, KEPT);
  });
});

describe("where a choices sheet goes", () => {
  it("names a run on the week's other schedule by that schedule", async () => {
    await bring([MAYA]);
    const on = async (id: string, more: Fields): Promise<string> => {
      keepSchedule(id, more);
      return (await bring([MAYA], { scheduleId: id })).runName;
    };
    assert.equal(
      await on("other", { origin: "Generated", name: "Mine" }),
      "Chugim · Week 1 · Generated Schedule"
    );
    assert.equal(
      await on("third", { status: "Published" }),
      "Chugim · Week 1 · Manual Build"
    );
    assert.equal(
      await on("fourth", { origin: "Imported", name: "z".repeat(90) }),
      `Chugim · Week 1 · ${"z".repeat(62)}`
    );
  });

  it("compares with that run's own choices, not another's", async () => {
    await bring([MAYA, camper(3, "Eli Marblecrest", "1002")]);
    keepSchedule("other", { origin: "Generated" });
    await bring([MAYA], { scheduleId: "other" });
    assert.equal(
      (await checked(sheet([MAYA], { scheduleId: "other" }))).notOnSheet,
      0
    );
    assert.equal((await checked(sheet([MAYA]))).notOnSheet, 1);
  });

  it("is refused when the schedule is another week's", async () => {
    const { week } = NOBODY;
    await setUp({
      do: "add",
      kind: "weeks",
      row: {
        ...week,
        id: "w3",
        name: "Week 2",
        startDate: "2026-07-13",
        endDate: "2026-07-17",
        sortOrder: null
      }
    });
    keepSchedule("later", { week: "w3" });
    for (const asked of [checked, send]) {
      await refused(
        () => asked(sheet([MAYA], { scheduleId: "later" })),
        "That elective set, Session or schedule is no longer there. Reload the page."
      );
    }
  });

  it("names it by its program when the other is another program's", async () => {
    await bring([MAYA]);
    await setUp({
      do: "add",
      kind: "programs",
      row: { id: "teens", name: "Teens", days: ["Monday"], sortOrder: null }
    });
    keepSchedule("t", { program: "teens" });
    const { runName } = await bring([camper(2, "Maya Fernwood", "1001")], {
      scheduleId: "t"
    });
    assert.equal(runName, "Chugim · Week 1 · Teens");
  });

  it("is never a saved version (ELECT-2.5)", async () => {
    for (const origin of ["Imported", "Generated"]) {
      keepSchedule("v", { status: "Version", origin, name: "Last summer" });
      for (const asked of [checked, send]) {
        await refused(
          () => asked(sheet([MAYA], { scheduleId: "v" })),
          "Restore a saved version or build Week 1 first."
        );
      }
    }
  });

  it("is never final seats", async () => {
    await bring([MAYA]);
    const run = theOne(camp.kept("electiveRuns"));
    change("electiveRuns", { ...run, status: "Final" });
    const check = await checked(sheet([MAYA]));
    assert.deepEqual(
      [check.isFinal, check.runId, check.runName, check.runRevision],
      [true, null, "Chugim · Week 1", null]
    );
    await refused(
      () => bring([MAYA], { runRevision: null }),
      '"Chugim · Week 1" is final, so it can\'t take new choices.'
    );
    // Once Change seats made a new version of them, that one takes the sheet.
    change("electiveRuns", {
      ...run,
      id: "next",
      revision: 5,
      newVersionOf: run.id
    });
    const next = await checked(sheet([MAYA]));
    assert.deepEqual([next.isFinal, next.runId], [false, "next"]);
    assert.equal((await bring([MAYA], { runRevision: 5 })).runId, "next");
  });

  it("must be whole, in the camp's words, and still there", async () => {
    for (const gone of ["electiveSetId", "weekId", "scheduleId"]) {
      await refused(
        () => bring([MAYA], { [gone]: null }),
        "Choose the elective set, the Session and the schedule first."
      );
      await refused(
        () => checked(sheet([MAYA], { [gone]: "none" })),
        "That elective set, Session or schedule is no longer there. Reload the page."
      );
    }
    for (const asked of [checked, send]) {
      await refused(
        () => asked(sheet([MAYA], { seasonId: null })),
        "Choose the season first."
      );
      await refused(
        () => asked(sheet([MAYA], { seasonId: "none" })),
        "That season is no longer there. Reload the page."
      );
      await refused(
        () => asked(sheet([])),
        "There are no campers on this sheet."
      );
    }
  });

  it("refuses what isn't a sheet, whole", async () => {
    const odd = [
      "{",
      "null",
      "[]",
      '"text"',
      sheet([MAYA], { surprise: 1 }),
      sheet([MAYA], { remember: [1] }),
      sheet([MAYA], { remember: { "choiceName|x": 4 } }),
      sheet([{ ...MAYA, row: "2" }]),
      sheet([{ ...MAYA, groupId: "a|b" }]),
      sheet([{ ...MAYA, choices: [ranked("x\ud800", null, 1)] }])
    ];
    for (const request of odd) {
      for (const asked of [checked, send]) {
        await refused(
          () => asked(request),
          "The sheet could not be sent. Choose the file again."
        );
      }
    }
  });
});

describe("a choices sheet's rows", () => {
  it("takes one camper written two ways by row, never by name", async () => {
    const two = [
      camper(2, "Maya Fernwood", "SYN 1"),
      camper(9, "Maya F", "syn1")
    ];
    const sentence =
      "Rows 2 and 9 are one camper written two ways. Write them one way in the sheet, then choose it again.";
    await refused(() => checked(sheet(two)), sentence);
    await refused(() => bring(two), sentence);
    await refused(
      () => bring([camper(2, "Ari Green"), camper(3, " ari  green ")]),
      "Rows 2 and 3 are one camper written two ways. Write them one way in the sheet, then choose it again."
    );
  });

  it("refuses a group of another program or division, and a choice it can't read", async () => {
    await setUp(
      {
        do: "add",
        kind: "programs",
        row: { id: "teens", name: "Teens", days: ["Monday"], sortOrder: null }
      },
      {
        do: "add",
        kind: "divisions",
        row: {
          id: "seniors",
          program: "teens",
          name: "Seniors",
          noDivision: false,
          sortOrder: null
        }
      },
      {
        do: "add",
        kind: "groups",
        row: {
          id: "cedar",
          division: "seniors",
          name: "Cedar",
          availability: "AllDay",
          sortOrder: null
        }
      }
    );
    const elsewhere =
      "A camper's group is not in this schedule's program. Reload the page.";
    await refused(() => bring([{ ...MAYA, groupId: "cedar" }]), elsewhere);
    await refused(() => bring([{ ...MAYA, groupId: "gone" }]), elsewhere);
    await refused(
      () => bring([{ ...MAYA, divisionId: "div2" }]),
      "Row 2: the group is not in the row's division. Reload the page."
    );
    for (const odd of [
      { k: "favourite" },
      { k: null },
      { n: " " },
      { n: null }
    ]) {
      await refused(
        () =>
          bring([
            MAYA,
            camper(3, "Eli", "2", { choices: [{ ...BOTH[0], ...odd }] })
          ]),
        "Row 3: a choice could not be read. Choose the file again."
      );
    }
    await refused(
      () =>
        bring([
          camper(null, "Eli", "2", { choices: [ranked("X", "gone", 1)] })
        ]),
      "a choice names an activity that is no longer in this season. Reload the page."
    );
  });

  it("refuses names, numbers and choices Salesforce has no room for", async () => {
    const long = "Something typed is too long. Shorten it and save again.";
    await refused(
      () => bring([MAYA, camper(3, "x".repeat(81))]),
      `Row 3: ${long}`
    );
    await refused(
      () => bring([camper(3, "Eli", "1".repeat(81))]),
      `Row 3: ${long}`
    );
    await refused(
      () => bring([camper(3, " ", "1")]),
      "Row 3: Something required is blank. Fill it in and save again."
    );
    await refused(
      () =>
        bring([
          camper(3, "Eli", "1", {
            choices: [ranked("x".repeat(131_072), null, 1)]
          })
        ]),
      long
    );
    await bring([camper(3, "x".repeat(80), "1".repeat(80))]);
  });

  it("refuses an added activity's long name without saying it back", async () => {
    const long = "Something typed is too long. Shorten it and save again.";
    for (const name of ["x".repeat(81), "x".repeat(5_000_000)]) {
      await refused(() => bring([MAYA], { addActivities: [name] }), long);
    }
    const { activitiesAdded } = await bring([MAYA], {
      addActivities: [` ${"x".repeat(80)} `]
    });
    assert.equal(activitiesAdded, 1);
  });

  it("keeps no more of a question or its answer than Salesforce does", async () => {
    await bring([MAYA], {
      remember: {
        [`choiceName|${"q".repeat(5_000_000)}`]: "a".repeat(5_000_000)
      }
    });
    const { question, answer } = theOne(camp.kept("learned"));
    assert.deepEqual([question.length, answer?.length], [200, 255]);
    for (const event of camp.kept("learnedEvents")) {
      assert.ok(JSON.stringify(event).length < 1000);
    }
  });

  it("cuts a comment where Salesforce does, and never in half an emoji", async () => {
    await bring([{ ...MAYA, comment: `${"x".repeat(32_767)}🙂` }]);
    const { comment } = saved("Maya Fernwood");
    assert.equal(comment?.length, 32_768);
    assert.ok(comment.isWellFormed());
  });

  it("keeps markup and formulas as the text they are", async () => {
    const [name, comment] = ["<img src=x onerror=alert(1)>", "=1+1"];
    await bring([camper(2, name, "=2", { comment })]);
    const { camperNumber, comment: said } = saved(name);
    assert.deepEqual([camperNumber, said], ["=2", comment]);
  });

  it("takes none into an archived season", async () => {
    await camp.archive(SEASON, true);
    await refused(() => bring([MAYA]), /is archived/);
  });

  it("keeps none of it when the tab is full", async () => {
    storage = tab((_, text) => text.includes("Photo club"));
    open();
    keepSchedule(HERE);
    const { activities } = await camp.setup(OPEN_SEASON);
    await assert.rejects(
      bring([MAYA], {
        addActivities: ["Photo club"],
        remember: { "choiceName|x": "leave" }
      }),
      says(/^This browser didn't keep it/)
    );
    for (const kind of [
      "campers",
      "electiveRuns",
      "camperChoices",
      "learned"
    ] as const) {
      assert.deepEqual(camp.kept(kind), [], kind);
    }
    assert.deepEqual((await camp.setup(OPEN_SEASON)).activities, activities);
  });
});

describe("a name as camps type it", () => {
  const { foldedNames } = JSON.parse(
    readFileSync(
      new URL(
        "../../force-app/main/default/staticresources/RuleExamples.json",
        import.meta.url
      ),
      "utf8"
    )
  ) as {
    readonly foldedNames: readonly {
      readonly name: string;
      readonly fold: string;
    }[];
  };
  for (const { name, fold: folded } of foldedNames) {
    it(`reads "${name}" as Apex and the screens do`, () => {
      assert.equal(fold(name), folded);
    });
  }

  it("adds no second one of an activity written another way", async () => {
    const add = async (name: string): Promise<number> => {
      const { runRevision } = await checked(sheet([MAYA]));
      const { activitiesAdded } = await bring([MAYA], {
        addActivities: [name],
        runRevision
      });
      return activitiesAdded;
    };
    assert.equal(await add("Pots & Pans"), 1);
    assert.equal(await add("pots and pans"), 0);
    assert.equal(await add("Pots + Pans"), 0);
  });
});

describe("campers of one name (ELECT-2.7)", () => {
  const ari = (row: number, more: Fields = {}): Fields =>
    camper(row, "Ari Green", null, more);
  /** Two campers called Ari Green, in Acorns and Badgers. */
  const twoAris = async (): Promise<readonly string[]> => {
    await bring([
      ari(2, { apart: true, groupId: "g00" }),
      ari(3, { apart: true, groupId: "g01" })
    ]);
    return camp.kept("campers").map(({ id }) => id);
  };

  it("are two when the person says so", async () => {
    assert.equal((await twoAris()).length, 2);
  });

  it("are found by name only when there is one, and asked about when there are two", async () => {
    await bring([ari(2)]);
    assert.equal((await checked(sheet([ari(5)]))).known, 1);
    // One is here, and two rows are different campers: which is he?
    const both = [ari(5, { apart: true }), ari(6, { apart: true })];
    const { whichCamper, known, added } = await checked(sheet(both));
    assert.deepEqual([known, added, whichCamper.length], [0, 0, 2]);
    await refused(
      () => bring(both, { runRevision: 1 }),
      "Row 5: more than one camper in this season has this name. Choose which, or a new one."
    );
  });

  it("are never found among another season's campers", async () => {
    await bring([ari(2)]);
    const here = theOne(camp.kept("campers"));
    camp.keep([
      {
        kind: "campers",
        id: here.id,
        row: { ...here, season: "another" }
      }
    ]);
    const { known, added } = await checked(sheet([ari(2)]));
    assert.deepEqual([known, added], [0, 1]);
  });

  it("are told apart by bunk, then by who was added first", async () => {
    const [first, second] = await twoAris();
    const { whichCamper, known, added } = await checked(sheet([ari(7)]));
    assert.deepEqual([known, added], [0, 0]);
    assert.deepEqual(whichCamper, [
      {
        index: 0,
        row: 7,
        choices: [
          { id: first, label: "Ari Green, Acorns" },
          { id: second, label: "Ari Green, Badgers" }
        ]
      }
    ]);
    // Both in one bunk now, by the choices they made last.
    await bring([ari(7, { camperId: second, groupId: "g00" })], {
      runRevision: 1
    });
    const asked = theOne((await checked(sheet([ari(7)]))).whichCamper);
    assert.deepEqual(
      asked.choices.map(({ label }) => label),
      ["Ari Green, Acorns, added first", "Ari Green, Acorns, added second"]
    );
  });

  it("says a bunk from the newest run", async () => {
    await twoAris();
    const run = theOne(camp.kept("electiveRuns"));
    const [had] = camp.kept("camperChoices");
    assert.ok(had);
    change("electiveRuns", {
      ...run,
      id: "a-new",
      createdAt: "2099-01-01T00:00:00.000Z"
    });
    change("camperChoices", { ...had, id: "a", run: "a-new", group: "g02" });
    const { choices } = theOne((await checked(sheet([ari(7)]))).whichCamper);
    const g02 = MEDIUM.groups.find(({ id }) => id === "g02")?.name;
    assert.equal(choices[0]?.label, `Ari Green, ${String(g02)}`);
  });

  it("asks about each name's own campers when a sheet has two such names", async () => {
    const maya = (row: number, more: Fields = {}): Fields =>
      camper(row, "Maya Fernwood", null, more);
    await bring([
      ari(2, { apart: true }),
      ari(3, { apart: true }),
      maya(4, { apart: true }),
      maya(5, { apart: true })
    ]);
    const idsOf = (name: string): string[] =>
      camp
        .kept("campers")
        .filter((one) => one.name === name)
        .map(({ id }) => id);
    const { whichCamper } = await checked(sheet([maya(7), ari(8)]));
    assert.deepEqual(
      whichCamper.map(({ row, choices }) => [row, choices.map(({ id }) => id)]),
      [
        [7, idsOf("Maya Fernwood")],
        [8, idsOf("Ari Green")]
      ]
    );
    assert.deepEqual(
      whichCamper.map(({ choices }) => choices[0]?.label),
      ["Maya Fernwood, added first", "Ari Green, added first"]
    );
  });

  it("asks about a thousand of them in a moment", async () => {
    const many = Array.from({ length: 1000 }, (_, i) =>
      ari(i + 2, { apart: true })
    );
    await bring(many);
    const start = performance.now();
    const { whichCamper } = await checked(sheet(many));
    const took = performance.now() - start;
    assert.equal(whichCamper.length, 1000);
    assert.equal(
      whichCamper[999]?.choices[999]?.label,
      "Ari Green, added 1000th"
    );
    assert.ok(took < 5000, `${String(Math.round(took))} ms`);
  });

  it("counts on past the fifth", async () => {
    await bring(
      Array.from({ length: 6 }, (_, i) => ari(i + 2, { apart: true }))
    );
    const { choices } = theOne((await checked(sheet([ari(9)]))).whichCamper);
    assert.deepEqual(
      choices.map(({ label }) => label.split("added ")[1]),
      ["first", "second", "third", "fourth", "fifth", "6th"]
    );
  });

  it("is the one the person chose, or a new one, and the question stays to change", async () => {
    const [, second] = await twoAris();
    const pick = [ari(7, { camperId: second, choices: [] })];
    const check = await checked(sheet(pick));
    assert.deepEqual(
      [check.known, check.whichCamper.length, check.notOnSheet],
      [1, 1, 1]
    );
    await bring(pick, { runRevision: 1 });
    const chose = camp.kept("camperChoices");
    assert.deepEqual(
      chose.map(({ camper: who, choices }) => [who === second, choices.length]),
      [
        [false, 2],
        [true, 0]
      ]
    );
    const fresh = [ari(7, { newCamper: true, camperId: second })];
    assert.equal((await checked(sheet(fresh))).added, 1);
    assert.equal((await bring(fresh, { runRevision: 2 })).added, 1);
    assert.equal(camp.kept("campers").length, 3);
  });

  it("refuses a camper of another name, and one camper for two rows", async () => {
    const [first] = await twoAris();
    await refused(
      () =>
        checked(sheet([camper(7, "Noa Oakhollow", null, { camperId: first })])),
      "Row 7: the camper chosen for this row is not one of this name in the season. Check the file again."
    );
    const twice = [7, 8].map((row) =>
      ari(row, { apart: true, camperId: first })
    );
    await refused(
      () => bring(twice, { runRevision: 1 }),
      "Rows 7 and 8 are one camper here. Choose another for one of them."
    );
  });

  it("never gives one number to two campers", async () => {
    await bring([MAYA]);
    await refused(
      () =>
        bring([camper(4, "Eli", "10 01", { newCamper: true })], {
          runRevision: 1
        }),
      "Row 4: Another camper in this season has this number."
    );
    await refused(
      () =>
        bring(
          [
            camper(4, "Eli", "7", { apart: true }),
            camper(5, "Noa", "7", { apart: true })
          ],
          { runRevision: 1 }
        ),
      "Row 5: Another camper in this season has this number."
    );
  });
});
