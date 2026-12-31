/**
 * What the bar of Elective Seats offers and says (`screens/seats/bar.ts`), from the rules in docs/protocol
 * themselves. That it is what today's screen draws is `seats-open-as-today.test.ts`'s.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { it } from "node:test";
import {
  barOf,
  type Bar,
  type BuildMenu,
  type MainMenu,
  type BarFacts,
  type RunOn,
  type Version
} from "../../screens/seats/bar.ts";
import type { Cell, Column } from "../../screens/seats/board.ts";
import type { Camper, ElectiveTime } from "../../screens/seats/reading.ts";
import { SEATS_HTML, cutFrom } from "../app/build.ts";

const TERMS: Readonly<Record<string, readonly [string, string]>> = {
  Activity: ["Chug", "Chugim"],
  Camper: ["Kid", "Kids"],
  Seats: ["Spot", "Spots"]
};
const word = (term: string, many: boolean): string =>
  TERMS[term]?.[many ? 1 : 0] ?? term;
const words: BarFacts["words"] = {
  s: (term) => word(term, false),
  p: (term) => word(term, true),
  sIn: (term) => word(term, false).toLowerCase(),
  pIn: (term) => word(term, true).toLowerCase()
};
const camper = (
  id: string,
  name: string,
  groupId: string | null = null
): Camper => ({
  id,
  name,
  groupId,
  choices: null,
  group:
    groupId === null
      ? null
      : {
          id: groupId,
          name: `Bunk ${groupId}`,
          divisionId: null,
          divisionName: null
        }
});
const time = (key: string): ElectiveTime => ({
  key,
  day: "2027-07-06",
  blockId: key,
  blockName: key,
  startTime: null,
  blockOrder: 1,
  divisionId: null,
  divisionOrder: 1,
  groupIds: [],
  offeringIds: []
});
const column = (key: string): Column => ({
  key,
  time: time(key),
  label: key,
  words: key,
  groups: "",
  heading: null
});
const cellOf = (
  at: string,
  offeringId: string,
  activityId: string,
  offered = true
): Cell => ({
  key: `${at}|${offeringId}`,
  column: column(at),
  offering: {
    id: offeringId,
    activityId,
    name: offeringId,
    seats: null,
    noLimit: true,
    limit: null,
    minimum: null,
    proposed: false
  },
  offered,
  roster: [],
  count: 0,
  seats: null,
  dropped: null,
  over: false,
  below: false
});
const PLAIN_BOARD = {
  counter: { placed: 8, total: 10 },
  needsLook: false,
  sections: [],
  seatAt: new Map(),
  offeringRows: [],
  problems: { unplaced: [] }
} as unknown as NonNullable<BarFacts["board"]>;
const boardWith = (more: object): NonNullable<BarFacts["board"]> => ({
  ...PLAIN_BOARD,
  ...more
});

const DRAFT: RunOn = {
  status: "Committed",
  name: "Chugim · Week 1",
  finalizedAt: null,
  finalizedBy: null,
  isAssigned: true,
  isChanged: false,
  times: 2,
  seats: 4
};
const FINAL: RunOn = {
  ...DRAFT,
  status: "Final",
  finalizedAt: "2027-07-02T12:00:00.000Z",
  finalizedBy: "Greg Roth"
};
const version = (id: string, status: string): Version => ({
  id,
  status,
  createdAt: "2027-07-01T12:00:00.000Z",
  finalizedAt: status === "Final" ? "2027-07-02T12:00:00.000Z" : null,
  finalizedBy: status === "Final" ? "Greg Roth" : null
});
const take = {
  cannot: false,
  title: "Undo",
  keys: { shortcuts: "Control+Z", hint: "Ctrl Z" }
};
const rows = [
  {
    value: "rosters",
    label: "Rosters",
    aside: "",
    dataId: "download-rosters",
    name: "Rosters"
  }
];
const facts = (more: Partial<BarFacts> = {}): BarFacts => ({
  words,
  dateWords: (date) =>
    date.startsWith("2027-07-0") ? `Jul ${date.slice(9, 10)}` : "",
  isReadOnly: false,
  isBusy: false,
  saving: null,
  by: "offering",
  run: DRAFT,
  hasCampers: false,
  board: PLAIN_BOARD,
  of: { groups: new Map(), campers: [] },
  rankAt: () => null,
  moved: {},
  asksWhere: true,
  versions: [version("r1", "Committed")],
  versionId: "r1",
  undo: take,
  redo: { ...take, title: "Redo" },
  downloads: rows,
  ...more
});
/** The Build menu, which has to be there. */
const built = (bar: Bar): BuildMenu => {
  assert.ok(bar.build !== null);
  return bar.build;
};
const menu = (bar: Bar): MainMenu => {
  assert.ok(bar.main.does?.is === "menu");
  return bar.main.does;
};
const buildWords = (bar: Bar): string[] =>
  bar.build === null
    ? []
    : [
        ...(bar.build.bringIn === null ? [] : [bar.build.bringIn]),
        ...(bar.build.hasAssignAgain ? ["Assign Again"] : []),
        ...(bar.build.hasClear ? ["Clear"] : [])
      ];

