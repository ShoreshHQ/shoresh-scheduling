/**
 * The one translator between the camp's neutral records (screens/records/records.ts) and the records
 * today's screens read, whose names all come from `c/schema`. A blank field is left out, as
 * Salesforce leaves it out; a time is milliseconds since midnight, as Salesforce sends it.
 */
import { rainOn, type RainDays } from "./rain-marks.ts";
import { FIELD, PARENT } from "c/schema";
import type {
  BuiltWeekSave,
  Day,
  Notes
} from "../../../../screens/records/records.ts";
import { notes as notesShape } from "../../../../screens/records/records.ts";
import type { SeasonSetup } from "../../../../screens/records/setup.ts";
import { orNull, readAs } from "../../../../screens/records/shape.ts";
import { locksIn } from "../../../../screens/records/slots.ts";
import { asRecord, named, record, type Row } from "./fields.ts";
import type { LinkedChoice } from "./elective-rows.ts";
import type { Built, Week } from "./here.ts";
import type { FullSetup } from "./setup-rows.ts";

/** The records keep no camp of their own: a season's camp is this one. */
export const CAMP = "camp";

/** The status every season is in: what one starts with. No screen shows it, or sends another. */
export const SEASON_STATUS = "Planning";

export const seasonRow = (
  { season }: Pick<SeasonSetup, "season">,
  isArchived: boolean
): Row => ({
  ...asRecord("Season", season),
  ...record("Season", season.id, season.name, {
    Camp: CAMP,
    Status: SEASON_STATUS,
    Archived: isArchived
  }),
  [named(PARENT, "Season", "Camp")]: { Id: CAMP }
});

/** The lists a season's setup and one week's both have. */
interface Listed extends Pick<
  SeasonSetup,
  "eligibilities" | "offTimes" | "leaders"
> {
  readonly activities: readonly SeasonSetup["activities"][number][];
  readonly staffMembers: readonly SeasonSetup["staffMembers"][number][];
}

export const activityRows = (camp: Listed): Row[] =>
  camp.activities.map((a) =>
    asRecord("Activity", a, {
      Eligibilities: camp.eligibilities
        .filter(({ activity }) => activity === a.id)
        .map((one) => asRecord("ActivityEligibility", one)),
      OffTimes: camp.offTimes
        .filter(({ activity }) => activity === a.id)
        .map((one) => asRecord("ActivityOffTime", one)),
      Leaders: camp.leaders
        .filter(({ activity }) => activity === a.id)
        .map((leader) => ({
          ...asRecord("ActivityLeader", leader),
          [named(PARENT, "ActivityLeader", "StaffMember")]: {
            Id: leader.staffMember,
            Name: camp.staffMembers.find(({ id }) => id === leader.staffMember)
              ?.name
          }
        }))
    })
  );

/** Who a recurring activity or an elective set is for. None: everyone. */
const coverageRows = (
  camp: Pick<SeasonSetup, "whoRows">,
  of: "recurringActivity" | "electiveSet",
  id: string
): Row[] =>
  camp.whoRows
    .filter((one) => one[of] === id)
    .map((one) => asRecord("Coverage", one));

/** ElectiveMenus' sets and offerings. */
export const electiveRows = (camp: SeasonSetup): Row => ({
  sets: camp.electiveSets.map((one) =>
    asRecord("ElectiveSet", one, {
      Coverages: coverageRows(camp, "electiveSet", one.id)
    })
  ),
  offerings: camp.offerings.map((one) => asRecord("Offering", one))
});

export const linkedChoiceRows = (rows: readonly LinkedChoice[]): Row[] =>
  rows.map((one) =>
    asRecord("LinkedChoice", one, {
      // Salesforce gives each a record of its own; here each is known by what it says.
      Times: one.periods.map(({ weekday, timeBlock }) =>
        record("LinkedChoiceTime", `${one.id}-${weekday}-${timeBlock}`, null, {
          Weekday: weekday,
          TimeBlock: timeBlock
        })
      ),
      Coverages: one.divisions.map((division) =>
        record("Coverage", `${one.id}-${division}`, null, {
          Division: division
        })
      )
    })
  );

export const scheduleRow = (one: Built): Row =>
  record("Schedule", one.id, null, {
    Program: one.program,
    Week: one.week,
    Status: one.status,
    Origin: one.origin
  });

/** With when each meets, as setup's own screens read them. */
export const fixedRows = (rows: SeasonSetup["fixedActivities"]): Row[] =>
  rows.map((one) => asRecord("FixedActivity", one));
export const recurringRows = (
  camp: Pick<SeasonSetup, "whoRows">,
  rows: SeasonSetup["recurringActivities"]
): Row[] =>
  rows.map((one) =>
    asRecord("RecurringActivity", one, {
      Coverages: coverageRows(camp, "recurringActivity", one.id)
    })
  );

