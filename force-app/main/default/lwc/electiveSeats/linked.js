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
 *   (linkedSetPlan, engine care PR 8) and says so; here it is a problem in words.
 * - Two linked choices of one offering sharing a period: the first by name keeps it as a set, the
 *   other is filled one period at a time (linkedSetPlan); here it is a problem in words.
 * - A camper it doesn't cover (their division left out, or holding none of its periods) has their
 *   choice of it counted as its activity, and said (desktop D6 amendment 2026-09-30,
 *   BUNDLE_TIER_NOT_COVERED): never dropped.
 * - A camper it covers who can't have it as a set (the engine's UNSUPPORTED_LINKED_CHOICE for
 *   campers) is the engine's to say (linkedGiven, through ./given.js); here it is put in names.
 */

import { spokenWeekday } from "c/dayNames";

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
];

/** "Tuesday" for "2027-07-06", the same in every time zone and language. */
export function weekdayOf(day) {
  const [y, m, d] = String(day).split("-").map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

/** The key every division's copy of a linked choice shares, and a choice of it names. */
export function linkedKey(linkedChoiceId) {
  return `linked|${linkedChoiceId}`;
}

/** The linked choice a seat came from: the Id before the division ("<Id>|<division>"). */
export function linkedIdOf(engineLinkedId) {
  return engineLinkedId ? String(engineLinkedId).split("|")[0] : null;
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
 * The run's linked choices for the engine: { linkedChoices, linkedChoiceTimes, usable, problems }.
 * usable: linked choice Id -> { choice, offering, periods: Set("Tuesday|<block>"), timeKeys: the
 * run's times its copies hold, copies: [{ id, times, missing }] }.
 * problems: [{ key, ids, name, text }] in the linked choices' order: a period this schedule doesn't
 * have for a division it applies to. ids: the linked choices the problem is about.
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
  const divisionName = new Map(
    [...run.groups.values()].map((g) => [g.divisionId, g.divisionName])
  );

  const linkedChoices = [];
  const linkedChoiceTimes = [];
  const usable = new Map();
  const problems = [];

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
      timeKeys: new Set(),
      copies: []
    };
    usable.set(choice.id, use);
    const present = [...divisionOrder.keys()].filter((divisionId) =>
      periods.some((p) => timeAt.has(`${p.weekday}|${p.blockId}|${divisionId}`))
    );
    divisionsFor(choice, present).forEach((divisionId) => {
      const id = `${choice.id}|${divisionId}`;
      const copy = { id, times: [], missing: false };
      use.copies.push(copy);
      linkedChoices.push({
        id,
        key: linkedKey(choice.id),
        name: choice.name
      });
      periods.forEach((p) => {
        const time = timeAt.get(`${p.weekday}|${p.blockId}|${divisionId}`);
        const where = missingWhere(run, p, divisionName.get(divisionId));
        if (!time) {
          problems.push({
            key: `missing|${id}|${p.weekday}|${p.blockId}`,
            ids: [choice.id],
            name: choice.name,
            text: `Not on this schedule ${where}`
          });
        } else if (!(time.offeringIds || []).includes(offering.id)) {
          problems.push({
            key: `closed|${id}|${p.weekday}|${p.blockId}`,
            ids: [choice.id],
            name: choice.name,
            text: `${offering.name} isn't offered ${where}`
          });
        }
        const timeId = time
          ? time.key
          : `missing|${p.weekday}|${p.blockId}|${divisionId}`;
        copy.times.push(timeId);
        if (time) use.timeKeys.add(time.key);
        else copy.missing = true;
        linkedChoiceTimes.push({
          linkedChoiceId: id,
          timeId,
          activityId: offering.activityId,
          offeringId: offering.id
        });
      });
    });
  });

  return { linkedChoices, linkedChoiceTimes, usable, problems };
}

function timeWordsOf(time) {
  return `${spokenWeekday(weekdayOf(time.day))} ${time.startTime || time.blockName}`;
}

/** "at Thursday 12:30 for Seniors": a period by its weekday and its block's start or name. */
function missingWhere(run, period, division) {
  const block = run.times.find((t) => t.blockId === period.blockId);
  const when = block ? block.startTime || block.blockName : "that time";
  return `at ${spokenWeekday(period.weekday)} ${when}${division ? ` for ${division}` : ""}`;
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

/**
 * What the engine says became of the linked choices (c/electiveEngine linkedGiven), in names:
 * - problems, as linkedOf's: a linked choice set aside because another of the same offering, kept
 *   as a set, shares a time with it (two offerings' may share: each takes its own offering's
 *   seats there, slice E9);
 * - split: [{ camperId, linkedChoiceId, name, reason, keptName?, timeKey? }], the campers who asked
 *   for one but can't have it as a set. The engine fills theirs one period at a time;
 * - unchecked: the engine gave no answer (given null or missing), so the two above are not known.
 */
export function namedGiven(run, linked, given) {
  if (!given) return { problems: [], split: [], unchecked: true };
  const { setAside, split } = given;
  const nameOfCopy = (copyId) => {
    const use = linked.usable.get(linkedIdOf(copyId));
    return use ? use.choice.name : "";
  };
  return {
    unchecked: false,
    problems: setAside.map(({ id, keptId, timeId }) => {
      const time = run.timeByKey.get(timeId);
      return {
        key: `shared|${id}`,
        ids: [linkedIdOf(id)],
        name: nameOfCopy(id),
        text: `Shares ${time ? timeWordsOf(time) : "a time"} with "${nameOfCopy(keptId)}", which was kept as a set`,
        shared: true
      };
    }),
    split: split.map(({ camperId, id, reason, keptId, timeId }) => ({
      camperId,
      linkedChoiceId: linkedIdOf(id),
      name: nameOfCopy(id),
      reason,
      ...(keptId ? { keptName: nameOfCopy(keptId), timeKey: timeId } : {})
    }))
  };
}
