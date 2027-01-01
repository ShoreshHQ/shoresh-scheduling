/**
 * A made-up camp of a real size, from the short tables its own file has (small.ts, medium.ts): what a
 * camp director would say of it, row by row. What a table leaves out is worked out here, so a number is
 * changed in one place. Every name is invented.
 */
import type { Plan } from "../../../screens/records/plan.ts";
import type { Day, Item } from "../../../screens/records/records.ts";
import type {
  KeptCamp,
  KeptWeek
} from "../../../screens/records/setup-in-memory.ts";
import type { SeasonSetup } from "../../../screens/records/setup.ts";
import type {
  CamperChoices,
  ElectiveRun
} from "../door/shared/elective-rows.ts";
import type { campFile, KeptRow } from "../door/shared/kept.ts";
import { draftOf } from "../door/shared/schedules.ts";
import type { Of } from "../../../screens/records/shape.ts";

/** How many campers are in a bunk. Change it here: every camp of a real size follows. */
export const CAMPERS_PER_BUNK = 14;
/** How many weeks every camp runs, one after another. */
export const WEEKS = 8;
/** The first one's Monday. */
const FIRST_MONDAY = "2026-06-22";

/** The one camp in a tab, as door/shared/translate.ts has it (it can't be read outside the page). */
const CAMP = "camp";
const PROGRAM = "program";
const SEASON = "season";
const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday"
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface ActivityTable {
  /** Where; none: anywhere. */
  readonly at: string | null;
  /** The fewest and the most times a week. */
  readonly week: readonly [number, number];
  /** How many bunks at once. */
  readonly bunks: number;
  /** The divisions it is for; none said: everyone. */
  readonly for?: readonly string[];
  /** What is done instead in the rain; so it is outdoors. */
  readonly inRain?: string;
  readonly priority?: "High" | "Low";
  readonly oneDivisionAtOnce?: true;
  readonly led?: readonly string[];
  /** When it doesn't run. */
  readonly notOn?: readonly (readonly [Weekday, string])[];
}

/** A special day: it takes the place of a day, and has a schedule of its own, as a director fills one in. */
export interface SpecialDayTable {
  readonly notes?: string;
  /** The days it takes the place of: the week's number from 1, and the day. */
  readonly on: readonly (readonly [number, Weekday])[];
  /**
   * What each period holds, by its name: one thing for every bunk, or one for each division in the order
   * the camp lists them. A period left out is the camp's every-day activity there, which every day has.
   */
  readonly plan: Readonly<Record<string, string | readonly string[]>>;
}

/** A special event: a trip for some divisions, on part of a day. */
export interface SpecialEventTable {
  readonly notes?: string;
  /** Where it was put: the week's number from 1, the day, its first and last period, and who goes. */
  readonly on: readonly (readonly [
    number,
    Weekday,
    string,
    string,
    readonly string[]
  ])[];
}

/** What a trip's notice says, where both camps go to the same place. */
export const TRIP_NOTES = {
  "Farm Trip":
    "Buses leave at 9:30 and are back for lunch. Closed shoes and a water bottle.",
  "Museum Trip": "Buses leave after lunch and bring everyone back for pick-up.",
  "Bowling Trip": "Back for lunch. Socks are needed for the shoes there.",
  "Zoo Trip":
    "Buses leave at 9:30 and are back for lunch. A hat and a water bottle.",
  "Mini Golf Trip":
    "Buses leave after lunch and bring everyone back for pick-up."
} as const;

