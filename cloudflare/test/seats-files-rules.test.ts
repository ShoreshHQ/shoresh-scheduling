/**
 * The elective files and the rosters on paper (`screens/seats/files.ts`), from the rules in docs/protocol
 * themselves, over a camp small enough to say every cell of. That they are the files they were is
 * `seats-files-as-today.test.ts`'s.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { boardOf, type Told } from "../../screens/seats/board.ts";
import { fileOf, FILE_KINDS, menuOf } from "../../screens/seats/file-kinds.ts";
import {
  readFiles,
  titleOf,
  type Download,
  type FilesBoard,
  type FileWords,
  type FileSays,
  type FilesView,
  type KeptSeat
} from "../../screens/seats/files.ts";
import { seatFiling } from "../../screens/seats/filing.ts";
import { paperOf, rosterPages } from "../../screens/seats/rosters.ts";
import { readRun } from "../../screens/seats/reading.ts";
import type { SeatWords } from "../../screens/seats/words.ts";
import type { RunInfo } from "../../screens/seats/start-at.ts";
import {
  heard,
  ONE,
  onWeekOne,
  viewOf,
  type View
} from "./seats-saves-page.ts";

const TUESDAY = "2027-07-06";
const WORDS: Record<string, readonly [string, string]> = {
  Seats: ["spot", "spots"],
  Group: ["bunk", "bunks"]
};
const word = (term: string, plural: boolean): string =>
  WORDS[term]?.[plural ? 1 : 0] ?? (plural ? `${term}s` : term);
const first = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);
const words: SeatWords = {
  s: (term) => first(word(term, false)),
  p: (term) => first(word(term, true)),
  sIn: (term) => word(term, false).toLowerCase(),
  pIn: (term) => word(term, true).toLowerCase(),
  aIn: (term) => `a ${word(term, false).toLowerCase()}`,
  sFirst: (term) => first(word(term, false)),
  pFirst: (term) => first(word(term, true))
};
const fileWords: FileWords = {
  s: (term) => first(word(term, false)),
  p: (term) => first(word(term, true)),
  sIn: (term) => word(term, false).toLowerCase(),
  pIn: (term) => word(term, true).toLowerCase(),
  sFirst: (term) => first(word(term, false)),
  pFirst: (term) => first(word(term, true))
};
const wordsWith = (over: Partial<FileWords>): FileWords => ({
  ...fileWords,
  ...over
});
const says: FileSays = {
  guard: (cell) =>
    typeof cell === "string" && /^[=+\-@\t\r\n]/.test(cell.replace(/^'+/, ""))
      ? `'${cell}`
      : cell,
  day: () => "Tuesday",
  clock: (hhmm) => hhmm.replace(/^0/, "").slice(0, 4),
  shortDate: (value) => (value.startsWith("2027-07-14") ? "Jul 14" : ""),
  timeWords: (time) => `Tuesday ${time.startTime ?? ""}`,
  headingUse: (heading) =>
    ({ "Student number": "number", "Student name": "name" })[heading] ?? null,
  sheetName: (name) =>
    name
      .replace(/[:\\/?*[\]]/g, " ")
      .trim()
      .slice(0, 31)
      .trim() || "Sheet",
  unread: "Choices couldn't be read"
};
const MAKING = "Making the file…";
const PREPARING = "Preparing the rosters…";
const dayName = () => ({ long: "Tuesday", short: "Tue" });

const seat = (
  camperId: string,
  offeringId: string,
  over: Partial<KeptSeat> = {}
): KeptSeat => ({
  id: `${camperId}-${offeringId}`,
  camperId,
  day: TUESDAY,
  blockId: "b1",
  offeringId,
  locked: false,
  ...over
});
const VIEW: FilesView = {
  run: {
    id: "r1",
    name: "Chugim · Week 1",
    finalizedAt: "2027-07-14T12:00:00.000Z",
    finalizedBy: "Dana Levy"
  },
  setName: "Chugim",
  scheduleChanged: false,
  times: [
    {
      key: "t1",
      day: TUESDAY,
      blockId: "b1",
      blockName: "Period 1",
      startTime: "13:05:00",
      blockOrder: 1,
      divisionId: null,
      divisionOrder: 0,
      groupIds: ["cedar", "oak"],
      offeringIds: ["archery", "drama"]
    }
  ],
  closedOfferingIds: [],
  offerings: [
    {
      id: "archery",
      activityId: "a1",
      name: "Archery",
      seats: 2,
      noLimit: false,
      limit: 2,
      minimum: null,
      proposed: false
    },
    {
      id: "drama",
      activityId: "a2",
      name: "Drama",
      seats: 0,
      noLimit: false,
      limit: null,
      minimum: null,
      proposed: false
    }
  ],
  linkedChoices: [],
  groups: [
    { id: "cedar", name: "Cedar", divisionId: null, divisionName: null },
    { id: "oak", name: "Oak", divisionId: null, divisionName: null }
  ],
  campers: [
    { id: "ivy", name: "Ivy", groupId: "oak", choices: "[]" },
    {
      id: "bo",
      name: "=Bo, Jr.",
      groupId: "cedar",
      choices: "[]",
      camperNumber: "7"
    },
    { id: "cy", name: "Cy", groupId: null, choices: "[]" }
  ],
  seats: [seat("ivy", "archery"), seat("bo", "archery"), seat("cy", "drama")],
  dropped: []
};
const TOLD: Told = {
  known: true,
  rankAt: (camperId) =>
    camperId === "cy"
      ? { rank: 2, kind: "unordered-set" }
      : { rank: 1, kind: "ranked" },
  isUnreadable: () => false,
  unmatched: [],
  uncovered: [],
  linked: [],
  split: [],
  unchecked: false,
  stray: [],
  unread: says.unread
};
function readOf(
  over: Partial<FilesView> = {},
  told: Partial<Told> = {},
  chosen: Partial<FilesBoard["chosen"]> = {},
  weekName: string | null = "Week 1"
) {
  const view = { ...VIEW, ...over };
  const run = readRun(view);
  const board: FilesBoard = {
    ...boardOf(run, { ...TOLD, ...told }, words, dayName),
    chosen: {
      known: true,
      of: () => ({ outcome: "some", choices: [] }),
      ...chosen
    }
  };
  const download: Download = { view, weekName };
  return readFiles(download, run, board, fileWords, says);
}
const made = (kind: (typeof FILE_KINDS)[number], read = readOf()) => {
  const file = fileOf(kind, read, new Map());
  assert.ok(!("refused" in file), "refused");
  return file;
};

const rowsOf = (
  kind: (typeof FILE_KINDS)[number],
  read = readOf(),
  sheet = 0
) => made(kind, read).sheets[sheet]?.rows;

describe("the elective files", () => {
  it("ELECT-5.6: a roster page an offering, each time with its count, sorted by bunk, as it was finalized", () => {
    const read = readOf({
      seats: [
        seat("ivy", "archery", {
          groupName: "Maple",
          activityName: "Archery, kept"
        }),
        seat("bo", "archery"),
        seat("cy", "drama")
      ]
    });
    assert.deepEqual(
      rosterPages(read).map(({ title, columns }) => [
        title,
        columns.map(({ label, count, people }) => [
          label,
          count,
          people.map(({ name, bunk }) => `${name} (${bunk})`)
        ])
      ]),
      [
        // The name kept at Finalize; the bunk kept on the seat.
        [
          "Archery, kept",
          [["Tue 1:05", "2 of 2", ["=Bo, Jr. (Cedar)", "Ivy (Maple)"]]]
        ],
        // Blank or 0 seats: no limit, so the count alone (ELECT-4.1).
        ["Drama", [["Tue 1:05", "1", ["Cy (No bunk)"]]]]
      ]
    );
  });
  it("a roster is a sheet an offering, laid out as its page, and its text is guarded against formulas", () => {
    assert.deepEqual(rowsOf("rosters"), [
      ["Archery"],
      ["Chugim · Week 1 · Final Jul 14"],
      [],
      ["Tue 1:05", "2 of 2"],
      ["'=Bo, Jr.", "Cedar"],
      ["Ivy", "Oak"]
    ]);
  });
  it("sheet names are 28 letters, and told apart when they come out alike, capitals aside", () => {
    const long = "Archery and a very long name indeed";
    const read = readOf({
      offerings: [
        ...VIEW.offerings.map((one) =>
          one.id === "archery"
            ? { ...one, name: long }
            : { ...one, name: long.toUpperCase() }
        )
      ],
      seats: [seat("ivy", "archery"), seat("cy", "drama")]
    });
    assert.deepEqual(
      made("rosters", read).sheets.map(({ name }) => name),
      ["Archery and a very long name", "ARCHERY AND A VERY LONG NAME 2"]
    );
  });
  it("sheet names are told apart after Excel's refused characters are gone: Arts/Crafts and Arts Crafts", () => {
    const read = readOf({
      offerings: VIEW.offerings.map((one) =>
        one.id === "archery"
          ? { ...one, name: "Arts/Crafts" }
          : { ...one, name: "Arts Crafts" }
      ),
      seats: [seat("ivy", "archery"), seat("cy", "drama")]
    });
    assert.deepEqual(
      made("rosters", read).sheets.map(({ name }) => name),
      ["Arts Crafts", "Arts Crafts 2"]
    );
  });
  it("the camp's word for a camper heads the campers file where Bring in choices reads it back, else the plain one", () => {
    const withWord = (camper: string) => ({
      ...readOf(),
      words: wordsWith({
        sFirst: (term) => (term === "Camper" ? camper : fileWords.sFirst(term))
      })
    });
    const head = (camper: string) =>
      rowsOf("campers", withWord(camper))?.[0]?.slice(0, 2);
    assert.deepEqual(head("Student"), ["Student number", "Student name"]);
    assert.deepEqual(head("Kid"), ["Camper number", "Camper name"]);
  });
  it("the schedules sheet is named with the camp's word for a camper, in the schedules file and the full report", () => {
    const read = {
      ...readOf(),
      words: wordsWith({
        sFirst: (term) => (term === "Camper" ? "Kid" : fileWords.sFirst(term))
      })
    };
    assert.equal(made("schedules", read).sheets[0]?.name, "Kid schedules");
    assert.equal(made("report", read).sheets[0]?.name, "Kid schedules");
  });
  it("a heading made of a camp's word that a spreadsheet would take for a formula is guarded too", () => {
    const read = {
      ...readOf(),
      words: wordsWith({
        sFirst: (term) =>
          term === "Camper"
            ? "=Kid"
            : term === "Group"
              ? "+Bunk"
              : fileWords.sFirst(term)
      })
    };
    assert.deepEqual(rowsOf("schedules", read)?.[0]?.slice(0, 2), [
      "'=Kid",
      "'+Bunk"
    ]);
  });
  it("a file is named for its set and week, never a camper", () => {
    const read = readOf();
    assert.equal(titleOf(read, "rosters"), "Chugim Week 1 rosters");
    assert.equal(titleOf(read, "full report"), "Chugim Week 1 full report");
    assert.equal(
      titleOf(readOf({}, {}, {}, null), "rosters"),
      "Chugim  rosters"
    );
    assert.equal(made("campers").what, "campers");
  });
  it("what is on paper is the same pages, each saying how far it is", () => {
    const paper = paperOf(readOf(), "Chugim Week 1 rosters");
    assert.equal(paper.header, "Chugim · Week 1 · Final Jul 14");
    assert.deepEqual(
      paper.pages.map(({ title, foot }) => [title, foot]),
      [
        ["Archery", "Chugim Week 1 rosters · page 1 of 2"],
        ["Drama", "Chugim Week 1 rosters · page 2 of 2"]
      ]
    );
  });
  it("the header has no date for a run with none", () => {
    assert.equal(
      readOf({ run: { ...VIEW.run, finalizedAt: null } }).header,
      "Chugim · Week 1 · Final"
    );
  });
  it("the Full Report's Rosters counts once and says no limit or blank for seats", () => {
    assert.deepEqual(rowsOf("report", readOf(), 1), [
      ["Day", "TimeBlock", "Activity", "Camper", "Bunk", "Count", "Spots"],
      ["Tuesday", "Period 1", "Archery", "'=Bo, Jr.", "Cedar", 2, 2],
      ["Tuesday", "Period 1", "Archery", "Ivy", "Oak", "", ""],
      ["Tuesday", "Period 1", "Drama", "Cy", "No bunk", 1, ""]
    ]);
    const noLimit = readOf({
      offerings: VIEW.offerings.map((one) => ({
        ...one,
        noLimit: one.id === "archery"
      }))
    });
    assert.equal(rowsOf("report", noLimit, 1)?.[1]?.[6], "No limit");
  });
  it("ELECT-2.10: choices that can't be read are never said to be none, and no file of campers is made of them", () => {
    const chosen = {
      known: false,
      of: () => ({ outcome: "unreadable" as const, choices: [] })
    };
    const read = readOf({}, {}, chosen);
    assert.deepEqual(
      rowsOf("report", read, 2)?.filter(
        ([problem]) => problem === says.unread || problem === "No choices"
      ),
      [
        [says.unread, "Ivy", "", ""],
        [says.unread, "'=Bo, Jr.", "", ""],
        [says.unread, "Cy", "", ""]
      ]
    );
    assert.deepEqual(fileOf("campers", read, new Map()), {
      refused: "Choices couldn't be read."
    });
    // A camper with none is said to have none.
    const none = readOf(
      {},
      {},
      { of: () => ({ outcome: "none", choices: [] }) }
    );
    assert.equal(
      rowsOf("report", none, 2)?.filter(([problem]) => problem === "No choices")
        .length,
      3
    );
  });
  it("the Summary counts how they were chosen, an unordered choice never as a rank", () => {
    assert.deepEqual(rowsOf("report", readOf(), 3), [
      ["Spots", "Chugim · Week 1"],
      ["Final", "Jul 14 · Dana"],
      ["ElectiveSet", "Chugim"],
      ["Week", "Week 1"],
      ["Campers", 3],
      ["Placed", "3 of 3"],
      ["First choice", 2],
      ["One of their choices", 1]
    ]);
    const changed = readOf({
      scheduleChanged: true,
      sourceFile: "choices.xlsx"
    });
    assert.deepEqual(rowsOf("report", changed, 3)?.slice(1, 5), [
      ["Final", "Changed since"],
      ["ElectiveSet", "Chugim"],
      ["Week", "Week 1"],
      ["Choices from", "choices.xlsx"]
    ]);
    // Not known how they were chosen: not counted as "not chosen".
    const unknown = readOf(
      {},
      { known: false, rankAt: () => null },
      { known: false }
    );
    assert.equal(
      rowsOf("report", unknown, 3)?.some(
        ([line]) => line === "Not one they chose"
      ),
      false
    );
  });
  it("a parent's comment is never in a file", () => {
    const read = readOf({
      campers: VIEW.campers.map((one) => ({
        ...one,
        comment: "Allergic to bees"
      }))
    });
    const text = FILE_KINDS.flatMap((kind) => {
      const file = fileOf(kind, read, new Map());
      return "sheets" in file
        ? file.sheets.map(({ rows }) => JSON.stringify(rows))
        : [];
    }).join();
    assert.equal(text.includes("bees"), false);
  });
  it("the Campers file lists each choice and leaves a camper with none out", () => {
    const choices = {
      of: (id: string) => ({
        outcome: "some" as const,
        choices:
          id === "ivy"
            ? [
                { choice: { a: "a1", r: 1 } },
                {
                  choice: {
                    a: "a9",
                    d: "Tuesday",
                    p: "Period 1",
                    k: "unordered",
                    r: 2
                  }
                },
                { choice: { a: "a8", n: "Kept name", r: "3" } }
              ]
            : []
      })
    };
    const file = fileOf(
      "campers",
      readOf({}, {}, choices),
      new Map([["a9", "Pottery"]])
    );
    assert.ok("sheets" in file);
    assert.deepEqual(file.sheets[0]?.rows, [
      [
        "Camper number",
        "Camper name",
        "Division",
        "Bunk",
        "Day",
        "Period",
        "Rank",
        "Activity"
      ],
      ["", "Ivy", "", "Oak", "", "", 1, "Archery"],
      ["", "Ivy", "", "Oak", "Tuesday", "Period 1", "", "Pottery"],
      ["", "Ivy", "", "Oak", "", "", 3, "Kept name"]
    ]);
    assert.equal(file.sheets[0].name, "Campers");
  });
  it("a camper's week: their bunk's schedule with their seat where the set sits, a long thing once", () => {
    const view = { ...VIEW, seats: [seat("bo", "archery")] };
    const run = readRun(view);
    const base = readOf({ seats: view.seats });
    const download: Download = {
      view,
      weekName: "Week 1",
      days: [
        {
          day: TUESDAY,
          blocks: [
            { id: "b0", name: "Swim", startTime: "09:00:00" },
            { id: "b1", name: "Period 1", startTime: "13:05:00" }
          ],
          bunks: [
            {
              groupId: "cedar",
              cells: [
                { blockId: "b0", name: "Swim", blocks: 2, thisSet: false },
                { blockId: "b1", name: "Chugim", blocks: 1, thisSet: true }
              ]
            },
            {
              groupId: "oak",
              cells: [
                { blockId: "b1", name: "Chugim", blocks: 1, thisSet: true }
              ]
            }
          ]
        }
      ]
    };
    const read = { ...base, download, run };
    const rows = rowsOf("schedules", read);
    assert.deepEqual(rows?.slice(1), [
      ["'=Bo, Jr.", "Cedar", "Tuesday", "Swim", "9:00", "Swim", "", 2],
      [
        "'=Bo, Jr.",
        "Cedar",
        "Tuesday",
        "Period 1",
        "13:0",
        "Archery",
        "Chugim",
        1
      ],
      // Ivy has no seat in this run.
      [
        "Ivy",
        "Oak",
        "Tuesday",
        "Period 1",
        "13:0",
        "Couldn't be placed",
        "Chugim",
        1
      ],
      // Cy has no bunk: only the set's times.
      [
        "Cy",
        "No bunk",
        "Tuesday",
        "Period 1",
        "13:0",
        "Couldn't be placed",
        "Chugim",
        1
      ]
    ]);
  });
  it("the Download menu names the four files, the last with what it is for", () => {
    assert.deepEqual(
      menuOf(fileWords).map(({ value, label, aside, dataId, name }) => [
        value,
        label,
        aside,
        dataId,
        name
      ]),
      [
        ["rosters", "Rosters", "", "download-rosters", "Rosters"],
        [
          "schedules",
          "Camper Schedules",
          "",
          "download-schedules",
          "Camper Schedules"
        ],
        ["report", "Full Report", "", "download-report", "Full Report"],
        [
          "campers",
          "Campers",
          "to edit and import again",
          "download-campers",
          "Campers, to edit and import again"
        ]
      ]
    );
  });
});

/** Filing on Week 1's seats, all it was told, and its reads of the run for the files. */
async function filing(
  more: {
    canFile?: boolean;
    chosenKnown?: boolean;
    revision?: number;
    unreadable?: number;
  } = {}
) {
  const view = viewOf(ONE, { revision: more.revision ?? 3 });
  const at = await onWeekOne(view);
  const told: unknown[] = [];
  const reads: string[] = [];
  const files: [string, number][] = [];
  const papers: string[] = [];
  const state = {
    gate: null as null | Promise<void>,
    canFile: more.canFile ?? true,
    wordsAre: {} as object,
    saves: null as null | Error,
    read: null as null | Error
  };
  const run = seatFiling<RunInfo, View, FilesView>(
    at.open,
    {
      read: async (runId) => {
        reads.push(runId);
        await state.gate;
        if (state.read) {
          return Promise.reject(state.read);
        }
        const unread = new Set(
          VIEW.campers.slice(0, more.unreadable ?? 0).map(({ id }) => id)
        );
        const read = readOf(
          {},
          {},
          {
            known: more.chosenKnown ?? true,
            of: (id) => ({
              outcome: unread.has(id) ? "unreadable" : "some",
              choices: []
            })
          }
        );
        return Promise.resolve({
          download: read.download,
          run: read.run,
          board: read.board
        });
      }
    },
    {
      words: () => fileWords,
      wordsAre: () => state.wordsAre,
      says,
      activityNames: () => new Map(),
      canFile: () => state.canFile,
      fileName: (title) => `${title}.xlsx`,
      refusal: (text) => new Error(text),
      failed: (what, error) =>
        `${what} ${error instanceof Error ? error.message : ""}`,
      started: () => told.push("started"),
      saves: (sheets, file) => {
        files.push([file, sheets.length]);
        return state.saves ? Promise.reject(state.saves) : Promise.resolve();
      },
      onPaper: (paper) => {
        papers.push(paper.file);
        return Promise.resolve();
      },
      tells: (what) => told.push(what),
      untell: (line) => told.push(["takes back", line]),
      problem: (what) => told.push(what),
      ended: (isHere) => told.push(["ended", isHere])
    }
  );
  return {
    ...at,
    view,
    run,
    told: () => told.splice(0),
    reads,
    files,
    papers,
    state
  };
}

