/**
 * Rainy day (repo docs/adr/0019; desktop src/utils/rainyDay.js planRainyDay): one day's outdoor
 * activities switched to their rain plans. Pure: the editor saves the result as one edit.
 *
 * On the day, each activity cell (not a fixed or recurring activity, an event, an elective, or
 * something not set up yet) whose activity is outdoors is one of:
 * - `spans`: it runs longer than one time block, so it is left as it is;
 * - `locked`: a cell the director locked (Generated Schedule): a Lock beats a switch, as it beats
 *   a paste (ADR 0008 part 9);
 * - `switches`: it switches indoors: to its rain plan when that fits (the director's choice,
 *   over its weekly maximum or not), or else to the first indoor activity in the Activities
 *   screen's order that fits and keeps the bunk at or under that activity's weekly maximum
 *   (its whole week as it stands, `options.week`), and only when none does, the first that fits
 *   over it. An activity at most 0 times a week is never taken from the list (CLOSE-4.9);
 * - `full`: it has an indoor rain plan but nothing indoors fits. It keeps its activity and gets
 *   the "Rain plan full" mark;
 * - `noPlan`: it has no rain plan, or its rain plan is outdoors too, and nothing indoors fits.
 * An indoor activity fits a cell when it is one block long, set up for the group, runs then (its
 * When it runs, ADR 0031), not already the group's that day, and has room in that block: its groups at once aren't taken and its place
 * isn't full (counting what stays, what has switched before it, a fixed or recurring activity at
 * the place, and other programs' groups, as the checks count them).
 * Cells are taken block by block, and in each block group by group, so the same day always
 * switches the same cells. A cell `skip` names (someone else's change since, ADR 0008 §24) or
 * where the group isn't at camp is left out of all of these, and counts as what it holds.
 */
import { FIELD } from "./engine.schema.schema.mjs";
import {
  otherProgramsAt,
  placementsOf,
  readActivities,
  readLocations,
  readOtherPrograms,
  readProgram,
  roomTaken,
  runsAt,
  startsActivity,
  weekdayOf
} from "./engine.engine.engine.mjs";
import { placementIn, slots } from "./engine.weekEditor.slotEdits.mjs";

export const RAIN_PLAN_FULL = "Rain plan full: choose another";

/**
 * Rainy day's rule in plain words (CLOSE-4.5, CLOSE-4.9): what planRain does, as the rainy_day
 * tool's description (connect/capabilities.js) and the skill's special-days note say it. A test
 * holds both to this text, so a change to the rule here fails until they say it too.
 */
export const RAINY_DAY_RULE = `Each one-block outdoor activity on that day switches indoors, to its rain plan when that fits, or else to the first indoor activity, in the Activities screen's order, that fits (one block long, set up for the group, runs then, not closed this week nor at a location closed this week, has room, and not already the group's that day) and leaves the group at or under that activity's most times a week, counting its whole week as it stands; only when none does, to the first that fits over it (still shown in the problems list). An activity set to at most 0 times a week is never taken this way: it is for placing by hand or as a chosen rain plan. One longer than one time block, a locked cell and a group away from camp stay as they are; one that nothing indoors fits keeps its activity, and if it has an indoor rain plan it is marked "${RAIN_PLAN_FULL}".`;

const never = () => false;

/** An Id as the first 15 characters, so a mark matches whichever length a day wrote it in. */
const short = (id) => String(id || "").slice(0, 15);

/** A "Rain plan full" mark: "group Id|time block Id|activity Id" (RainMarks on the server). */
export function markOf(groupId, blockId, activityId) {
  return `${groupId}|${blockId}|${activityId}`;
}

// The last part of a switched cell's mark (RainMarks.SWITCHED).
const SWITCHED = "switched";

/**
 * A switched cell's mark: "group Id|time block Id|rain plan Id|switched" (repo docs/adr/0019
 * choice 9). The Schedules page draws its raindrop from it (issue #129).
 */
export function switchedOf(groupId, blockId, activityId) {
  return `${markOf(groupId, blockId, activityId)}|${SWITCHED}`;
}

function hasMark(day, parts) {
  const wanted = parts.map((part, i) => (i < 3 ? short(part) : part)).join("|");
  return ((day && day.rain) || []).some(
    (mark) =>
      mark
        .split("|")
        .map((part, i) => (i < 3 ? short(part) : part))
        .join("|") === wanted
  );
}

/** Whether a day's "Rain plan full" marks name this cell holding this activity. */
export function isMarked(day, groupId, blockId, activityId) {
  return hasMark(day, [groupId, blockId, activityId]);
}

/** Whether a rainy day switched this cell to this activity, its rain plan. */
export function isSwitched(day, groupId, blockId, activityId) {
  return hasMark(day, [groupId, blockId, activityId, SWITCHED]);
}

/**
 * The marks a rainy day leaves on its day: the ones it had (a mark whose cell changes is dropped
 * when the day is saved, RainMarks.keptOn) and this switch's own, once each.
 */
