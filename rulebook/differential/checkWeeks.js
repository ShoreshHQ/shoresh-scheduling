/**
 * Seeded random weeks for the week checks (protocol step 9, `checks.js` checkWeek), asked of
 * today's JavaScript and of the Rust core's door, and the two answers compared whole
 * (`__tests__/checks.test.js`).
 *
 * THE JAVASCRIPT IS THE JUDGE. Its way in is `engineChecks` below: `checks.js` checkWeek on the
 * model the engine checks its own builds with, given the week as it stands. The Rust side is the
 * door's `writeWhy`, which checks a finished week just as it is given (`core/engine/src/why.rs`).
 * Neither is new, and nothing here is in the shipped build.
 *
 * What a week holds: a recorded camp and its built week, or a made-up camp of a small, middle or
 * real size (one week in a hundred is a real one: 15 to 40 bunks, 6 to 9 blocks, a full week of 5
 * days). The camp's setup is changed (limits, places, areas, leaders, divisions, who each thing is
 * for, when it runs, closed offerings, other programs, locks, special days, short weeks, how days
 * are said) and the grid is redrawn (any item in any cell, unknown items, carry-ons, elective sets,
 * problem days, odd or overlapping times, groups the setup no longer has) or left as built.
 *
 * Left out of the weeks drawn, because the two sides answer differently (each is pinned with
 * exact answers in `__tests__/checks.test.js`, "where the two sides answer differently"):
 * - the checks of a special day's own schedule (`withSpecialDays`, register row 101): the weeks
 *   carry no `specials`; a day a special day replaces is still left out of the checks;
 * - a camp step 1 stops (no activity running, no days): the core answers nothing (counted);
 * - an id that is not text or holds a "|", a record with no id or one given twice, a date given
 *   twice: the door refuses them before it reads anything (GEN-1.13, 1.14, `ids_apart.rs`);
 * - a day with no date, days out of date order, a row longer than its day's blocks, a place or a
 *   division held whole in a link instead of by its id, a group with no name: row 210.
 */
import { checkModel, generateWeek, otherProgramsAt, readRow } from "c/engine";
import { buildTerms, compareText } from "c/terms";
import {
  dayWord,
  checkWeek
} from "../../force-app/main/default/lwc/engine/checks";
import {
  everyActivity,
  readElectivePlaces
} from "../../force-app/main/default/lwc/engine/checkInputs";
import {
  readActivities,
  readDays,
  readEligibility,
  readGroups,
  readPartsOfDay,
  readSetTimeLocations,
  shortWeekMinimums
} from "../../force-app/main/default/lwc/engine/setup";
import { canonical } from "../js/canonical";
import { engineInput, inSeason, neutralCamp } from "../js/adapter";
import { withPlaced } from "./compare";
import { lockKey } from "../../force-app/main/default/lwc/engine/weekFixed";
import { mulberry32 } from "../../force-app/main/default/lwc/engine/random";
import {
  activity,
  block,
  camp,
  group
} from "../../force-app/main/default/lwc/engine/__tests__/data/camp";
import { sizedCamp } from "./camps";

const fs = require("fs");
const path = require("path");

class Draw {
  constructor(seed) {
    this.r = mulberry32(Math.imul(seed, 0x9e3779b9) >>> 0);
  }
  f() {
    return this.r();
  }
  chance(p) {
    return this.r() < p;
  }
  below(n) {
    return Math.min(Math.floor(this.r() * n), Math.max(n - 1, 0));
  }
  pick(list) {
    return list.length ? list[this.below(list.length)] : undefined;
  }
}

const clone = (x) => JSON.parse(JSON.stringify(x));

let recordedCases = null;
/** Every recorded week case that built a week: its camp and the week built. */
export function recorded() {
  if (!recordedCases) {
    const dir = path.join(__dirname, "../cases/week");
    recordedCases = [];
    for (const file of fs.readdirSync(dir).sort()) {
      const doc = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
      for (const c of doc.cases) {
        if (c.week && Array.isArray(c.week.days)) {
          recordedCases.push({ id: c.id, camp: c.camp, days: c.week.days });
        }
      }
    }
  }
  return recordedCases;
}

const ids = (list) =>
  (Array.isArray(list) ? list : [])
    .map((r) => r && r.id)
    .filter((id) => id !== undefined);

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];

