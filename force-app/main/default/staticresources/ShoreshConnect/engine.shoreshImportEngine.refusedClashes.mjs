/*
 * INGEST-3.16: every clash the save would refuse that a fixed or recurring activity this import
 * adds is part of is asked in the review, so a director who answers every question never has Add
 * refused with nothing to fix. The season as the save would leave it (the camp's own fixed and
 * recurring activities, with the import's changes to them, beside the import's new ones) is
 * checked by the server's own rules (setTimeClashes.js); each new item in a clash is one question
 * per name and program, its answer applied before the next clash is looked for. INGEST-3.11's
 * question (a recurring activity in a fixed activity's time block) is asked first, in clashes.js,
 * and is never asked twice.
 */
import { FIELD, CHILDREN, childRows } from "./engine.shoreshSchema.shoreshSchema.mjs";
import { around, blockIndexOf } from "./engine.shoreshImportEngine.clashes.mjs";
import { partOf } from "./engine.shoreshImportEngine.availability.mjs";
import { LEAVE_OUT } from "./engine.shoreshImportEngine.reading-constants.mjs";
import {
  CLOSED_DAY,
  OVER_LOCATION,
  SAME_GROUP,
  setTimeClashes
} from "./engine.shoreshImportEngine.setTimeClashes.mjs";
import { WEEKDAYS } from "./engine.shoreshImportEngine.text.mjs";

/** Recurring at its other time blocks, not those the other item holds then (as INGEST-3.11). */
export const AROUND = "around";
/** Only on the days its program runs. */
export const OTHER_DAYS = "otherDays";
/** With no place. */
export const NO_PLACE = "noPlace";

const MS_PER_MINUTE = 60000;
function minutesOf(ms) {
  return ms === null || ms === undefined
    ? null
    : Math.round(ms / MS_PER_MINUTE);
}

function refusedId(t, name) {
  return `refused|${t.name}|${name}`;
}

// ---------- the season as the save would leave it ----------

/**
 * Each program as the save leaves it, by its id (a program the camp has) or key (a new one):
 * its days, its time blocks in the order of the day, and its groups.
 */
function programsAfter(input) {
  const { existing, timetables, groups, availability } = input;
  const programs = new Map();
  for (const entry of (existing && existing.programs) || []) {
    const p = entry.program;
    programs.set(p.Id, {
      days: WEEKDAYS.filter((d) => p[FIELD.Program[d]]),
      blocks: (entry.timeBlocks || []).map((b) => ({
        id: b.Id,
        name: b.Name,
        start: minutesOf(b[FIELD.TimeBlock.StartTime]),
        end: minutesOf(b[FIELD.TimeBlock.EndTime]),
        partOfDay: b[FIELD.TimeBlock.PartOfDay] || null
      })),
      groups: (entry.divisions || []).flatMap((d) =>
        (d.groups || []).map((g) => ({
          id: g.Id,
          name: g.Name,
          division: d.division.Id,
          availability: g[FIELD.Group.Availability] || null
        }))
      ),
      entry
    });
  }
  for (const t of timetables.filter((x) => !x.leftOut)) {
    const program = t.program
      ? programs.get(t.program.id)
      : { days: [], blocks: [], groups: [] };
    if (!program) {
      continue;
    }
    program.days = [
      ...new Set([...program.days, ...(t.addDays || []), ...(t.days || [])])
    ];
    t.blocks.forEach((b) => {
      if (b.leftOut || b.untimed || b.ownDay || b.start === null) {
        return;
      }
      const same = b.id && program.blocks.find((x) => x.id === b.id);
      const times = b.change || b;
      if (same) {
        Object.assign(same, { start: times.start, end: times.end, t, b });
      } else {
        program.blocks.push({
          name: b.name,
          start: b.start,
          end: b.end,
          partOfDay: partOf(t, b),
          t,
          b
        });
      }
    });
    // The server's order: by start time, the camp's own before the new ones.
    program.blocks = program.blocks
      .map((b, i) => ({ b, i }))
      .sort((x, y) => x.b.start - y.b.start || x.i - y.i)
      .map((x) => x.b);
    for (const g of groups.filter((x) => x.timetable === t.index)) {
      if (g.leftOut || !g.isNew) {
        continue;
      }
      const own = availability && availability.get(g.name);
      program.groups.push({
        id: g.key,
        name: g.recordName || g.name,
        division: g.divisionKey,
        availability: own ? own.availability : null
      });
    }
    if (!t.program) {
      programs.set(t.key, program);
    }
  }
  return programs;
}

