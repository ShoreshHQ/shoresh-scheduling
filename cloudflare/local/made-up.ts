/**
 * Made-up camps as camp records: the shared rulebook's and the benchmark's, turned into what a camp
 * keeps. A rulebook camp that no camp's records could hold says why.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { campWeek, type CampWeek } from "../../screens/records/records.ts";
import { readAs } from "../../screens/records/shape.ts";

type Fields = Record<string, unknown>;

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];

function rows(value: unknown): Fields[] {
  return (value ?? []) as Fields[];
}

/** Exactly these fields of a record, null where it has none, or what `other` gives. */
function pick(record: Fields, names: string[], other: Fields = {}): Fields {
  return Object.fromEntries(
    names.map((name) => [name, record[name] ?? other[name] ?? null])
  );
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** What a case's day holds, its items as the week is saved with. */
export function cellsOf(day: Fields): {
  date: string;
  items: unknown;
  rows: unknown;
} {
  return {
    date: text(day["dateValue"]),
    items: rows(day["items"]).map((item) => pick(item, ["kind", "id", "name"])),
    rows: day["rows"]
  };
}

function locksOf(day: Fields, locks: Fields[]): string[] {
  const here = locks.filter(({ date }) => date === day["dateValue"]);
  const lines = rows(day["groups"]).map((group) =>
    rows(day["blocks"])
      .map((block) =>
        here.some(
          (lock) =>
            lock["groupId"] === group["id"] && lock["blockId"] === block["id"]
        )
          ? "1"
          : ""
      )
      .join(",")
  );
  return here.length > 0 ? lines : [];
}

/** Which record points at one that isn't there, or null. */
export function brokenLink(camp: CampWeek): string | null {
  const targets: Readonly<Record<string, readonly { readonly id: string }[]>> =
    {
      division: camp.divisions,
      group: camp.groups,
      timeBlock: camp.timeBlocks,
      location: camp.locations,
      activity: camp.activities,
      rainPlan: camp.activities,
      staffMember: camp.staffMembers,
      fixedActivity: camp.fixedActivities,
      recurringActivity: camp.recurringActivities,
      electiveSet: camp.electiveSets
    };
  for (const [kind, records] of Object.entries(camp)) {
    for (const record of Array.isArray(records) ? (records as Fields[]) : []) {
      const link = Object.entries(targets).find(
        ([name, there]) =>
          typeof record[name] === "string" &&
          !there.some(({ id }) => id === record[name])
      );
      if (link !== undefined) {
        return `${kind}.${link[0]}`;
      }
    }
  }
  return null;
}

/** The camp with each kind of record in the order it is read back in: by id, camp words by term. */
function inOrderOfId(camp: CampWeek): CampWeek {
  return Object.fromEntries(
    Object.entries(camp).map(([kind, value]) => [
      kind,
      Array.isArray(value)
        ? (value as { id?: string; term?: string }[]).toSorted((a, b) =>
            (a.id ?? a.term ?? "") < (b.id ?? b.term ?? "") ? -1 : 1
          )
        : value
    ])
  ) as unknown as CampWeek;
}

/**
 * What a case's other programs do, as the core gives it for a camp's records: one entry a time, place
 * and activity, in order. A case that doesn't say how many groups means one; none at all is nothing.
 */
function othersOf(camp: Fields): CampWeek["otherPrograms"] {
  const found = new Map<string, CampWeek["otherPrograms"][number]>();
  const names = new Map(
    rows(camp["activities"]).map(({ id, name }) => [id, text(name)])
  );
  for (const one of rows(camp["otherPrograms"])) {
    const groups = Number(one["groups"] ?? 1);
    if (groups > 0) {
      const slot = pick(one, [
        "date",
        "startTime",
        "endTime",
        "locationId",
        "activityId"
      ]) as Omit<CampWeek["otherPrograms"][number], "groups" | "names">;
      // An activity goes by its own name, whatever the case calls it.
      const own = names.get(slot.activityId);
      const said =
        own === undefined ? ((one["names"] ?? []) as string[]) : [own];
      const key = Object.values(slot).map(text).join("|");
      const before = found.get(key);
      found.set(key, {
        ...slot,
        groups: groups + (before?.groups ?? 0),
        names: [...new Set([...(before?.names ?? []), ...said])].sort()
      });
    }
  }
  return [...found]
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([, use]) => ({
      ...use,
      // Records always know what they do there; a case may leave it out.
      names: use.names.length > 0 ? use.names : ["Something"]
    }));
}

