/**
 * Linked choices in a run (electives slice E8; repo ADR 0016 "Slice E8" and ADR 0018 choices 38 to
 * 44; desktop deriveChoices.js, solvableBundles.js and ADR 2026-09-29-linked-elective-bundles D2,
 * D4 to D6): each linked choice the director set up (ElectiveSeats.LinkedChoiceInfo) as the seat
 * engine takes it, and what keeps one from being placed as a set, worked out from the run each
 * time, as the other problems are. Pure: no server calls, no clock, no chance.
 *
 * - Only a linked choice whose offering is confirmed is used (desktop solvableBundles.js).
 * - It becomes one linked choice per division it applies to (All, Only these, All except) among
 *   the divisions holding at least one of its periods in this run (desktop D2, D4: a set of seats
 *   per division, since a time is one division's). Every one shares the key "linked|<Id>", so a
 *   camper's choice of it reaches the one for their division (the engine's D4 broadcast).
 * - A period this run doesn't have for that division (or where its offering isn't offered) is
 *   still passed (desktop D5): the engine keeps the set whole over the periods it has
 *   (linkedSetPlan, engine care PR 8) and says so; chosenWords.js puts it in words.
 * - Two linked choices of one offering sharing a period: the first by name keeps it as a set, the
 *   other is filled one period at a time (linkedSetPlan); chosenWords.js puts it in words.
 * - A camper it doesn't cover (their division left out, or holding none of its periods) has their
 *   choice of it counted as its activity, and said (desktop D6 amendment 2026-09-30,
 *   BUNDLE_TIER_NOT_COVERED): never dropped.
 * - A camper it covers who can't have it as a set (the engine's UNSUPPORTED_LINKED_CHOICE for
 *   campers) is the engine's to say (linkedGiven, through ./given.js); chosenWords.js puts it in names.
 */

import { weekdayOf } from "./chosenWords";

/** The key every division's copy of a linked choice shares, and a choice of it names. */
export function linkedKey(linkedChoiceId) {
  return `linked|${linkedChoiceId}`;
}

const periodKey = (weekday, blockId) => `${weekday}|${blockId}`;

/** Which divisions a linked choice is for, of those given. */
function divisionsFor(choice, divisionIds) {
  const named = new Set(choice.divisionIds || []);
  if (choice.appliesTo === "OnlyThese") {
    return divisionIds.filter((id) => named.has(id));
  }
  if (choice.appliesTo === "AllExcept") {
    return divisionIds.filter((id) => !named.has(id));
  }
  return divisionIds;
}

/**
 * The run's linked choices for the engine: { linkedChoices, linkedChoiceTimes, usable, gaps }.
 * usable: linked choice Id -> { choice, offering, periods: Set("Tuesday|<block>"), timeKeys: the
 * run's times its copies hold }.
 * gaps: [{ id, divisionId, weekday, blockId, why }] in the linked choices' order: a period a division
 * it applies to can't be given, not on this schedule ("missing") or its offering not offered then
 * ("closed"); chosenWords.js says them.
 */
export function linkedOf(run) {
  const choices = (run.view && run.view.linkedChoices) || [];
  // day|block|division -> the time, by weekday instead of date: "Tuesday|b1|d1".
  const timeAt = new Map();
  run.times.forEach((t) => {
    timeAt.set(`${weekdayOf(t.day)}|${t.blockId}|${t.divisionId}`, t);
  });
  const divisionOrder = new Map();
  run.times.forEach((t) => {
    if (!divisionOrder.has(t.divisionId)) {
      divisionOrder.set(t.divisionId, t.divisionOrder);
    }
  });

  const linkedChoices = [];
  const linkedChoiceTimes = [];
  const usable = new Map();
  const gaps = [];

  choices.forEach((choice) => {
    const offering = run.offeringById.get(choice.offeringId);
    if (!offering || offering.proposed) {
      return;
    }
    const periods = [];
    const seen = new Set();
    (choice.periods || []).forEach((p) => {
      const key = periodKey(p.weekday, p.blockId);
      if (!seen.has(key)) {
        seen.add(key);
        periods.push(p);
      }
    });
    if (periods.length === 0) {
      return;
    }
    const use = {
      choice,
      offering,
      periods: seen,
      timeKeys: new Set()
    };
    usable.set(choice.id, use);
    const present = [...divisionOrder.keys()].filter((divisionId) =>
      periods.some((p) => timeAt.has(`${p.weekday}|${p.blockId}|${divisionId}`))
    );
    divisionsFor(choice, present).forEach((divisionId) => {
      const id = `${choice.id}|${divisionId}`;
      linkedChoices.push({
        id,
        key: linkedKey(choice.id),
        name: choice.name
      });
      periods.forEach((p) => {
        const time = timeAt.get(`${p.weekday}|${p.blockId}|${divisionId}`);
        const why = !time
          ? "missing"
          : (time.offeringIds || []).includes(offering.id)
            ? null
            : "closed";
        if (why) {
          const { weekday, blockId } = p;
          gaps.push({ id: choice.id, divisionId, weekday, blockId, why });
        }
        const timeId = time
          ? time.key
          : `missing|${p.weekday}|${p.blockId}|${divisionId}`;
        if (time) use.timeKeys.add(time.key);
        linkedChoiceTimes.push({
          linkedChoiceId: id,
          timeId,
          activityId: offering.activityId,
          offeringId: offering.id
        });
      });
    });
  });

  return { linkedChoices, linkedChoiceTimes, usable, gaps };
}

/**
 * A camper's choice of a linked choice, as the engine takes it: the linked choice (by its shared
 * key) and, at each of its periods the camper takes, its activity, so a camper who can't have it
 * as a set still has it ranked one period at a time (the engine's own fallback: "filled one
 * period at a time instead"). A choice for one day and period counts only there.
 * Returns { rows, uncovered }, or null when the linked choice can't be used (gone, its offering
 * not confirmed, no periods): the choice then counts as its activity, as it was saved. A camper
 * the linked choice doesn't cover (no copy of it holds any time they take) also keeps the choice
 * as its activity, saved (rows: [base]), with uncovered true so it is said (desktop D6 amendment
 * 2026-09-30: never drop a camper's written answer).
 */
export function linkedRows(run, linked, camper, saved, base) {
  const use = saved.l ? linked.usable.get(saved.l) : null;
  if (!use) {
    return null;
  }
  const mine = run.timesOf(camper);
  if (!mine.some((t) => use.timeKeys.has(t.key))) {
    return { rows: [base], uncovered: true };
  }
  const rows = [{ ...base, key: linkedKey(saved.l) }];
  mine
    .filter((t) => use.periods.has(periodKey(weekdayOf(t.day), t.blockId)))
    .filter((t) => base.timeId == null || t.key === base.timeId)
    .forEach((t) => {
      rows.push({ ...base, key: use.offering.activityId, timeId: t.key });
    });
  return { rows, uncovered: false };
}