/** The program's block index of a timetable's block. */
function indexIn(program, t, index) {
  const b = t.blocks[index];
  return b ? program.blocks.findIndex((x) => x.b === b) : -1;
}

/** The import's own set-time record as a plan item, or null when its block was left out. */
function recordItem(r, program, groupOf) {
  const t = r.timetable;
  const start = indexIn(program, t, r.block);
  const fixed = r.kind === "fixed";
  return {
    name: r.name,
    term: fixed ? "FixedActivity" : "RecurringActivity",
    program,
    start: start < 0 ? null : start,
    length: r.length,
    days: fixed ? program.days : r.days,
    groupIds: new Set(
      fixed
        ? program.groups.map((g) => g.id)
        : r.groups.map((name) => groupOf(t, name)).filter(Boolean)
    ),
    weekIds: null,
    locationId: r.locationKey || null,
    earlyDay: r.earlyDay || null,
    early: r.earlyBlocks || 0,
    record: r
  };
}

/** A fixed or recurring activity the camp has, as the save leaves it (with the import's update). */
function campItem(record, term, program, updates, timetable) {
  const f = FIELD[term];
  const update = updates.find((u) => u.id === record.Id);
  let start = program.blocks.findIndex((b) => b.id === record[f.TimeBlock]);
  if (update && timetable) {
    const moved = blockIndexOf(timetable, update.blockKey, null);
    start = moved < 0 ? start : indexIn(program, timetable, moved);
  }
  const days =
    term === "FixedActivity"
      ? program.days
      : (update && update.days) || WEEKDAYS.filter((d) => record[f[d]]);
  let groupIds = new Set(program.groups.map((g) => g.id));
  if (term === "RecurringActivity") {
    const named = new Set(
      childRows(record, CHILDREN.RecurringActivity.Coverages).flatMap((c) => [
        c[FIELD.Coverage.Division],
        c[FIELD.Coverage.Group]
      ])
    );
    named.delete(undefined);
    named.delete(null);
    if (named.size) {
      groupIds = new Set(
        program.groups
          .filter((g) => named.has(g.id) || named.has(g.division))
          .map((g) => g.id)
      );
    }
  }
  const early = update && update.earlyDay ? update : null;
  return {
    name: record.Name,
    term,
    program,
    start: start < 0 ? null : start,
    length: (update && update.length) || record[f.Length] || 1,
    days,
    groupIds,
    weekIds: null,
    locationId: record[f.Location] || null,
    earlyDay: early ? early.earlyDay : record[f.EarlyDay] || null,
    early: early ? early.earlyBlocks : record[f.EarlyBlocks] || 0,
    record: null
  };
}

/** The season's set-time items as the save leaves them: fixed first, as the server reads them. */
function planOf(records, input, programs) {
  const { existing, timetables, groups, updates, locations } = input;
  const groupOf = (t, name) => {
    const g = groups.find(
      (x) => x.timetable === t.index && x.name === name && !x.leftOut
    );
    return g ? g.id || g.key : null;
  };
  const timetableOf = (id) =>
    timetables.find((t) => !t.leftOut && t.program && t.program.id === id);
  const programOf = (r) =>
    programs.get(
      r.timetable.program ? r.timetable.program.id : r.timetable.key
    );
  const camp = [];
  for (const entry of (existing && existing.programs) || []) {
    const program = programs.get(entry.program.Id);
    const t = timetableOf(entry.program.Id);
    (entry.fixedActivities || []).forEach((r) =>
      camp.push(campItem(r, "FixedActivity", program, updates.fixed, t))
    );
    (entry.recurringActivities || []).forEach((r) =>
      camp.push(campItem(r, "RecurringActivity", program, updates.recurring, t))
    );
  }
  const own = records
    .filter((r) => programOf(r))
    .map((r) => recordItem(r, programOf(r), groupOf));
  const byTerm = (term) => [...camp, ...own].filter((i) => i.term === term);
  return {
    weeks: [],
    off: {},
    locations: Object.fromEntries([
      ...((existing && existing.locations) || []).map((l) => [
        l.Id,
        { name: l.Name, fits: l[FIELD.Location.GroupsThatFit] || 1 }
      ]),
      ...locations
        .filter((l) => l.isNew)
        .map((l) => [l.key, { name: l.name, fits: l.groupsThatFit || 1 }])
    ]),
    items: [...byTerm("FixedActivity"), ...byTerm("RecurringActivity")]
  };
}

// ---------- asking ----------

