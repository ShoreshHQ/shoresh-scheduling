/*
 * INGEST-3.16: every clash the save would refuse that a fixed or recurring activity this import
 * adds, or its change to one the camp has, is part of is asked in the review, so a director who
 * answers every question never has Add refused with nothing to fix. The season as the save would
 * leave it (the camp's own fixed and recurring activities, with the import's changes to them,
 * beside the import's new ones) is checked by the server's own rules (setTimeClashes.js); each
 * clash is one question per name, program and kind of clash, its answer applied before the season
 * is checked again. INGEST-3.11's own question (a recurring activity in a fixed activity's time
 * block) is asked first, in clashes.js, and never twice.
 */
import { FIELD, CHILDREN, childRows } from "./engine.shoreshSchema.shoreshSchema.mjs";
import { blockIndexOf } from "./engine.shoreshImportEngine.clashes.mjs";
import { blockRecordKey } from "./engine.shoreshImportEngine.items.mjs";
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

// The question key's last part, one per kind of clash.
const KIND_KEYS = {
  SAME_GROUP: "group",
  CLOSED_DAY: "day",
  PAST_END: "end",
  OVER_LOCATION: "place"
};

const MS_PER_MINUTE = 60000;
function minutesOf(ms) {
  return ms === null || ms === undefined
    ? null
    : Math.round(ms / MS_PER_MINUTE);
}