/** A rulebook camp as records, or why it can't be. */
export function campOf(camp: Fields): { camp: CampWeek } | { why: string } {
  for (const [name, why] of [
    ["imported", "an imported week"],
    ["replacedDates", "special days"]
  ] as const) {
    if (rows(camp[name]).length > 0) {
      return { why };
    }
  }
  const first = camp["firstDay"] ?? 1;
  if (typeof first === "string") {
    return { why: "a first day of the week given as text" };
  }
  if (
    typeof first !== "number" ||
    !Number.isInteger(first) ||
    first < 1 ||
    first > 7
  ) {
    return { why: "a first day of the week that isn't a whole number 1 to 7" };
  }
  const naming = camp["dayNaming"] as Fields | undefined;
  if (naming?.["numbered"] === true && naming["firstDay"] !== first) {
    const named = naming["firstDay"];
    return {
      why:
        named === undefined || named === null
          ? "numbered days that name no first day"
          : typeof named === "string"
            ? "numbered days that name the first day as text"
            : "numbered days with another first day than the week's"
    };
  }
  if (
    rows(camp["eligibilities"]).some(({ division }) => division === undefined)
  ) {
    return { why: "an eligibility with no division field, not even null" };
  }
  const placed = rows(camp["programs"]).flatMap((program) =>
    rows(program["divisions"]).flatMap(({ division, groups }) =>
      rows(groups).map(({ id }) => ({
        id,
        division: (division as Fields)["id"]
      }))
    )
  );
  const divisionOf = new Map(
    rows(camp["groups"]).map(({ id, division }) => [id, division])
  );
  if (
    placed.some(
      ({ id, division }) =>
        divisionOf.has(id) && divisionOf.get(id) !== division
    )
  ) {
    return { why: "a group in two divisions" };
  }
  const locks = rows(camp["locks"]);
  const days = rows(camp["days"]).map((day) => ({
    ...cellsOf(day),
    blocks: rows(day["blocks"]).map((block) =>
      pick(block, ["id", "name", "startTime", "endTime"])
    ),
    groups: rows(day["groups"]).map((group) => pick(group, ["id", "name"])),
    locks: locksOf(day, locks)
  }));
  const held = days.flatMap(({ locks: lines }) =>
    lines.flatMap((line) => line.split(",").filter((cell) => cell === "1"))
  );
  if (held.length !== new Set(locks.map((lock) => JSON.stringify(lock))).size) {
    return { why: "a lock on a cell the week doesn't have" };
  }
  const groups = rows(camp["groups"]);
  if (
    rows(camp["days"]).some((day) =>
      rows(day["groups"]).some(({ gone }) => gone === true)
    )
  ) {
    return { why: "a deleted group's row" };
  }
  const activities = rows(camp["activities"]);
  const sorted = { sortOrder: null };
  // The camp runs five days from its first day, as the rulebook's do unless they say otherwise.
  const runs = [0, 1, 2, 3, 4].map((i) => WEEKDAYS[(first - 1 + i) % 7]);
  const dates = days.map(({ date }) => date).sort();
  const start = dates[0] ?? "2026-07-06";
  const end = dates.at(-1) ?? start;
  const divisions = new Map<unknown, boolean>(
    groups.map(({ division }) => [division, false])
  );
  rows(camp["eligibilities"]).forEach(({ division }) => {
    if (division !== null) {
      divisions.set(division, false);
    }
  });
  rows(camp["programs"]).forEach((program) => {
    rows(program["divisions"]).forEach(({ division }) => {
      const { id, noDivision } = division as Fields;
      divisions.set(id, noDivision === true);
    });
  });
  const staff = new Map(
    activities
      .flatMap((activity) => rows(activity["leaders"]))
      .map(({ staffMember }) => {
        const { id, name } = staffMember as Fields;
        return [id, { id, name, ...sorted }];
      })
  );
  const read = readAs(campWeek, {
    season: {
      id: "season",
      name: "Summer 2026",
      startDate: start,
      endDate: end,
      numberedDays: naming?.["numbered"] === true,
      shrinkShortWeek:
        (camp["shortWeek"] as Fields | undefined)?.["shrink"] === true
    },
    program: { id: camp["programId"], name: "Main", days: runs },
    week: {
      id: camp["weekId"],
      name: "Week 1",
      startDate: start,
      endDate: end
    },
    campWords: rows(camp["campWords"]).map((word) =>
      pick(word, ["term", "singular", "plural"])
    ),
    divisions: [...divisions].map(([id, noDivision]) => ({
      id,
      name: `Division ${text(id)}`,
      noDivision,
      ...sorted
    })),
    groups: groups.map((group) =>
      pick(group, ["id", "name", "division", "availability", "sortOrder"])
    ),
    timeBlocks: rows(camp["timeBlocks"]).map((block) =>
      pick(
        block,
        ["id", "name", "startTime", "endTime", "partOfDay", "sortOrder"],
        // The rulebook gives a block's times only in its days, and the build reads them there.
        rows(rows(camp["days"])[0]?.["blocks"]).find(
          ({ id }) => id === block["id"]
        ) ?? {
          startTime: "00:00",
          endTime: "00:00"
        }
      )
    ),
    locations: rows(camp["locations"]).map((location) => ({
      ...pick(location, ["id", "name", "groupsThatFit", "sortOrder"]),
      area: text(location["area"]).trim() === "" ? null : location["area"]
    })),
    activities: activities.map((activity) =>
      pick(
        activity,
        [
          "id",
          "name",
          "location",
          "length",
          "timesPerWeekMin",
          "timesPerWeekMax",
          "noWeeklyMax",
          "groupsAtOnce",
          "noGroupLimit",
          "sameDivisionOnly",
          "priority",
          "earlyWeekCount",
          "earlyWeekByDay",
          "outdoor",
          "rainPlan",
          "sortOrder"
        ],
        { sameDivisionOnly: false, outdoor: false }
      )
    ),
    eligibilities: rows(camp["eligibilities"]).map((row) =>
      pick(row, ["id", "activity", "division", "group"])
    ),
    offTimes: activities.flatMap((activity) =>
      rows(activity["offTimes"]).map((row) =>
        pick(row, ["id", "activity", "day", "timeBlock"])
      )
    ),
    staffMembers: [...staff.values()],
    leaders: activities.flatMap((activity) =>
      rows(activity["leaders"]).map((row) => ({
        ...pick(row, ["id", "activity"]),
        staffMember: (row["staffMember"] as Fields)["id"]
      }))
    ),
    fixedActivities: rows(camp["fixedActivities"]).map((row) =>
      pick(row, ["id", "name", "location", "sortOrder"])
    ),
    recurringActivities: rows(camp["recurringActivities"]).map((row) =>
      pick(row, ["id", "name", "location", "sortOrder"])
    ),
    electiveSets: [
      ...new Set(
        rows(camp["electiveOfferings"]).map((one) => one["electiveSet"])
      )
    ].map((id) => ({ id, name: "Chugim" })),
    offerings: rows(camp["electiveOfferings"]).map((one) =>
      pick(
        one,
        ["id", "electiveSet", "activity", "proposed", "seats", "noSeatLimit"],
        { noSeatLimit: false }
      )
    ),
    // Another week's are kept with that week, and never read with this one.
    weekExceptions: rows(camp["weekExceptions"])
      .filter(({ week }) => week === camp["weekId"])
      .map((row) =>
        pick(row, [
          "id",
          "activity",
          "location",
          "group",
          "fixedActivity",
          "recurringActivity"
        ])
      ),
    replacedDates: camp["replacedDates"] ?? [],
    otherPrograms: othersOf(camp),
    schedule: { option: null, days, notes: null }
  });
  if ("answer" in read) {
    const link = brokenLink(read.answer);
    return link === null
      ? { camp: inOrderOfId(read.answer) }
      : { why: `a link to nothing: ${link}` };
  }
  const { failure } = read;
  const field = failure.kind === "refused" ? failure.problem.field : undefined;
  return {
    why: `not a value setup takes: ${(field ?? "?").replace(/\[\d+\]/g, "")}`
  };
}