export interface CampTable {
  readonly name: string;
  readonly divisions: Readonly<Record<string, readonly string[]>>;
  /** Name, start and end; the afternoon begins with the first at noon or later. */
  readonly day: readonly (readonly [string, string, string])[];
  /** How many bunks fit, and the part of camp it is in when that is a walk from the rest. */
  readonly locations: Readonly<Record<string, readonly [number, string?]>>;
  readonly activities: Readonly<Record<string, ActivityTable>>;
  /** Every day, in this period. */
  readonly everyDay: Readonly<
    Record<string, { readonly in: string; readonly at: string | null }>
  >;
  readonly someDays: Readonly<
    Record<
      string,
      {
        readonly in: string;
        readonly at: string | null;
        readonly on: readonly Weekday[];
        readonly for?: readonly string[];
      }
    >
  >;
  readonly electives?: {
    readonly name: string;
    readonly in: string;
    readonly on: readonly Weekday[];
    /** Each activity offered to every division it is for, the most wanted first, and its seats for each division: they choose apart. */
    readonly seats: Readonly<Record<string, number>>;
  };
  /**
   * What is off in one week, by its number from 1: an activity, a location, or a bunk that is away. No
   * elective, nor its location: campers have chosen it.
   */
  readonly off: readonly (readonly [number, string])[];
  /** Weeks with a day or more fewer, by their number: the last day they have. */
  readonly shortWeeks: Readonly<Record<number, Weekday>>;
  /** Each takes the place of a day, so the activities in its plan are not in any other day. */
  readonly specialDays?: Readonly<Record<string, SpecialDayTable>>;
  /** The activities the divisions take turns at on a special day: each is for the largest division at once. */
  readonly stations?: readonly string[];
  /**
   * Trips. A week holds an event only once someone has put it there, so the file keeps each week it is on
   * as started, with the event locked in its cells, and a week with none is laid down from setup as ever.
   */
  readonly specialEvents?: Readonly<Record<string, SpecialEventTable>>;
}

const FIRST_NAMES =
  "Pickle Biscuit Noodle Waffle Pumpkin Button Maple Pepper Sprout Doodle Clover Marble Bubbles Ziggy Pebble Tater Muffin Juniper Whisker Cricket Bramble Dumpling".split(
    " "
  );
const LAST_NAMES =
  "Moonbeam Whirligig Tumbleweed Snickerdoodle Thistledown Puddlejump Starwhistle Bumblewick Fiddlesticks Marshmallow Honeydew Jellybean Kettledrum Larkspur Merryweather Nutmeg Quackenbush Rumblebuck Sugarplum Wigglesworth Applejack Butterbean Cloudberry".split(
    " "
  );
/** No two campers of a camp have one name: there are 22 and 23, which share no factor. */
const nameOf = (n: number): string =>
  `${FIRST_NAMES[n % FIRST_NAMES.length] ?? ""} ${LAST_NAMES[n % LAST_NAMES.length] ?? ""}`;

