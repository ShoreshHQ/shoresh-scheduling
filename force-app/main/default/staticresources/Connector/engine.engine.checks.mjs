/**
 * The one rules module for a finished week (ADR 0010), shared by Manual Build (ADR 0008 §23) and
 * Generated Schedule: worked out from the grid alone, so the same grid always gets the same dots,
 * whatever order it was filled in. Nothing is stored and nothing is blocked. Written for Manual
 * Build part 3 and moved here so both schedules use it.
 *
 * - Bronze dots on placements, one rule at a time, in the order rules give way (week.js
 *   RELAX_ORDER), in reasonFor's words (words.js): over its weekly limit, twice in a day, not set
 *   up for the group, over its limit of groups at once, sharing a place with another division (an
 *   activity that is for one division at a time), more groups at a place than fit; and a group
 *   busy in two time blocks that overlap. Over its weekly limit dots only the sessions past the
 *   limit, the latest in the week (Greg, 2026-10-17); any other rule broken by several placements
 *   dots all of them (twice in a day dots both). Fixed and recurring activities count toward a
 *   place but never get a dot; so does an elective set, at each place of its offerings: the
 *   groups taking one elective there together count as one (GEN-2.2, readElectivePlaces).
 * - Still needed: each activity and group short of its weekly minimum ("Swim · Bunk 3: 2 still
 *   needed"). Spread across the week: short of its early-week goal ("… still needed by
 *   Wednesday"). Overlapping: each group's cell (day, time block) where one of its placements
 *   breaks a rule that time block shares with other cells (groups at once, same division, place
 *   capacity, busy at an overlapping time), like the desktop's computeOverlaps; a placement
 *   running two time blocks that clashes in one is one cell. Filled: cells filled, of the cells to
 *   fill.
 *
 * A placement counts once, however many time blocks it runs. A day that can't be read is left out.
 */
import { numberedDay, spokenWeekday } from "./engine.dayNames.dayNames.mjs";
import {
  CARRIES_ON,
  KIND,
  OPEN,
  isSetTime as holdsSetTime,
  owner,
  slots
} from "./engine.engine.grid.mjs";
import { areaWord, compareText } from "./engine.terms.terms.mjs";
import { earlyDates, minutes, runsAt, weekdayOf } from "./engine.engine.setup.mjs";
import { BUSY, OFF_TIME, RELAX_ORDER, RULE as RULES } from "./engine.engine.week.mjs";
import { reasonFor } from "./engine.engine.words.mjs";

/** The rules in the order they give way, then the time-overlap check, then When it runs. */
const RULE = [...RELAX_ORDER, BUSY, OFF_TIME];

export { weekdayOf };

/** An activity's SortOrder; none goes last. */
function sortValue(act) {
  return typeof act.sortOrder === "number" && Number.isFinite(act.sortOrder)
    ? act.sortOrder
    : Number.POSITIVE_INFINITY;
}

/** Day names by weekday (1 Monday ... 7 Sunday), for the lines that name a day. */
const DAY_NAMES = [
  "",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];

/** A date as the lines say it: its weekday, or "Day 3" in a numbered-days season (WEEK-1.7). */
export function dayWord(date) {
  return numberedDay(date) || DAY_NAMES[weekdayOf(date)] || "";
}

/** Every placement in the readable days: where it starts, how long it runs, what it is. */
export function placementsOf(days) {
  const list = [];
  (days || []).forEach((day, d) => {
    if (day.problem) {
      return;
    }
    day.groups.forEach((grp, g) => {
      const row = slots(day, g);
      row.forEach((slot, b) => {
        if (slot === OPEN || slot.startsWith(CARRIES_ON)) {
          return;
        }
        let length = 1;
        while (row[b + length] === CARRIES_ON + slot) {
          length += 1;
        }
        const colon = slot.indexOf(":");
        list.push({
          d,
          groupId: grp.id,
          groupName: grp.name,
          first: b,
          length,
          kind: slot.slice(0, colon),
          id: slot.slice(colon + 1),
          key: `${day.dateValue}|${grp.id}|${day.blocks[b].id}`
        });
      });
    });
  });
  return list;
}

