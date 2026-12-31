/**
 * Each kind of row an import writes, once: what a list may write of it (Apex ImportListRows), and what
 * Undo does with one the import made (ImportKind). Both the save and Undo go by this table, so a new
 * kind is an entry here and a place in `LIST_ORDER`.
 */
import { WEEKDAYS } from "../../../../screens/setup/weekdays.ts";
import type { Row, Term } from "../shared/fields.ts";

/** What a plain field holds, as the plan sends it. */
export type Holds = "text" | "number" | "yes" | "time" | "date";

interface Undone {
  /**
   * How it goes. `item`: decided before anything goes, as one kept keeps what belongs to it.
   * `withItem`: stays, unsaid, with an item that stays. `withParent`: never on its own.
   */
  readonly as?: "item" | "withItem" | "withParent";
  /** For `withItem`: the fields that name its item. */
  readonly items?: readonly string[];
  /** Lists of what is inside it: something added to one since keeps it, and a list is no edit. */
  readonly inside?: readonly string[];
  /** A row of these kinds, by this field, keeps it, unless the import made that row too. */
  readonly keptBy?: readonly (readonly [Term, string])[];
  /** How many saves of its own schedule may be the import's; one saved more has a person's work in it. */
  readonly ownSaves?: 0 | 1;
  /** Not counted, neither as it is added nor as it goes: it belongs to something that is. */
  readonly isUncounted?: true;
}

export interface ImportKind {
  readonly plain: Readonly<Record<string, Holds>>;
  /** Fields that name another row, and the kind it is. */
  readonly links: Readonly<Record<string, Term>>;
  /** Whether a list may change one that is there; otherwise it only adds them. */
  readonly isChanged?: true;
  /** Values set on a new one and never changed; its name, unless said. */
  readonly fixedPlain?: readonly string[];
  /** Links that are what it is: set on a new one, never changed. */
  readonly fixedLinks?: readonly string[];
  /** What a new one has before the list says anything of it, when no setup screen adds one. */
  readonly starts?: Row;
  readonly undo: Undone;
}

const DAYS = Object.fromEntries(
  WEEKDAYS.map((day) => [day, "yes"])
) as Readonly<Record<string, "yes">>;

