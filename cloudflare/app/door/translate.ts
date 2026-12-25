/**
 * The one translator between the camp's neutral records (screens/records/records.ts) and the records
 * today's screens read, whose names all come from `c/schema`. A blank field is left out, as
 * Salesforce leaves it out; a time is milliseconds since midnight, as Salesforce sends it.
 */
import { CHILDREN, FIELD, PARENT } from "c/schema";
import type { Change, Day, Notes } from "../../../screens/records/records.ts";
import { notes as notesShape } from "../../../screens/records/records.ts";
import { orNull, readAs } from "../../../screens/records/shape.ts";
import type { Row, Week } from "./here.ts";
import type { Schedule } from "./schedules.ts";
import type { Camp } from "./set-times.ts";

type Name = readonly [kind: string, name: string];

/** A name the schema has: a misspelt one stops here, never reaches a screen as "undefined". */
function named(
  all: Readonly<Record<string, Readonly<Record<string, string>>>>,
  [kind, name]: Name
): string {
  const found = all[kind]?.[name];
  if (found === undefined) {
    throw new Error(`c/schema has no ${kind}.${name}`);
  }
  return found;
}

/** A record of this kind: `Id` and `Name` as they are, every other name through the schema. */
function row(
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
    const as = named(FIELD, [kind, field]);
    if (value !== null && value !== undefined) {
      out[as] = value;
    }
  }
  for (const [list, rows] of Object.entries(children)) {
    const as = named(CHILDREN, [kind, list]);
    if (rows.length > 0) {
      out[as] = rows;
    }
  }
  return out;
}

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
] as const;

function milliseconds(clock: string): number {
  const [hours = 0, minutes = 0] = clock.split(":").map(Number);
  return (hours * 60 + minutes) * 60_000;
}

/** The records keep no camp of their own: a season's camp is this one. */
export const CAMP = "camp";

export const seasonRow = ({ season }: Camp): Row => ({
  ...row("Season", season.id, season.name, {
    Camp: CAMP,
    StartDate: season.startDate,
    EndDate: season.endDate,
    NumberedDays: season.numberedDays,
    ShrinkShortWeek: season.shrinkShortWeek,
    Archived: false
  }),
  [named(PARENT, ["Season", "Camp"])]: { Id: CAMP }
});

export const activityRows = (camp: Camp): Row[] =>
  camp.activities.map((a) =>
    row(
      "Activity",
      a.id,
      a.name,
      {
        Location: a.location,
        Length: a.length,
        TimesPerWeekMin: a.timesPerWeekMin,
        TimesPerWeekMax: a.timesPerWeekMax,
        NoWeeklyMax: a.noWeeklyMax,
        GroupsAtOnce: a.groupsAtOnce,
        NoGroupLimit: a.noGroupLimit,
        SameDivisionOnly: a.sameDivisionOnly,
        Priority: a.priority,
        EarlyWeekCount: a.earlyWeekCount,
        EarlyWeekByDay: a.earlyWeekByDay,
        Outdoor: a.outdoor,
        RainPlan: a.rainPlan,
        SortOrder: a.sortOrder
      },
      {
        Eligibilities: eligibilityRows(camp).filter(
          (one) =>
            one[named(FIELD, ["ActivityEligibility", "Activity"])] === a.id
        ),
        OffTimes: offTimeRows(camp, a.id),
        Leaders: camp.leaders
          .filter(({ activity }) => activity === a.id)
          .map((leader) => ({
            ...row("ActivityLeader", leader.id, null, {
              StaffMember: leader.staffMember
            }),
            [named(PARENT, ["ActivityLeader", "StaffMember"])]: {
              Id: leader.staffMember,
              Name: camp.staffMembers.find(
                ({ id }) => id === leader.staffMember
              )?.name
            }
          }))
      }
    )
  );

const offTimeRows = (camp: Camp, activity: string): Row[] =>
  camp.offTimes
    .filter((off) => off.activity === activity)
    .map((off) =>
      row("ActivityOffTime", off.id, null, {
        Day: off.day,
        TimeBlock: off.timeBlock
      })
    );

const eligibilityRows = (camp: Camp): Row[] =>
  camp.eligibilities.map((e) =>
    row("ActivityEligibility", e.id, null, {
      Activity: e.activity,
      Division: e.division,
      Group: e.group
    })
  );

export const locationRows = (camp: Camp): Row[] =>
  camp.locations.map((l) =>
    row("Location", l.id, l.name, {
      GroupsThatFit: l.groupsThatFit,
      Area: l.area,
      SortOrder: l.sortOrder
    })
  );

export const groupRow = (g: Camp["groups"][number]): Row =>
  row("Group", g.id, g.name, {
    Division: g.division,
    Availability: g.availability,
    SortOrder: g.sortOrder
  });