it("ELECT-4.9: a set that is not on the schedule offers no Assign and no Finalize, so no one is left unseated by '0 of 0 placed'", () => {
  const bar = barOf(
    facts({
      run: { ...DRAFT, isAssigned: false, times: 0, seats: 0 },
      board: boardWith({ counter: { placed: 0, total: 0 } })
    })
  );
  assert.equal(bar.main.does?.is, undefined);
  assert.equal(built(bar).placed, null);
  assert.equal(built(bar).hasAssignAgain, false);
  // A run's menu is still there where there is more than one version to open.
  const two = menu(
    barOf(
      facts({
        run: { ...DRAFT, isAssigned: false, times: 0, seats: 0 },
        versions: [version("r1", "Committed"), version("r2", "Final")]
      })
    )
  );
  assert.equal(two.label, "Versions");
  assert.equal(two.finalize, null);
  // Seats that stay from before the set left the schedule keep their say.
  const kept = barOf(facts({ run: { ...DRAFT, times: 0, seats: 3 } }));
  assert.equal(kept.main.does?.is, "menu");
  assert.equal(menu(kept).finalize, "Finalize");
});

it("a draft with no seats yet offers Assign, in the camp's word, then Finalize and Assign Again", () => {
  const fresh = barOf(facts({ run: { ...DRAFT, isAssigned: false } }));
  assert.deepEqual(fresh.main.does, {
    is: "assign",
    isHeld: false,
    more: " Spots",
    label: "Assign Spot" + "s"
  });
  assert.equal(built(fresh).hasAssignAgain, false);
  assert.deepEqual(
    fresh.main.room.map(({ word: one }) => one),
    ["Assign", "Finalize", "Final"]
  );
  const seated = barOf(facts());
  assert.equal(seated.main.does?.is, "menu");
  assert.equal(menu(seated).label, "Finalize");
  assert.equal(menu(seated).finalize, "Finalize");
  assert.equal(built(seated).hasAssignAgain, true);
  assert.equal(barOf(facts({ isBusy: true })).build?.isHeld, true);
  assert.equal(menu(barOf(facts({ isBusy: true }))).isHeld, true);
});

it("ELECT-5.8: a save in the background shows how far it has got on the button that started it, never the word it had", () => {
  const saving = { done: 1200, total: 5000 };
  assert.deepEqual(
    barOf(facts({ run: { ...DRAFT, isAssigned: false }, saving })).main.does,
    { is: "assign", isHeld: false, more: null, label: "Saving 1,200 of 5,000" }
  );
  assert.equal(menu(barOf(facts({ saving }))).label, "Saving 1,200 of 5,000");
});

it("ELECT-5.16: Undo and Redo are on the bar of a draft that can be changed, and say what they take back", () => {
  const edit = barOf(
    facts({
      undo: { ...take, cannot: true },
      redo: { ...take, title: "Redo: Locked Ada" }
    })
  ).edit;
  assert.ok(edit);
  assert.deepEqual(edit.undo, {
    isDisabled: true,
    title: "Undo",
    keys: take.keys
  });
  assert.deepEqual(edit.redo, {
    isDisabled: false,
    title: "Redo: Locked Ada",
    keys: take.keys
  });
  assert.equal(barOf(facts({ run: FINAL })).edit, null);
  assert.equal(barOf(facts({ isReadOnly: true })).edit, null);
  assert.equal(barOf(facts({ run: null, board: null })).edit, null);
});