const exceptionRows = (
  rows: readonly SeasonSetup["weekExceptions"][number][]
): Row[] => rows.map((one) => asRecord("WeekException", one));

/** The setup's own part of SeasonSetupReader.SeasonSetup; other families give theirs. */
export const setupRows = (
  camp: FullSetup,
  isArchived: boolean,
  copiedFrom: { readonly id: string; readonly name: string } | null
): Row => ({
  season: {
    ...seasonRow(camp, isArchived),
    ...(copiedFrom !== null && {
      [named(FIELD, "Season", "CopiedFrom")]: copiedFrom.id,
      [named(PARENT, "Season", "CopiedFrom")]: {
        Id: copiedFrom.id,
        Name: copiedFrom.name
      }
    })
  },
  weeks: camp.weeks.map((one) => asRecord("Week", one)),
  weekExceptions: exceptionRows(camp.weekExceptions),
  programs: camp.programs.map((program) => {
    const its = <T extends { readonly program: string }>(
      rows: readonly T[]
    ): T[] => rows.filter((one) => one.program === program.id);
    return {
      program: asRecord("Program", program),
      timeBlocks: its(camp.timeBlocks).map((one) => asRecord("TimeBlock", one)),
      divisions: its(camp.divisions).map((d) => ({
        division: asRecord("Division", d),
        groups: camp.groups
          .filter(({ division }) => division === d.id)
          .map((one) => asRecord("Group", one))
      })),
      fixedActivities: fixedRows(its(camp.fixedActivities)),
      recurringActivities: recurringRows(camp, its(camp.recurringActivities))
    };
  }),
  locationTypes: camp.locationTypes.map((one) => asRecord("LocationType", one)),
  locations: camp.locations.map((one) => asRecord("Location", one)),
  staff: camp.staffMembers.map((one) => asRecord("StaffMember", one)),
  activities: activityRows(camp)
});

/** As Generate reads them: which there are, not when they meet (GeneratedInputs.readSetTime). */
const setTimeNames = (
  kind: "FixedActivity" | "RecurringActivity",
  rows: Week["fixedActivities"]
): Row[] =>
  rows.map((one) =>
    record(kind, one.id, one.name, {
      Location: one.location,
      SortOrder: one.sortOrder
    })
  );

/** `isGone`: whether the record is deleted. What was never one, an activity with no id, can't be. */
export const dayView = (
  day: Day,
  isGone: (id: string) => boolean,
  rain: RainDays = []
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
    rain: rainOn(rain, day.date)
  };
};

/** Whether a record a saved day names is deleted from this setup since. */
export function goneFrom(setup: object): (id: string) => boolean {
  const there = new Set(
    Object.values(setup)
      .filter(Array.isArray)
      .flat()
      .map((row: { readonly id?: string }) => row.id)
  );
  return (id) => !there.has(id);
}

/** The week's own part of GeneratedInputs.Inputs: what the engine and the screen read. */
export function weekInputs(
  camp: Week,
  draft: string | null,
  notPlaced: readonly string[]
): Row {
  const away = new Set(camp.weekExceptions.map(({ group }) => group));
  const { option, days, notes } = camp.schedule;
  const isGone = goneFrom(camp);
  return {
    programId: camp.program.id,
    weekId: camp.week.id,
    scheduleId: draft,
    // Opaque to the screen, which sends it back with the save.
    revision: camp.seen,
    option,
    days: days.map((day) => dayView(day, isGone, camp.rain)),
    notPlaced,
    // Groups away this week are left out, so the engine leaves their rows as they are.
    groups: camp.groups
      .filter(({ id }) => !away.has(id))
      .map((one) => asRecord("Group", one)),
    timeBlocks: camp.timeBlocks.map((one) =>
      asRecord("TimeBlock", { ...one, program: camp.program.id })
    ),
    activities: activityRows(camp),
    eligibilities: camp.eligibilities.map((one) =>
      asRecord("ActivityEligibility", one)
    ),
    locations: camp.locations.map((one) => asRecord("Location", one)),
    fixedActivities: setTimeNames("FixedActivity", camp.fixedActivities),
    recurringActivities: setTimeNames(
      "RecurringActivity",
      camp.recurringActivities
    ),
    weekExceptions: camp.weekExceptions.map((one) =>
      asRecord("WeekException", { ...one, week: camp.week.id })
    ),
    otherPrograms: camp.otherPrograms.map(({ date, ...use }) => ({
      ...use,
      dateValue: date
    })),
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
export function daysFrom(days: unknown): BuiltWeekSave["days"] {
  return (Array.isArray(days) ? (days as Row[]) : []).map((day) => ({
    date: day["dateValue"],
    items: (day["items"] as Row[]).map(({ kind, id, name }) => ({
      kind,
      id: id ?? null,
      name
    })),
    rows: day["rows"]
  })) as unknown as BuiltWeekSave["days"];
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
        locked: locksIn(day, g)[b] === true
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