/** A made-up camp of a size, as the neutral camp the door takes, with its blank week. */
function madeUp(r, seed, real) {
  if (real) {
    const int = (lo, hi) => lo + r.below(hi - lo + 1);
    const divisions = ["div1", "div2", "div3", "div4"].slice(0, int(2, 4));
    const groups = Array.from({ length: int(15, 40) }, (_, i) =>
      group(`g${String(i).padStart(2, "0")}`, {
        division: r.pick(divisions),
        availability: r.chance(0.9)
          ? "AllDay"
          : r.pick(["MorningOnly", "AfternoonOnly"])
      })
    );
    const blocks = Array.from({ length: int(6, 9) }, (_, i) => block(i));
    const locations = Array.from({ length: int(4, 10) }, (_, i) => ({
      id: `loc${i}`,
      fit: int(1, 3)
    }));
    const activities = Array.from({ length: int(14, 30) }, (_, i) =>
      activity(`a${i}`, {
        min: int(0, 2),
        max: r.chance(0.2) ? null : int(1, 5),
        span: i > 0 && r.chance(0.15) ? 2 : 1,
        atOnce: r.chance(0.3) ? null : int(1, 4),
        location: r.chance(0.6) ? r.pick(locations).id : null,
        sameDivision: r.chance(0.1),
        early: r.chance(0.15)
          ? { count: 1, day: r.pick(["Tuesday", "Wednesday"]) }
          : null,
        eligible: r.chance(0.25) ? [r.pick(divisions)] : []
      })
    );
    const lunch = blocks[Math.min(4, blocks.length - 1)].id;
    return neutralCamp(
      camp({
        groups,
        blocks,
        days: 5,
        activities,
        locations,
        fixed: [{ id: "fix1", name: "Lunch", block: lunch }],
        programId: "p1",
        weekId: "w1"
      })
    );
  }
  return neutralCamp(
    camp({
      ...sizedCamp(seed, r.chance(0.5) ? "small" : "medium"),
      mode: undefined
    })
  );
}

