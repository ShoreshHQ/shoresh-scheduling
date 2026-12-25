/**
 * The rulebook's step cases (rulebook/README.md, "A step case"): the state a week build is in
 * after each protocol step (docs/engine/protocol.md, "The files, by step"), written down in the
 * neutral shape so any engine can be held to it one step at a time.
 *
 * The engine tells a watcher when a step is done (generateWeekSteps' watch.stepDone): step "1"
 * with what it read, every later step with the build's ledgers (weekState.js). This file turns
 * those into plain JSON; it never changes what the engine builds. Maps and Sets keep their
 * engine's order (a list of [key, value] pairs or a list), since the order is part of the build.
 */
import { generateWeekSteps, measureWeek, notesOf, whyOf } from "c/engine";
import { actsAsBuilt } from "../../force-app/main/default/lwc/engine/sameness";
import { identity } from "../../force-app/main/default/lwc/engine/grid";
import { engineInput, inSeason } from "./adapter";

const pairs = (map) => [...map];

/** A cell as grid.js names it: "" Open, "kind:id", "^kind:id" carrying on. */
function slotOf(cell) {
  if (!cell) {
    return "";
  }
  return (cell.carriesOn ? "^" : "") + identity(cell.item);
}

function actRead(a) {
  return {
    id: a.id,
    name: a.name,
    locationId: a.locationId,
    span: a.span,
    min: a.min,
    fullMin: a.fullMin,
    max: a.max,
    atOnce: a.atOnce,
    atOnceBlank: a.atOnceBlank,
    sameDivision: a.sameDivision,
    sortOrder: a.sortOrder,
    priority: a.priority,
    early: a.early,
    off: [...a.off],
    leaders: a.leaders
  };
}

/** Step 1, read and check setup (GEN-1.x): what the build read, or why it stopped. */
export function readState(told) {
  if (!told.ok) {
    return { ok: false, says: told.says };
  }
  const { model, setupBlank, replaced } = told;
  return {
    ok: true,
    firstDay: model.firstDay,
    mode: model.mode,
    seed: model.seed,
    groups: [...model.groups.values()],
    groupIds: model.groupIds,
    acts: model.acts.map(actRead),
    // The activities as a build works through them (sameness.js, GEN-9.10).
    asBuilt: actsAsBuilt(model).acts.map((a) => ({
      id: a.id,
      locationId: a.locationId,
      atOnce: a.atOnce,
      ...(a.area ? { area: a.area } : {})
    })),
    eligibility: pairs(model.eligibility).map(([id, set]) => [id, [...set]]),
    fit: pairs(model.fit),
    areas: pairs(model.areas),
    setTimeLocation: pairs(model.setTimeLocation),
    everyActivity: pairs(model.everyActivity).map(([id, a]) => [
      id,
      a.locationId
    ]),
    locks: [...model.locks],
    // Each place an elective set takes up, and which session each of the week's groups is in
    // there (GEN-2.2, ELECT-4.10).
    electivePlaces: pairs(model.electivePlaces).map(([setId, list]) => [
      setId,
      list.map((p) => ({
        activityId: p.activityId,
        locationId: p.locationId,
        sessions: model.groupIds.map((g) => [g, p.sessionOf(g)])
      }))
    ]),
    otherPlace: pairs(model.otherPlace),
    otherActivity: pairs(model.otherActivity),
    otherPlaceNames: pairs(model.otherPlaceNames),
    days: model.days.map((day) => ({
      index: day.index,
      date: day.date,
      weekday: day.weekday,
      blocks: day.blocks,
      cells: pairs(day.cells).map(([g, row]) => [g, row.map(slotOf)])
    })),
    setupBlank,
    replaced: replaced.map((day) => day.dateValue)
  };
}

const keyOfSlot = (st) => (s) => st.keyOf(s);