/** In the order Undo takes them away: each before what it is in, or points at. */
export const IMPORT_KINDS = {
  /** Only last year's files put a special day on a day (INGEST-4.3); it stays on it if it is kept. */
  SpecialDate: {
    plain: {},
    links: {},
    undo: { as: "withItem", items: ["specialDay"], isUncounted: true }
  },
  SpecialDay: {
    plain: { Name: "text", Notes: "text" },
    links: {},
    isChanged: true,
    undo: { as: "item", keptBy: [["SpecialDate", "specialDay"]], ownSaves: 1 }
  },
  SpecialEvent: {
    plain: { Name: "text", Notes: "text" },
    links: { Location: "Location" },
    isChanged: true,
    undo: { keptBy: [["SpecialDate", "specialEvent"]], ownSaves: 0 }
  },
  WeekException: {
    plain: {},
    links: {
      Week: "Week",
      Group: "Group",
      Location: "Location",
      Activity: "Activity",
      FixedActivity: "FixedActivity",
      RecurringActivity: "RecurringActivity"
    },
    starts: {
      week: "",
      group: null,
      location: null,
      activity: null,
      fixedActivity: null,
      recurringActivity: null
    },
    undo: {
      as: "withItem",
      items: [
        "group",
        "location",
        "activity",
        "fixedActivity",
        "recurringActivity"
      ]
    }
  },
  ActivityOffTime: {
    plain: { Day: "text" },
    links: { Activity: "Activity", TimeBlock: "TimeBlock" },
    starts: { activity: "", day: "", timeBlock: "" },
    undo: { as: "withItem", items: ["activity"], isUncounted: true }
  },
  /** No import names a leader yet; a copy of a season does. */
  ActivityLeader: {
    plain: {},
    links: {},
    undo: {
      as: "withItem",
      items: ["activity", "staffMember"],
      isUncounted: true
    }
  },
  Coverage: {
    plain: {},
    links: {},
    undo: {
      as: "withItem",
      items: ["recurringActivity", "electiveSet"],
      isUncounted: true
    }
  },
  /** Its divisions and time blocks are in it; one of those added by hand keeps it. */
  LinkedChoice: {
    plain: {},
    links: {},
    undo: { as: "item", inside: ["divisions", "periods"] }
  },
  Offering: {
    plain: {
      Seats: "number",
      NoSeatLimit: "yes",
      MinimumToRun: "number",
      Proposed: "yes"
    },
    links: { ElectiveSet: "ElectiveSet", Activity: "Activity" },
    isChanged: true,
    fixedLinks: ["ElectiveSet", "Activity"],
    undo: { as: "item", keptBy: [["LinkedChoice", "offering"]] }
  },
  ElectiveSet: {
    plain: { Name: "text" },
    links: {},
    undo: {
      as: "item",
      keptBy: [
        ["Offering", "electiveSet"],
        ["Coverage", "electiveSet"]
      ]
    }
  },
  RecurringActivity: {
    plain: { Name: "text", Length: "number", ...DAYS },
    links: { Program: "Program", TimeBlock: "TimeBlock", Location: "Location" },
    isChanged: true,
    fixedLinks: ["Program"],
    undo: {
      as: "item",
      keptBy: [
        ["Coverage", "recurringActivity"],
        ["WeekException", "recurringActivity"]
      ]
    }
  },
  FixedActivity: {
    plain: {
      Name: "text",
      Length: "number",
      EarlyDay: "text",
      EarlyBlocks: "number"
    },
    links: { Program: "Program", TimeBlock: "TimeBlock", Location: "Location" },
    isChanged: true,
    fixedLinks: ["Program"],
    undo: { as: "item", keptBy: [["WeekException", "fixedActivity"]] }
  },
  Activity: {
    plain: {
      Name: "text",
      Length: "number",
      TimesPerWeekMin: "number",
      TimesPerWeekMax: "number",
      NoWeeklyMax: "yes",
      Priority: "text",
      Outdoor: "yes",
      GroupsAtOnce: "number",
      NoGroupLimit: "yes",
      SameDivisionOnly: "yes",
      EarlyWeekCount: "number",
      EarlyWeekByDay: "text",
      Notes: "text"
    },
    links: { Location: "Location", RainPlan: "Activity" },
    isChanged: true,
    undo: {
      as: "item",
      keptBy: [
        ["ActivityEligibility", "activity"],
        ["ActivityOffTime", "activity"],
        ["ActivityLeader", "activity"],
        ["Activity", "rainPlan"],
        ["Offering", "activity"],
        ["WeekException", "activity"]
      ]
    }
  },
  ActivityEligibility: {
    plain: {},
    links: {},
    undo: { as: "withParent", isUncounted: true }
  },
  Location: {
    plain: {
      Name: "text",
      GroupsThatFit: "number",
      Area: "text",
      Notes: "text"
    },
    links: { LocationType: "LocationType" },
    isChanged: true,
    undo: {
      as: "item",
      keptBy: [
        ["Activity", "location"],
        ["FixedActivity", "location"],
        ["RecurringActivity", "location"],
        ["WeekException", "location"]
      ]
    }
  },
  StaffMember: {
    plain: { Name: "text", Notes: "text" },
    links: {},
    isChanged: true,
    undo: { as: "item", keptBy: [["ActivityLeader", "staffMember"]] }
  },
  LocationType: {
    plain: { Name: "text" },
    links: {},
    undo: { keptBy: [["Location", "locationType"]] }
  },
  Group: {
    plain: { Name: "text", Availability: "text" },
    links: { Division: "Division" },
    isChanged: true,
    undo: { as: "item", keptBy: [["WeekException", "group"]] }
  },
  Division: {
    plain: { Name: "text", NoDivision: "yes" },
    links: { Program: "Program" },
    fixedLinks: ["Program"],
    undo: {
      keptBy: [
        ["Group", "division"],
        ["LinkedChoice", "divisions"]
      ]
    }
  },
  TimeBlock: {
    plain: {
      Name: "text",
      StartTime: "time",
      EndTime: "time",
      PartOfDay: "text"
    },
    links: { Program: "Program" },
    isChanged: true,
    fixedLinks: ["Program"],
    undo: {
      keptBy: [
        ["FixedActivity", "lastTimeBlock"],
        ["RecurringActivity", "lastTimeBlock"],
        ["ElectiveSet", "timeBlock"],
        ["ElectiveSet", "lastTimeBlock"],
        ["LinkedChoice", "periods"]
      ]
    }
  },
  Program: {
    plain: { Name: "text", ...DAYS },
    links: {},
    isChanged: true,
    undo: {
      keptBy: [
        ["Division", "program"],
        ["TimeBlock", "program"],
        ["FixedActivity", "program"],
        ["RecurringActivity", "program"]
      ]
    }
  },
  /** Only a camp worksheet has them; and they follow a program's new days. */
  Week: {
    plain: { Name: "text", StartDate: "date", EndDate: "date" },
    links: {},
    isChanged: true,
    // It is found by the day it starts.
    fixedPlain: ["StartDate"],
    undo: {
      keptBy: [
        ["WeekException", "week"],
        ["SpecialDate", "week"]
      ]
    }
  },
  /**
   * Made only by a copy of another; an import changes how it says its days (WEEK-2.6). Last, as it goes
   * only once nothing is left in it.
   */
  Season: { plain: {}, links: {}, undo: {} }
} as const satisfies Partial<Record<Term, ImportKind>>;

export type ImportTerm = keyof typeof IMPORT_KINDS;
export const UNDO_ORDER = Object.keys(IMPORT_KINDS) as readonly ImportTerm[];
export const kindOf = (term: ImportTerm): ImportKind => IMPORT_KINDS[term];

/** The kinds a screen's list saves, each after what it may name. */
export const LIST_ORDER = [
  "LocationType",
  "Location",
  "StaffMember",
  "Program",
  "Division",
  "Group",
  "TimeBlock",
  "Activity",
  "FixedActivity",
  "RecurringActivity",
  "ElectiveSet",
  "Offering",
  "SpecialDay",
  "SpecialEvent",
  "WeekException",
  "ActivityOffTime"
] as const satisfies readonly ImportTerm[];
/** A camp worksheet's: its weeks first. */
export const WORKSHEET_ORDER = ["Week", ...LIST_ORDER] as const;
export type SavedTerm = (typeof WORKSHEET_ORDER)[number];