/** A camp's setup changed at random, within what the door lets in (ids are text or null). */
export function shakeCamp(r, camp) {
  const places = ids(camp.locations);
  const placeChoices = [...places, null, "nowhere", ""];
  const staff = ["s1", "s2", "s3"];
  // The setup's list in another order (sort order and then id decide, not the list's).
  if (camp.activities && r.chance(0.3)) {
    camp.activities.reverse();
  }
  // All of one sort order: the id alone decides who comes first.
  if (camp.activities && r.chance(0.2)) {
    camp.activities.forEach((a) => {
      a.sortOrder = 1;
    });
  }
  const blocks = ids(camp.timeBlocks);
  for (const l of camp.locations || []) {
    if (r.chance(0.5)) {
      l.groupsThatFit = r.pick([0, 1, 2, 3, null]);
    }
    if (r.chance(0.8)) {
      l.area = r.pick(["North", "South", "Lake", null]);
    }
  }
  for (const a of camp.activities || []) {
    if (r.chance(0.4)) {
      a.timesPerWeekMax = r.pick([0, 1, 2, null, -1, 1.5]);
    }
    if (r.chance(0.4)) {
      a.timesPerWeekMin = r.below(5);
    }
    if (r.chance(0.4)) {
      a.groupsAtOnce = r.pick([1, 2, null]);
    }
    if (r.chance(0.3)) {
      a.sameDivisionOnly = r.chance(0.5);
    }
    if (r.chance(0.5)) {
      a.location = r.pick(placeChoices);
    }
    if (r.chance(0.4)) {
      a.offTimes = Array.from({ length: 1 + r.below(4) }, () => ({
        timeBlock: r.pick(blocks) ?? null,
        day: r.pick(WEEKDAYS)
      }));
    }
    if (r.chance(0.3)) {
      a.earlyWeekCount = r.below(3);
      a.earlyWeekByDay = r.pick(["Monday", "Wednesday", "Sunday", "Funday"]);
    }
    if (r.chance(0.3)) {
      const names = ["Pat", "Sam", 7, null];
      a.leaders = Array.from({ length: r.below(4) }, () => {
        const id = r.pick(staff);
        const name = r.pick(names);
        switch (r.below(5)) {
          case 0:
            return { staffMember: id };
          case 1:
            return { staffMember: 5 };
          case 2:
            return { staffMember: { id: null, name } };
          default:
            return { staffMember: { id, name } };
        }
      });
    }
    if (r.chance(0.1)) {
      a.sortOrder = r.pick([1, -3.5, "2", null]);
    }
    if (r.chance(0.1)) {
      // Rain: outdoors, with a plan for it.
      a.outdoor = true;
      a.rainPlan = r.pick(ids(camp.activities)) ?? null;
    }
  }
  // Who each activity is for (a group or a division), so a placement can be for the wrong group.
  if (r.chance(0.35)) {
    const targets = [
      ...ids(camp.groups),
      ...new Set((camp.groups || []).map((g) => g.division).filter(Boolean))
    ];
    const rows = camp.eligibilities || [];
    for (let i = 0; i < 1 + r.below(4); i++) {
      const t = r.pick(targets);
      const isGroup = ids(camp.groups).includes(t);
      rows.push({
        id: `elig-${i}`,
        activity: r.pick(ids(camp.activities)) ?? null,
        group: isGroup ? t : null,
        division: isGroup ? null : (t ?? null)
      });
    }
    camp.eligibilities = rows;
  }
  for (const g of camp.groups || []) {
    if (r.chance(0.3)) {
      g.division = r.pick(["div1", "div2", null, ""]);
    }
    if (r.chance(0.2)) {
      g.availability = r.pick(["AllDay", "Morning", "Afternoon", null]);
    }
  }
  for (const b of camp.timeBlocks || []) {
    if (r.chance(0.2)) {
      b.partOfDay = r.pick(["Morning", "Afternoon", null]);
    }
  }
  const acts = ids(camp.activities);
  // Elective sets offered at the camp's places (GEN-2.2), as well as any it has.
  if (r.chance(0.4)) {
    const offerings = camp.electiveOfferings || [];
    for (let i = 0; i < 1 + r.below(4); i++) {
      offerings.push({
        electiveSet: r.pick(["syn1", "syn2", ELECTIVE_ID]),
        activity: r.pick(acts) ?? null,
        proposed: r.chance(0.1)
      });
    }
    camp.electiveOfferings = offerings;
  }
  for (const o of camp.electiveOfferings || []) {
    if (r.chance(0.2)) {
      o.proposed = r.chance(0.3);
    }
    if (r.chance(0.2)) {
      o.activity = r.pick(acts) ?? null;
    }
  }
  // Cells locked empty, and other programs at the camp's places.
  const locks = [];
  const others = [];
  for (const day of camp.days || []) {
    for (const g of ids(day.groups)) {
      for (const b of ids(day.blocks)) {
        if (r.chance(0.03)) {
          locks.push({ date: day.dateValue, groupId: g, blockId: b });
        }
      }
    }
    for (let i = r.below(4); i > 0; i--) {
      const h = 8 + r.below(4);
      others.push({
        date: day.dateValue,
        startTime: `${String(h).padStart(2, "0")}:00`,
        endTime: `${String(h + r.below(2)).padStart(2, "0")}:30`,
        groups: 1 + r.below(3),
        locationId: r.pick(places) ?? null,
        activityId: r.pick(acts) ?? null,
        names: [r.pick(["Day camp", "Swim club", "Teens"])]
      });
    }
  }
  if (locks.length) {
    camp.locks = [...(camp.locks || []), ...locks];
  }
  if (others.length) {
    camp.otherPrograms = [...(camp.otherPrograms || []), ...others];
  }
  // A closed offering this week: an activity, or a place.
  if (r.chance(0.15)) {
    const closing = r.chance(0.5)
      ? { activity: r.pick(acts) }
      : { location: r.pick(places) };
    camp.weekExceptions = [
      ...(camp.weekExceptions || []),
      { id: "we-closed", week: camp.weekId, ...closing }
    ];
  }
  // A special day: a day the week's checks leave out.
  if (r.chance(0.1) && camp.days && camp.days.length) {
    camp.replacedDates = [r.pick(camp.days).dateValue];
  }
  if (r.chance(0.1)) {
    camp.shortWeek = { campDays: 5, shrink: r.chance(0.7) };
  }
  if (r.chance(0.3)) {
    camp.dayNaming = {
      numbered: true,
      firstDay: r.pick([1, 3, "x", null])
    };
  }
  return camp;
}

/** The Salesforce-shaped id of an elective set: a record placed on the week. */
const ELECTIVE_ID = "a0B000000000001";

/** One cell of a redrawn row. */
function drawCell(r, items, mode) {
  const x = r.f();
  if (mode === "dense") {
    if (x < 0.1) {
      return "";
    }
    if (x < 0.2) {
      return "^";
    }
    return String(1 + r.below(Math.max(items.length, 1)));
  }
  if (x < 0.25) {
    return "";
  }
  if (x < 0.45) {
    return "^";
  }
  if (x < 0.47) {
    return "99";
  }
  return String(1 + r.below(Math.max(items.length, 1)));
}

