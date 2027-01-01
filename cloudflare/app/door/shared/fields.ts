/**
 * Each kind of setup's row as Salesforce has it: the one table both ways, from a camp's neutral row
 * (screens/records/setup.ts) to the record a screen reads, and from what a screen saves back to it.
 * Every name Salesforce uses comes from `c/schema`. A neutral field has the schema's own name for it,
 * with a small first letter.
 */
import { CHILDREN, FIELD, OBJECT } from "c/schema";
import { WEEKDAYS, type Weekday } from "../../../../screens/setup/weekdays.ts";
import type { Kind } from "../../../../screens/records/setup.ts";

export type Row = Readonly<Record<string, unknown>>;

interface Described {
  /** The list it is in; a location type or a linked choice is a row of a family's own (setup-rows.ts). */
  readonly list: Kind | "locationTypes" | "linkedChoices";
  readonly fields: readonly string[];
  /** Seven ticks to Salesforce, one list of days here. */
  readonly hasDays?: true;
}

const DESCRIBED = {
  Season: {
    list: "seasons",
    fields: ["StartDate", "EndDate", "NumberedDays", "ShrinkShortWeek"]
  },
  Week: { list: "weeks", fields: ["StartDate", "EndDate", "SortOrder"] },
  Program: { list: "programs", fields: ["SortOrder"], hasDays: true },
  Division: {
    list: "divisions",
    fields: ["Program", "NoDivision", "SortOrder"]
  },
  Group: {
    list: "groups",
    fields: ["Division", "Availability", "SortOrder"]
  },
  TimeBlock: {
    list: "timeBlocks",
    fields: ["Program", "StartTime", "EndTime", "PartOfDay", "SortOrder"]
  },
  LocationType: { list: "locationTypes", fields: ["SortOrder"] },
  Location: {
    list: "locations",
    fields: ["LocationType", "GroupsThatFit", "Area", "Notes", "SortOrder"]
  },
  StaffMember: { list: "staffMembers", fields: ["Notes", "SortOrder"] },
  Activity: {
    list: "activities",
    fields: [
      "Location",
      "Length",
      "TimesPerWeekMin",
      "TimesPerWeekMax",
      "NoWeeklyMax",
      "GroupsAtOnce",
      "NoGroupLimit",
      "SameDivisionOnly",
      "Priority",
      "EarlyWeekCount",
      "EarlyWeekByDay",
      "Outdoor",
      "RainPlan",
      "Notes",
      "SortOrder"
    ]
  },
  ActivityEligibility: {
    list: "eligibilities",
    fields: ["Activity", "Division", "Group"]
  },
  ActivityOffTime: { list: "offTimes", fields: ["Day", "TimeBlock"] },
  ActivityLeader: { list: "leaders", fields: ["StaffMember"] },
  FixedActivity: {
    list: "fixedActivities",
    fields: [
      "Program",
      "TimeBlock",
      "LastTimeBlock",
      "Length",
      "EarlyDay",
      "EarlyBlocks",
      "Location",
      "SortOrder"
    ]
  },
  RecurringActivity: {
    list: "recurringActivities",
    fields: [
      "Program",
      "TimeBlock",
      "LastTimeBlock",
      "Length",
      "Location",
      "SortOrder"
    ],
    hasDays: true
  },
  ElectiveSet: {
    list: "electiveSets",
    fields: ["TimeBlock", "LastTimeBlock"],
    hasDays: true
  },
  Offering: {
    list: "offerings",
    fields: [
      "ElectiveSet",
      "Activity",
      "Seats",
      "NoSeatLimit",
      "MinimumToRun",
      "Proposed"
    ]
  },
  LinkedChoice: {
    list: "linkedChoices",
    fields: ["ElectiveSet", "Offering", "AppliesTo", "SortOrder"]
  },
  Coverage: { list: "whoRows", fields: ["Division", "Group"] },
  WeekException: {
    list: "weekExceptions",
    fields: [
      "Week",
      "Activity",
      "Location",
      "Group",
      "FixedActivity",
      "RecurringActivity"
    ]
  },
  SpecialDay: { list: "specialDays", fields: ["Notes", "SortOrder"] },
  SpecialEvent: {
    list: "specialEvents",
    fields: ["Location", "Notes", "SortOrder"]
  },
  SpecialDate: {
    list: "specialDates",
    fields: ["Week", "Day", "SpecialDay", "SpecialEvent"]
  }
} as const satisfies Record<string, Described>;
export type Term = keyof typeof DESCRIBED;
const describedAs = (term: Term): Described => DESCRIBED[term];

export const listOf = (term: Term): Described["list"] => describedAs(term).list;
export const TERMS = Object.keys(DESCRIBED) as readonly Term[];

/** A name the schema has: a misspelt one stops here, never reaches a screen as "undefined". */
export function named(
  all: Readonly<Record<string, Readonly<Record<string, string>>>>,
  kind: string,
  name: string
): string {
  const found = all[kind]?.[name];
  if (found === undefined) {
    throw new Error(`c/schema has no ${kind}.${name}`);
  }
  return found;
}