it("WEEK-1.10: an archived season's seats are looked at and downloaded, never imported, assigned, finalized, locked or cleared", () => {
  const draft = barOf(facts({ isReadOnly: true }));
  assert.equal(built(draft).bringIn ?? null, null);
  assert.deepEqual(buildWords(draft), []);
  assert.equal(draft.edit, null);
  assert.equal(menu(draft).finalize, null);
  const final = barOf(
    facts({ isReadOnly: true, run: FINAL, versions: [version("r1", "Final")] })
  );
  assert.equal(menu(final).newVersion, null);
  assert.deepEqual(menu(final).downloads, rows);
  assert.equal(
    barOf(facts({ isReadOnly: true, run: { ...DRAFT, isAssigned: false } }))
      .main.does?.is,
    "menu"
  );
});

it("ELECT-5.5: final seats can be changed by a new version only while no draft is being worked on; they are not imported to or seated again", () => {
  const alone = menu(
    barOf(facts({ run: FINAL, versions: [version("r1", "Final")] }))
  );
  assert.equal(alone.newVersion, "Change Spots");
  assert.equal(alone.finalize, null);
  assert.deepEqual(alone.downloads, rows);
  const withDraft = menu(
    barOf(
      facts({
        run: FINAL,
        versions: [version("r1", "Final"), version("r2", "Committed")]
      })
    )
  );
  assert.equal(withDraft.newVersion, null);
  const final = barOf(facts({ run: FINAL }));
  assert.deepEqual(buildWords(final), ["Clear"]);
  assert.equal(menu(final).label, "Final");
  assert.equal(menu(barOf(facts())).downloads, null);
});

it("ELECT-6.4: a changed schedule is said on the state, as it is and when it is final, with why", () => {
  const changed = menu(barOf(facts({ run: { ...DRAFT, isChanged: true } })));
  assert.equal(changed.note, "Schedule changed since spots were assigned");
  assert.equal(changed.mark, true);
  assert.equal(
    changed.name,
    "Finalize, Chugim · Week 1: Draft · Changed since, Schedule changed since spots were assigned"
  );
  const final = menu(barOf(facts({ run: { ...FINAL, isChanged: true } })));
  assert.equal(final.note, "Schedule changed since it was finalized");
  assert.equal(
    final.name,
    "Final, Chugim · Week 1: Changed since, Schedule changed since it was finalized"
  );
  const quiet = menu(barOf(facts({ run: FINAL })));
  assert.equal(quiet.note, null);
  assert.equal(quiet.mark, false);
  assert.equal(quiet.name, "Chugim · Week 1: Final · Jul 2 · Greg");
});

it("the versions of a set say which is on screen, which are final, and when", () => {
  const two = menu(
    barOf(
      facts({
        versions: [version("r1", "Final"), version("r2", "Committed")],
        versionId: "r2"
      })
    )
  );
  assert.deepEqual(two.versions, [
    { key: "r1", isChosen: false, label: "Final", aside: "Jul 2 · Greg" },
    { key: "r2", isChosen: true, label: "Draft", aside: "Jul 1" }
  ]);
});

it("the views are named in the camp's words, and are there only with a run to look at", () => {
  assert.deepEqual(barOf(facts({ by: "camper" })).views, {
    keys: [
      { key: "offering", label: "By Chug", isOn: false },
      { key: "camper", label: "By Kid", isOn: true }
    ],
    chosen: "camper"
  });
  assert.equal(barOf(facts({ run: null, board: null })).views, null);
});

it("ELECT-6.2: Build counts who is placed in words, opens to who isn't, and has Why for the rest", () => {
  const bar = barOf(
    facts({
      board: boardWith({
        needsLook: true,
        sections: [
          { key: "unplaced", head: "Not placed", rows: [] },
          {
            key: "dropped",
            head: "Dropped",
            rows: [
              { key: "d1", text: "Art", aside: "had 1 of 2", target: null }
            ]
          }
        ]
      })
    })
  );
  assert.deepEqual(built(bar).placed, {
    words: "8 of 10 placed",
    lists: []
  });
  // Not placed is the list, so Why has the others.
  assert.deepEqual(built(bar).why, [
    {
      key: "dropped",
      head: "Dropped",
      rows: [{ key: "d1", text: "Art", aside: "had 1 of 2" }]
    }
  ]);
  assert.equal(built(bar).name, "Build, needs a look");
  // Nothing is said of how many are placed before seats are assigned, or where there is nobody to place.
  const unseated = barOf(facts({ run: { ...DRAFT, isAssigned: false } }));
  assert.equal(built(unseated).placed, null);
  assert.equal(
    barOf(facts({ board: boardWith({ counter: { placed: 0, total: 0 } }) }))
      .build?.placed,
    null
  );
  assert.equal(built(unseated).name, "Build");
});

