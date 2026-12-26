/**
 * The differential's seeded synthetic camps (synthetic data only). Each seed picks one of the
 * engine tests' generators, so the camps cover what each was written to reach:
 *   0: randomCamp + withHistory (locks, hand edits, overlapping blocks, other programs, fill-open)
 *   1: sharedCamp (the desktop differential's camps)
 *   2: sizedCamp "medium" (more groups and activities than the small generators)
 *   3: importedCamp (randomCamp with elective sets on the grid, some Salesforce-shaped so the
 *      platform marks them placed, and an imported week to compare with and build from, of each
 *      shape in IMPORTS)
 * About half of them have places in areas of camp (AREAS).
 * Every other four also have staff leading activities (withStaff).
 * sizedCamp also gives the benchmark its small, medium and large camps.
 */
import { generateWeek } from "c/engine";
import { nsName, nsRecord } from "test-support/namespace";
import { mulberry32 } from "../../force-app/main/default/lwc/engine/random";
import {
  activity,
  block,
  camp,
  dateAt,
  group
} from "../../force-app/main/default/lwc/engine/__tests__/data/camp";
import {
  randomCamp,
  withHistory
} from "../../force-app/main/default/lwc/engine/__tests__/data/randomCamp";
import { sharedCamp } from "../../force-app/main/default/lwc/engine/__tests__/data/sharedCamp";

export const KINDS = ["random", "shared", "medium", "imported"];

const SIZES = {
  small: { groups: [3, 5], blocks: [4, 5], activities: [4, 6], days: 3 },
  medium: { groups: [8, 12], blocks: [6, 7], activities: [8, 12], days: 5 },
  large: { groups: [20, 24], blocks: [8, 9], activities: [14, 18], days: 5 }
};

/** A camp of a given size, from a seed: the engine's input-spec (data/camp.js). */
export function sizedCamp(seed, size) {
  const s = SIZES[size];
  const r = mulberry32(seed * 104729 + 7);
  const int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  const pick = (list) => list[Math.floor(r() * list.length)];
  const divisions = ["div1", "div2", "div3", "div4"].slice(0, int(1, 4));
  const groups = Array.from({ length: int(...s.groups) }, (_, i) =>
    group(`g${String(i).padStart(2, "0")}`, {
      division: pick(divisions),
      availability:
        r() < 0.85 ? "AllDay" : pick(["MorningOnly", "AfternoonOnly"])
    })
  );
  const blocks = Array.from({ length: int(...s.blocks) }, (_, i) => block(i));
  const locations = Array.from({ length: int(1, 4) }, (_, i) => ({
    id: `loc${i}`,
    fit: int(1, 3)
  }));
  const activities = Array.from({ length: int(...s.activities) }, (_, i) => {
    const min = int(0, 2);
    return activity(`a${i}`, {
      min,
      max: r() < 0.2 ? null : min + int(0, 3),
      span: i > 0 && r() < 0.15 ? 2 : 1,
      atOnce: r() < 0.3 ? null : int(1, 4),
      location: r() < 0.5 ? pick(locations).id : null,
      sameDivision: r() < 0.1,
      priority: r() < 0.5 ? "High" : "Low",
      early:
        r() < 0.15 ? { count: 1, day: pick(["Tuesday", "Wednesday"]) } : null,
      eligible: r() < 0.25 ? [pick(divisions)] : []
    });
  });
  const lunch = blocks[Math.min(4, blocks.length - 1)].id;
  return {
    groups,
    blocks,
    days: s.days,
    activities,
    locations,
    fixed: r() < 0.7 ? [{ id: "fix1", name: "Lunch", block: lunch }] : [],
    recurring: [],
    otherPrograms: [],
    programId: `p${seed % 7}`,
    weekId: `w${seed % 5}`,
    option: int(1, 4),
    mode: "full"
  };
}

/**
 * randomCamp with elective sets already on the grid, plus the camp with every limit lifted
 * (no minimums, weekly maximums, groups-at-once limits or who-it's-for), whose week, built by
 * today's engine, is the imported week. It is often fuller than this camp allows, so the build
 * compares with it and about one camp in three builds again from it (GEN-8.21); its cells a
 * limit doesn't allow are skipped.
 */