/** A record of any kind: `Id` and `Name` as they are, a blank field left out, as Salesforce does. */
export function record(
  kind: string,
  id: string,
  name: string | null,
  fields: Row,
  children: Readonly<Record<string, readonly Row[]>> = {}
): Row {
  const out: Record<string, unknown> = { Id: id };
  if (name !== null) {
    out["Name"] = name;
  }
  for (const [field, value] of Object.entries(fields)) {
    const as = named(FIELD, kind, field);
    if (value !== null && value !== undefined) {
      out[as] = value;
    }
  }
  for (const [list, rows] of Object.entries(children)) {
    const as = named(CHILDREN, kind, list);
    if (rows.length > 0) {
      out[as] = rows;
    }
  }
  return out;
}

/** A neutral field's name, from the schema's. */
export const small = (field: string): string =>
  `${field.charAt(0).toLowerCase()}${field.slice(1)}`;

/** Salesforce sends a time as milliseconds since midnight. */
function milliseconds(clock: string): number {
  const [hours = 0, minutes = 0] = clock.split(":").map(Number);
  return (hours * 60 + minutes) * 60_000;
}
/** Back from either way a screen sends one: those, or "09:45:00.000Z". */
function clockOf(value: unknown): string {
  if (typeof value === "number") {
    const minutes = Math.round(value / 60_000);
    const two = (part: number): string => String(part).padStart(2, "0");
    return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
  }
  return typeof value === "string" ? value.slice(0, 5) : "";
}
const isTime = (term: Term, field: string): boolean =>
  term === "TimeBlock" && (field === "StartTime" || field === "EndTime");

/** A neutral row as the record a screen reads. */
export function asRecord(
  term: Term,
  row: Row & { readonly id: string },
  children: Readonly<Record<string, readonly Row[]>> = {}
): Row {
  const { fields, hasDays } = describedAs(term);
  const days = row["days"] as readonly Weekday[] | undefined;
  return record(
    term,
    row.id,
    typeof row["name"] === "string" ? row["name"] : null,
    {
      ...Object.fromEntries(
        fields.map((field) => {
          const value = row[small(field)];
          return [
            field,
            isTime(term, field) ? milliseconds(value as string) : value
          ];
        })
      ),
      ...(hasDays === true &&
        Object.fromEntries(
          WEEKDAYS.map((day) => [day, days?.includes(day) === true])
        ))
    },
    children
  );
}

/** Every field of a kind that is kept, by Salesforce's name for it. */
export const keptFields = (term: Term): readonly string[] => {
  const { fields, hasDays } = describedAs(term);
  return [
    "Name",
    ...[...fields, ...(hasDays === true ? WEEKDAYS : [])].map((field) =>
      named(FIELD, term, field)
    )
  ];
};

export const termOf = (objectApiName: unknown): Term | undefined =>
  TERMS.find((term) => OBJECT[term] === objectApiName);

/** Text is kept as Salesforce keeps it: no spaces at its ends, and blank is none. */
const tidied = (value: unknown): unknown => {
  const text = typeof value === "string" ? value.trim() : value;
  return text === "" || text === undefined ? null : text;
};

/** What a record sent by a screen changes of the neutral row it is about: only the fields it has. */
export function changesIn(term: Term, sent: Row, was: Row): Row {
  const { fields, hasDays } = describedAs(term);
  const out: Record<string, unknown> = {};
  if (Object.hasOwn(sent, "Name")) {
    out["name"] = tidied(sent["Name"]) ?? "";
  }
  for (const field of fields) {
    const api = named(FIELD, term, field);
    if (Object.hasOwn(sent, api)) {
      const value = tidied(sent[api]);
      out[small(field)] =
        term === "TimeBlock" && isTime(term, field)
          ? clockOf(value)
          : (value ?? BLANKS[`${term}.${field}`] ?? null);
    }
  }
  if (hasDays === true) {
    const before = (was["days"] ?? []) as readonly Weekday[];
    out["days"] = WEEKDAYS.filter((day) => {
      const api = named(FIELD, term, day);
      return Object.hasOwn(sent, api)
        ? sent[api] === true
        : before.includes(day);
    });
  }
  return out;
}

/** What a field that is never none holds once it is emptied: a date not typed, a box not ticked. */
const BLANKS: Readonly<Record<string, unknown>> = {
  "Season.StartDate": "",
  "Season.EndDate": "",
  "Season.NumberedDays": false,
  "Season.ShrinkShortWeek": false,
  "Week.StartDate": "",
  "Week.EndDate": "",
  "Division.NoDivision": false,
  "Activity.NoWeeklyMax": false,
  "Activity.NoGroupLimit": false,
  "Activity.SameDivisionOnly": false,
  "Activity.Outdoor": false,
  "Offering.NoSeatLimit": false,
  "Offering.Proposed": false
};

/** A value a screen has of a field, as it is compared: a time alike however it was written. */
export const comparable = (term: Term, api: string, value: unknown): unknown =>
  term === "TimeBlock" &&
  (["StartTime", "EndTime"] as const).some(
    (field) => named(FIELD, term, field) === api
  )
    ? clockOf(value)
    : tidied(value);