describe("sending the files", () => {
  it("offers nothing until the seats are final, and reads nothing", async () => {
    const at = await filing({ canFile: false });
    await at.run.download("rosters");
    await at.run.print();
    assert.deepEqual(
      [at.told(), at.reads, at.files, at.papers],
      [[], [], [], []]
    );
  });
  it("makes the file asked for, named for its set and week, and says so", async () => {
    const at = await filing();
    await at.run.download("report");
    assert.deepEqual(at.files, [["Chugim Week 1 full report.xlsx", 4]]);
    assert.deepEqual(at.told(), [
      "started",
      MAKING,
      "Downloaded Chugim Week 1 full report.xlsx.",
      ["ended", true]
    ]);
  });
  it("reads the run once for its files while nothing has changed, and again when the camp's words change", async () => {
    const at = await filing();
    await at.run.download("rosters");
    await at.run.download("campers");
    await at.run.print();
    assert.deepEqual(at.reads, ["one"]);
    at.state.wordsAre = {};
    await at.run.download("rosters");
    assert.deepEqual(at.reads, ["one", "one"]);
  });
  it("reads again when the run has been saved since: a file is never made of seats that have moved", async () => {
    const at = await filing();
    await at.run.download("rosters");
    Object.assign(at.view, { revision: 4 });
    await at.run.download("rosters");
    assert.deepEqual(at.reads, ["one", "one"]);
  });
  it("says in the campers file's message who was left out for unreadable choices, in the Full Report's words", async () => {
    const at = await filing({ unreadable: 2 });
    await at.run.download("campers");
    assert.deepEqual(at.told().slice(2, 3), [
      "Downloaded Chugim Week 1 campers.xlsx. Choices couldn't be read for 2 campers; the Full Report names them."
    ]);
    await at.run.download("rosters");
    assert.deepEqual(at.told().slice(2, 3), [
      "Downloaded Chugim Week 1 rosters.xlsx."
    ]);
  });
  it("never gives another week the files read for this one, even at the same revision and words", async () => {
    const at = await filing({ revision: 4 });
    await at.run.download("rosters");
    await at.goesToWeekTwo();
    await at.run.download("rosters");
    await at.run.print();
    assert.deepEqual(at.reads, ["one", "two"]);
  });
  it("reads again when the core gave no answer, and makes no file of campers", async () => {
    const at = await filing({ chosenKnown: false });
    await at.run.download("campers");
    await at.run.download("rosters");
    assert.deepEqual(at.reads, ["one", "one"]);
    assert.deepEqual(at.told().slice(0, 5), [
      "started",
      MAKING,
      ["takes back", MAKING],
      {
        words: "Nothing was downloaded. Choices couldn't be read.",
        yields: false
      },
      ["ended", true]
    ]);
    assert.deepEqual(at.files, [["Chugim Week 1 rosters.xlsx", 2]]);
  });
  it("says why nothing was downloaded, and leaves no file", async () => {
    const at = await filing();
    at.state.saves = new Error("Disk full.");
    await at.run.download("rosters");
    assert.deepEqual(at.told(), [
      "started",
      MAKING,
      ["takes back", MAKING],
      { words: "Nothing was downloaded. Disk full.", yields: false },
      ["ended", true]
    ]);
    at.state.read = new Error("No answer.");
    at.state.saves = null;
    at.state.wordsAre = {};
    await at.run.download("rosters");
    assert.deepEqual(at.told()[3], {
      words: "Nothing was downloaded. No answer.",
      yields: false
    });
  });
  it("says a file is being made, takes that back when nothing was made, and the rosters are being got ready", async () => {
    const at = await filing();
    await at.run.download("rosters");
    assert.deepEqual(at.told().slice(0, 2), ["started", MAKING]);
    at.state.saves = new Error("Disk full.");
    await at.run.download("rosters");
    assert.deepEqual(at.told().slice(0, 3), [
      "started",
      MAKING,
      ["takes back", MAKING]
    ]);
    await at.run.print();
    assert.deepEqual(at.told(), [
      "started",
      PREPARING,
      ["takes back", PREPARING],
      ["ended", true]
    ]);
  });
  it("puts the rosters on paper, and says nothing of it", async () => {
    const at = await filing();
    await at.run.print();
    assert.deepEqual(at.papers, ["Chugim Week 1 rosters"]);
    assert.deepEqual(at.told(), [
      "started",
      PREPARING,
      ["takes back", PREPARING],
      ["ended", true]
    ]);
    at.state.read = new Error("No answer.");
    at.state.wordsAre = {};
    await at.run.print();
    assert.deepEqual(at.told()[3], {
      words: "The rosters weren't printed. No answer.",
      yields: false
    });
  });
  it("ELECT-5.12: asked of Week 1, and answered once Week 2 is open, it is said naming Week 1 and moves no cursor there", async () => {
    const at = await filing();
    const held = at.run.download("rosters");
    await at.goesToWeekTwo();
    await held;
    await heard();
    assert.deepEqual(at.files, [["Chugim Week 1 rosters.xlsx", 2]]);
    assert.deepEqual(at.told(), [
      "started",
      MAKING,
      "Chugim · Week 1: Downloaded Chugim Week 1 rosters.xlsx.",
      ["ended", false]
    ]);
    at.state.saves = new Error("Disk full.");
    await at.run.download("rosters");
    // Week 2 is on screen: its files are asked of it, not Week 1's.
    assert.deepEqual(at.reads, ["one", "two"]);
  });
  it("ELECT-5.12: the rosters asked of Week 1 and put on paper once Week 2 is open move no cursor there", async () => {
    const at = await filing();
    const held = at.run.print();
    await at.goesToWeekTwo();
    await held;
    assert.deepEqual(at.papers, ["Chugim Week 1 rosters"]);
    assert.deepEqual(at.told(), [
      "started",
      PREPARING,
      ["takes back", PREPARING],
      ["ended", false]
    ]);
  });
  it("ELECT-5.12: a failure for a week that has gone yields to what is said, and is back to normal when the week is back", async () => {
    const at = await filing();
    at.state.saves = new Error("Disk full.");
    const held = at.run.download("rosters");
    await at.goesToWeekTwo();
    await held;
    assert.deepEqual(at.told(), [
      "started",
      MAKING,
      ["takes back", MAKING],
      {
        words: "Chugim · Week 1: Nothing was downloaded. Disk full.",
        yields: true
      },
      ["ended", false]
    ]);
  });
  it("ELECT-5.12: asked of Week 1, and answered once Week 1 is back on screen (1, 2, then 1), it is shown there as asked", async () => {
    const at = await filing();
    let release = (): void => undefined;
    at.state.gate = new Promise((resolve) => {
      release = resolve;
    });
    const held = at.run.download("rosters");
    await at.goesToWeekTwo();
    await at.goesBack();
    release();
    await held;
    assert.deepEqual(at.told(), [
      "started",
      MAKING,
      "Downloaded Chugim Week 1 rosters.xlsx.",
      ["ended", true]
    ]);
  });
});