it("ELECT-6.6: whoever has no seat is listed once, by name, opening where they asked for first", () => {
  const [ada, bea, cy] = [
    camper("c1", "Ada", "g1"),
    camper("c2", "<i>bea</i> & Co", "g1"),
    camper("c3", "Cy", "g2")
  ];
  const [t1, t2] = [column("t1"), column("t2")];
  const cells = [
    cellOf("t1", "o1", "a1"),
    cellOf("t1", "o2", "a2"),
    cellOf("t1", "o3", "a3", false),
    cellOf("t2", "o1", "a1")
  ];
  const ranks: Record<string, number | undefined> = {
    "c1|t1|a2": 1,
    "c1|t1|a1": 2,
    "c2|t1|a1": 3,
    "c3|t2|a1": undefined
  };
  const bar = barOf(
    facts({
      board: boardWith({
        offeringRows: [{ offering: cells[0]?.offering, subs: [], cells }],
        problems: {
          unplaced: [
            { camper: cy, column: t2 },
            { camper: bea, column: t1 },
            { camper: ada, column: t2 },
            { camper: ada, column: t1 }
          ]
        }
      }),
      of: { groups: new Map(), campers: [ada, bea, cy] },
      rankAt: (id, at, activity) => {
        const key = `${id}|${at}|${activity}`;
        return key in ranks ? { rank: ranks[key] ?? 0 } : null;
      }
    })
  );
  assert.equal(t1.key, "t1");
  const [list] = built(bar).placed?.lists ?? [];
  assert.ok(list);
  assert.equal(list.head, "Not Placed");
  // By name, one row each. Ada's first time with none is t2, where she asked for nothing: the first elective offered.
  assert.deepEqual(
    list.rows.map(({ name, opens }) => [name, opens]),
    [
      // A name is its own words, markup and all; marks sort before letters.
      ["<i>bea</i> & Co", "t1|o1"],
      ["Ada", "t2|o1"],
      ["Cy", "t2|o1"]
    ]
  );
  assert.deepEqual(
    built(bar).placed?.lists.map(({ key }) => key),
    ["not-placed"]
  );
});

it("campers who share a name are told apart by their bunk, and no one else is", () => {
  const [a1, a2, b] = [
    camper("c1", "Ada", "g1"),
    camper("c2", "Ada", "g2"),
    camper("c3", "Bea", "g1")
  ];
  const t1 = column("t1");
  const bar = barOf(
    facts({
      board: boardWith({
        offeringRows: [
          { offering: undefined, subs: [], cells: [cellOf("t1", "o1", "a1")] }
        ],
        problems: {
          unplaced: [a1, a2, b].map((one) => ({ camper: one, column: t1 }))
        }
      }),
      of: {
        groups: new Map([
          [
            "g1",
            { id: "g1", name: "Bunk 1", divisionId: null, divisionName: null }
          ],
          [
            "g2",
            { id: "g2", name: "Bunk 2", divisionId: null, divisionName: null }
          ]
        ]),
        campers: [a1, a2, b]
      }
    })
  );
  const [list] = built(bar).placed?.lists ?? [];
  assert.ok(list);
  assert.deepEqual(
    list.rows.map(({ name }) => name),
    ["Ada", "Ada", "Bea"]
  );
  assert.deepEqual(
    list.rows.map(({ apart }) => apart),
    ["Bunk g1", "Bunk g2", undefined]
  );
});

