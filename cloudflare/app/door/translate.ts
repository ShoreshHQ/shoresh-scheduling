/**
 * The one translator between the camp's neutral records (screens/records/records.ts) and the records
 * today's screens read, whose names all come from `c/schema`. A blank field is left out, as
 * Salesforce leaves it out; a time is milliseconds since midnight, as Salesforce sends it.
 */
import { CHILDREN, FIELD, PARENT } from "c/schema";
import type {
  CampWeek,
  Change,
  Day,
  Notes
} from "../../../screens/records/records.ts";
import { notes as notesShape } from "../../../screens/records/records.ts";
import { orNull, readAs } from "../../../screens/records/shape.ts";

type Row = Readonly<Record<string, unknown>>;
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

export const seasonRow = ({ season }: CampWeek): Row => ({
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

const activityRows = (camp: CampWeek): Row[] =>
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

interface OffTime {
  readonly id: string;
  readonly day: string | null;
  readonly timeBlock: string | null;
}
/**
 * Today's screens and engine know a time block on a day only, so a whole day off is that day's every
 * time block, and a time block off is that block on every day.
 */
const offTimeRows = (camp: CampWeek, activity: string): Row[] =>
  camp.offTimes
    .filter((off) => off.activity === activity)
    .flatMap((off: OffTime) =>
      (off.day === null ? WEEKDAYS : [off.day]).flatMap((day) =>
        (off.timeBlock === null
          ? camp.timeBlocks.map(({ id }) => id)
          : [off.timeBlock]
        ).map((block) =>
          row("ActivityOffTime", `${off.id}-${day}-${block}`, null, {
            Day: day,
            TimeBlock: block
          })
        )
      )
    );

const eligibilityRows = (camp: CampWeek): Row[] =>
  camp.eligibilities.map((e) =>
    row("ActivityEligibility", e.id, null, {
      Activity: e.activity,
      Division: e.division,
      Group: e.group
    })
  );

const locationRows = (camp: CampWeek): Row[] =>
  camp.locations.map((l) =>
    row("Location", l.id, l.name, {
      GroupsThatFit: l.groupsThatFit,
      Area: l.area,
      SortOrder: l.sortOrder
    })
  );

const groupRow = (g: CampWeek["groups"][number]): Row =>
  row("Group", g.id, g.name, {
    Division: g.division,
    Availability: g.availability,
    SortOrder: g.sortOrder
  });

const timeBlockRows = (camp: CampWeek): Row[] =>
  camp.timeBlocks.map((b) =>
    row("TimeBlock", b.id, b.name, {
      Program: camp.program.id,
      StartTime: milliseconds(b.startTime),
      EndTime: milliseconds(b.endTime),
      PartOfDay: b.partOfDay,
      SortOrder: b.sortOrder
    })
  );

/** When these meet isn't in the camp's records yet, so it isn't said (records.ts). */
const setTimeRows = (
  camp: CampWeek,
  kind: "FixedActivity" | "RecurringActivity"
): Row[] =>
  (kind === "FixedActivity"
    ? camp.fixedActivities
    : camp.recurringActivities
  ).map((one) =>
    row(kind, one.id, one.name, {
      Program: camp.program.id,
      Location: one.location,
      SortOrder: one.sortOrder
    })
  );

const exceptionRows = (camp: CampWeek): Row[] =>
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

/** SeasonSetupReader.SeasonSetup. `draft`: the week's Generated draft, once it is built. */
export function seasonSetup(
  camp: CampWeek,
  draft: string | null,
  labels: readonly Row[]
): Row {
  const days = Object.fromEntries(
    WEEKDAYS.map((day) => [day, camp.program.days.includes(day)])
  );
  return {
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
        program: row("Program", camp.program.id, camp.program.name, days),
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
        fixedActivities: setTimeRows(camp, "FixedActivity"),
        recurringActivities: setTimeRows(camp, "RecurringActivity")
      }
    ],
    locationTypes: [],
    locations: locationRows(camp),
    staff: camp.staffMembers.map((s) =>
      row("StaffMember", s.id, s.name, { SortOrder: s.sortOrder })
    ),
    activities: activityRows(camp),
    schedules:
      draft === null
        ? []
        : [
            row("Schedule", draft, null, {
              Program: camp.program.id,
              Week: camp.week.id,
              Status: "Draft",
              Origin: "Generated"
            })
          ],
    labels,
    lastImport: null,
    lastFromOutside: [],
    failedSends: [],
    guesses: [],
    special: { specialDays: [], specialEvents: [], briefs: [] },
    electives: {
      sets: camp.electiveSets.map((s) => row("ElectiveSet", s.id, s.name, {})),
      offerings: camp.offerings.map((o) =>
        row("Offering", o.id, null, {
          ElectiveSet: o.electiveSet,
          Activity: o.activity,
          Seats: o.seats,
          NoSeatLimit: o.noSeatLimit,
          Proposed: o.proposed
        })
      ),
      linkedChoices: []
    }
  };
}

const dayView = (day: Day): Row => ({
  dateValue: day.date,
  blocks: day.blocks.map((block) => ({ ...block, gone: false })),
  groups: day.groups.map((group) => ({ ...group, gone: false })),
  items: day.items.map((item) => ({ ...item, gone: false })),
  rows: day.rows,
  locks: day.locks,
  rain: []
});

/** GeneratedInputs.Inputs: the week as the engine and the screen read it. */
export function weekInputs(
  camp: CampWeek & { readonly seen: string },
  draft: string | null
): Row {
  const away = new Set(camp.weekExceptions.map(({ group }) => group));
  const { option, days, notes } = camp.schedule;
  return {
    programId: camp.program.id,
    weekId: camp.week.id,
    scheduleId: draft,
    // Opaque to the screen, which sends it back with the save.
    revision: camp.seen,
    option,
    days: days.map(dayView),
    notPlaced: [],
    // Groups away this week are left out, so the engine leaves their rows as they are.
    groups: camp.groups.filter(({ id }) => !away.has(id)).map(groupRow),
    timeBlocks: timeBlockRows(camp),
    activities: activityRows(camp),
    eligibilities: eligibilityRows(camp),
    locations: locationRows(camp),
    fixedActivities: setTimeRows(camp, "FixedActivity"),
    recurringActivities: setTimeRows(camp, "RecurringActivity"),
    weekExceptions: exceptionRows(camp),
    otherPrograms: [],
    published: null,
    specials: { days: [] },
    engine: {
      imported: null,
      notes: notes === null ? null : JSON.stringify(notes)
    }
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