export function importedCamp(seed) {
  const spec = { ...randomCamp(seed), mode: "full" };
  const r = mulberry32(seed * 31337 + 3);
  const pick = (list) => list[Math.floor(r() * list.length)];
  // Elective sets: 15- and 18-letter ids look like Salesforce records (placed), others don't.
  const sets = ["a0B000000000001", "a0B000000000002AAA", "set-one"];
  const cells = [];
  const taken = new Set();
  for (let i = Math.floor(r() * 4); i > 0; i--) {
    const c = {
      day: Math.floor(r() * spec.days),
      group: pick(spec.groups).id,
      block: pick(spec.blocks).id
    };
    const key = `${c.day}|${c.group}|${c.block}`;
    if (!taken.has(key)) {
      taken.add(key);
      cells.push({ ...c, act: pick(sets), kind: "E", length: 1 });
    }
  }
  const lifted = {
    ...spec,
    cells,
    option: (spec.option % 4) + 1,
    activities: spec.activities.map((a) => ({
      ...a,
      min: 0,
      max: null,
      atOnce: null,
      eligible: []
    }))
  };
  if (importOf(seed) === "locks under it") {
    return { ...withHistory(spec, seed), mode: "full", lifted };
  }
  return { ...spec, cells, lifted };
}

/**
 * Offerings for the elective sets on the grid, and one thing closed that week, an offered activity
 * or its place (ELECT-4.13): both engines read what each set takes up from them, the Rust one held
 * to the JavaScript. By seed, so the same camp each time; most imported camps get some.
 */
export function withElectives(input, spec, seed) {
  const r = mulberry32(seed * 7919 + 11);
  const sets = [
    ...new Set(spec.cells.filter((c) => c.kind === "E").map((c) => c.act))
  ];
  if (sets.length === 0) {
    return;
  }
  const offered = [];
  spec.activities.forEach((a) => {
    sets.forEach((set) => {
      if (r() < 0.5) {
        offered.push({
          Id: `of${offered.length}`,
          ElectiveSet__c: set,
          Activity__c: a.id,
          Proposed__c: r() < 0.1
        });
      }
    });
  });
  input.electiveOfferings = nsRecord(offered);
  // The engine shares an elective's room among the groups of one division (one session) and only
  // for the groups it is open to, so it is given the camp's divisions and each activity's eligibility
  // as the app reads them; without them every bunk would count as a session of its own.
  const divisions = [...new Set(spec.groups.map((g) => g.division))];
  input.programs = [
    {
      divisions: divisions.map((division) => ({
        division: nsRecord({ Id: division }),
        groups: spec.groups
          .filter((g) => g.division === division)
          .map((g) => nsRecord({ Id: g.id }))
      }))
    }
  ];
  input.activities = input.activities.map((record) => {
    const own = input.eligibilities.filter(
      (e) => e[nsName("Activity__c")] === record.Id
    );
    return { ...record, [nsName("Eligibilities__r")]: own };
  });
  if (offered.length === 0 || r() < 0.2) {
    return;
  }
  // What the imported week already holds is left open: a closure there is a different question
  // (an activity gone from a week built against an import), not the one this adds.
  const held = new Set(
    (input.imported || []).flatMap((d) =>
      (d.items || []).filter((i) => i.kind === "A").map((i) => i.id)
    )
  );
  // The first offered activity that the imported week does not hold; a place counts as held when
  // any activity at it is.
  const byPlace = r() < 0.5;
  const closing = offered
    .map((o) => spec.activities.find((a) => a.id === o.Activity__c))
    .find((a) =>
      byPlace && a.location
        ? !spec.activities.some(
            (b) => b.location === a.location && held.has(b.id)
          )
        : !held.has(a.id)
    );
  if (!closing) {
    return;
  }
  input.weekExceptions = [
    ...input.weekExceptions,
    ...nsRecord([
      {
        Id: "we-elective",
        Week__c: input.weekId,
        ...(byPlace && closing.location
          ? { Location__c: closing.location }
          : { Activity__c: closing.id })
      }
    ])
  ];
}