const NONE = new Map();
const isActivity = (p) => p.kind === "A";
const isSetTime = (p) => p.kind === "F" || p.kind === "R";
// An elective set placed on the grid (its record's Id), not one noted from a file by name.
const PLACED_ELECTIVE = /^E:[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/;
const isElective = (p) => PLACED_ELECTIVE.test(`${p.kind}:${p.id}`);

/** Placements by a key, in the order met. */
function groupBy(list, keyOf) {
  const map = new Map();
  list.forEach((item) => {
    const key = keyOf(item);
    if (key === null) {
      return;
    }
    if (!map.has(key)) {
      map.set(key, []);
    }
    map.get(key).push(item);
  });
  return map;
}

/** The time block index of an occupancy key "d|b". */
const blockOf = (at) => Number(at.split("|")[1]);

/** What a placement is called on its day's grid. */
const itemName = (day, p) =>
  (day.items.find((i) => i.kind === p.kind && i.id === p.id) || {}).name;

/** Each placement in each time block it covers: "d|b" -> placements. */
function occupancy(placements) {
  const map = new Map();
  placements.forEach((p) => {
    for (let b = p.first; b < p.first + p.length; b++) {
      const key = `${p.d}|${b}`;
      if (!map.has(key)) {
        map.set(key, []);
      }
      map.get(key).push(p);
    }
  });
  return map;
}

// ---------- the rules: each returns flags [{ p, rule, reason, b }] ----------
// b: the time block the rule is broken in, for the rules a time block shares with other cells.

/**
 * Placements in the order they happen: by day, then their first block's start time, then its
 * place in the day's blocks, then its Id.
 */
function inWeekOrder(ctx, list) {
  const start = (p) => {
    const t = minutes(ctx.days[p.d].blocks[p.first].startTime);
    return t === null ? Number.POSITIVE_INFINITY : t;
  };
  return [...list].sort(
    (a, b) =>
      compareText(ctx.days[a.d].dateValue, ctx.days[b.d].dateValue) ||
      start(a) - start(b) ||
      a.first - b.first ||
      compareText(
        ctx.days[a.d].blocks[a.first].id,
        ctx.days[b.d].blocks[b.first].id
      )
  );
}

function weeklyMax(ctx) {
  const flags = [];
  groupBy(
    ctx.placements.filter(isActivity),
    (p) => `${p.groupId}|${p.id}`
  ).forEach((list) => {
    const act = ctx.activities.get(list[0].id);
    if (act && act.max === 0) {
      // At most 0 times a week: placed by hand only (a special day's, or one typed into a cell:
      // LOCK-4.12). A placement the director made is never over; one a build made still is
      // (GEN-7.3: the weekly max is a preference).
      list
        .filter((p) => !ctx.byHand && !ctx.locked.has(p.key))
        .forEach((p) =>
          flags.push({
            p,
            rule: RULES.WEEKLY_MAX,
            reason: reasonFor(RULES.WEEKLY_MAX)
          })
        );
    } else if (act && act.max !== null && list.length > act.max) {
      // Only the sessions past the limit, the latest in the week (Greg, 2026-10-17), and of
      // those not a locked one while an unlocked one can carry the dot instead: the director's
      // choices win (coordinator, 2026-10-17).
      const ordered = inWeekOrder(ctx, list);
      const extra = list.length - act.max;
      const unlocked = ordered.filter((p) => !ctx.locked.has(p.key));
      const locked = ordered.filter((p) => ctx.locked.has(p.key));
      const fromLocked = Math.max(0, extra - unlocked.length);
      [
        ...unlocked.slice(unlocked.length - Math.min(extra, unlocked.length)),
        ...locked.slice(locked.length - fromLocked)
      ].forEach((p) =>
        flags.push({
          p,
          rule: RULES.WEEKLY_MAX,
          reason: reasonFor(RULES.WEEKLY_MAX)
        })
      );
    }
  });
  return flags;
}

function onceADay(ctx) {
  const flags = [];
  groupBy(
    ctx.placements.filter(isActivity),
    (p) => `${p.groupId}|${p.d}|${p.id}`
  ).forEach((list) => {
    if (list.length > 1) {
      list.forEach((p) =>
        flags.push({
          p,
          rule: RULES.ONCE_A_DAY,
          reason: reasonFor(RULES.ONCE_A_DAY)
        })
      );
    }
  });
  return flags;
}

function eligibility(ctx) {
  const flags = ctx.placements
    .filter((p) => isActivity(p) && ctx.notFor(p.id).has(p.groupId))
    .map((p) => ({
      p,
      rule: RULES.ELIGIBILITY,
      reason: reasonFor(RULES.ELIGIBILITY, { groupName: p.groupName })
    }));
  return flags;
}

/**
 * An activity placed at a day and time block its When it runs leaves out (a hand edit, or a
 * placement from before the box was unticked): shown on the placement, never refused (ADR 0031
 * A4, CORE-4.8).
 */
function offTime(ctx) {
  return ctx.placements
    .filter((p) => {
      const act = isActivity(p) && ctx.activities.get(p.id);
      if (!act || !act.off || !act.off.size) {
        return false;
      }
      const day = ctx.days[p.d];
      const weekday = weekdayOf(day.dateValue);
      return day.blocks
        .slice(p.first, p.first + p.length)
        .some((block) => !runsAt(act, block.id, weekday));
    })
    .map((p) => ({ p, rule: OFF_TIME, reason: reasonFor(OFF_TIME) }));
}

function groupsAtOnce(ctx) {
  const flags = [];
  ctx.occupancy.forEach((here, at) => {
    groupBy(here.filter(isActivity), (p) => p.id).forEach((list, actId) => {
      const act = ctx.activities.get(actId);
      const others = ctx.others("activity", actId, at);
      if (
        !act ||
        act.atOnce === null ||
        ctx.room.activity(actId, at) <= act.atOnce
      ) {
        return;
      }
      const words = { groupsAtOnce: act.atOnce, terms: ctx.t };
      const reason = reasonFor(RULES.GROUPS_AT_ONCE, {
        ...words,
        otherProgram: others > 0
      });
      list.forEach((p) =>
        flags.push({
          p,
          rule: RULES.GROUPS_AT_ONCE,
          reason,
          b: blockOf(at),
          words,
          otherProgram: others > 0
        })
      );
    });
  });
  // A placement over several blocks says it once: "with another program" if any block has them.
  const withOthers = new Set(
    flags.filter((f) => f.otherProgram).map((f) => f.p.key)
  );
  return flags.map((f) => ({
    ...f,
    whole: reasonFor(RULES.GROUPS_AT_ONCE, {
      ...f.words,
      otherProgram: withOthers.has(f.p.key)
    })
  }));
}

/** Where a placement takes place, if it is a place the camp has set up. */
function placeOf(ctx, p) {
  let locationId = null;
  if (isActivity(p)) {
    const act = ctx.activities.get(p.id) || ctx.everyActivity.get(p.id);
    locationId = act ? act.locationId : null;
  } else if (isSetTime(p)) {
    locationId = ctx.setTimeLocations.get(p.id) || null;
  }
  return locationId && ctx.locations.has(locationId) ? locationId : null;
}

function sameDivision(ctx) {
  const flags = [];
  const division = (p) => ctx.divisions.get(p.groupId) || null;
  const strict = (p) => {
    const act = isActivity(p) ? ctx.activities.get(p.id) : null;
    return Boolean(act && act.sameDivision);
  };
  ctx.occupancy.forEach((here, at) => {
    const b = blockOf(at);
    // At a place: a group doing a one-division activity shares it with no other division. A
    // bunk in an elective set is at each of its offerings' places, as for "more groups than fit"
    // (ADR 0018 choice 24; GEN-6.4).
    byPlace(ctx, here).forEach((list, locationId) => {
      const place = ctx.locations.get(locationId).name;
      const reason = reasonFor(RULES.SAME_DIVISION, {
        placeName: place,
        terms: ctx.t
      });
      const clashing = new Set();
      // Another program's groups there are another division.
      const others = ctx.others("place", locationId, at);
      list.filter(strict).forEach((x) => {
        if (others > 0) {
          clashing.add(x);
        }
        list
          .filter((y) => y !== x && division(y) !== division(x))
          .forEach((y) => {
            clashing.add(x);
            clashing.add(y);
          });
      });
      [...clashing]
        .filter(isActivity)
        .forEach((p) =>
          flags.push({ p, rule: RULES.SAME_DIVISION, reason, b })
        );
    });
    // The activity itself: its groups at the same time are of one division (with a place, the
    // place above already compares them), and another program's groups doing it are another.
    groupBy(here.filter(isActivity), (p) => (strict(p) ? p.id : null)).forEach(
      (list, actId) => {
        const locationId = placeOf(ctx, list[0]);
        const mixed = !locationId && new Set(list.map(division)).size > 1;
        if (!mixed && !ctx.others("activity", actId, at)) {
          return;
        }
        const reason = reasonFor(RULES.SAME_DIVISION, {
          placeName: locationId ? ctx.locations.get(locationId).name : null,
          terms: ctx.t
        });
        list.forEach((p) =>
          flags.push({ p, rule: RULES.SAME_DIVISION, reason, b })
        );
      }
    );
  });
  return flags;
}

/**
 * The placements at each place in one time block: each at its own place, and an elective set at
 * every place its offerings use (ADR 0018 slice E5; desktop computeOverlaps.js), once per group.
 * How many groups that is to the place: groupsThere.
 */
function byPlace(ctx, here) {
  const places = groupBy(here, (p) => placeOf(ctx, p));
  here.filter(isElective).forEach((p) =>
    new Set(
      (ctx.electivePlaces.get(p.id) || []).map((place) => place.locationId)
    ).forEach((locationId) => {
      if (!ctx.locations.has(locationId)) {
        return;
      }
      if (!places.has(locationId)) {
        places.set(locationId, []);
      }
      places.get(locationId).push(p);
    })
  );
  return places;
}

/**
 * How many groups are at a place, of byPlace's placements there: each placement, but an elective
 * once however many bunks of a division take it together, since only the campers who chose it are
 * there (GEN-2.2, Greg 2026-12-11). Two electives of one set there are two.
 */
function groupsThere(ctx, list, locationId) {
  const sessions = new Set();
  let placed = 0;
  (list || []).forEach((p) => {
    if (!isElective(p)) {
      placed += 1;
      return;
    }
    ctx.electivePlaces.get(p.id).forEach((place) => {
      const session = place.sessionOf(p.groupId);
      if (place.locationId === locationId && session !== null) {
        sessions.add(`${p.id}|${place.activityId}|${session}`);
      }
    });
  });
  return placed + sessions.size;
}

function placeCapacity(ctx) {
  const flags = [];
  ctx.occupancy.forEach((here, at) => {
    byPlace(ctx, here).forEach((list, locationId) => {
      const place = ctx.locations.get(locationId);
      const movable = list.filter(isActivity);
      const others = ctx.others("place", locationId, at);
      if (ctx.room.place(locationId, at) <= place.fit || !movable.length) {
        return;
      }
      const words = { placeName: place.name, terms: ctx.t };
      const inUseBy = others > 0 ? ctx.otherNames(locationId, at) : [];
      const reason = reasonFor(RULES.PLACE_CAPACITY, { ...words, inUseBy });
      movable.forEach((p) =>
        flags.push({
          p,
          rule: RULES.PLACE_CAPACITY,
          reason,
          b: blockOf(at),
          words,
          inUseBy
        })
      );
    });
  });
  // A placement over several blocks says it once, naming what is there in any of them.
  const names = new Map();
  flags.forEach((f) => {
    const set = names.get(f.p.key) || new Set();
    f.inUseBy.forEach((name) => set.add(name));
    names.set(f.p.key, set);
  });
  return flags.map((f) => ({
    ...f,
    whole: reasonFor(RULES.PLACE_CAPACITY, {
      ...f.words,
      inUseBy: [...names.get(f.p.key)].sort(compareText)
    })
  }));
}

/**
 * How many groups each activity and each place has in a time block of the days ("d|b"), counted
 * as groupsAtOnce and placeCapacity count them: the placements there (a fixed or recurring
 * activity at its place, an elective set at every place its offerings use, ADR 0018 slice E5) and
 * other programs' groups. model: as checkWeek's (activities, locations, setTimeLocations,
 * electivePlaces, othersAt). placements: placementsOf(days), or some of them. Answers
 * { activity(id, at), place(locationId, at) }.
 */
export function roomTaken(days, model, placements = placementsOf(days)) {
  const ctx = {
    activities: model.activities || new Map(),
    locations: model.locations || new Map(),
    everyActivity: model.everyActivity || NONE,
    setTimeLocations: model.setTimeLocations || new Map(),
    electivePlaces: model.electivePlaces || new Map()
  };
  const others = (kind, id, at) => {
    if (!model.othersAt) {
      return 0;
    }
    const [d, b] = at.split("|").map(Number);
    return model.othersAt(kind, id, d, days[d].blocks[b].id) || 0;
  };
  const here = occupancy(placements);
  const size = (list) => (list ? list.length : 0);
  return {
    activity: (id, at) =>
      size(
        groupBy((here.get(at) || []).filter(isActivity), (p) => p.id).get(id)
      ) + others("activity", id, at),
    place: (locationId, at) =>
      groupsThere(
        ctx,
        byPlace(ctx, here.get(at) || []).get(locationId),
        locationId
      ) + others("place", locationId, at)
  };
}

/**
 * A place over what fits with no activity there to carry the dot (elective sets, or fixed and
 * recurring activities, alone or together), at a time an elective set is on anywhere: what
 * Finalize would refuse as double-booked (ELECT-5.15), so the week's checks list it first
 * (CORE-6.1), once, by the first elective set with anyone there, else the first thing there:
 * marks for the overlapping lines only, never a dot. undotted: nothing there has a dot (a special
 * day), so a place with an activity is marked too.
 */
function crowdedByElectives(ctx, undotted = false) {
  const marks = [];
  ctx.occupancy.forEach((here, at) => {
    if (!here.some(isElective)) {
      return;
    }
    byPlace(ctx, here).forEach((list, locationId) => {
      const place = ctx.locations.get(locationId);
      if (
        (!undotted && list.some(isActivity)) ||
        // Nobody on this schedule is there: only other programs, or electives not open to them.
        groupsThere(ctx, list, locationId) === 0 ||
        ctx.room.place(locationId, at) <= place.fit
      ) {
        return;
      }
      marks.push({
        p:
          list.find(
            (p) => isElective(p) && groupsThere(ctx, [p], locationId) > 0
          ) || list[0],
        rule: RULES.PLACE_CAPACITY,
        reason: reasonFor(RULES.PLACE_CAPACITY, {
          placeName: place.name,
          terms: ctx.t,
          inUseBy: ctx.otherNames(locationId, at)
        }),
        b: blockOf(at)
      });
    });
  });
  return marks;
}

/** A group with something in two time blocks whose times overlap (blocks that touch don't). */
function busy(ctx) {
  const flags = [];
  const reason = reasonFor(BUSY);
  ctx.days.forEach((day, d) => {
    if (day.problem) {
      return;
    }
    const times = day.blocks.map((block) => [
      minutes(block.startTime),
      minutes(block.endTime)
    ]);
    day.groups.forEach((grp) => {
      const holder = new Map();
      ctx.occupancy.forEach((here, at) => {
        const [dd, b] = at.split("|").map(Number);
        const p = dd === d ? here.find((x) => x.groupId === grp.id) : null;
        if (p) {
          holder.set(b, p);
        }
      });
      for (let b1 = 0; b1 < times.length; b1++) {
        for (let b2 = b1 + 1; b2 < times.length; b2++) {
          const [s1, e1] = times[b1];
          const [s2, e2] = times[b2];
          const p1 = holder.get(b1);
          const p2 = holder.get(b2);
          const overlap =
            s1 !== null &&
            e1 !== null &&
            s2 !== null &&
            e2 !== null &&
            s1 < e2 &&
            s2 < e1;
          if (!overlap || !p1 || !p2 || p1 === p2) {
            continue;
          }
          // Each in the time block it holds: both cells are the group busy twice.
          [
            [p1, b1],
            [p2, b2]
          ]
            .filter(([p]) => isActivity(p))
            .forEach(([p, b]) => flags.push({ p, rule: BUSY, reason, b }));
        }
      }
    });
  });
  return flags;
}

// ---------- still to place ----------

/** Groups in the week, in the order they first appear. */
function weekGroups(days) {
  const seen = new Map();
  (days || []).forEach((day) =>
    (day.groups || []).forEach((grp) => {
      if (!seen.has(grp.id)) {
        seen.set(grp.id, grp.name);
      }
    })
  );
  return seen;
}

function stillToPlace(ctx) {
  const stillNeeded = [];
  const spread = [];
  // The same, as data: entry i is line i's activity, group and how many are missing.
  const stillNeededBy = [];
  const spreadBy = [];
  const groups = weekGroups(ctx.days);
  const readable = ctx.days.filter((day) => !day.problem);
  const heads = groupBy(
    ctx.placements.filter(isActivity),
    (p) => `${p.groupId}|${p.id}`
  );
  // As the engine lists them: group by group, then activity by SortOrder and Id.
  const activities = [...ctx.activities.values()].sort(
    (a, b) => sortValue(a) - sortValue(b) || compareText(a.id, b.id)
  );
  // The days an early-week goal counts for a group: the first N days of the run it is at camp
  // (special days are already out of the week; a day the group isn't in doesn't count).
  const earlyFor = (act, groupId) =>
    earlyDates(
      readable
        .filter((day) => (day.groups || []).some((grp) => grp.id === groupId))
        .map((day) => day.dateValue),
      act.early.byDay,
      ctx.firstDay
    );
  groups.forEach((groupName, groupId) => {
    activities.forEach((act) => {
      if (ctx.notFor(act.id).has(groupId)) {
        return;
      }
      const mine = heads.get(`${groupId}|${act.id}`) || [];
      if (mine.length < act.min) {
        const missing = act.min - mine.length;
        stillNeeded.push(`${act.name} · ${groupName}: ${missing} still needed`);
        stillNeededBy.push({ activityId: act.id, groupId, missing });
      }
      const early = act.early ? earlyFor(act, groupId) : null;
      if (early && early.size) {
        const done = mine.filter((p) =>
          early.has(ctx.days[p.d].dateValue)
        ).length;
        if (done < act.early.count) {
          const missing = act.early.count - done;
          const byDay = DAY_NAMES[act.early.byDay];
          spread.push(
            `${act.name} · ${groupName}: ${missing} still needed by ${spokenWeekday(byDay)}`
          );
          spreadBy.push({ activityId: act.id, groupId, missing, byDay });
        }
      }
    });
  });
  return {
    stillNeeded,
    spread,
    stillNeededBy,
    spreadBy
  };
}

/**
 * Cells filled, of the cells to fill: at camp, not a fixed or recurring activity, not a special
 * event or day (counters and Still to place leave them out, ADR 0014 slice 4), not a trip a file
 * noted (counted as a special event is, SPECIAL-1.6, Greg 2026-12-05), not an elective
 * set placed on the grid (ADR 0018 slice E5; desktop: elective cells don't count toward placed;
 * one noted from a file by name counts as before), and not a cell
 * the director locked empty (Generated Schedule: a Lock on an Open cell keeps it empty).
 */
/**
 * Each cell the week's filled count counts, in order: { day, groupId, b, item } (item: the
 * cell's identity, '' for Open). Away cells, fixed and recurring activities, specials, trips, placed
 * electives and cells locked Open aren't counted. ctx: checkWeek's model (isAway, isLockedOpen)
 * and the days.
 */
export function countedCells(ctx, days) {
  const out = [];
  days.forEach((day) => {
    if (day.problem) {
      return;
    }
    day.groups.forEach((grp, g) => {
      slots(day, g).forEach((slot, b) => {
        const item = owner(slot);
        // A fixed or recurring activity is left out where the week has one, and, where setup's
        // own cells are known (Manual Build), where setup puts one whatever the cell holds: typing
        // over one or clearing it never moves the total (LOCK-4.10), and one setup has since
        // moved (until Update to match setup) isn't counted as filled.
        const setTime =
          holdsSetTime(item) ||
          (!!ctx.setUpAt &&
            !!ctx.setUpAt(day.dateValue, grp.id, day.blocks[b].id));
        if (
          ctx.isAway(grp.id, day.blocks[b].id) ||
          setTime ||
          item.startsWith(`${KIND.EVENT}:`) ||
          item.startsWith(`${KIND.SPECIAL_DAY}:`) ||
          item.startsWith(`${KIND.TRIP}:`) ||
          PLACED_ELECTIVE.test(item) ||
          (item === OPEN &&
            ctx.isLockedOpen(grp.id, day.dateValue, day.blocks[b].id))
        ) {
          return;
        }
        out.push({ day, groupId: grp.id, b, item });
      });
    });
  });
  return out;
}

/**
 * A staff member leading two different activities placed in the same time block of a day
 * (CORE-6.20): one line per person, day and time block, by day and time block, the activities in the
 * order the day's groups first have them. Shown, never fixed: the build only takes care that its
 * last tie-breaks add none (weekTies.js). The same
 * activity with several groups at once is no conflict.
 */
function leading(ctx, words) {
  const lines = [];
  [...ctx.occupancy.keys()]
    .map((at) => at.split("|").map(Number))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .forEach(([d, b]) => {
      const byPerson = new Map();
      const row = (p) =>
        ctx.days[d].groups.findIndex((grp) => grp.id === p.groupId);
      [...ctx.occupancy.get(`${d}|${b}`)]
        .filter(isActivity)
        .sort((x, y) => row(x) - row(y))
        .forEach((p) => {
          const act = ctx.activities.get(p.id);
          ((act && act.leaders) || []).forEach((person) => {
            const led = byPerson.get(person.id) || { person, acts: [] };
            if (!led.acts.includes(act)) {
              led.acts.push(act);
            }
            byPerson.set(person.id, led);
          });
        });
      const day = ctx.days[d];
      byPerson.forEach(({ person, acts }) => {
        if (acts.length < 2) {
          return;
        }
        const names = acts.map((a) => a.name);
        const said = `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
        lines.push({
          dateValue: day.dateValue,
          blockId: day.blocks[b].id,
          staffId: person.id,
          activityIds: acts.map((a) => a.id),
          text: `${person.name} leads ${said} · ${words.dayName(day.dateValue)} · ${day.blocks[b].name}`
        });
      });
    });
  return lines;
}

// A day a group changes area of camp this many times or more is noted (ADR 0031 C3): one change, a
// morning at the lakefront and an afternoon on the fields, is a camp's usual plan.
const WALKS_NOTED = 2;

// The area of a place with none, once the camp names one: the rest of camp. No name is it, since
// an area's spaces are trimmed (setup.js areaKey).
const REST_OF_CAMP = " ";

/**
 * Movement between areas of camp (CORE-6.21): one row per group with a day of WALKS_NOTED or more
 * changes of area, those days inside, the most first, then the groups' own order. A change is
 * counted between one activity's place and the next one's that day. Anything else placed (a fixed
 * or recurring activity, an event, an elective set) starts the count again, since no schedule can
 * save the change to it; an Open cell, or an activity with no place, is passed over. Noted, never
 * something to look at; a camp with no areas gets none.
 */
function walks(ctx, words) {
  if (![...ctx.locations.values()].some((place) => place.area)) {
    return [];
  }
  const byGroup = groupBy(ctx.placements, (p) => p.groupId);
  const rows = [];
  weekGroups(ctx.days).forEach((name, groupId) => {
    const byDay = groupBy(byGroup.get(groupId) || [], (p) => p.d);
    const days = [...byDay.keys()]
      .sort((a, b) => a - b)
      .map((d) => ({
        dateValue: ctx.days[d].dateValue,
        changes: areaChanges(ctx, byDay.get(d))
      }))
      .filter(({ changes }) => changes >= WALKS_NOTED);
    if (!days.length) {
      return;
    }
    const total = days.reduce((sum, { changes }) => sum + changes, 0);
    const each = days
      .map((day) => `${words.dayName(day.dateValue)}: ${day.changes}`)
      .join(", ");
    rows.push({
      groupId,
      name,
      total,
      text: `${name}: ${total} changes of ${areaWord(ctx.t)}. ${each}.`,
      days
    });
  });
  return rows.sort((a, b) => b.total - a.total);
}

/** How many times one group's day changes area of camp. */
function areaChanges(ctx, placements) {
  let last = null;
  let changes = 0;
  [...placements]
    .sort((x, y) => x.first - y.first)
    .forEach((p) => {
      if (!isActivity(p)) {
        last = null;
        return;
      }
      const at = placeOf(ctx, p);
      if (!at) {
        return;
      }
      const area = ctx.locations.get(at).area || REST_OF_CAMP;
      if (last && area !== last) {
        changes += 1;
      }
      last = area;
    });
  return changes;
}

function filledCount(ctx) {
  const cells = countedCells(ctx, ctx.days);
  return {
    filled: cells.filter((c) => c.item !== OPEN).length,
    total: cells.length
  };
}

/** A week's days with what the rules read of them (checkWeek's model and words). */
function contextOf(days, model, words) {
  const placements = placementsOf(days);
  const notForSets = new Map(
    [...(model.notFor || new Map())].map(([id, list]) => [id, new Set(list)])
  );
  const ctx = {
    days: days || [],
    placements,
    occupancy: occupancy(placements),
    activities: model.activities || new Map(),
    locations: model.locations || new Map(),
    divisions: model.divisions || new Map(),
    everyActivity: model.everyActivity || NONE,
    setTimeLocations: model.setTimeLocations || new Map(),
    electivePlaces: model.electivePlaces || new Map(),
    notFor: (id) => notForSets.get(id) || new Set(),
    isAway: model.isAway || (() => false),
    isLockedOpen: model.isLockedOpen || (() => false),
    // Manual Build: what setup puts in a cell (dateValue, groupId, blockId), or null.
    setUpAt: model.setUpAt || null,
    locked: model.locked || new Set(),
    // Every placement is the director's own (Manual Build, a special day's plan): LOCK-4.12.
    byHand: !!model.byHand,
    // The camp's normal first day of the week: an early-week goal's days count from it.
    firstDay: model.firstDay || 1,
    // Other programs' groups (G5): kind "place" or "activity", its Id, and "d|b". Both schedules
    // pass them (the engine's checkModel, Manual Build through otherProgramsAt).
    others: (kind, id, at) => {
      if (!model.othersAt) {
        return 0;
      }
      const [d, b] = at.split("|").map(Number);
      return model.othersAt(kind, id, d, days[d].blocks[b].id) || 0;
    },
    // What other programs are doing at a place in "d|b", by name (none for what the user
    // can't read).
    otherNames: (locationId, at) => {
      if (!model.otherNamesAt) {
        return [];
      }
      const [d, b] = at.split("|").map(Number);
      return model.otherNamesAt(locationId, d, days[d].blocks[b].id) || [];
    },
    t: words.t
  };
  // How full each activity and place is, as a rainy day counts it too (roomTaken).
  ctx.room = roomTaken(ctx.days, model, placements);
  return ctx;
}

/** checkWeek's overlapping lines, from marks ({ p, rule, reason, b }): one per group's cell. */
function overlappingLines(ctx, marks, words) {
  const cells = new Map();
  marks.forEach(({ p, rule, reason, b }) => {
    const key = `${p.d}|${b}|${p.groupId}`;
    const cell = cells.get(key) || { p, b, rules: [], reasons: [] };
    if (!cell.rules.includes(rule)) {
      cell.rules.push(rule);
    }
    if (!cell.reasons.includes(reason)) {
      cell.reasons.push(reason);
    }
    cells.set(key, cell);
  });
  const row = (c) =>
    ctx.days[c.p.d].groups.findIndex((grp) => grp.id === c.p.groupId);
  return [...cells.values()]
    .sort((a, b) => a.p.d - b.p.d || a.b - b.b || row(a) - row(b))
    .map((c) => {
      const day = ctx.days[c.p.d];
      const blockName = day.blocks[c.b].name;
      return {
        dateValue: day.dateValue,
        groupId: c.p.groupId,
        blockId: day.blocks[c.b].id,
        rules: c.rules,
        text: `${isActivity(c.p) ? c.p.groupName : itemName(day, c.p)} · ${words.dayName(day.dateValue)} · ${blockName}: ${c.reasons.join(" · ")}`
      };
    });
}

/**
 * A week checked (checkWeek's answer), with a line more for each place Finalize would refuse as
 * double-booked on a special day's own schedule (GEN-9.12, SPECIAL-6.2): nothing else on a special
 * day is checked. specials: the week's special days (WeekSpecials.ReplacedDay: plan, and whole
 * when other programs' groups are on it too); dates: the week's days; model:
 * specialDayModel's, with no other programs' regular use of the day, which the special day
 * replaces too (ELECT-5.13); words: as checkWeek's.
 */
export function withSpecialDays(checked, specials, dates, model, words) {
  const days = (specials || [])
    .filter((special) => dates.includes(special.dateValue))
    .map((special) => ({
      ...(special.whole || special.plan),
      dateValue: special.dateValue
    }))
    .filter((day) => !day.problem && day.groups && day.blocks && day.rows);
  if (!days.length) {
    return checked;
  }
  const ctx = contextOf(days, model, words);
  const lines = overlappingLines(ctx, crowdedByElectives(ctx, true), words);
  return {
    ...checked,
    overlapping: [...checked.overlapping, ...lines].sort((a, b) =>
      compareText(a.dateValue, b.dateValue)
    )
  };
}

/**
 * The week checked. model: { activities (readActivities), everyActivity (every activity's { locationId },
 * so one off this week but still on the grid counts at its place), locations (readLocations), divisions
 * and setTimeLocations (readProgram), electivePlaces (readElectivePlaces), notFor: activity Id -> group Ids it isn't set up for,
 * isAway(groupId, blockId), locked (placement keys the director locked), byHand (every placement
 * is the director's: Manual Build), isLockedOpen(groupId,
 * dateValue, blockId) (a cell locked empty, not counted as to fill), othersAt(kind, id, dayIndex,
 * blockId), otherNamesAt(locationId, dayIndex, blockId) }. words: { t (camp terms),
 * dayName(dateValue) }.
 *
 * Returns { flags: placement key "date|groupId|firstBlockId" -> its reasons ("A · B"), bends:
 * the same key -> its rules (RULE values and BUSY, in give-way order), wholeFlags: the same key
 * -> only its reasons about the placement as a whole (weekly limit, once a day, who it is for),
 * not those about a time block it shares with other cells (overlapping says those), placements,
 * overlapping ([{ dateValue, groupId, blockId, rules, text }]: one per group's cell where a
 * placement breaks a rule shared with other cells there, by day, then time block, then the
 * day's group order; rules in give-way order; text "Bunk 3 · Monday · Period 2: reason · reason";
 * and one per place elective sets alone overfill, "Chugim · Monday · Period 2: reason", at their
 * first cell),
 * stillNeeded, spread (lines of text), stillNeededBy ([{ activityId, groupId,
 * missing }], entry i for line i), spreadBy ([{ activityId, groupId, missing, byDay }], byDay the
 * day's name as the line says it), cells: { filled, total }, hasCoverageTargets and
 * hasSpreadTargets (some activity has a weekly minimum / an early-week goal: without one, the
 * screens don't show that counter, desktop ScheduleScreen), activityIds (the activities checked:
 * on Generated, those running this week) }.
 */
export function checkWeek(days, model, words) {
  const ctx = contextOf(days, model, words);
  const { placements } = ctx;
  const marks = [
    weeklyMax,
    onceADay,
    eligibility,
    groupsAtOnce,
    sameDivision,
    placeCapacity,
    busy,
    offTime
  ].map((rule) => rule(ctx));

  const reasons = new Map();
  // Each placement's reasons that are about it as a whole, not about one time block it shares
  // with other cells (those are the overlapping cell's own): the Why list's placement row.
  const wholeReasons = new Map();
  const bends = new Map();
  const inCells = [];
  marks
    .flat()
    .sort((a, b) => RULE.indexOf(a.rule) - RULE.indexOf(b.rule))
    // whole: the placement's one sentence for a rule broken in several of its blocks; reason:
    // this block's own (the Overlapping line for that cell).
    .forEach(({ p, rule, reason, b, whole }) => {
      if (b !== undefined) {
        inCells.push({ p, rule, reason, b });
      } else {
        const own = wholeReasons.get(p.key) || [];
        if (!own.includes(reason)) {
          own.push(reason);
        }
        wholeReasons.set(p.key, own);
      }
      const list = reasons.get(p.key) || [];
      const said = whole || reason;
      if (!list.includes(said)) {
        list.push(said);
      }
      reasons.set(p.key, list);
      const rules = bends.get(p.key) || [];
      if (!rules.includes(rule)) {
        rules.push(rule);
      }
      bends.set(p.key, rules);
    });
  const flags = new Map(
    [...reasons].map(([key, list]) => [key, list.join(" · ")])
  );
  const overlapping = overlappingLines(
    ctx,
    [...inCells, ...crowdedByElectives(ctx)],
    words
  );

  // Which targets the camp has set (desktop hasCoverageTargets / hasSpreadTargets): with none, a
  // count of zero means nothing was checked, so the screens don't show that counter.
  const activities = [...ctx.activities.values()];
  return {
    flags,
    wholeFlags: new Map(
      [...wholeReasons].map(([key, list]) => [key, list.join(" · ")])
    ),
    bends,
    placements,
    overlapping,
    leading: leading(ctx, words),
    walks: walks(ctx, words),
    ...stillToPlace(ctx),
    cells: filledCount(ctx),
    hasCoverageTargets: activities.some((a) => a.min > 0),
    hasSpreadTargets: activities.some((a) => !!a.early),
    activityIds: [...ctx.activities.keys()],
    // The minimums a short week lowered (WEEK-4.2, shortWeekMinimums), by activity Id: the
    // counter measures against these, as the build placed them.
    lowered: Object.fromEntries(
      [...ctx.activities]
        .filter(([, a]) => a.fullMin !== undefined && a.fullMin !== a.min)
        .map(([id, a]) => [id, a.min])
    )
  };
}