/** The import's own items in a clash, the one the server names first. */
function ownIn(clash) {
  if (clash.kind === OVER_LOCATION) {
    return (clash.items || []).filter((i) => i.record);
  }
  return [clash.item, clash.other].filter((i) => i && i.record);
}

/** The blocks of the other item's that a record would lose to go around it. */
function holderOf(other, t) {
  return {
    name: other.name,
    holds(day, index) {
      const at = indexIn(other.program, t, index);
      if (at < 0 || !other.days.includes(day)) {
        return false;
      }
      const from =
        day === other.earlyDay
          ? Math.max(0, other.start - other.early)
          : other.start;
      return at >= from && at < other.start + other.length;
    }
  };
}

/**
 * INGEST-3.16: asks about each new fixed or recurring activity in a clash the save would refuse,
 * and applies the answers. input: { existing, timetables, groups, availability, updates,
 * locations, decisions, answers, asked (ids INGEST-3.11 asked) }. Returns { records, asks }.
 */
export function settleRefused(setTime, input) {
  const programs = programsAfter(input);
  let records = setTime;
  const asks = new Map();
  // Asked and not answered: left as they are, and looked past.
  const waiting = new Set();
  for (let step = 0; step <= setTime.length * 4 + 8; step++) {
    const plan = planOf(
      records.filter((r) => !waiting.has(r)),
      input,
      programs
    );
    let next = null;
    for (const clash of setTimeClashes(plan)) {
      const own = ownIn(clash).filter(
        (i) => !input.asked.has(`clash|${i.record.timetable.name}|${i.name}`)
      );
      if (own.length) {
        // Two of the import's own: the one the server names (the later), or at a place, the last
        // to come.
        next = {
          clash,
          item: clash.kind === OVER_LOCATION ? own[own.length - 1] : own[0]
        };
        break;
      }
    }
    if (!next) {
      break;
    }
    const { clash, item } = next;
    const t = item.record.timetable;
    const id = refusedId(t, item.name);
    const mine = (r) => r.timetable === t && r.name === item.name;
    const other =
      clash.kind === SAME_GROUP
        ? clash.item === item
          ? clash.other
          : clash.item
        : null;
    const trimmed =
      other && item.term === "RecurringActivity"
        ? records.filter(mine).flatMap((r) => around(r, [holderOf(other, t)]))
        : [];
    const shortened =
      clash.kind === CLOSED_DAY
        ? records
            .filter(mine)
            .map((r) => ({
              ...r,
              days: r.days.filter((d) => item.program.days.includes(d))
            }))
            .filter((r) => r.days.length > 0)
        : [];
    if (!asks.has(id)) {
      asks.set(
        id,
        askOf(id, clash, item, other, t, {
          around: trimmed.length > 0,
          otherDays: shortened.length > 0
        })
      );
    }
    const answer = input.answers[id];
    const before = records;
    if (answer === LEAVE_OUT) {
      records = records.filter((r) => !mine(r));
      const decision = input.decisions.find(
        (d) => d.timetable === t && d.name === item.name && !d.existing
      );
      if (decision) {
        decision.leftOut = true;
      }
    } else if (answer === AROUND && trimmed.length > 0) {
      records = [...records.filter((r) => !mine(r)), ...trimmed];
    } else if (answer === OTHER_DAYS && clash.kind === CLOSED_DAY) {
      records = [...records.filter((r) => !mine(r)), ...shortened];
    } else if (answer === NO_PLACE && clash.kind === OVER_LOCATION) {
      records = records.map((r) => {
        return mine(r) ? { ...r, place: null, locationKey: null } : r;
      });
    }
    if (records === before) {
      records.filter(mine).forEach((r) => waiting.add(r));
    }
  }
  return { records, asks: [...asks.values()] };
}

function askOf(id, clash, item, other, t, can) {
  const block =
    clash.blockName ||
    (item.start !== null && item.program.blocks[item.start]
      ? item.program.blocks[item.start].name
      : null);
  return {
    id,
    type: "refused",
    kind: clash.kind,
    name: item.name,
    fixed: item.term === "FixedActivity",
    program: t.name,
    other: other ? other.name : null,
    otherFixed: other ? other.term === "FixedActivity" : false,
    group: clash.group ? clash.group.name : null,
    block,
    day: clash.day || null,
    days: (item.record.days || []).filter((d) => item.program.days.includes(d)),
    place: clash.location ? clash.location.name : null,
    fits: clash.location ? clash.location.fits : null,
    count: clash.count || null,
    around: can.around,
    otherDays: can.otherDays
  };
}
