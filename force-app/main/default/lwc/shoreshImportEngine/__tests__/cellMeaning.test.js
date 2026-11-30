// One cell meaning for both file readers (cellMeaning.js): Import last year's schedule reader and
// the campers' choices reader read a time or a period label the same. Made-up camp only.
import * as XLSX from "xlsx";
import { cellText, numberedBlock, workbookFile } from "c/shoreshImportEngine";
import { readChoices } from "c/shoreshChoicesReader";
import { buildProposal } from "./data/engine";
import { csv, terms } from "./data/samples";

const GROUPS = ["Cedar", "Birch", "Maple"];

/** An Excel file of one sheet per name: rows of cells. */
function workbook(name, sheets) {
  const wb = XLSX.utils.book_new();
  for (const [sheet, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet);
  }
  const data = XLSX.write(wb, { type: "array", bookType: "xlsx" });
  return workbookFile(XLSX, name, new Uint8Array(data));
}

/** Camp Willow Bend's Monday, its time column as written. */
function monday(labels) {
  const cells = ["Swim", "Archery", "Drama"];
  return [
    ["Time", ...GROUPS],
    ...labels.map((label, b) => [
      label,
      ...GROUPS.map((_, g) => cells[(g + b) % cells.length])
    ])
  ];
}

const propose = (files) =>
  buildProposal({ files, existing: null, terms, answers: {} });
const blocks = (p) =>
  p.timetables.flatMap((t) => t.blocks.map((b) => [b.name, b.start]));

describe("INGEST-2.35: a time Excel stores as a fraction of a day", () => {
  it.each([
    ["0.375", "9:00"],
    ["0.4375", "10:30"],
    ["0.5", "12:00"],
    ["0.46875", "11:15"],
    [".75", "18:00"],
    ["0.3854166666666667", "9:15"],
    ["0.5416666666666666", "13:00"]
  ])("INGEST-2.35: %s is the time %s", (cell, time) => {
    expect(cellText(cell)).toBe(time);
  });

  it.each([["0.1"], ["0.3"], ["0.05"], ["0.0"], ["1.5"], ["12"], ["Swim"]])(
    "INGEST-2.35 counter-case: %s is not a time",
    (cell) => {
      expect(cellText(cell)).toBe(cell);
    }
  );

  it("INGEST-2.35: the schedule reader reads round Excel times (9:00, 10:30, noon) as its time blocks", () => {
    const p = propose([
      csv("Camp Willow Bend Monday.csv", monday(["0.375", "0.4375", "0.5"]))
    ]);
    expect(blocks(p)).toEqual([
      ["9:00", 540],
      ["10:30", 630],
      ["12:00", 720]
    ]);
    expect(p.groups.map((g) => g.name)).toEqual(GROUPS);
  });

  it("INGEST-2.35: the choices reader reads the same times as its periods", () => {
    const file = workbook("Willow Bend choices.xlsx", {
      "Ada Quillfield": [
        ["", "Monday", "Tuesday"],
        ["0.375", "Archery", "Drama"],
        ["0.4375", "Drama", "Archery"]
      ]
    });
    const reading = readChoices(file, { activities: ["Archery", "Drama"] });
    expect(
      reading.campers[0].choices.map((c) => [c.name, c.day, c.period])
    ).toEqual([
      ["Archery", "Monday", "9:00"],
      ["Drama", "Tuesday", "9:00"],
      ["Drama", "Monday", "10:30"],
      ["Archery", "Tuesday", "10:30"]
    ]);
  });
});

describe("INGEST-2.36: a time block named by its number", () => {
  it.each([
    ["Period 2", "period", 2],
    ["Per 2", "period", 2],
    ["Per. 2", "period", 2],
    ["P2", "period", 2],
    ["p 2", "period", 2],
    ["Period #2", "period", 2],
    ["1st Period", "period", 1],
    ["2nd Block", "block", 2],
    ["Block 3a", "block", 3],
    ["Session 4", "session", 4],
    ["Perek 1", "perek", 1],
    ["Chug 2", "chug", 2],
    ["Period 1 (9:00-9:45)", "period", 1]
  ])("INGEST-2.36: %s names %s %s", (label, word, number) => {
    expect(numberedBlock(label)).toMatchObject({ word, number });
  });

  it.each([["P.E."], ["Pool"], ["Periodic table"], ["Bunk 2"], ["2nd"]])(
    "INGEST-2.36 counter-case: %s names no block",
    (label) => {
      expect(numberedBlock(label)).toBeNull();
    }
  );

  it("INGEST-2.36: the schedule reader reads P1, Per 2 and 1st Period rows as time blocks, never as nothing", () => {
    const p = propose([
      csv("Camp Willow Bend Monday.csv", monday(["P1", "Per 2", "3rd Period"]))
    ]);
    expect(p.groups.map((g) => g.name)).toEqual(GROUPS);
    // No times written: the blocks are read and left out with what is in them, as "Period 1" is.
    expect(blocks(p)).toEqual([
      ["P1", null],
      ["Per 2", null],
      ["3rd Period", null]
    ]);
  });

  it("INGEST-2.36: the choices reader reads the same labels as the same periods", () => {
    const reading = readChoices(
      csv("Ada Quillfield.csv", [
        ["Name: Ada Quillfield", ""],
        ["", "Monday", "Tuesday"],
        ["P1", "Archery", "Drama"],
        ["2nd Period", "Drama", "Archery"]
      ]),
      { activities: ["Archery", "Drama"] }
    );
    expect(
      reading.campers[0].choices.map((c) => [c.name, c.day, c.period])
    ).toEqual([
      ["Archery", "Monday", "Period 1"],
      ["Drama", "Tuesday", "Period 1"],
      ["Drama", "Monday", "Period 2"],
      ["Archery", "Tuesday", "Period 2"]
    ]);
  });
});