const plus = (monday: string, days: number): string => {
  const at = new Date(`${monday}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
};
const idFor = (kind: string, name: string): string =>
  `${kind}-${name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;

/** The id of what a table names; a name that isn't in it stops the build. */
function idsIn(kind: string, table: object): (name: string) => string {
  const names = new Set(Object.keys(table));
  return (name) => {
    if (!names.has(name)) {
      throw new Error(`No ${kind} is called ${name}.`);
    }
    return idFor(kind, name);
  };
}
const ordered = (at: number): { readonly sortOrder: number } => ({
  sortOrder: at + 1
});

function baseSetupOf(table: CampTable): SeasonSetup {
  const divisionId = idsIn("division", table.divisions);
  const locationId = idsIn("location", table.locations);
  const activityId = idsIn("activity", table.activities);
  const blockId = idsIn(
    "period",
    Object.fromEntries(table.day.map(([name]) => [name, null]))
  );
  const place = (name: string | null): string | null =>
    name === null ? null : locationId(name);
  const activities = Object.entries(table.activities);
  const bunks = Object.values(table.divisions).flat();
  const leaders = [...new Set(activities.flatMap(([, { led = [] }]) => led))];
  const weeks = Array.from({ length: WEEKS }, (_, at) => {
    const monday = plus(FIRST_MONDAY, 7 * at);
    const last = table.shortWeeks[at + 1] ?? "Friday";
    return {
      id: `week-${String(at + 1)}`,
      name: `Week ${String(at + 1)}`,
      startDate: monday,
      endDate: plus(monday, WEEKDAYS.indexOf(last)),
      ...ordered(at)
    };
  });
  const { electives } = table;
  const set =
    electives === undefined ? null : idFor("electives", electives.name);
  const who = (recurringActivity: string, divisions: readonly string[]) =>
    divisions.map((name) => ({
      recurringActivity,
      electiveSet: null,
      id: `who-${recurringActivity}-${divisionId(name)}`,
      division: divisionId(name),
      group: null
    }));
  return {
    season: {
      id: SEASON,
      name: "Summer 2026",
      startDate: weeks[0]?.startDate ?? "",
      endDate: weeks.at(-1)?.endDate ?? "",
      numberedDays: false,
      shrinkShortWeek: true
    },
    campWords: [],
    programs: [
      { id: PROGRAM, name: "Day Camp", days: [...WEEKDAYS], sortOrder: null }
    ],
    weeks,
    divisions: Object.keys(table.divisions).map((name, at) => ({
      id: divisionId(name),
      name,
      noDivision: false,
      program: PROGRAM,
      ...ordered(at)
    })),
    groups: Object.entries(table.divisions)
      .flatMap(([division, bunks]) => bunks.map((name) => ({ division, name })))
      .map(({ division, name }, at) => ({
        id: idFor("bunk", name),
        name,
        division: divisionId(division),
        availability: "AllDay" as const,
        ...ordered(at)
      })),
    timeBlocks: table.day.map(([name, startTime, endTime], at) => ({
      id: blockId(name),
      name,
      startTime,
      endTime,
      partOfDay:
        startTime < "12:00" ? ("Morning" as const) : ("Afternoon" as const),
      program: PROGRAM,
      ...ordered(at)
    })),
    locations: Object.entries(table.locations).map(
      ([name, [groupsThatFit, area = null]], at) => ({
        id: locationId(name),
        name,
        groupsThatFit,
        area,
        ...ordered(at)
      })
    ),
    activities: activities.map(([name, one], at) => ({
      id: activityId(name),
      name,
      location: place(one.at),
      length: 1,
      timesPerWeekMin: one.week[0],
      timesPerWeekMax: one.week[1],
      noWeeklyMax: false,
      groupsAtOnce: one.bunks,
      noGroupLimit: false,
      sameDivisionOnly: one.oneDivisionAtOnce ?? false,
      priority: one.priority ?? null,
      earlyWeekCount: null,
      earlyWeekByDay: null,
      outdoor: one.inRain !== undefined,
      rainPlan: one.inRain === undefined ? null : activityId(one.inRain),
      ...ordered(at)
    })),
    eligibilities: activities.flatMap(([name, one]) =>
      (one.for ?? []).map((division) => ({
        id: `for-${activityId(name)}-${divisionId(division)}`,
        activity: activityId(name),
        division: divisionId(division),
        group: null
      }))
    ),
    offTimes: activities.flatMap(([name, { notOn = [] }]) =>
      notOn.map(([day, period]) => ({
        id: `off-${activityId(name)}-${day}-${blockId(period)}`,
        activity: activityId(name),
        day,
        timeBlock: blockId(period)
      }))
    ),
    staffMembers: leaders.map((name, at) => ({
      id: idFor("staff", name),
      name,
      ...ordered(at)
    })),
    leaders: activities.flatMap(([name, { led = [] }]) =>
      led.map((leader) => ({
        id: `leads-${idFor("staff", leader)}-${activityId(name)}`,
        activity: activityId(name),
        staffMember: idFor("staff", leader)
      }))
    ),
    fixedActivities: Object.entries(table.everyDay).map(([name, one], at) => ({
      id: idFor("fixed", name),
      name,
      location: place(one.at),
      program: PROGRAM,
      timeBlock: blockId(one.in),
      lastTimeBlock: blockId(one.in),
      length: 1,
      earlyBlocks: null,
      earlyDay: null,
      ...ordered(at)
    })),
    recurringActivities: Object.entries(table.someDays).map(
      ([name, one], at) => ({
        id: idFor("recurring", name),
        name,
        location: place(one.at),
        program: PROGRAM,
        timeBlock: blockId(one.in),
        lastTimeBlock: blockId(one.in),
        length: 1,
        days: [...one.on],
        ...ordered(at)
      })
    ),
    electiveSets:
      electives === undefined || set === null
        ? []
        : [
            {
              id: set,
              name: electives.name,
              timeBlock: blockId(electives.in),
              lastTimeBlock: null,
              days: [...electives.on]
            }
          ],
    offerings:
      set === null
        ? []
        : Object.entries(electives?.seats ?? {}).map(([name, seats]) => ({
            id: `offered-${activityId(name)}`,
            electiveSet: set,
            activity: activityId(name),
            proposed: false,
            seats,
            noSeatLimit: false,
            minimumToRun: null
          })),
    whoRows: Object.entries(table.someDays).flatMap(([name, one]) =>
      who(idFor("recurring", name), one.for ?? [])
    ),
    weekExceptions: table.off.map(([week, name], at) => ({
      id: `off-in-week-${String(at + 1)}`,
      activity: name in table.activities ? activityId(name) : null,
      location: name in table.locations ? locationId(name) : null,
      group: bunks.includes(name) ? idFor("bunk", name) : null,
      fixedActivity: null,
      recurringActivity: null,
      week: `week-${String(week)}`
    })),
    specialDays: [],
    specialEvents: [],
    specialDates: []
  };
}

type Specials = Pick<
  SeasonSetup,
  "specialDays" | "specialEvents" | "specialDates"
>;

/** The camp's days, the weekday's date in a week, or why the week hasn't it. */
function dateIn(
  week: SeasonSetup["weeks"][number],
  day: Weekday,
  what: string
): string {
  const date = plus(week.startDate, WEEKDAYS.indexOf(day));
  if (date > week.endDate) {
    throw new Error(`${what}: ${week.name} has no ${day}.`);
  }
  return date;
}

/** The week of that number, or a stop. */
function weekNumbered(
  setup: SeasonSetup,
  number: number,
  what: string
): SeasonSetup["weeks"][number] {
  const week = setup.weeks[number - 1];
  if (week === undefined) {
    throw new Error(`${what}: there is no Week ${String(number)}.`);
  }
  return week;
}

/** The blocks and the bunks a day's schedule is laid over: the camp's, as setup holds them. */
function framesOf(setup: SeasonSetup): Pick<Plan, "blocks" | "groups"> {
  return {
    blocks: setup.timeBlocks.map(({ id, name, startTime, endTime }) => ({
      id,
      name,
      startTime,
      endTime
    })),
    groups: setup.groups.map(({ id, name }) => ({ id, name }))
  };
}

/** Each special day, its schedule filled in, and the days it takes the place of. */
function specialDaysOf(table: CampTable, setup: SeasonSetup): Specials {
  const bunks = setup.groups;
  const divisions = Object.keys(table.divisions);
  const itemOf = (name: string, what: string): Item => {
    if (name in table.everyDay) {
      return { kind: "F", id: idFor("fixed", name), name };
    }
    if (name in table.activities) {
      return { kind: "A", id: idFor("activity", name), name };
    }
    throw new Error(
      `${what}: no activity or every-day activity is called ${name}.`
    );
  };
  const specialDays: SeasonSetup["specialDays"] = [];
  const specialDates: SeasonSetup["specialDates"] = [];
  Object.entries(table.specialDays ?? {}).forEach(([name, one], at) => {
    const id = idFor("special-day", name);
    const items: Item[] = [];
    const numberOf = (item: Item): string => {
      const found = items.findIndex(
        (held) => held.kind === item.kind && held.id === item.id
      );
      return String(found === -1 ? items.push(item) : found + 1);
    };
    const by = (period: string, division: string): string => {
      const said = one.plan[period];
      const ours = divisions.indexOf(division);
      const thing =
        typeof said === "string"
          ? said
          : said === undefined
            ? Object.entries(table.everyDay).find(
                ([, { in: when }]) => when === period
              )?.[0]
            : said[ours];
      if (thing === undefined) {
        throw new Error(
          `${name}: nothing is said for ${period} of ${division}.`
        );
      }
      return numberOf(itemOf(thing, name));
    };
    for (const period of Object.keys(one.plan)) {
      if (!table.day.some(([called]) => called === period)) {
        throw new Error(`${name}: the day has no ${period}.`);
      }
    }
    const rows = bunks.map((bunk) => {
      const division = setup.divisions.find(
        ({ id: of }) => of === bunk.division
      );
      return table.day
        .map(([period]) => by(period, division?.name ?? ""))
        .join(",");
    });
    const plan: Plan = {
      revision: 1,
      ...framesOf(setup),
      items,
      rows
    };
    specialDays.push({
      id,
      name,
      notes: one.notes ?? null,
      plan,
      ...ordered(at)
    });
    for (const [number, day] of one.on) {
      const week = weekNumbered(setup, number, name);
      dateIn(week, day, name);
      specialDates.push({
        id: `date-${id}-${week.id}-${day.toLowerCase()}`,
        week: week.id,
        day,
        specialDay: id,
        specialEvent: null
      });
    }
  });
  return { specialDays, specialEvents: [], specialDates };
}

/** The trips as rows to put on a week: the events themselves, and nothing yet says where. */
function specialEventsOf(table: CampTable): SeasonSetup["specialEvents"] {
  return Object.entries(table.specialEvents ?? {}).map(([name, one], at) => ({
    id: idFor("special-event", name),
    name,
    notes: one.notes ?? null,
    plan: null,
    location: null,
    ...ordered(at)
  }));
}

/**
 * The weeks that have a trip, as started: each trip locked over the periods it is for, in the bunks of the
 * divisions that go, as a director who put it there by hand leaves it. A week no one has built or changed
 * is laid down from setup, and what was locked in the file goes back in its place (door/shared/start-week.ts).
 * A visitor does not see it until they press Generate: Generated Schedule shows a started week as having
 * no draft ("Generate a schedule"), and Manual Build's "Start blank week" starts without the trip. Generate
 * keeps the locked trip and builds round it (GEN-2.2). Rev 0: the week is not built, and none is kept as one.
 */
function tripWeeksOf(table: CampTable, setup: SeasonSetup): KeptWeek[] {
  const events = Object.entries(table.specialEvents ?? {});
  const weeks = new Map<string, Map<string, Day>>();
  for (const [name, one] of events) {
    const event: Item = { kind: "S", id: idFor("special-event", name), name };
    for (const [number, day, from, to, going] of one.on) {
      const week = weekNumbered(setup, number, name);
      const date = dateIn(week, day, name);
      const first = table.day.findIndex(([called]) => called === from);
      const last = table.day.findIndex(([called]) => called === to);
      if (first === -1 || last < first) {
        throw new Error(`${name}: ${from} to ${to} is not part of a day.`);
      }
      const days = weeks.get(week.id) ?? new Map<string, Day>();
      weeks.set(week.id, days);
      const held = days.get(date) ?? {
        date,
        ...framesOf(setup),
        items: [],
        rows: setup.groups.map(() => table.day.map(() => "").join(",")),
        locks: setup.groups.map(() => table.day.map(() => "").join(","))
      };
      const items = [...held.items];
      const at = String(items.push(event));
      const goes = going.map((division) => {
        if (!(division in table.divisions)) {
          throw new Error(`${name}: no division is called ${division}.`);
        }
        return idFor("division", division);
      });
      const rows = [...held.rows];
      const locks = [...held.locks];
      setup.groups.forEach(({ division }, g) => {
        if (!goes.includes(division)) {
          return;
        }
        const cells = (rows[g] ?? "").split(",");
        const locked = (locks[g] ?? "").split(",");
        for (let b = first; b <= last; b++) {
          if (cells[b] !== "") {
            throw new Error(
              `${name}: ${table.day[b]?.[0] ?? ""} is taken that day.`
            );
          }
          const [period = "", start = "", end = ""] = table.day[b] ?? [];
          if (
            Object.values(table.everyDay).some(
              ({ in: when }) => when === period
            ) ||
            Object.values(table.someDays).some(
              ({ in: when, on }) => when === period && on.includes(day)
            ) ||
            (table.electives?.in === period && table.electives.on.includes(day))
          ) {
            throw new Error(
              `${name}: ${period} (${start} to ${end}) is already held that day.`
            );
          }
          cells[b] = b === first ? at : "^";
          locked[b] = "1";
        }
        rows[g] = cells.join(",");
        locks[g] = locked.join(",");
      });
      days.set(date, { ...held, items, rows, locks });
    }
  }
  return setup.weeks.flatMap(({ id }) => {
    const days = weeks.get(id);
    return days === undefined
      ? []
      : [
          {
            season: SEASON,
            program: PROGRAM,
            week: id,
            rev: 0,
            option: null,
            notes: null,
            days: [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
          }
        ];
  });
}

function setupOf(table: CampTable): SeasonSetup {
  const base = baseSetupOf(table);
  return {
    ...base,
    ...specialDaysOf(table, base),
    specialEvents: specialEventsOf(table)
  };
}

/** When the choices came: the same in every build. */
const CHOSEN_AT = "2026-06-22T14:00:00.000Z";
/** Every camper makes this many choices, from the fewest to the most. */
const CHOICES_EACH = { fewest: 3, most: 5 } as const;
/** What a few campers wrote beside their choices, by the camper's place in the list. */
const COMMENTS: Readonly<Record<number, string>> = {
  4: "Hopes to paint a mural.",
  130: "Anything with a ball, please!",
  251: "Wants to try something new."
};

/** Every camper who chooses, and their choices for every week they are at camp, best first, seats still to assign. */
function choicesOf(
  { electives, activities: tables }: CampTable,
  {
    season,
    weeks,
    groups,
    divisions,
    activities,
    electiveSets,
    weekExceptions
  }: SeasonSetup
): KeptRow[] {
  const [set] = electiveSets;
  if (electives === undefined || set === undefined) {
    return [];
  }
  const offeredTo = (division: string): string[] =>
    Object.keys(electives.seats).filter(
      (name) => tables[name]?.for?.includes(division) ?? true
    );
  const nameToId = new Map(activities.map(({ id, name }) => [name, id]));
  const divisionName = new Map(divisions.map(({ id, name }) => [id, name]));
  const campers = groups
    .flatMap(({ id: group, division }) =>
      Array.from({ length: CAMPERS_PER_BUNK }, () => ({
        group,
        offered: offeredTo(divisionName.get(division) ?? "")
      }))
    )
    .map((one, n, all) => ({
      ...one,
      n,
      id: `camper-${String(n + 1).padStart(3, "0")}`,
      // The last to join isn't in a bunk yet.
      group: n === all.length - 1 ? null : one.group
    }));
  const isAway = (bunk: string | null, week: string): boolean =>
    bunk !== null &&
    weekExceptions.some((off) => off.group === bunk && off.week === week);
  const runOf = (week: string): string => `run-${week}`;
  return [
    ...campers.map(({ n, id }): KeptRow => ({
      kind: "campers",
      id,
      row: {
        id,
        season: season.id,
        name: nameOf(n),
        camperNumber: String(1001 + n),
        comment: COMMENTS[n] ?? null,
        withdrawn: false
      }
    })),
    ...weeks.map(({ id: week, name }): KeptRow => {
      const run: ElectiveRun = {
        id: runOf(week),
        season: season.id,
        name: `${set.name} · ${name}`,
        electiveSet: set.id,
        week,
        schedule: draftOf(PROGRAM, week),
        status: "Committed",
        revision: 1,
        createdAt: CHOSEN_AT,
        sourceFile: null,
        sourceFingerprint: null,
        timesFingerprint: null,
        dropped: [],
        finalSchedule: null,
        finalizedAt: null,
        newVersionOf: null
      };
      return { kind: "electiveRuns", id: run.id, row: run };
    }),
    ...weeks.flatMap(({ id: week }, w) =>
      campers
        .filter(({ group }) => !isAway(group, week))
        .map(({ n, group, offered, id: camper }): KeptRow => {
          const choices = wantedBy(n, w, offered).map(
            (name, at): CamperChoices["choices"][number] => ({
              n: name,
              a: nameToId.get(name) ?? null,
              l: null,
              add: null,
              r: at + 1,
              k: "ranked",
              d: null,
              p: null
            })
          );
          const row: CamperChoices = {
            id: `choices-${week}-${camper}`,
            run: runOf(week),
            camper,
            group,
            choices,
            importedChoices: choices,
            manualChange: false
          };
          return { kind: "camperChoices", id: row.id, row };
        })
    )
  ];
}

/** The same number from 0 up to 1 for the same two, in every build. */
function chanceOf(camper: number, draw: number): number {
  let mix = Math.imul(camper + 1, 0x9e3779b1) ^ Math.imul(draw + 1, 0x85ebca6b);
  mix = Math.imul(mix ^ (mix >>> 15), 0xc2b2ae35);
  mix = Math.imul(mix ^ (mix >>> 13), 0x27d4eb2f);
  return ((mix ^ (mix >>> 16)) >>> 0) / 2 ** 32;
}

/** How little the last offered is wanted beside the first: the higher, the more alike they all are. */
const EVENNESS = 4;
/**
 * What one camper wants in one week, best first. The earlier an elective is offered the more campers
 * want it, so the favorites run out, and each is somebody's first.
 */
function wantedBy(
  camper: number,
  week: number,
  offered: readonly string[]
): string[] {
  const left = offered.map((name, at) => ({ name, pull: 1 / (at + EVENNESS) }));
  const { fewest, most } = CHOICES_EACH;
  // The draws of a week: how many choices, then each of them.
  const draw = (at: number): number => chanceOf(camper, week * (most + 1) + at);
  const many = fewest + Math.floor(draw(0) * (most - fewest + 1));
  const wanted: string[] = [];
  while (wanted.length < many && left.length > 0) {
    const all = left.reduce((sum, { pull }) => sum + pull, 0);
    let drawn = draw(wanted.length + 1) * all;
    const at = left.findIndex(({ pull }) => (drawn -= pull) < 0);
    wanted.push(...left.splice(at, 1).map(({ name }) => name));
  }
  return wanted;
}

/** The file a tab opens. */
export function campFrom(table: CampTable): Of<typeof campFile> {
  const setup = setupOf(table);
  const camp: KeptCamp = {
    format: 1,
    campWords: [
      { term: "Group", singular: "Bunk", plural: "Bunks" },
      { term: "TimeBlock", singular: "Period", plural: "Periods" }
    ],
    seasons: [{ revision: "start", setup }],
    schedules: tripWeeksOf(table, setup),
    saves: []
  };
  const named: KeptRow = {
    kind: "campNamed",
    id: CAMP,
    row: { id: CAMP, name: table.name }
  };
  return { camp, rows: [named, ...choicesOf(table, setup)] };
}