/** A 64-bit FNV-1a hash of text's UTF-16 code units, as 16 hex digits. */
export function fnv64(text) {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

/**
 * The tie-break draws (GEN-3.11): thousands in a big camp, so the case keeps how many, the first
 * and last three (to show where a mismatch is), and a 64-bit FNV-1a over them all in order.
 */
function tieDigest(st) {
  const draws = [];
  for (const s of st.freeSlots) {
    for (const a of st.acts) {
      draws.push(st.tieOf(s, a));
    }
  }
  return {
    count: draws.length,
    first: draws.slice(0, 3),
    last: draws.slice(-3),
    digest: fnv64(JSON.stringify(draws))
  };
}

/** Steps 2 to 8: the build's ledgers (weekState.js) as they stand. */
export function ledgerState(step, st) {
  const out = {
    assigned: pairs(st.assigned),
    spanTails: [...st.spanTails],
    keptKeys: [...st.keptKeys],
    usageCount: pairs(st.usageCount),
    dailyUsage: pairs(st.dailyUsage),
    placeUsage: pairs(st.placeUsage),
    activityUsers: pairs(st.activityUsers),
    electiveDivisions: pairs(st.electiveDivisions).map(([k, set]) => [
      k,
      [...set]
    ]),
    emptyCells: st.emptyCells,
    ruleChecks: st.ruleChecks,
    looksUsed: st.looksUsed,
    leftForNeverBlank: st.leftForNeverBlank
  };
  if (step === "2") {
    // The cells to fill and the cells left alone (weekFixed.js readGrid).
    out.openSlots = st.openSlots.map(keyOfSlot(st));
    out.freeSlots = st.freeSlots.map(keyOfSlot(st));
    out.busyThen = [...st.busyThen.keys()];
    out.lockedOpen = [...st.lockedOpen];
    out.away = [...st.away];
    out.keptCells = pairs(st.keptCells).map(([k, c]) => [
      k,
      identity(c.item),
      c.head
    ]);
  }
  if (step === "3") {
    out.tieKeys = tieDigest(st);
    out.earlyDays = pairs(st.earlyDays).map(([k, set]) => [k, [...set]]);
  }
  if (step === "8.10-8.18") {
    out.openCells = st.openCells;
    out.searchMoves = st.searchMoves;
  }
  return out;
}

/** The steps ported to Rust, which every step case holds (rulebook/ported-steps.json). */
export const PORTED_STEPS = require("../ported-steps.json").steps;

/** Every protocol step a step case can hold, in the order they run. */
export const STEPS = [
  "1",
  "2",
  "3",
  "4-6",
  "8.1-8.8",
  "7",
  "8.10-8.18",
  "8.19-8.23"
];

/**
 * Step 9, write the why (GEN-9.x): what the finished week was checked with that the camp alone
 * doesn't say (given: the placements kept as the director's, so a weekly-limit dot skips them,
 * and the floor as step 8 found it, in codes), and everything said of it: checkWeek's answer (its dots as the week's flags), each Open cell's
 * reason, the setup and floor notes, the week's measure (measure.js, with each activity as the
 * screens list it) and the notes kept with the saved week, read back for the Why list
 * (notes.js). The finished week itself is the week case's days.
 */
export function whyState({ built, check, checked, floor, result }, input) {
  const notes = notesOf(result);
  const why = whyOf(notes, input, input.terms);
  const list = [...check.activities.values()].map((a) => ({
    id: a.id,
    name: a.name,
    minPerWeek: a.fullMin,
    maxPerWeek: a.max,
    notFor: check.notFor.get(a.id),
    priority: a.priority
  }));
  const measured = measureWeek(checked, list, built);
  return {
    given: { locked: [...check.locked], floor },
    state: {
      flags: result.flags,
      wholeFlags: pairs(checked.wholeFlags),
      overlapping: checked.overlapping,
      leading: checked.leading,
      walks: checked.walks,
      stillNeeded: checked.stillNeeded,
      spread: checked.spread,
      stillNeededBy: checked.stillNeededBy,
      spreadBy: checked.spreadBy,
      cells: checked.cells,
      hasCoverageTargets: checked.hasCoverageTargets,
      hasSpreadTargets: checked.hasSpreadTargets,
      activityIds: checked.activityIds,
      lowered: checked.lowered,
      openReasons: result.openCells.map((c) => c.reason),
      setupNotes: result.setupNotes,
      floorReason: result.floor.reason,
      measure: { ...measured, byActivity: pairs(measured.byActivity) },
      notes,
      why: { open: pairs(why.open), notes: why.notes }
    }
  };
}

/**
 * A camp's build watched: { steps, why, result }. steps: every step up to the floor, in the order the
 * engine ran them: [{ step, build, state }]. build counts the builds of one Generate from 1 (a
 * second build without the minimum repair's leniency, GEN-8.4, or from the imported week,
 * GEN-8.21); step 1 and the floor have none. only: the steps to keep (all by
 * default); each state is copied to plain JSON the moment it is reported, since the engine
 * hands the watcher its live state, which later steps go on changing. why: step 9 on the week kept (whyState), or null
 * when setup stopped the build at step 1. result: the whole answer. runWork: the most work the run
 * may do (GEN-8.8), the engine's own when left out.
 */
export function watchedBuild(camp, only = STEPS, runWork = undefined) {
  const out = [];
  let why = null;
  let build = 0;
  const input = engineInput(camp);
  const keep = (entry) => {
    if (only.includes(entry.step)) {
      out.push(JSON.parse(JSON.stringify(entry)));
    }
  };
  const watch = {
    stepDone(step, told) {
      if (step === "1") {
        keep({ step, state: readState(told) });
      } else if (step === "9") {
        why = JSON.parse(JSON.stringify(whyState(told, input)));
      } else if (step === "8.19-8.23") {
        keep({ step, state: told });
      } else {
        if (step === "2") {
          build += 1;
        }
        if (only.includes(step)) {
          keep({ step, build, state: ledgerState(step, told) });
        }
      }
    }
  };
  const result = inSeason(camp, () => {
    const steps = generateWeekSteps(input, watch, runWork);
    let s = steps.next();
    while (!s.done) {
      // Run to the end; the watcher writes the steps down.
      s = steps.next();
    }
    return s.value;
  });
  return { steps: out, why, result };
}

/** The steps of a camp's build up to the floor (watchedBuild's steps); only: those to keep. */
export function stepsOf(camp, only = STEPS) {
  return watchedBuild(camp, only).steps;
}
