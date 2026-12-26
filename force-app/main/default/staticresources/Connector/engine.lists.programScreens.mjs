/*
 * The lists of what a program holds (slice 4c part B): its days, units, bunks, time blocks,
 * fixed and recurring activities. Each row names its program in a Program column; a camp with
 * one program can leave it out. Columns as in screens.js; required means the heading must be in
 * the file, requiredValue that a cell can't be blank (the item can't be without it).
 */
import { CHILDREN, childRows, FIELD } from "./engine.schema.schema.mjs";
import {
  WEEKDAYS,
  clock,
  realDivisionsOf,
  shownDivisionName
} from "./engine.importEngine.importEngine.mjs";
import { weeksColumn } from "./engine.lists.weeks.mjs";
import { partOfDay } from "./engine.newRows.newRows.mjs";

const MS_PER_MINUTE = 60000;

/** Every program's records of one kind, each told which program (and unit) it is in. */
function inPrograms(setup, pick) {
  return (setup.programs || []).flatMap((entry) =>
    pick(entry).map((record) => ({
      ...record,
      _programId: entry.program.Id,
      _programName: entry.program.Name
    }))
  );
}

function blockName(setup, id) {
  for (const entry of setup.programs || []) {
    const found = (entry.timeBlocks || []).find((b) => b.Id === id);
    if (found) {
      return found.Name;
    }
  }
  return null;
}

function nameOf(list, id) {
  const found = (list || []).find((r) => r.Id === id);
  return found ? found.Name : null;
}

function minutes(ms) {
  return ms === null || ms === undefined
    ? null
    : Math.round(ms / MS_PER_MINUTE);
}

function programColumn(t) {
  return {
    key: "program",
    heading: t.sFirst("Program"),
    words: ["program", "cohort", "cohort_name"],
    type: "text",
    scope: true,
    fromRecord: (r) => r._programName
  };
}

function nameColumn(heading, words) {
  return {
    key: "name",
    heading,
    words: ["name", ...words],
    type: "text",
    required: true,
    fromRecord: (r) => r.Name,
    write: (v) => ({ Name: v })
  };
}

/** fields: the object's own fields (a program's or a recurring activity's days). */
function daysColumn(fields, words) {
  return {
    key: "days",
    heading: "Runs on",
    words: ["runs on", "days", ...words],
    type: "days",
    required: true,
    requiredValue: true,
    fromRecord: (r) => WEEKDAYS.filter((d) => r[fields[d]]),
    write: (v) => {
      const values = {};
      WEEKDAYS.forEach((d) => {
        values[fields[d]] = v.includes(d);
      });
      return values;
    }
  };
}

/** fields: a fixed or a recurring activity's own fields. */
function lengthColumn(t, fields) {
  return {
    key: "length",
    heading: t.sFirst("Length"),
    words: ["length", "length (blocks)", "blocks", "how long"],
    type: "whole",
    min: 1,
    requiredValue: true,
    newValue: 1,
    fromRecord: (r) => r[fields.Length],
    write: (v) => ({ [fields.Length]: v })
  };
}

function blockColumn(t, fields) {
  return {
    key: "timeBlock",
    heading: t.sFirst("TimeBlock"),
    words: ["time block", "block", "period", "when", "time_block_name"],
    type: "ref",
    ref: "timeBlock",
    required: true,
    requiredValue: true,
    refField: fields.TimeBlock,
    fromRecord: (r, setup) => blockName(setup, r[fields.TimeBlock])
  };
}

function locationColumn(t, fields) {
  return {
    key: "location",
    heading: t.sFirst("Location"),
    words: ["location", "place", "where", "room"],
    type: "ref",
    ref: "location",
    refField: fields.Location,
    fromRecord: (r, setup) => nameOf(setup.locations, r[fields.Location])
  };
}

export function programsScreen(t) {
  return {
    key: "programs",
    kind: "Program",
    term: "Program",
    columns: [
      nameColumn(t.sFirst("Program"), ["program", "program name", "cohort"]),
      daysColumn(FIELD.Program, [
        "days of operation",
        "operating days",
        "day",
        "day_label"
      ])
    ],
    records: (setup) => (setup.programs || []).map((entry) => entry.program)
  };
}

export function divisionsScreen(t) {
  return {
    key: "divisions",
    kind: "Division",
    term: "Division",
    scope: "program",
    columns: [
      programColumn(t),
      nameColumn(t.sFirst("Division"), [
        "division",
        "unit",
        "age division",
        "tier"
      ])
    ],
    records: (setup) =>
      inPrograms(setup, (entry) =>
        // DIV-1.1: a holding record is no division.
        realDivisionsOf(entry).map((d) => d.division)
      )
  };
}