export function marksAfter(before, made) {
  return [...new Set([...(before || []), ...(made || [])])];
}

/**
 * What a rainy day needs from the season's setup (the records the editor's draft carries):
 * activities ({ outdoor, rainPlanId, atOnce, locationId }), how many groups fit each place, where
 * fixed and recurring activities and elective sets (electivePlaces: readElectivePlaces) are, and
 * other programs' groups by day and time block: what the checks count room with (roomTaken).
 */
export function rainModel(draft, weekDays, electivePlaces = new Map()) {
  const records = (draft && draft.activityRecords) || [];
  const catalog = readActivities(records);
  const activities = new Map();
  records.forEach((r) => {
    const read = catalog.get(r.Id);
    activities.set(r.Id, {
      outdoor: Boolean(r[FIELD.Activity.Outdoor]),
      rainPlanId: r[FIELD.Activity.RainPlan] || null,
      atOnce: read ? read.atOnce : 1,
      // Its most times a week for a bunk: null for no limit (the checks' weeklyMax).
      max: read ? read.max : null,
      locationId: read ? read.locationId : null,
      span: read ? read.span : 1
    });
  });
  // The indoor activities a cell can switch to, in the Activities screen's order (the order
  // both screens list draft.activities in): none closed this week, nor at a place closed this
  // week (CLOSE-4.2).
  const closed = new Set((draft && draft.closed) || []);
  const listed = ((draft && draft.activities) || []).map((a) => a.id);
  const order = [...new Set([...listed, ...catalog.keys()])];
  const indoor = order.filter((id) => {
    const act = activities.get(id);
    return (
      act &&
      catalog.has(id) &&
      !act.outdoor &&
      !closed.has(id) &&
      !(act.locationId && closed.has(act.locationId))
    );
  });
  const notFor = new Map(
    ((draft && draft.activities) || []).map((a) => [
      a.id,
      new Set(a.notFor || [])
    ])
  );
  const places = readLocations((draft && draft.locationRecords) || []);
  const { setTimeLocations } = readProgram({
    fixedActivities: (draft && draft.fixedActivityRecords) || [],
    recurringActivities: (draft && draft.recurringActivityRecords) || []
  });
  const days = weekDays || [];
  const { othersAt } = otherProgramsAt(
    readOtherPrograms((draft && draft.otherPrograms) || []),
    days
  );
  const indexOf = new Map(days.map((d, i) => [d.dateValue, i]));
  return {
    activities,
    // The checks' own reading of the activities and places (roomTaken counts with them).
    catalog,
    locations: places,
    electivePlaces: electivePlaces || new Map(),
    indoor,
    isFor: (activityId, groupId) =>
      !(notFor.get(activityId) || new Set()).has(groupId),
    fit: (locationId) => {
      const place = places.get(locationId);
      return place ? place.fit : null;
    },
    setTimeLocations,
    othersAt: (kind, id, dateValue, blockId) => {
      const d = indexOf.get(dateValue);
      return d === undefined ? 0 : othersAt(kind, id, d, blockId) || 0;
    }
  };
}

/**
 * The rainy day for one day (the editor's day shape). options: skip(g, b), isAway(g, b),
 * isLocked(g, b), by the day's own indexes. Returns { switches: [{ g, b, from, to }], full: [{ g,
 * b, activityId }], noPlan, spans, locked: [{ g, b }] }.
 */