/**
 * What is odd about an imported week, by seed: nothing (the week as built); its groups in another
 * order; cells left Open; an activity setup no longer has; what this camp has locked or placed by
 * hand under it; and two weeks of another frame, never compared (GEN-8.20): a day short, and a day
 * whose first and last blocks changed places.
 */
export const IMPORTS = [
  "as built",
  "groups turned round",
  "part full",
  "an activity gone",
  "locks under it",
  "a day short",
  "blocks changed places"
];

export function importOf(seed) {
  return IMPORTS[Math.floor(seed / KINDS.length) % IMPORTS.length];
}

/** The imported week's days, changed into this shape. */
function reshaped(days, shape, seed) {
  const r = mulberry32(seed * 7919 + 11);
  const [first, ...rest] = days;
  const turned = (list) => [...list].reverse();
  const swapped = (list) => [
    list[list.length - 1],
    ...list.slice(1, -1),
    list[0]
  ];
  switch (shape) {
    case "groups turned round":
      return days.map((day) => ({
        ...day,
        groups: turned(day.groups),
        rows: turned(day.rows)
      }));
    case "part full":
      // A cell the one before carries on into is blanked too, or reads as Open anyway.
      return days.map((day) => ({
        ...day,
        rows: day.rows.map((row) =>
          row
            .split(",")
            .map((cell) => (r() < 0.15 ? "" : cell))
            .join(",")
        )
      }));
    case "an activity gone":
      return days.map((day) => ({
        ...day,
        items: day.items.map((item, i) =>
          i === 0 && item.kind === "A" ? { ...item, id: "gone" } : item
        )
      }));
    case "a day short":
      return rest;
    case "blocks changed places":
      return first.blocks.length > 1
        ? [{ ...first, blocks: swapped(first.blocks) }, ...rest]
        : days;
    default:
      return days;
  }
}

/** The areas a place may be in: two that read alike, capitals and spacing aside, another, none. */
const AREAS = ["Lakefront", " lakefront ", "Upper fields", ""];

/** The camp with its places in areas, for about half the seeds; else as it is. */
function withAreas(spec, seed) {
  const r = mulberry32(seed * 6151 + 5);
  if (r() < 0.5) {
    return spec;
  }
  const locations = spec.locations.map((place) => ({
    ...place,
    area: AREAS[Math.floor(r() * AREAS.length)]
  }));
  const lifted = spec.lifted && { ...spec.lifted, locations };
  return { ...spec, locations, lifted };
}

/** The same camp with staff leading most activities, some leading several (GEN-8.33). */
function withStaff(spec, seed) {
  const r = mulberry32(seed * 15485863 + 13);
  const staff = spec.activities
    .filter((_, i) => i % 2 === 0)
    .map((_, i) => ({ id: `staff${i}`, name: `Staff ${i}` }));
  return {
    ...spec,
    activities: spec.activities.map((a) => ({
      ...a,
      leaders: r() < 0.8 ? [staff[Math.floor(r() * staff.length)]] : []
    }))
  };
}

/** Seed n's camp: { kind, spec, input } (input is what generateWeek takes). */
export function seededCamp(seed) {
  const kind = KINDS[seed % KINDS.length];
  const plain =
    kind === "random"
      ? withHistory(randomCamp(seed), seed)
      : kind === "shared"
        ? sharedCamp(seed)
        : kind === "medium"
          ? sizedCamp(seed, "medium")
          : importedCamp(seed);
  const placed = withAreas(plain, seed);
  const spec =
    Math.floor(seed / KINDS.length) % 2 === 1
      ? withStaff(placed, seed)
      : placed;
  const input = camp(spec);
  if (spec.lifted) {
    const week = generateWeek(camp(spec.lifted));
    const days = week.ok ? week.days : camp(spec.lifted).days;
    input.imported = reshaped(days, importOf(seed), seed);
    input.importedName = "Week 1 (imported)";
  }
  if (kind === "imported") {
    withElectives(input, spec, seed);
  }
  return { kind, spec, input };
}

export { dateAt };
