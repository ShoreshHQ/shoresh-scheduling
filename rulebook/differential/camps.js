/**
 * The differential's seeded synthetic camps (synthetic data only). Each seed picks one of the
 * engine tests' generators, so the camps cover what each was written to reach:
 *   0: randomCamp + withHistory (locks, hand edits, overlapping blocks, other programs, fill-open)
 *   1: sharedCamp (the desktop differential's camps)
 *   2: sizedCamp "medium" (more groups and activities than the small generators)
 *   3: importedCamp (randomCamp with elective sets on the grid, some Salesforce-shaped so the
 *      platform marks them placed, and an imported week to compare with and build from)
 * sizedCamp also gives the benchmark its small, medium and large camps.
 */
import { generateWeek } from "c/engine";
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
  return { ...spec, cells, lifted };
}

/** Seed n's camp: { kind, spec, input } (input is what generateWeek takes). */
export function seededCamp(seed) {
  const kind = KINDS[seed % KINDS.length];
  const spec =
    kind === "random"
      ? withHistory(randomCamp(seed), seed)
      : kind === "shared"
        ? sharedCamp(seed)
        : kind === "medium"
          ? sizedCamp(seed, "medium")
          : importedCamp(seed);
  const input = camp(spec);
  if (spec.lifted) {
    const week = generateWeek(camp(spec.lifted));
    input.imported = week.ok ? week.days : camp(spec.lifted).days;
    input.importedName = "Week 1 (imported)";
  }
  return { kind, spec, input };
}

export { dateAt };