export function planRain(day, model, options = {}) {
  const { skip = never, isAway = never, isLocked = never, week } = options;
  const result = { switches: [], full: [], noPlan: [], spans: [], locked: [] };
  if (!day || day.problem || !day.rows) {
    return result;
  }
  const rows = day.groups.map((grp, g) => slots(day, g));
  const candidates = [];
  day.blocks.forEach((block, b) => {
    day.groups.forEach((grp, g) => {
      const slot = rows[g][b];
      if (!slot || !startsActivity(slot) || skip(g, b) || isAway(g, b)) {
        return;
      }
      const activityId = slot.slice(2);
      const act = model.activities.get(activityId);
      if (!act || !act.outdoor) {
        return;
      }
      if (placementIn(rows[g], b).length > 1) {
        result.spans.push({ g, b });
        return;
      }
      if (isLocked(g, b)) {
        result.locked.push({ g, b });
        return;
      }
      const plan = act.rainPlanId ? model.activities.get(act.rainPlanId) : null;
      const named = plan && !plan.outdoor ? act.rainPlanId : null;
      candidates.push({ g, b, activityId, named });
    });
  });
  const leaving = new Set(candidates.map((c) => `${c.g}|${c.b}`));

  // How full each activity and place is in each block without the cells leaving, as the checks
  // count it (roomTaken: what stays, a fixed or recurring activity at its place, an elective set
  // at its offerings' places, other programs' groups), and what this switch puts there as it goes.
  const groupIndex = new Map(day.groups.map((grp, g) => [grp.id, g]));
  const taken = roomTaken(
    [day],
    {
      activities: model.catalog,
      locations: model.locations,
      setTimeLocations: model.setTimeLocations,
      electivePlaces: model.electivePlaces,
      othersAt: (kind, id, d, blockId) =>
        model.othersAt(kind, id, day.dateValue, blockId)
    },
    placementsOf([day]).filter(
      (p) => !leaving.has(`${groupIndex.get(p.groupId)}|${p.first}`)
    )
  );
  const added = new Map();
  const add = (key) => added.set(key, (added.get(key) || 0) + 1);
  const book = (b, activityId) => {
    add(`activity|${b}|${activityId}`);
    const act = model.activities.get(activityId);
    if (act && act.locationId && model.fit(act.locationId) !== null) {
      add(`place|${b}|${act.locationId}`);
    }
  };
  // The activities each group has that day: "g|id" (CLOSE-4.9: no repeat in a day).
  const held = new Set();
  const hold = (g, identity) => {
    if (startsActivity(identity)) {
      held.add(`${g}|${identity.slice(2)}`);
    }
  };
  rows.forEach((row, g) =>
    row.forEach((slot, b) => {
      if (slot && !leaving.has(`${g}|${b}`)) {
        hold(g, slot);
      }
    })
  );

  // How many times each group has each activity in the week as it stands ("group Id|activity
  // Id"), as the weekly maximum counts it (checks.js weeklyMax): the whole week when given, else
  // the day alone. Cells this switch changes are on this day, and a bunk has an activity once a
  // day, so a switch never adds to a count it reads later.
  const times = new Map();
  placementsOf(week || [day])
    .filter((p) => p.kind === "A")
    .forEach((p) => {
      const key = `${p.groupId}|${p.id}`;
      times.set(key, (times.get(key) || 0) + 1);
    });

  const weekday = weekdayOf(day.dateValue);
  candidates.forEach((c) => {
    const groupId = day.groups[c.g].id;
    const at = `0|${c.b}`;
    const fits = (id) => {
      const act = model.activities.get(id);
      if (
        act.span > 1 ||
        !model.isFor(id, groupId) ||
        !runsAt(model.catalog.get(id), day.blocks[c.b].id, weekday) ||
        held.has(`${c.g}|${id}`)
      ) {
        return false;
      }
      const doing =
        taken.activity(id, at) + (added.get(`activity|${c.b}|${id}`) || 0);
      const fit = act.locationId ? model.fit(act.locationId) : null;
      const there =
        fit === null
          ? 0
          : taken.place(act.locationId, at) +
            (added.get(`place|${c.b}|${act.locationId}`) || 0);
      return (
        (act.atOnce === null || doing < act.atOnce) &&
        (fit === null || there < fit)
      );
    };
    // The rain plan is the director's choice: first, over its limit or not. Otherwise the
    // first indoor activity that fits and leaves the bunk at or under its weekly maximum, and
    // only when none does, the first that fits over it (CLOSE-4.9). An activity at most 0 times
    // a week is for placing by hand or as a chosen rain plan, never taken from the list
    // (LOCK-4.12, GEN-7.3).
    const under = (id) => {
      const { max } = model.activities.get(id);
      return max === null || (times.get(`${groupId}|${id}`) || 0) < max;
    };
    const others = model.indoor.filter(
      (id) => model.activities.get(id).max !== 0 && fits(id)
    );
    const to =
      c.named && model.indoor.includes(c.named) && fits(c.named)
        ? c.named
        : others.find(under) || others[0];
    if (to) {
      result.switches.push({ g: c.g, b: c.b, from: c.activityId, to });
      book(c.b, to);
      hold(c.g, `A:${to}`);
      times.set(`${groupId}|${to}`, (times.get(`${groupId}|${to}`) || 0) + 1);
    } else {
      if (c.named) {
        result.full.push({ g: c.g, b: c.b, activityId: c.activityId });
      } else {
        result.noPlan.push({ g: c.g, b: c.b });
      }
      book(c.b, c.activityId);
    }
  });
  return result;
}

/**
 * The receipt (desktop rainyReceiptText): "Rainy Monday: 3 switched to rain plans, 1 full, 2
 * without a rain plan, 1 longer than one block, left as is", or "… nothing outdoors to switch".
 * A locked cell (Generated) is said the same way: "1 locked, left as is".
 */
export function rainReceipt(label, plan) {
  return `${label}: ${rainCounts(plan)}`;
}

/** The receipt's counts alone ("3 switched to rain plans, 1 full"). */
export function rainCounts(plan) {
  const parts = [];
  if (plan.switches.length) {
    parts.push(`${plan.switches.length} switched to rain plans`);
  }
  if (plan.full.length) {
    parts.push(`${plan.full.length} full`);
  }
  if (plan.noPlan.length) {
    parts.push(`${plan.noPlan.length} without a rain plan`);
  }
  if (plan.spans.length) {
    parts.push(`${plan.spans.length} longer than one block, left as is`);
  }
  if (plan.locked.length) {
    parts.push(`${plan.locked.length} locked, left as is`);
  }
  return parts.length ? parts.join(", ") : "nothing outdoors to switch";
}