it("ELECT-4.13: whom Assign moved out of something closed is listed, once, opening where they are now", () => {
  const ada = camper("c1", "Ada");
  const seat = {
    id: "s1",
    camperId: "c1",
    day: "d",
    blockId: "b",
    offeringId: "o2",
    locked: false
  };
  const spot = { offeringId: "o1", day: "d", blockId: "b" };
  const bar = barOf(
    facts({
      board: boardWith({
        seatAt: new Map([
          ["c1|t1", { seat, camper: ada }],
          ["c1|t2", { seat, camper: ada }]
        ])
      }),
      moved: {
        r1: [
          {
            camperId: "c1",
            timeKey: "t1",
            from: spot,
            to: spot,
            was: "assigned"
          },
          {
            camperId: "c1",
            timeKey: "t2",
            from: spot,
            to: spot,
            was: "assigned"
          },
          {
            camperId: "c9",
            timeKey: "t1",
            from: spot,
            to: spot,
            was: "assigned"
          },
          {
            camperId: "c1",
            timeKey: "t3",
            from: spot,
            to: null,
            was: "assigned"
          }
        ]
      },
      of: { groups: new Map(), campers: [ada] }
    })
  );
  assert.deepEqual(
    built(bar).placed?.lists.map(({ key, rows }) => [
      key,
      rows.map(({ opens }) => opens)
    ]),
    [["moved", ["t1|o2"]]]
  );
  assert.equal(
    built(bar).placed?.lists.some(({ key }) => key === "not-placed"),
    false
  );
  // The same camper is in the week after's seats too: what was said of this run is for this run alone.
  const other = barOf(
    facts({
      versionId: "r2",
      board: boardWith({ seatAt: new Map([["c1|t1", { seat, camper: ada }]]) }),
      moved: {
        r1: [
          {
            camperId: "c1",
            timeKey: "t1",
            from: spot,
            to: spot,
            was: "assigned"
          }
        ]
      },
      of: { groups: new Map(), campers: [ada] }
    })
  );
  assert.equal(built(other).placed?.lists.length ?? 0, 0);
  // Before seats are assigned, there is nothing to say of who moved.
  assert.deepEqual(
    barOf(
      facts({
        run: { ...DRAFT, isAssigned: false },
        moved: {
          r1: [
            {
              camperId: "c1",
              timeKey: "t1",
              from: spot,
              to: spot,
              was: "assigned"
            }
          ]
        }
      })
    ).build?.placed,
    null
  );
});

it("Import choices is on the bar only where there is a set, week and schedule to bring them to, and not for final seats", () => {
  assert.ok(buildWords(barOf(facts())).includes("Import Choices"));
  assert.ok(
    !buildWords(barOf(facts({ asksWhere: false }))).includes("Import Choices")
  );
  assert.ok(
    !buildWords(barOf(facts({ run: FINAL }))).includes("Import Choices")
  );
  assert.equal(
    barOf(facts({ run: null, board: null })).build?.hasClear ?? false,
    false
  );
});

it("ELECT-5.17: Clear is offered where the season has campers, though no run is on screen", () => {
  const none = { run: null, board: null, hasCampers: true };
  assert.equal(built(barOf(facts(none))).hasClear, true);
  assert.equal(
    barOf(facts({ ...none, hasCampers: false })).build?.hasClear ?? false,
    false
  );
  assert.equal(
    barOf(facts({ ...none, isReadOnly: true })).build?.hasClear ?? false,
    false
  );
});

it("takes the bar's views, menus and main button off today's page, and stops the build when it can't tell where they are", () => {
  const today = readFileSync(SEATS_HTML, "utf8");
  const page = cutFrom(SEATS_HTML, today);
  for (const gone of [
    "viewButtons",
    "buildMenu",
    "undoTitle",
    "primaryLabel",
    "placedLists",
    "runRows",
    "downloadRows"
  ]) {
    assert.ok(
      today.includes(`{${gone}}`) ||
        today.includes(`={${gone}}`) ||
        today.includes(`${gone}}`),
      gone
    );
    assert.ok(!page.includes(gone), gone);
  }
  assert.ok(!page.includes('data-id="view-picker"'));
  assert.ok(page.includes('data-id="bar"'));
  assert.ok(page.includes('class="bar-part" lwc:dom="manual" data-id="main"'));
  for (const mark of ["bar", "main"]) {
    assert.equal(page.split(`data-id="${mark}"`).length, 2, mark);
    const unmarked = today.replace(`<!-- /${mark} -->`, "");
    assert.throws(() => cutFrom(SEATS_HTML, unmarked), /no longer marks/);
  }
  assert.equal(cutFrom(path.join(SEATS_HTML, "../other.html"), today), today);
});