const timeBlockRows = (camp: Camp): Row[] =>
  camp.timeBlocks.map((b) =>
    row("TimeBlock", b.id, b.name, {
      Program: camp.program.id,
      StartTime: milliseconds(b.startTime),
      EndTime: milliseconds(b.endTime),
      PartOfDay: b.partOfDay,
      SortOrder: b.sortOrder
    })
  );

const daysOf = (days: readonly string[]): Row =>
  Object.fromEntries(WEEKDAYS.map((day) => [day, days.includes(day)]));

type SetTimeKind = "FixedActivity" | "RecurringActivity";
const listOf = (camp: Camp, kind: SetTimeKind) =>
  kind === "FixedActivity" ? camp.fixedActivities : camp.recurringActivities;

/** As Generate reads them: which there are, not when they meet (GeneratedInputs.readSetTime). */
const setTimeNames = (camp: Camp, kind: SetTimeKind): Row[] =>
  listOf(camp, kind).map((one) =>
    row(kind, one.id, one.name, {
      Location: one.location,
      SortOrder: one.sortOrder
    })
  );

/** Who a recurring activity or an elective set is for. None: everyone. */
const coverageRows = (
  camp: Camp,
  of: "recurringActivity" | "electiveSet",
  id: string
): Row[] =>
  camp.coverages
    .filter((one) => one[of] === id)
    .map((one) =>
      row("Coverage", one.id, null, {
        Division: one.division,
        Group: one.group
      })
    );

/** What a screen would say is unset, though the camp only didn't give it here. */
function timesOf<T extends { readonly id: string }>(
  times: readonly T[],
  { id, name }: { readonly id: string; readonly name: string }
): T {
  const found = times.find((one) => one.id === id);
  if (found === undefined) {
    throw new Error(`Nothing says when ${name} meets.`);
  }
  return found;
}

export const fixedRows = (camp: Camp): Row[] =>
  camp.fixedActivities.map((one) => {
    const times = timesOf(camp.fixedTimes, one);
    return row("FixedActivity", one.id, one.name, {
      Program: camp.program.id,
      TimeBlock: times.timeBlock,
      LastTimeBlock: times.lastTimeBlock,
      Length: times.length,
      EarlyDay: times.earlyDay,
      EarlyBlocks: times.earlyBlocks,
      Location: one.location,
      SortOrder: one.sortOrder
    });
  });

export const recurringRows = (camp: Camp): Row[] =>
  camp.recurringActivities.map((one) => {
    const times = timesOf(camp.recurringTimes, one);
    return row(
      "RecurringActivity",
      one.id,
      one.name,
      {
        Program: camp.program.id,
        TimeBlock: times.timeBlock,
        LastTimeBlock: times.lastTimeBlock,
        Length: times.length,
        ...daysOf(times.days),
        Location: one.location,
        SortOrder: one.sortOrder
      },
      { Coverages: coverageRows(camp, "recurringActivity", one.id) }
    );
  });

/** ElectiveMenus' sets and offerings. */
export const electiveRows = (camp: Camp): Row => ({
  sets: camp.electiveSets.map((one) => {
    const times = timesOf(camp.electiveTimes, one);
    return row(
      "ElectiveSet",
      one.id,
      one.name,
      {
        TimeBlock: times.timeBlock,
        LastTimeBlock: times.lastTimeBlock,
        ...daysOf(times.days)
      },
      { Coverages: coverageRows(camp, "electiveSet", one.id) }
    );
  }),
  offerings: camp.offerings.map((o) =>
    row("Offering", o.id, null, {
      ElectiveSet: o.electiveSet,
      Activity: o.activity,
      Seats: o.seats,
      NoSeatLimit: o.noSeatLimit,
      Proposed: o.proposed
    })
  )
});

export const scheduleRow = (one: Omit<Schedule, "revision">): Row =>
  row("Schedule", one.id, null, {
    Program: one.program,
    Week: one.week,
    Status: one.status,
    Origin: one.origin
  });

const exceptionRows = (camp: Camp): Row[] =>
  camp.weekExceptions.map((e) =>
    row("WeekException", e.id, null, {
      Week: camp.week.id,
      Activity: e.activity,
      Location: e.location,
      Group: e.group,
      FixedActivity: e.fixedActivity,
      RecurringActivity: e.recurringActivity
    })
  );

