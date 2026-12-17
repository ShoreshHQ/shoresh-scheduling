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
import { hash } from "../../force-app/main/default/lwc/engine/random";
import { engineInput } from "./adapter";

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

/**
 * The tie-break draws (GEN-3.11) as one FNV-1a number over every draw in order: thousands of
 * numbers in a big camp, so the case keeps their digest and how many there are.
 */
function tieDigest(st) {
  const draws = [];
  for (const s of st.freeSlots) {
    for (const a of st.acts) {
      draws.push(st.tieOf(s, a));
    }
  }
  return { count: draws.length, digest: hash(JSON.stringify(draws)) };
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

/**
 * Step 9, write the why (GEN-9.x): what the finished week was checked with that the camp alone
 * doesn't say (given: the placements kept as the director's, so a weekly-limit dot skips them),
 * and everything said of it: checkWeek's answer (its dots as the week's flags), each Open cell's
 * reason, the setup and floor notes, the week's measure (measure.js, with each activity as the
 * screens list it) and the notes kept with the saved week, read back for the Why list
 * (notes.js). The finished week itself is the week case's days.
 */
export function whyState({ built, check, checked, result }, input) {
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
    given: { locked: [...check.locked] },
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
 * A camp's build watched: { steps, why }. steps: every step up to the floor, in the order the
 * engine ran them: [{ step, build, state }]. build counts the builds of one Generate from 1 (a
 * second build without the minimum repair's leniency, GEN-8.4, or from the imported week,
 * GEN-8.21); step 1 and the floor have none. why: step 9 on the week kept (whyState), or null
 * when setup stopped the build at step 1.
 */
export function watchedBuild(camp) {
  const out = [];
  let why = null;
  let build = 0;
  const input = engineInput(camp);
  const watch = {
    stepDone(step, told) {
      if (step === "1") {
        out.push({ step, state: readState(told) });
      } else if (step === "9") {
        why = whyState(told, input);
      } else if (step === "8.19-8.23") {
        out.push({ step, state: told });
      } else {
        if (step === "2") {
          build += 1;
        }
        out.push({ step, build, state: ledgerState(step, told) });
      }
    }
  };
  const steps = generateWeekSteps(input, watch);
  for (let s = steps.next(); !s.done; s = steps.next()) {
    // Run to the end; the watcher writes the steps down.
  }
  return JSON.parse(JSON.stringify({ steps: out, why }));
}

/** Every step of a camp's build up to the floor (watchedBuild's steps). */
export function stepsOf(camp) {
  return watchedBuild(camp).steps;
}
