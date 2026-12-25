/** Every link between setup's rows, and what deleting the row one points at does. */
import type { Kind } from "./setup.ts";

export interface Link {
  readonly from: Kind;
  readonly field: string;
  readonly to: Kind;
  /**
   * What deleting the row it points at does: takes this row with it, or is refused because of it
   * (Apex `InUse`, `SetTimeInUse` and `ElectivesInUse` for what refuses; `WeekExceptions`
   * deleteWithWeeks and the master-detail fields for what goes), or leaves it with none there (a
   * lookup Salesforce blanks: `SetNull`).
   */
  readonly onDelete: "goes" | "refuses" | "blanks";
  /** Whether this row is part of the one it points at, and so never moves to another. */
  readonly partOf?: true;
}

/**
 * Every link between setup's rows, each kind's after those of the kinds it points at. Salesforce
 * blanks an off time's time block and a leader's staff member when those are deleted, and then reads
 * neither row again (`ActivityOffTimes.of`, `ActivityLeaders.of`); here the row goes, since what is
 * left of it says nothing: an off time is a day and a time block.
 */
export const LINKS: readonly Link[] = [
  {
    from: "divisions",
    field: "program",
    to: "programs",
    onDelete: "goes",
    partOf: true
  },
  { from: "groups", field: "division", to: "divisions", onDelete: "goes" },
  {
    from: "timeBlocks",
    field: "program",
    to: "programs",
    onDelete: "goes",
    partOf: true
  },
  {
    from: "activities",
    field: "location",
    to: "locations",
    onDelete: "refuses"
  },
  {
    from: "activities",
    field: "rainPlan",
    to: "activities",
    onDelete: "refuses"
  },
  {
    from: "eligibilities",
    field: "activity",
    to: "activities",
    onDelete: "goes",
    partOf: true
  },
  {
    from: "eligibilities",
    field: "division",
    to: "divisions",
    onDelete: "refuses"
  },
  { from: "eligibilities", field: "group", to: "groups", onDelete: "refuses" },
  {
    from: "offTimes",
    field: "activity",
    to: "activities",
    onDelete: "goes",
    partOf: true
  },
  { from: "offTimes", field: "timeBlock", to: "timeBlocks", onDelete: "goes" },
  {
    from: "leaders",
    field: "activity",
    to: "activities",
    onDelete: "goes",
    partOf: true
  },
  {
    from: "leaders",
    field: "staffMember",
    to: "staffMembers",
    onDelete: "goes"
  },
  {
    from: "fixedActivities",
    field: "program",
    to: "programs",
    onDelete: "refuses",
    partOf: true
  },
  {
    from: "fixedActivities",
    field: "timeBlock",
    to: "timeBlocks",
    onDelete: "refuses"
  },
  {
    from: "fixedActivities",
    field: "lastTimeBlock",
    to: "timeBlocks",
    onDelete: "blanks"
  },
  {
    from: "fixedActivities",
    field: "location",
    to: "locations",
    onDelete: "refuses"
  },
  {
    from: "recurringActivities",
    field: "program",
    to: "programs",
    onDelete: "refuses",
    partOf: true
  },
  {
    from: "recurringActivities",
    field: "timeBlock",
    to: "timeBlocks",
    onDelete: "refuses"
  },
  {
    from: "recurringActivities",
    field: "lastTimeBlock",
    to: "timeBlocks",
    onDelete: "blanks"
  },
  {
    from: "recurringActivities",
    field: "location",
    to: "locations",
    onDelete: "refuses"
  },
  {
    from: "electiveSets",
    field: "timeBlock",
    to: "timeBlocks",
    onDelete: "blanks"
  },
  {
    from: "electiveSets",
    field: "lastTimeBlock",
    to: "timeBlocks",
    onDelete: "blanks"
  },
  {
    from: "offerings",
    field: "electiveSet",
    to: "electiveSets",
    onDelete: "goes",
    partOf: true
  },
  {
    from: "offerings",
    field: "activity",
    to: "activities",
    onDelete: "refuses"
  },
  {
    from: "whoRows",
    field: "recurringActivity",
    to: "recurringActivities",
    onDelete: "goes",
    partOf: true
  },
  {
    from: "whoRows",
    field: "electiveSet",
    to: "electiveSets",
    onDelete: "goes",
    partOf: true
  },
  { from: "whoRows", field: "division", to: "divisions", onDelete: "refuses" },
  { from: "whoRows", field: "group", to: "groups", onDelete: "refuses" },
  {
    from: "weekExceptions",
    field: "week",
    to: "weeks",
    onDelete: "goes",
    partOf: true
  },
  {
    from: "weekExceptions",
    field: "activity",
    to: "activities",
    onDelete: "goes"
  },
  {
    from: "weekExceptions",
    field: "location",
    to: "locations",
    onDelete: "goes"
  },
  { from: "weekExceptions", field: "group", to: "groups", onDelete: "goes" },
  {
    from: "weekExceptions",
    field: "fixedActivity",
    to: "fixedActivities",
    onDelete: "goes"
  },
  {
    from: "weekExceptions",
    field: "recurringActivity",
    to: "recurringActivities",
    onDelete: "goes"
  },
  {
    from: "specialEvents",
    field: "location",
    to: "locations",
    onDelete: "refuses"
  },
  {
    from: "specialDates",
    field: "week",
    to: "weeks",
    onDelete: "goes"
  },
  {
    from: "specialDates",
    field: "specialDay",
    to: "specialDays",
    onDelete: "refuses"
  },
  {
    from: "specialDates",
    field: "specialEvent",
    to: "specialEvents",
    onDelete: "refuses"
  }
];