/** The setup's own part of SeasonSetupReader.SeasonSetup; other families give theirs. */
export const setupRows = (camp: Camp): Row => ({
  season: seasonRow(camp),
  weeks: [
    row("Week", camp.week.id, camp.week.name, {
      StartDate: camp.week.startDate,
      EndDate: camp.week.endDate
    })
  ],
  weekExceptions: exceptionRows(camp),
  programs: [
    {
      program: row(
        "Program",
        camp.program.id,
        camp.program.name,
        daysOf(camp.program.days)
      ),
      timeBlocks: timeBlockRows(camp),
      divisions: camp.divisions.map((d) => ({
        division: row("Division", d.id, d.name, {
          Program: camp.program.id,
          NoDivision: d.noDivision,
          SortOrder: d.sortOrder
        }),
        groups: camp.groups
          .filter(({ division }) => division === d.id)
          .map(groupRow)
      })),
      fixedActivities: fixedRows(camp),
      recurringActivities: recurringRows(camp)
    }
  ],
  locationTypes: [],
  locations: locationRows(camp),
  staff: camp.staffMembers.map((s) =>
    row("StaffMember", s.id, s.name, { SortOrder: s.sortOrder })
  ),
  activities: activityRows(camp)
});

/** `isGone`: whether the record is deleted. What was never one, an activity with no id, can't be. */
export const dayView = (
  day: Day,
  isGone: (id: string) => boolean = () => false
): Row => {
  const marked = <T extends { readonly id: string | null }>(one: T) => ({
    ...one,
    gone: one.id !== null && isGone(one.id)
  });
  return {
    dateValue: day.date,
    blocks: day.blocks.map(marked),
    groups: day.groups.map(marked),
    items: day.items.map(marked),
    rows: day.rows,
    locks: day.locks,
    rain: []
  };
};

/** The week's own part of GeneratedInputs.Inputs: what the engine and the screen read. */
export function weekInputs(camp: Week, draft: string | null): Row {
  const away = new Set(camp.weekExceptions.map(({ group }) => group));
  const { option, days, notes } = camp.schedule;
  return {
    programId: camp.program.id,
    weekId: camp.week.id,
    scheduleId: draft,
    // Opaque to the screen, which sends it back with the save.
    revision: camp.seen,
    option,
    days: days.map((day) => dayView(day)),
    notPlaced: [],
    // Groups away this week are left out, so the engine leaves their rows as they are.
    groups: camp.groups.filter(({ id }) => !away.has(id)).map(groupRow),
    timeBlocks: timeBlockRows(camp),
    activities: activityRows(camp),
    eligibilities: eligibilityRows(camp),
    locations: locationRows(camp),
    fixedActivities: setTimeNames(camp, "FixedActivity"),
    recurringActivities: setTimeNames(camp, "RecurringActivity"),
    weekExceptions: exceptionRows(camp),
    otherPrograms: [],
    engine: { notes: notes === null ? null : JSON.stringify(notes) }
  };
}

/** What the engine said about the week, as the records keep it; null when it isn't readable. */
export function notesFrom(text: unknown): Notes | null {
  try {
    const read = readAs(
      orNull(notesShape),
      typeof text === "string" ? JSON.parse(text) : null
    );
    return "answer" in read ? read.answer : null;
  } catch {
    return null;
  }
}

/** A GeneratedWeekSave's days as the records take them. The records' door checks every part. */
export function daysFrom(days: unknown): Change["days"] {
  return (Array.isArray(days) ? (days as Row[]) : []).map((day) => ({
    date: day["dateValue"],
    items: (day["items"] as Row[]).map(({ kind, id, name }) => ({
      kind,
      id: id ?? null,
      name
    })),
    rows: day["rows"]
  })) as unknown as Change["days"];
}

/** RootsTable.Glimpse: the built week's first day, its first groups across, time blocks down. */
export function glimpse(day: Day | undefined): Row | null {
  if (day === undefined) {
    return null;
  }
  const groups = day.groups.slice(0, 6);
  const cells = groups.map((_group, g) => {
    const row = (day.rows[g] ?? "").split(",");
    return row.map((_, b) => {
      let at = b;
      while (row[at] === "^") {
        at -= 1;
      }
      return {
        item: day.items[Number(row[at]) - 1],
        locked: (day.locks[g] ?? "").split(",")[b] === "1"
      };
    });
  });
  return {
    groups: groups.map(({ name }) => name),
    rows: day.blocks.slice(0, 8).map((block, b) => {
      const across = cells.map((row) => row[b]);
      const [first] = across;
      const same =
        first?.item?.kind === "F" &&
        across.every(
          (cell) =>
            cell?.item?.kind === "F" && cell.item.name === first.item?.name
        );
      return {
        startTime: block.startTime,
        fixed: same ? first.item?.name : null,
        cells: across.map((cell) => ({
          name: cell?.item?.name ?? "",
          locked: cell?.locked ?? false
        }))
      };
    })
  };
}
