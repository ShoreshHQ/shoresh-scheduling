/**
 * How a week opened from camp records becomes the core's `generate` request, and how the week it
 * answers becomes a save (docs/conversion/cloudflare.md, "What Generate reads, and where it is kept").
 *
 * The core says why a week is as it is in a second call, `writeWhy`. It is asked the same way about
 * a week just built and one opened later, so both say the same.
 */
import type {
  BuiltWeekSave,
  CampWeek,
  Day,
  DayCells,
  Notes,
  OpenedWeek
} from "./records.ts";

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
] as const;

/** Monday 0 to Sunday 6. */
function weekdayOf(date: string): number {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** "Monday", whatever the season calls its days. */
export function dayOfWeek(date: string): (typeof WEEKDAYS)[number] {
  return WEEKDAYS[weekdayOf(date)] ?? "Monday";
}

/**
 * The days the camp runs and its first day of the week, 1 Monday to 7 Sunday: the day after its
 * longest run of days off (WEEK-1.2); a camp that runs every day, the season's first day. No days
 * set is Monday to Friday. The rule isn't in the Rust core, which is told the answer: this is
 * `c/importEngine` campFirstDay and programDays, again, as Apex has its own.
 */
export function campDays(
  days: readonly string[],
  seasonStart: string
): { readonly count: number; readonly first: number } {
  const set = WEEKDAYS.map((name) => days.includes(name));
  const runs = set.includes(true) ? set : WEEKDAYS.map((_, i) => i < 5);
  const count = runs.filter(Boolean).length;
  if (count === 7) {
    return { count, first: weekdayOf(seasonStart) + 1 };
  }
  const daysOffBefore = (at: number): number => {
    let off = 0;
    while (runs[(at + 6 - off) % 7] === false) {
      off += 1;
    }
    return off;
  };
  const starts = runs
    .map((on, at) => ({ at, off: on ? daysOffBefore(at) : -1 }))
    .sort((a, b) => b.off - a.off || a.at - b.at);
  return { count, first: (starts[0]?.at ?? 0) + 1 };
}

/** A stored day as the core reads one. `placed`: an elective set, not one noted by name (register 64). */
function dayForCore(day: Day): object {
  return {
    dateValue: day.date,
    blocks: day.blocks,
    groups: day.groups,
    items: day.items.map((item) =>
      item.kind === "E" && item.id !== null ? { ...item, placed: true } : item
    ),
    rows: day.rows
  };
}

/** Every locked cell. */
function locksOf(
  days: readonly Day[]
): { date: string; groupId: string; blockId: string }[] {
  return days.flatMap((day) =>
    day.locks.flatMap((row, g) =>
      row.split(",").flatMap((cell, b) => {
        const group = day.groups[g];
        const block = day.blocks[b];
        return cell === "1" && group !== undefined && block !== undefined
          ? [{ date: day.date, groupId: group.id, blockId: block.id }]
          : [];
      })
    )
  );
}

/** The groups at camp this week, by id: in setup, and not away. */
export function groupsHere({
  groups,
  weekExceptions
}: CampWeek): ReadonlyMap<string, CampWeek["groups"][number]> {
  const away = new Set(weekExceptions.map(({ group }) => group));
  return new Map(
    groups.filter(({ id }) => !away.has(id)).map((one) => [one.id, one])
  );
}

/** Every cell but what is locked or set, or only the cells that are open. */
export type BuildMode = "full" | "fillOpen";

/** The week as it was imported, which a build is held to (GEN-8.19). */
export interface ImportedWeek {
  readonly name: string | null;
  readonly days: readonly Day[];
}

/** What the core calls a camp: the setup and the week's days as it reads them. */
export function campForCore(
  opened: CampWeek,
  option: number,
  mode: BuildMode = "full",
  imported?: ImportedWeek
): object {
  const { season, program, week, schedule } = opened;
  const { count, first } = campDays(program.days, season.startDate);
  const inWeek = <T extends { readonly activity: string }>(
    rows: readonly T[],
    activity: string
  ): T[] => rows.filter((row) => row.activity === activity);
  const staff = new Map(opened.staffMembers.map((one) => [one.id, one]));
  return {
    programId: program.id,
    weekId: week.id,
    option,
    mode,
    days: schedule.days.map(dayForCore),
    ...(imported && {
      imported: imported.days.map(dayForCore),
      importedName: imported.name
    }),
    locks: locksOf(schedule.days),
    // A group away this week is left out, so its row stays as it is.
    groups: [...groupsHere(opened).values()],
    timeBlocks: opened.timeBlocks,
    activities: opened.activities.map((activity) => ({
      ...activity,
      // Whose places an elective set's offering takes is read here, not from the list below.
      eligibilities: inWeek(opened.eligibilities, activity.id),
      offTimes: inWeek(opened.offTimes, activity.id),
      leaders: inWeek(opened.leaders, activity.id).map((leader) => ({
        ...leader,
        staffMember: staff.get(leader.staffMember) ?? null
      }))
    })),
    eligibilities: opened.eligibilities,
    locations: opened.locations,
    fixedActivities: opened.fixedActivities,
    recurringActivities: opened.recurringActivities,
    weekExceptions: opened.weekExceptions.map((off) => ({
      ...off,
      week: week.id
    })),
    electiveOfferings: opened.offerings,
    ...(opened.replacedDates.length > 0 && {
      replacedDates: opened.replacedDates
    }),
    programs: [
      {
        divisions: opened.divisions.map((division) => ({
          division: { id: division.id, noDivision: division.noDivision },
          groups: opened.groups
            .filter((group) => group.division === division.id)
            .map(({ id }) => ({ id }))
        }))
      }
    ],
    // Read refuses a season with other programs until their places can be read too.
    otherPrograms: [],
    firstDay: first,
    shortWeek: { campDays: count, shrink: season.shrinkShortWeek },
    ...(season.numberedDays && {
      dayNaming: { numbered: true, firstDay: first }
    }),
    campWords: opened.campWords.map((word) => ({ ...word, isCustom: true }))
  };
}

export function generateRequest(
  opened: CampWeek,
  option: number,
  mode?: BuildMode,
  imported?: ImportedWeek
): string {
  return JSON.stringify({
    call: "generate",
    camp: campForCore(opened, option, mode, imported)
  });
}

type NotedFloor = Notes["floor"];

/** The parts of the core's `generate` answer that are kept or handed back to it. */
export interface BuiltWeek {
  readonly days: readonly {
    readonly dateValue: string;
    readonly items: readonly {
      readonly kind: DayCells["items"][number]["kind"];
      readonly id?: string | null;
      readonly name: string;
    }[];
    readonly rows: readonly string[];
  }[];
  readonly openCells: readonly object[];
  readonly setupBlank: readonly object[];
  readonly floor: {
    readonly importedName: string | null;
    /** Null when the imported week wasn't compared. */
    readonly imported: number | null;
    readonly built: number;
    /** Said already, in the camp's words; null when there is nothing to say. */
    readonly reason: string | null;
  };
}

/** What the notes keep of a build's floor: its reason as a code, told as `c/engine` notesOf tells it. */
function floorOf({
  reason,
  importedName: name,
  built,
  imported
}: BuiltWeek["floor"]): NotedFloor {
  if (reason === null) {
    return null;
  }
  return imported === null
    ? { kind: "frame", name, built, imported }
    : { kind: "emptier", name, built, imported };
}

/** The core's `writeWhy` request. It takes the floor's code: a sentence doesn't compile here. */
function whyRequest(
  camp: object,
  week: object,
  locked: readonly string[],
  floor: NotedFloor
): string {
  return JSON.stringify({
    call: "writeWhy",
    camp,
    week,
    given: {
      locked,
      floor: floor && {
        reason: floor.kind,
        importedName: floor.name,
        built: floor.built,
        imported: floor.imported
      }
    }
  });
}

/**
 * The placements a build keeps as they are, as `writeWhy` takes them: the date, group and first time
 * block of each one with a locked cell, and of each one of a group away or no longer in setup.
 */
function keptOf(opened: CampWeek, days: readonly Day[]): string[] {
  const here = groupsHere(opened);
  const rowsLeft = days.flatMap((day) =>
    day.groups.flatMap((group, g) =>
      here.has(group.id)
        ? []
        : (day.rows[g] ?? "").split(",").flatMap((cell, b) => {
            const block = day.blocks[b];
            return cell === "" || cell === "^" || block === undefined
              ? []
              : [`${day.date}|${group.id}|${block.id}`];
          })
    )
  );
  const locked = locksOf(days).flatMap(({ date, groupId, blockId }) => {
    const day = days.find((one) => one.date === date);
    const g = day?.groups.findIndex(({ id }) => id === groupId) ?? -1;
    const cells = day?.rows[g]?.split(",") ?? [];
    let b = day?.blocks.findIndex(({ id }) => id === blockId) ?? -1;
    while (cells[b] === "^") {
      b -= 1;
    }
    const first = day?.blocks[b];
    return first === undefined || cells[b] === ""
      ? []
      : [`${date}|${groupId}|${first.id}`];
  });
  return [...new Set([...rowsLeft, ...locked])];
}

/** Asks why a week just built is as it is. Its answer's `notes` are kept with the week. */
export function whyOfBuilt(
  opened: CampWeek,
  option: number,
  built: BuiltWeek
): string {
  return whyRequest(
    campForCore(opened, option),
    {
      ...built,
      // Said by the names the week was opened with, as they will be when it is opened again.
      days: built.days.map((day, d) => ({
        ...day,
        blocks: opened.schedule.days[d]?.blocks,
        groups: opened.schedule.days[d]?.groups
      }))
    },
    keptOf(opened, opened.schedule.days),
    floorOf(built.floor)
  );
}

/** The same question about a built week opened from records. Its answer is null when setup stops it. */
export function whyOfKept(opened: CampWeek): string {
  const { days, notes, option } = opened.schedule;
  return whyRequest(
    campForCore(opened, option ?? 1),
    {
      days: days.map(dayForCore),
      openCells: (notes?.open ?? []).map(
        ([date, groupId, blockId, why, shortGroupId, shortActivityId]) => ({
          date,
          groupId,
          blockId,
          why,
          ...(shortGroupId !== undefined && { shortGroupId, shortActivityId })
        })
      ),
      setupBlank: (notes?.blank ?? []).map(([field, id]) => ({ field, id }))
    },
    keptOf(opened, days),
    notes?.floor ?? null
  );
}

/** The save of a built week, made from the week as it was opened. */
export function saveOf(
  opened: OpenedWeek,
  option: number,
  built: BuiltWeek,
  notes: Notes | null
): BuiltWeekSave {
  return {
    what: "builtWeek",
    season: opened.season.id,
    program: opened.program.id,
    week: opened.week.id,
    seen: opened.seen,
    option,
    days: built.days.map(({ dateValue, items, rows }) => ({
      date: dateValue,
      items: items.map(({ kind, id, name }) => ({
        kind,
        id: id ?? null,
        name
      })),
      rows: [...rows]
    })),
    notes
  };
}
