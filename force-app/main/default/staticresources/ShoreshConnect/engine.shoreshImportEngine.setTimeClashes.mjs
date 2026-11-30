/*
 * INGEST-3.16: the clashes a save refuses among a season's fixed and recurring activities, found
 * as the server finds them (SetTimeClashes: an item past the last time block or ticked for a day
 * its program doesn't run, SetTimeGroupClashes: two items with one group at once,
 * SetTimeLocationClashes: more groups at a place than fit), each one rather than only the first,
 * so the import's review can ask about every one before Add. The server's first clash is this
 * list's first: the shared examples hold the two equal (staticresources/ShoreshRuleExamples.json,
 * setTimeClashes; ruleExamples.test.js and SetTimeClashExamplesTest).
 *
 * A plan, as SetTimePlan holds it:
 * - weeks: [{ id, name }] in date order; none: one stand-in week every item runs in.
 * - off: { [group or location id]: [week ids] }: a group away, or a place closed, that week.
 * - locations: { [id]: { name, fits } }.
 * - items: [{ name, term ("FixedActivity" | "RecurringActivity"), program, start (block index, or
 *   null), length, days (ticked; a fixed activity's are its program's), groupIds (those it takes),
 *   weekIds (null: every week), locationId, earlyDay, early (blocks earlier that day) }], in the
 *   save's order: fixed activities, then recurring ones, each by program and sort order.
 * - a program: { days: [..], blocks: [{ name, start, end (minutes), partOfDay }] in the order of
 *   the day, groups: [{ id, name, availability }] }.
 */
import { atCamp } from "./engine.shoreshSetupRules.shoreshSetupRules.mjs";

export const PAST_END = "PAST_END";
export const CLOSED_DAY = "CLOSED_DAY";
export const SAME_GROUP = "SAME_GROUP";
export const OVER_LOCATION = "OVER_LOCATION";

const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday"
];
const STAND_IN = { id: "", name: null };

/** Every clash in the plan, in the order the server looks: shape, then groups, then places. */
export function setTimeClashes(plan) {
  const weeks = plan.weeks && plan.weeks.length ? plan.weeks : [STAND_IN];
  const ctx = {
    weeks,
    off: plan.off || {},
    locations: plan.locations || {},
    items: plan.items || []
  };
  return [...shapeClashes(ctx), ...groupClashes(ctx), ...placeClashes(ctx)];
}

// ---------- an item's cells (SetTimePlan.Item) ----------

function runDays(item) {
  return item.days.filter((d) => item.program.days.includes(d));
}

/** The blocks it takes every day, cut short at the end of the day. */
function span(item) {
  const last = Math.min(item.start + item.length, item.program.blocks.length);
  return range(item.start, last);
}

/** The blocks it takes on a day: on its early day, from earlier too. */
function spanOn(item, day) {
  const every = span(item);
  if (!day || day !== item.earlyDay || !(item.early > 0) || !every.length) {
    return every;
  }
  return [...range(Math.max(0, item.start - item.early), item.start), ...every];
}

function range(from, to) {
  return Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
}

/** The groups it takes in a block: those it covers that are at camp then. */
function groupsIn(item, block) {
  const partOfDay = item.program.blocks[block].partOfDay;
  return item.program.groups.filter(
    (g) => item.groupIds.has(g.id) && atCamp(g.availability, partOfDay)
  );
}

function runsIn(item, week) {
  return !item.weekIds || item.weekIds.has(week.id);
}

function isOff(ctx, target, week) {
  return (ctx.off[target] || []).includes(week.id);
}

// ---------- SetTimeClashes.shape ----------

function shapeClashes(ctx) {
  const found = [];
  for (const item of ctx.items) {
    if (
      item.start === null ||
      item.start === undefined ||
      item.start + item.length > item.program.blocks.length
    ) {
      found.push({ kind: PAST_END, item });
      continue;
    }
    const closed = item.days.find((d) => !item.program.days.includes(d));
    if (closed) {
      found.push({ kind: CLOSED_DAY, item, day: closed });
    }
  }
  return found;
}

// ---------- SetTimeGroupClashes ----------

/** Two items with one group in one block on one day, in a week both run and the group is there. */
function groupClashes(ctx) {
  const found = [];
  const seen = new Set();
  const taken = new Map();
  const fits = ctx.items.filter((i) => !shapeClashes({ items: [i] }).length);
  fits.forEach((item) => {
    for (const day of WEEKDAYS.filter((d) => runDays(item).includes(d))) {
      for (const block of spanOn(item, day)) {
        for (const group of groupsIn(item, block)) {
          const key = `${group.id}|${block}|${day}`;
          const there = taken.get(key) || [];
          for (const other of there) {
            const pair = `${fits.indexOf(other)}|${fits.indexOf(item)}`;
            const week = seen.has(pair)
              ? null
              : ctx.weeks.find(
                  (w) =>
                    runsIn(other, w) &&
                    runsIn(item, w) &&
                    !isOff(ctx, group.id, w)
                );
            if (week) {
              seen.add(pair);
              found.push({
                kind: SAME_GROUP,
                item,
                other,
                group,
                block,
                blockName: item.program.blocks[block].name,
                day,
                week: week.id,
                weekName: week.name
              });
            }
          }
          there.push(item);
          taken.set(key, there);
        }
      }
    }
  });
  return found;
}

// ---------- SetTimeLocationClashes ----------

/** A place with more groups at once than fit: the busiest moment of each place, week and day. */
function placeClashes(ctx) {
  const visits = new Map();
  for (const item of ctx.items) {
    if (!item.locationId || !ctx.locations[item.locationId]) {
      continue;
    }
    if (shapeClashes({ items: [item] }).length) {
      continue;
    }
    const everyDay = new Set(span(item));
    const list = visits.get(item.locationId) || [];
    for (const block of spanOn(item, item.earlyDay)) {
      list.push({
        item,
        block: item.program.blocks[block],
        groups: groupsIn(item, block),
        onlyOn: everyDay.has(block) ? null : item.earlyDay
      });
    }
    visits.set(item.locationId, list);
  }
  const found = [];
  for (const [locationId, list] of visits) {
    const location = ctx.locations[locationId];
    for (const week of ctx.weeks) {
      for (const day of WEEKDAYS) {
        const during = list
          .filter(
            (v) =>
              runsIn(v.item, week) &&
              !isOff(ctx, locationId, week) &&
              runDays(v.item).includes(day) &&
              (v.onlyOn === null || v.onlyOn === day)
          )
          .map((v) => ({
            ...v,
            count: v.groups.filter((g) => !isOff(ctx, g.id, week)).length
          }));
        const busiest = crowded(location, during, day, week);
        if (busiest) {
          found.push({ ...busiest, location: { id: locationId, ...location } });
        }
      }
    }
  }
  return found;
}

function crowded(location, visits, day, week) {
  let busiest = null;
  for (const visit of visits) {
    const at = {
      kind: OVER_LOCATION,
      item: visit.item,
      count: 0,
      names: [],
      // The items there then (the import's review asks about its own among them).
      items: [],
      blockName: visit.block.name,
      day,
      week: week.id,
      weekName: week.name
    };
    for (const other of visits) {
      if (
        other.count > 0 &&
        other.block.start <= visit.block.start &&
        other.block.end > visit.block.start
      ) {
        at.count += other.count;
        if (!at.names.includes(other.item.name)) {
          at.names.push(other.item.name);
        }
        if (!at.items.includes(other.item)) {
          at.items.push(other.item);
        }
      }
    }
    if (at.count > location.fits && (!busiest || at.count > busiest.count)) {
      busiest = at;
    }
  }
  return busiest;
}