/** A day's grid redrawn at random, or (when kept) as it was built. */
export function shakeDay(r, camp, day, keep) {
  day = clone(day);
  const items = Array.isArray(day.items) ? day.items : [];
  day.items = items;
  for (const id of [...ids(camp.activities), "ghost"]) {
    if (r.chance(0.5)) {
      items.push({ kind: "A", id, name: "Act" });
    }
  }
  for (const [key, kind] of [
    ["fixedActivities", "F"],
    ["recurringActivities", "R"]
  ]) {
    for (const id of ids(camp[key])) {
      if (r.chance(0.3)) {
        items.push({ kind, id, name: "Set time" });
      }
    }
  }
  const sets = [
    ...new Set(
      (camp.electiveOfferings || [])
        .map((o) => o.electiveSet)
        .filter((s) => s !== undefined)
    )
  ];
  for (const set of [...sets, "noSet", ELECTIVE_ID]) {
    if (r.chance(0.5)) {
      items.push({ kind: "E", id: set, name: "Electives" });
    }
  }
  for (const kind of ["S", "D", "T", "E"]) {
    if (r.chance(0.2)) {
      items.push({ kind, name: "Named" });
    }
  }
  const blocks = day.blocks || [];
  for (const b of blocks) {
    if (r.chance(0.15)) {
      const h = 8 + r.below(5);
      b.startTime = `${String(h).padStart(2, "0")}:${r.pick(["00", "30", "45"])}`;
      b.endTime = `${String(h + 1).padStart(2, "0")}:00`;
    }
    if (r.chance(0.03)) {
      b.startTime = r.pick([null, "9", ""]);
    }
    if (r.chance(0.02)) {
      // An end before its start.
      b.endTime = "07:00";
    }
  }
  for (const g of day.groups || []) {
    if (r.chance(0.03)) {
      g.name = r.pick(["", "Bunk with a long name", "Bunk | pipe"]);
    }
  }
  if (!keep) {
    const mode = r.chance(0.5) ? "dense" : "mixed";
    day.rows = (day.groups || []).map(() =>
      Array.from({ length: blocks.length }, () =>
        drawCell(r, items, mode)
      ).join(",")
    );
  } else {
    // As built, one row now and then cut short or longer, or a group's row left out.
    day.rows = (day.rows || []).slice();
  }
  if (r.chance(0.04)) {
    day.problem = true;
  }
  return day;
}

/** Some placements kept as the director's, as the screen keeps them: a lock on any cell. */
function lockedHeads(camp, days) {
  const groups = new Set(ids(camp.groups));
  const locks = new Set(
    (camp.locks || []).map((l) => lockKey(l.date, l.groupId, l.blockId))
  );
  const heads = new Set();
  const dated = days
    .filter((d) => d && d.dateValue)
    .sort((a, b) => (a.dateValue < b.dateValue ? -1 : 1));
  const replaced = new Set(camp.replacedDates || []);
  for (const day of dated) {
    if (replaced.has(day.dateValue)) {
      continue;
    }
    const blocks = day.blocks || [];
    (day.groups || []).forEach((g, gi) => {
      const row = readRow((day.rows || [])[gi], day.items);
      while (row.length < blocks.length) {
        row.push(null);
      }
      const cells = row.slice(0, blocks.length);
      const kept = !groups.has(g.id);
      cells.forEach((cell, b) => {
        if (
          !cell ||
          (!kept && !locks.has(lockKey(day.dateValue, g.id, blocks[b].id)))
        ) {
          return;
        }
        let first = b;
        while (cells[first].carriesOn) {
          first -= 1;
        }
        heads.add(`${day.dateValue}|${g.id}|${blocks[first].id}`);
      });
    });
  }
  return [...heads];
}

/** Seed n's week: { camp, days, locked, source }. */
export function weekOf(seed) {
  const r = new Draw(seed);
  const real = r.chance(0.01);
  const cases = recorded();
  const fromRecord = !real && r.chance(0.7);
  let camp;
  let days;
  let source;
  if (fromRecord) {
    const c = r.pick(cases);
    camp = clone(c.camp);
    days = clone(c.days);
    source = "recorded";
  } else {
    camp = madeUp(r, seed, real);
    days = camp.days;
    source = real ? "real" : "made up";
  }
  if (r.chance(0.8)) {
    camp.days = days;
    camp = shakeCamp(r, camp);
  }
  // A built week is kept as it was built now and then, so its rules are bent by the setup alone.
  const keep = fromRecord && r.chance(0.35);
  days = days.map((d) => shakeDay(r, camp, d, keep));
  camp.days = days;
  return { camp, days, locked: lockedHeads(camp, days), source, real };
}

