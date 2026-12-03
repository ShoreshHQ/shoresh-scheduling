/**
 * The shared new-row examples (staticresources/ShoreshNewRowExamples.json), which Apex must also
 * pass (NewRowExamplesTest): a new location or activity starts the same on Camp Setup's Add row,
 * from a list import, and on the server (Greg, 2026-10-16); and a time block's part of day from its
 * start, as Salesforce's own save gives it (TimeBlockTriggerHandler.partOfDayFor).
 */
import { newRow, partOfDay } from "c/shoreshNewRows";
import { buildTerms } from "c/shoreshTerms";
import { csvFile } from "c/shoreshImportEngine";
import { bareRecord } from "shoresh-jest/namespace";
import {
  listPlan,
  listProposal
} from "../../shoreshLists/__tests__/data/lists";

const { rows, partOfDay: parts } = JSON.parse(
  require("fs").readFileSync(
    require("path").join(
      __dirname,
      "../../../staticresources/ShoreshNewRowExamples.json"
    ),
    "utf8"
  )
);

describe("shared new-row examples", () => {
  it.each(rows.map((r) => [r.kind, r]))("a new %s", (kind, example) => {
    expect(bareRecord(newRow(kind))).toEqual(example.fields);
  });

  it("a list import's new activity, and the new location it names, start the same", () => {
    const proposal = listProposal({
      screenKey: "activities",
      file: csvFile("list.csv", "Activity,Location\nCanoeing,Lake"),
      setup: {
        season: { Id: "a00000000000001AAA", Name: "Summer", Camp__c: "c1" },
        weeks: [],
        weekExceptions: [],
        locationTypes: [],
        locations: [],
        activities: [],
        programs: [],
        schedules: [],
        labels: []
      },
      terms: buildTerms([]),
      answers: {}
    });
    const plan = listPlan(proposal, {}, "s1", "f");
    rows.forEach((example) => {
      const record = plan.records.find((r) => r.kind === example.kind);
      expect(record.fields).toMatchObject(example.fields);
    });
  });
});

const minutesOf = (clock) => {
  const [hours, minutes] = clock.split(":").map(Number);
  return hours * 60 + minutes;
};

// PROG-1.4
describe("shared part-of-day examples", () => {
  it.each(parts.map((p) => [p.start, p]))(
    "a block starting at %s",
    (start, example) => {
      expect(partOfDay(minutesOf(start))).toBe(example.part);
    }
  );

  it("a list import's new time blocks with no part of day start as the examples say", () => {
    // "1:05 PM": as a camp's file writes a time.
    const clock12 = (minutes) => {
      const hours = Math.floor(minutes / 60);
      const shown = hours % 12 === 0 ? 12 : hours % 12;
      const mm = String(minutes % 60).padStart(2, "0");
      return `${shown}:${mm} ${hours < 12 ? "AM" : "PM"}`;
    };
    // A file's times are camp-day times: a block at midnight isn't read from one.
    const timed = parts.filter((p) => p.start !== "00:00");
    const lines = timed.map((p, i) => {
      const at = minutesOf(p.start);
      return `Block ${i + 1},${clock12(at)},${clock12(at + 15)},`;
    });
    const proposal = listProposal({
      screenKey: "timeBlocks",
      file: csvFile(
        "list.csv",
        ["Time block,Start,End,Part of day", ...lines].join("\n")
      ),
      setup: {
        season: { Id: "s1", Camp__c: "c1" },
        locationTypes: [],
        locations: [],
        activities: [],
        programs: [
          {
            program: { Id: "p1", Name: "Main", Monday__c: true },
            timeBlocks: [],
            divisions: [],
            fixedActivities: [],
            recurringActivities: []
          }
        ]
      },
      terms: buildTerms([]),
      answers: {}
    });
    const read = timed.map((p, i) => {
      const row = proposal.rows.find((r) => r.name === `Block ${i + 1}`);
      return [p.start, row && row.values.partOfDay];
    });
    expect(read).toEqual(timed.map((p) => [p.start, p.part]));
  });
});