function refusedId(t, name, kind) {
  return `refused|${t.name}|${name}|${KIND_KEYS[kind]}`;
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
    program.t = t;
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

/** The program's block indexes of a run of a timetable's blocks, or null when one isn't there. */
function programSpan(program, t, from, length) {
  const span = Array.from({ length }, (_, k) => indexIn(program, t, from + k));
  return span.some((i) => i < 0) ? null : span;
}

/** Runs of back-to-back indexes: [[0, 1], [3]]. */
function runsOf(indexes) {
  const runs = [];
  for (const i of indexes) {
    const last = runs[runs.length - 1];
    if (last && last[last.length - 1] + 1 === i) {
      last.push(i);
    } else {
      runs.push([i]);
    }
  }
  return runs;
}

/**
 * INGEST-3.17: the time blocks a span holds as the save counts them, in the program as the import
 * leaves it: file(t, block, length), a timetable's run of blocks, and camp(t, blockId, length),
 * one of the camp's own set times; each the program's block indexes, or null when a block isn't
 * there. many(span): its blocks are not back to back (a camp block sits inside), so it can't be
 * one record.
 */
export function spansAsSaved(input) {
  let programs = null;
  const programOf = (t) => {
    programs = programs || programsAfter(input);
    return programs.get(t.program ? t.program.id : t.key);
  };
  return {
    file(t, block, length) {
      const program = programOf(t);
      return program ? programSpan(program, t, block, length) : null;
    },
    camp(t, blockId, length) {
      const program = programOf(t);
      const start = program
        ? program.blocks.findIndex((b) => b.id === blockId)
        : -1;
      if (start < 0) {
        return null;
      }
      const to = Math.min(start + (length || 1), program.blocks.length);
      return Array.from({ length: to - start }, (_, k) => start + k);
    },
    many(span) {
      return !!span && runsOf(span).length > 1;
    }
  };
}

/**
 * INGEST-3.17: the import's set times as the save counts them. A record is saved as its first
 * block and a number of the program's blocks, and a program the camp has may have a block the
 * file doesn't show (a short Flag between Periods 1 and 2). A record whose blocks are back to back
 * in the program stays as it is; one with a camp block inside its span is set up on exactly the
 * blocks the file shows, a record for each run of them, and the review says so. An early day's
 * blocks (CORE-3.7) are counted in the program's blocks too. Changes input.notes. Returns the
 * records. (A change the file makes to one of the camp's own: spansAsSaved, in proposal.js.)
 */
export function asTheSaveCounts(records, input) {
  const programs = programsAfter(input);
  const programOf = (t) => programs.get(t.program ? t.program.id : t.key);
  const result = [];
  for (const r of records) {
    const t = r.timetable;
    const program = t && programOf(t);
    const span = program && programSpan(program, t, r.block, r.length);
    if (!span) {
      result.push(r);
      continue;
    }
    const early =
      r.earlyDay && r.earlyBlocks
        ? programSpan(program, t, r.block - r.earlyBlocks, 1)
        : null;
    const counted = early ? { ...r, earlyBlocks: span[0] - early[0] } : r;
    const runs = runsOf(span);
    if (runs.length === 1) {
      result.push(counted);
      continue;
    }
    const pieces = runs.map((run, n) => {
      const index = t.blocks.indexOf(program.blocks[run[0]].b);
      const piece = {
        ...counted,
        block: index,
        blockKey: blockRecordKey(t, index),
        length: run.length,
        key:
          r.kind === "fixed"
            ? `F|${t.key}|${r.name}|${index}`
            : `R|${t.key}|${r.name}|${index}|${run.length}|${r.days.join(",")}`
      };
      if (n > 0) {
        delete piece.earlyDay;
        delete piece.earlyBlocks;
      }
      return piece;
    });
    result.push(...pieces);
    input.notes.push({
      type: "aroundCampBlock",
      name: r.name,
      program: t.name,
      at: pieces.map((x) => t.blocks[x.block].name),
      camp: span
        .slice(1)
        .flatMap((i, k) =>
          Array.from(
            { length: i - span[k] - 1 },
            (_, j) => program.blocks[span[k] + j + 1].name
          )
        )
    });
  }
  return result;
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
    record: null,
    // The import's change to it, which the review can keep from it (INGEST-3.16).
    update: update || null,
    updates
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
  // The import's new ones after the camp's, by name, as the save's order has them (no sort
  // order of their own: SetTimePlanReader reads them last, by name).
  const own = records
    .filter((r) => programOf(r))
    .map((r) => recordItem(r, programOf(r), groupOf))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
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

/**
 * The item a clash is asked about: the import's own new one (of two, the one the server names, the
 * later; at a place, the last to come), else a camp item the import changes; null when neither is
 * in it, or when it is INGEST-3.11's question (a new recurring activity in a fixed activity's
 * block), asked in clashes.js.
 */
function subjectOf(clash, asked) {
  const inIt =
    clash.kind === OVER_LOCATION
      ? [...(clash.items || [])].reverse()
      : [clash.item, clash.other].filter(Boolean);
  const other = (i) => (i === clash.item ? clash.other : clash.item);
  const elevenAsked = (i) =>
    clash.kind === SAME_GROUP &&
    other(i).term === "FixedActivity" &&
    asked.has(`clash|${i.record.timetable.name}|${i.name}`);
  return (
    inIt.find((i) => i.record && !elevenAsked(i)) ||
    inIt.find((i) => !i.record && i.update) ||
    null
  );
}

/** The timetable a subject belongs to. */
function timetableOfItem(item) {
  return item.record ? item.record.timetable : item.program.t;
}

/** The program's blocks (its own order, the camp's too) another item holds on a day. */
function heldOn(other, day) {
  if (!other.days.includes(day) || other.start === null) {
    return new Set();
  }
  const from =
    day === other.earlyDay
      ? Math.max(0, other.start - other.early)
      : other.start;
  const to = Math.min(other.start + other.length, other.program.blocks.length);
  return new Set(
    Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k)
  );
}

/**
 * A record without the blocks another item holds on any of its days, counted in the program's own
 * blocks as the save counts them (a block the camp has and the file doesn't show is one too): the
 * runs left, each starting at a block the file shows; null when it would lose nothing.
 */
function aroundOnProgram(r, item, other, t) {
  const program = item.program;
  const start = indexIn(program, t, r.block);
  if (start < 0) {
    return null;
  }
  const span = Array.from(
    {
      length: Math.max(
        0,
        Math.min(start + r.length, program.blocks.length) - start
      )
    },
    (_, k) => start + k
  );
  const held = new Set(r.days.flatMap((d) => [...heldOn(other, d)]));
  if (!span.some((b) => held.has(b))) {
    return null;
  }
  const runs = [];
  for (const b of span.filter((x) => !held.has(x))) {
    const last = runs[runs.length - 1];
    if (last && last.from + last.length === b) {
      last.length += 1;
    } else {
      runs.push({ from: b, length: 1 });
    }
  }
  return runs
    .map((run) => ({ ...run, block: program.blocks[run.from] }))
    .filter((run) => run.block.t === t)
    .map((run) => {
      const index = t.blocks.indexOf(run.block.b);
      return {
        ...r,
        key: `R|${t.key}|${r.name}|${index}|${run.length}|${r.days.join(",")}`,
        block: index,
        blockKey: blockRecordKey(t, index),
        length: run.length
      };
    });
}

/** What an answer makes of the records (or the camp's changes), or null when it changes nothing. */
function answered(answer, clash, item, t, state, input) {
  if (!item.record) {
    // A camp item the import changes: Leave it out keeps it as it is.
    if (answer !== LEAVE_OUT) {
      return null;
    }
    item.updates.splice(item.updates.indexOf(item.update), 1);
    return state.records;
  }
  const mine = (r) => r.timetable === t && r.name === item.name;
  const others = state.records.filter((r) => !mine(r));
  const own = state.records.filter(mine);
  if (answer === LEAVE_OUT) {
    const decision = input.decisions.find(
      (d) => d.timetable === t && d.name === item.name && !d.existing
    );
    if (decision) {
      decision.leftOut = true;
    }
    return others;
  }
  if (answer === AROUND) {
    const trimmed = canGoAround(clash, item, t, own);
    return trimmed.length ? [...others, ...trimmed] : null;
  }
  if (answer === OTHER_DAYS) {
    const kept = onItsDays(clash, item, own);
    return kept.length ? [...others, ...kept] : null;
  }
  if (answer === NO_PLACE && clash.kind === OVER_LOCATION) {
    return [
      ...others,
      ...own.map((r) => ({ ...r, place: null, locationKey: null }))
    ];
  }
  return null;
}

/** Its records without the blocks the other item holds on its days, or none. */
function canGoAround(clash, item, t, own) {
  if (clash.kind !== SAME_GROUP || item.term !== "RecurringActivity") {
    return [];
  }
  const other = clash.item === item ? clash.other : clash.item;
  const trimmed = own.map((r) => aroundOnProgram(r, item, other, t));
  // Offered only when going around takes a block away from one of its records.
  if (trimmed.every((x) => x === null)) {
    return [];
  }
  return own.flatMap((r, i) => (trimmed[i] === null ? [r] : trimmed[i]));
}

/** Its records on only the days its program runs, or none. */
function onItsDays(clash, item, own) {
  if (clash.kind !== CLOSED_DAY) {
    return [];
  }
  return own
    .map((r) => ({
      ...r,
      days: r.days.filter((d) => item.program.days.includes(d))
    }))
    .filter((r) => r.days.length > 0);
}

/** Whether two lists of records save the same rows. */
function sameRows(a, b) {
  const rows = (list) =>
    list
      .map((r) =>
        [
          r.kind,
          r.key,
          r.block,
          r.length,
          (r.days || []).join(),
          r.locationKey
        ].join("|")
      )
      .sort()
      .join("\n");
  return a.length === b.length && rows(a) === rows(b);
}

/**
 * INGEST-3.16: asks about every clash the save would refuse that the import's new fixed or
 * recurring activities, or its changes to the camp's, are in: one question per name, program and
 * kind of clash, each answer applied (to every clash of that kind the name is in) before the season
 * is checked again, until no answer changes anything. input: { existing, timetables, groups,
 * availability, updates (changed in place when a change is kept from an item), locations,
 * decisions, answers, asked (INGEST-3.11's question ids) }. Returns { records, asks }.
 */
export function settleRefused(setTime, input) {
  const programs = programsAfter(input);
  const state = { records: setTime };
  const asks = new Map();
  // Each answer takes something away (a name, a block, a day, a place, a change), so this ends.
  for (let step = 0; step < 1000; step++) {
    const clashes = setTimeClashes(planOf(state.records, input, programs));
    let changed = false;
    for (const clash of clashes) {
      const item = subjectOf(clash, input.asked);
      if (!item) {
        continue;
      }
      const t = timetableOfItem(item);
      const id = refusedId(t, item.name, clash.kind);
      if (!asks.has(id)) {
        const own = state.records.filter(
          (r) => item.record && r.timetable === t && r.name === item.name
        );
        asks.set(
          id,
          askOf(id, clash, item, t, {
            around: canGoAround(clash, item, t, own).length > 0,
            otherDays: onItsDays(clash, item, own).length > 0
          })
        );
      }
      const before = item.updates ? item.updates.length : 0;
      const next = answered(input.answers[id], clash, item, t, state, input);
      const keptChange = !!item.updates && item.updates.length !== before;
      // Rows that come back the same are no change, so the loop ends.
      if (next && (keptChange || !sameRows(next, state.records))) {
        state.records = next;
        changed = true;
        break;
      }
    }
    if (!changed) {
      break;
    }
  }
  return { records: state.records, asks: [...asks.values()] };
}

/**
 * The clashes the save would still refuse, with the proposal as it stands (its answers applied):
 * none once every question INGEST-3.11 and 3.16 ask is answered.
 */
export function clashesLeft(proposal, existing) {
  const input = {
    existing,
    timetables: proposal.timetables,
    groups: proposal.groups,
    availability: proposal.availability,
    updates: proposal.updates,
    locations: proposal.locations
  };
  return setTimeClashes(
    planOf(
      [...proposal.fixed, ...proposal.recurring],
      input,
      programsAfter(input)
    )
  );
}

function askOf(id, clash, item, t, can) {
  const other =
    clash.kind === SAME_GROUP
      ? clash.item === item
        ? clash.other
        : clash.item
      : null;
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
    // A change to an item the camp has: Leave it out keeps it as it is.
    change: !item.record,
    fixed: item.term === "FixedActivity",
    program: t.name,
    other: other ? other.name : null,
    group: clash.group ? clash.group.name : null,
    block,
    day: clash.day || null,
    days: item.days.filter((d) => item.program.days.includes(d)),
    place: clash.location ? clash.location.name : null,
    fits: clash.location ? clash.location.fits : null,
    count: clash.count || null,
    around: can.around,
    otherDays: can.otherDays
  };
}