/** What the checks write of a week, in the shape of step 9's state. */
export const PICKED = [
  "flags",
  "wholeFlags",
  "overlapping",
  "leading",
  "walks",
  "stillNeeded",
  "stillNeededBy",
  "spread",
  "spreadBy",
  "cells",
  "hasCoverageTargets",
  "hasSpreadTargets",
  "activityIds",
  "lowered"
];

/**
 * Groups in setup order, then any group the grid has that setup doesn't (engine.js groupOrder,
 * which is not exported).
 */
function groupOrder(groups, days) {
  const inGrid = new Set();
  for (const day of days) {
    for (const groupId of day.cells.keys()) {
      inGrid.add(groupId);
    }
  }
  const known = [...groups.keys()].filter((id) => inGrid.has(id));
  const unknown = [...inGrid].filter((id) => !groups.has(id)).sort(compareText);
  return [...known, ...unknown];
}

/**
 * Today's JavaScript checks the week as given, with the model the engine checks its own builds
 * with (engine.js checkModel and checkWeek on the setup's readers, as checkGeneratedWeek puts
 * them together), and the placements kept as the director's are the ones given. Not
 * checkGeneratedWeek itself: it also calls a group setup no longer has away in every block (so
 * its cells are not counted) and works the kept placements out of the locks, which the engine's
 * own check, step 9 and `writeWhy` do not (register row 46 names the two models). The step 9
 * cases hold this one: `__tests__/checks.test.js` plays them through this function too.
 */
export function engineChecks({ camp, days, locked }) {
  const input = engineInput({ ...clone(camp), days: clone(days) });
  return inSeason(camp, () => {
    const t = input.terms || buildTerms([]);
    const activities = readActivities(
      input.activities,
      input.weekExceptions,
      input.weekId || null
    );
    activities.running = shortWeekMinimums(
      activities.running,
      input.shortWeek,
      (input.days || []).length
    );
    const groups = readGroups(input.groups);
    const replaced = new Set(input.replacedDates || []);
    const checkedDays = (input.days || []).filter(
      (day) => day && day.dateValue && !replaced.has(day.dateValue)
    );
    const read = readDays(checkedDays, readPartsOfDay(input.timeBlocks));
    const shown = read.map((day) => day.frame);
    const model = {
      days: read,
      firstDay: input.firstDay || 1,
      groups,
      groupIds: groupOrder(groups, read),
      acts: activities.running,
      eligibility: readEligibility(
        activities.running,
        input.eligibilities,
        groups
      ),
      setTimeLocation: readSetTimeLocations(
        input.fixedActivities,
        input.recurringActivities
      ),
      everyActivity: everyActivity(input.activities),
      electivePlaces: readElectivePlaces(
        input.electiveOfferings,
        input.activities,
        input.programs,
        activities.closedIds
      ),
      locks: new Set(
        (input.locks || []).map((l) => lockKey(l.date, l.groupId, l.blockId))
      ),
      otherPlace: new Map(),
      otherActivity: new Map(),
      otherPlaceNames: new Map()
    };
    const check = {
      ...checkModel(input, model, null),
      locked: new Set(locked),
      ...otherProgramsAt(input.otherPrograms, shown)
    };
    const words = { t, dayName: dayWord };
    return { checked: checkWeek(shown, check, words), shown };
  });
}

/** The JavaScript's answer, written in the shape of step 9's state. */
export function jsChecks(week) {
  try {
    const { checked, shown } = engineChecks(week);
    const flags = [];
    for (const p of checked.placements) {
      const bends = checked.bends.get(p.key);
      if (!bends) {
        continue;
      }
      const day = shown[p.d];
      for (let b = p.first; b < p.first + p.length; b++) {
        flags.push({
          date: day.dateValue,
          groupId: p.groupId,
          blockId: day.blocks[b].id,
          activityId: p.id,
          bends: [...bends],
          reason: checked.flags.get(p.key)
        });
      }
    }
    const state = {
      flags,
      wholeFlags: [...checked.wholeFlags],
      overlapping: checked.overlapping,
      leading: checked.leading,
      walks: checked.walks,
      stillNeeded: checked.stillNeeded,
      stillNeededBy: checked.stillNeededBy,
      spread: checked.spread,
      spreadBy: checked.spreadBy,
      cells: checked.cells,
      hasCoverageTargets: checked.hasCoverageTargets,
      hasSpreadTargets: checked.hasSpreadTargets,
      activityIds: checked.activityIds,
      lowered: checked.lowered
    };
    return canonical({ answer: JSON.parse(JSON.stringify(state)) });
  } catch (e) {
    return `threw: ${e && e.message}`;
  }
}