export function groupsScreen(t) {
  return {
    key: "groups",
    kind: "Group",
    term: "Group",
    scope: "program",
    columns: [
      programColumn(t),
      {
        key: "division",
        heading: t.sFirst("Division"),
        words: ["division", "unit", "age division", "tier_name", "tier"],
        type: "ref",
        ref: "division",
        required: true,
        requiredValue: true,
        refField: FIELD.Group.Division,
        // DIV-1.1: a group in no division writes none, and a blank reads back as unchanged.
        blankWhenNone: true,
        fromRecord: (r) => r._divisionName,
        // The screen's groups carry their division under the program's entry.
        fromId: (r) => r._divisionId
      },
      nameColumn(t.sFirst("Group"), ["group", "bunk", "cabin", "group name"]),
      {
        key: "availability",
        heading: t.sFirst("Availability"),
        words: ["availability", "available"],
        type: "choice",
        options: [
          { value: "AllDay", label: "All day", words: ["all"] },
          { value: "MorningOnly", label: "Morning only", words: ["morning"] },
          {
            value: "AfternoonOnly",
            label: "Afternoon only",
            words: ["afternoon"]
          }
        ],
        requiredValue: true,
        newValue: "AllDay",
        fromRecord: (r) => r[FIELD.Group.Availability] || "AllDay",
        write: (v) => ({ [FIELD.Group.Availability]: v })
      },
      weeksColumn(t, "Group")
    ],
    records: (setup) =>
      inPrograms(setup, (entry) =>
        (entry.divisions || []).flatMap((d) =>
          (d.groups || []).map((g) => ({
            ...g,
            _divisionId: d.division.Id,
            // DIV-1.1: a group in no division shows none.
            _divisionName: shownDivisionName(d)
          }))
        )
      )
  };
}

function timeColumn(key, heading, words, field) {
  return {
    key,
    heading,
    words,
    type: "time",
    required: true,
    requiredValue: true,
    fromRecord: (r) => minutes(r[field]),
    write: (v) => ({ [field]: clock(v) })
  };
}

export function timeBlocksScreen(t) {
  return {
    key: "timeBlocks",
    kind: "TimeBlock",
    term: "TimeBlock",
    scope: "program",
    columns: [
      programColumn(t),
      nameColumn(t.sFirst("TimeBlock"), ["time block", "block", "period"]),
      timeColumn(
        "start",
        "Start",
        ["start time", "start_time", "from", "begins"],
        FIELD.TimeBlock.StartTime
      ),
      timeColumn(
        "end",
        "End",
        ["end time", "end_time", "to", "ends"],
        FIELD.TimeBlock.EndTime
      ),
      {
        key: "partOfDay",
        heading: "Part of day",
        words: ["part of day", "part_of_day", "morning or afternoon"],
        type: "choice",
        options: [
          { value: "Morning", label: "Morning", words: ["am"] },
          { value: "Afternoon", label: "Afternoon", words: ["pm"] }
        ],
        requiredValue: true,
        // Not written: from its start, as a block added by hand would be told.
        newValue: (values) =>
          partOfDay(typeof values.start === "number" ? values.start : 0),
        fromRecord: (r) => r[FIELD.TimeBlock.PartOfDay],
        write: (v) => ({ [FIELD.TimeBlock.PartOfDay]: v })
      }
    ],
    records: (setup) => inPrograms(setup, (entry) => entry.timeBlocks || [])
  };
}

/**
 * CORE-3.7: the one day a fixed activity starts earlier and by how many time blocks, as its
 * details on the screen say them (program earlyColumns): "Starts earlier on", "Time
 * blocks earlier". Blank is no day (and none earlier).
 */
function earlyColumns(t) {
  const FIXED = FIELD.FixedActivity;
  return [
    {
      key: "earlyDay",
      heading: "Starts earlier on",
      words: ["starts earlier", "early day", "early dismissal"],
      type: "day",
      fromRecord: (r) => r[FIXED.EarlyDay] || null,
      write: (v) => ({ [FIXED.EarlyDay]: v || null })
    },
    {
      key: "earlyBlocks",
      heading: `${t.pFirst("TimeBlock")} earlier`,
      words: ["time blocks earlier", "blocks earlier", "early blocks"],
      type: "whole",
      min: 0,
      fromRecord: (r) => {
        const blocks = r[FIXED.EarlyBlocks];
        return blocks === null || blocks === undefined ? null : blocks;
      },
      write: (v) => ({ [FIXED.EarlyBlocks]: v ?? null })
    }
  ];
}

export function fixedScreen(t) {
  return {
    key: "fixedActivities",
    kind: "FixedActivity",
    term: "FixedActivity",
    scope: "program",
    columns: [
      programColumn(t),
      nameColumn(t.sFirst("FixedActivity"), ["fixed activity", "event"]),
      blockColumn(t, FIELD.FixedActivity),
      lengthColumn(t, FIELD.FixedActivity),
      locationColumn(t, FIELD.FixedActivity),
      ...earlyColumns(t),
      weeksColumn(t, "FixedActivity")
    ],
    records: (setup) =>
      inPrograms(setup, (entry) => entry.fixedActivities || [])
  };
}

export function recurringScreen(t) {
  return {
    key: "recurringActivities",
    kind: "RecurringActivity",
    term: "RecurringActivity",
    scope: "program",
    columns: [
      programColumn(t),
      nameColumn(t.sFirst("RecurringActivity"), ["recurring activity"]),
      blockColumn(t, FIELD.RecurringActivity),
      lengthColumn(t, FIELD.RecurringActivity),
      locationColumn(t, FIELD.RecurringActivity),
      daysColumn(FIELD.RecurringActivity, ["day_label"]),
      {
        key: "who",
        heading: "Who",
        words: ["who", "covers", "for", "tier_names"],
        type: "list",
        fromRecord: (r) =>
          childRows(r, CHILDREN.RecurringActivity.Coverages)
            .map(
              (row) => row[FIELD.Coverage.Division] || row[FIELD.Coverage.Group]
            )
            .sort()
      },
      weeksColumn(t, "RecurringActivity")
    ],
    records: (setup) =>
      inPrograms(setup, (entry) => entry.recurringActivities || [])
  };
}