/** The benchmark's small, medium or large camp; the other programs it has are left out. */
export function benchCamp(size: "small" | "medium" | "large"): CampWeek {
  const file = path.join(import.meta.dirname, `../bench/camps/${size}.json`);
  const camp = JSON.parse(readFileSync(file, "utf8")) as Fields;
  const made = campOf({ ...camp, otherPrograms: [] });
  if ("why" in made) {
    throw new Error(`the ${size} camp isn't one records can hold: ${made.why}`);
  }
  return made.camp;
}

/** Names a camp might use, in place of the benchmark's ids, by the kind of record. */
const NAMES = {
  divisions: ["Lower camp"],
  groups: [
    "Acorns",
    "Badgers",
    "Cardinals",
    "Dragonflies",
    "Eagles",
    "Foxes",
    "Geckos",
    "Herons",
    "Little Otters",
    "Juniors",
    "Kestrels"
  ],
  activities: [
    "Swim",
    "Archery",
    "Art",
    "Dance",
    "Canoeing",
    "Music",
    "Ropes course",
    "Woodshop",
    "Nature",
    "Drama",
    "Basketball"
  ],
  locations: ["Woodshop", "Theater", "Nature center", "Court"]
} as const;

/** The camp `npm run dev` opens: the medium one, named, with a cell locked and one kept empty. */
export function campToTry(): CampWeek {
  const camp = benchCamp("medium");
  const named = <T extends { readonly name: string }>(
    records: readonly T[],
    names: readonly string[]
  ): T[] =>
    records.map((record, i) => ({ ...record, name: names[i] ?? record.name }));
  const inOrder = <T extends { readonly sortOrder: number | null }>(
    records: readonly T[]
  ): T[] => records.toSorted((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const groups = named(inOrder(camp.groups), NAMES.groups);
  const activities = named(inOrder(camp.activities), NAMES.activities);
  const nameOf = new Map(groups.map(({ id, name }) => [id, name]));
  const [first] = activities;
  return inOrderOfId({
    ...camp,
    divisions: named(camp.divisions, NAMES.divisions),
    groups,
    activities,
    locations: named(camp.locations, NAMES.locations),
    schedule: {
      ...camp.schedule,
      days: camp.schedule.days.map((day, d) => ({
        ...day,
        groups: day.groups.map((group) => ({
          ...group,
          name: nameOf.get(group.id) ?? group.name
        })),
        ...(d === 0 &&
          first !== undefined && {
            items: [
              ...day.items,
              { kind: "A" as const, id: first.id, name: first.name }
            ],
            // Lunch is every group's fifth time block; the first group's Swim is its second.
            rows: day.rows.map((row, g) => (g === 0 ? ",2,,,1," : row)),
            locks: day.rows.map((_, g) =>
              g === 0 ? ",1,,,," : g === 1 ? "1,,,,," : ",,,,,"
            )
          })
      }))
    }
  });
}