/**
 * Whether today's JavaScript stops this camp at step 1 (no activities set up or running, no
 * days, every day special). The core's door answers nothing for such a camp (a week was never
 * built from it); the screens' check runs on it anyway, on a week that cannot be there.
 */
export function jsStops({ camp, days }) {
  try {
    const input = engineInput({ ...clone(camp), days: clone(days) });
    const result = inSeason(camp, () => generateWeek(input));
    return result.ok === false;
  } catch {
    return false;
  }
}

/** The door's request for the same week. */
export function rustRequest({ camp, days, locked }) {
  const marked = withPlaced({ days: clone(days) });
  return {
    call: "writeWhy",
    camp: withPlaced({ ...clone(camp), days: clone(days) }),
    week: { days: marked.days },
    given: { locked }
  };
}

/** The door's answer, cut to what the checks write. */
export function rustChecks(engine, week) {
  let text;
  try {
    text = engine.ask(rustRequest(week));
  } catch (e) {
    return `trapped: ${e && e.message}`;
  }
  const reply = JSON.parse(text);
  if (reply.answer === undefined || reply.answer === null) {
    return text;
  }
  const state = {};
  for (const key of PICKED) {
    state[key] = reply.answer[key];
  }
  return canonical({ answer: state });
}

/** What a run must reach: each rule dotted and each kind of line. */
export const MUST_REACH = [
  "weeklyMax",
  "onceADay",
  "eligibility",
  "groupsAtOnce",
  "sameDivision",
  "placeCapacity",
  "busy",
  "offTime",
  "whole",
  "overlapping",
  "leading",
  "walks",
  "stillNeeded",
  "spread",
  "crowdedByElectives",
  "otherProgramNamed",
  "lowered",
  "cellsNotAllFilled",
  "hasCoverageTargets",
  "hasSpreadTargets",
  "noCoverageTargets",
  "specialDay",
  "lockedEmpty",
  "numberedDays",
  "closedOffering",
  "electiveSetPlaced",
  "problemDay",
  "real"
];

/** Adds what this week's answer reaches to the counts. */
export function reached(week, answerText, got) {
  const add = (k) => got.set(k, (got.get(k) || 0) + 1);
  const a = JSON.parse(answerText).answer;
  for (const f of a.flags) {
    for (const rule of f.bends) {
      add(rule);
    }
  }
  for (const k of [
    "overlapping",
    "leading",
    "walks",
    "stillNeeded",
    "spread"
  ]) {
    if (a[k].length) {
      add(k);
    }
  }
  if (a.wholeFlags.length) {
    add("whole");
  }
  const says = (l, x) => String(l.text).includes(x);
  if (
    a.overlapping.some(
      (l) => says(l, "Electives ·") && l.rules.includes("placeCapacity")
    )
  ) {
    add("crowdedByElectives");
  }
  if (a.overlapping.some((l) => says(l, "in use by"))) {
    add("otherProgramNamed");
  }
  if (Object.keys(a.lowered).length) {
    add("lowered");
  }
  if (a.cells.filled < a.cells.total) {
    add("cellsNotAllFilled");
  }
  add(a.hasCoverageTargets ? "hasCoverageTargets" : "noCoverageTargets");
  if (a.hasSpreadTargets) {
    add("hasSpreadTargets");
  }
  const { camp, days } = week;
  if ((camp.replacedDates || []).length) {
    add("specialDay");
  }
  if ((camp.locks || []).length) {
    add("lockedEmpty");
  }
  if (camp.dayNaming) {
    add("numberedDays");
  }
  if ((camp.weekExceptions || []).length) {
    add("closedOffering");
  }
  if (
    days.some((d) =>
      (d.items || []).some((i) => i.kind === "E" && i.id === ELECTIVE_ID)
    )
  ) {
    add("electiveSetPlaced");
  }
  if (days.some((d) => d.problem)) {
    add("problemDay");
  }
  if (week.real) {
    add("real");
  }
}
