/**
 * The Elective seats screen's working (electives slice E7; repo ADR 0018 choices 28 to 37): from
 * one run as the server reads it (ElectiveSeats.RunView) to the seat engine's input
 * (c/electiveEngine, ADR 0016) and back to what is saved, and the two views, the counter
 * and its problems. Pure: no server calls, no clock, no chance.
 *
 * The run's words (desktop runStateCopy.js, notRequestedReasons.js, findingDisplayMessage.js;
 * Greg's approved mock-ups design-research/electives-r1 seats-*): "13 of 15", "Dropped had 4 of
 * 6", "2nd", "Not chosen", "One of their choices", "2 couldn't be placed", "Second choice".
 */
import {
  assignSeats,
  CELL_CHOICE,
  ORDERED_FALLBACK,
  UNORDERED_SET
} from "c/electiveEngine";
import { foldName } from "c/importEngine";
import { article, buildTerms } from "c/terms";
import { weekdayName } from "c/dayNames";
// For the connector, which assigns seats with this module (WEEK-1.7).
export { setDayNaming } from "c/dayNames";
import { dayLabel, shortClock } from "c/scheduleViews";
import { givenOf } from "./given";
import { linkedIdOf, linkedOf, linkedRows, namedGiven } from "./linked";

// The choices' kinds as Bring in choices saves them (ADR 0017 choice 16).
const KIND = {
  ranked: ORDERED_FALLBACK,
  cell: CELL_CHOICE,
  unordered: UNORDERED_SET
};
// A roster's dots: one per seat, up to this many; beyond, the count alone says it.
const MAX_DOTS = 40;

const RANK_NAMES = {
  2: "Second",
  3: "Third",
  4: "Fourth",
  5: "Fifth"
};

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** What reading a camper's saved choices found (ELECT-2.10). */
export const CHOICES_READ = {
  NONE: "none",
  SOME: "some",
  UNREADABLE: "unreadable"
};

/**
 * A camper's saved choices (Preference__c.Choices__c), read three ways (ELECT-2.10): none (blank,
 * or a list naming no activity), some, or can't be read (not a list of choices, as after an edit
 * outside Shoresh; Apex's CamperChoices.read says the same), which is never taken for none.
 * { outcome, choices }: the choices that name an activity.
 */
export function parseChoices(text) {
  // Blank, as Apex's CamperChoices.read reads it (String.isBlank).
  if (text === null || text === undefined || !String(text).trim()) {
    return { outcome: CHOICES_READ.NONE, choices: [] };
  }
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    list = null;
  }
  // A list whose entries are choices (an empty entry names nothing, as Apex reads it).
  if (
    !Array.isArray(list) ||
    list.some((c) => c !== null && (typeof c !== "object" || Array.isArray(c)))
  ) {
    return { outcome: CHOICES_READ.UNREADABLE, choices: [] };
  }
  const choices = list.filter((c) => c && c.a);
  return {
    outcome: choices.length ? CHOICES_READ.SOME : CHOICES_READ.NONE,
    choices
  };
}

/** "Tue 12:30" (or the block's name when it has no time). */
export function timeLabel(time) {
  const day = dayLabel(time.day);
  return `${day.short} ${time.startTime ? shortClock(time.startTime) : time.blockName}`;
}

/** "Tuesday 12:30", for words read out and said. */
export function timeWords(time) {
  const day = dayLabel(time.day);
  return `${day.label} ${time.startTime ? shortClock(time.startTime) : time.blockName}`;
}

const slotOf = (day, blockId) => `${day}|${blockId}`;

/**
 * DIV-1.5: a bunk's name as the elective screens and downloads show it: "Cedar (Juniors)" where
 * another of the run's bunks has the same name, else its own name. groupId: the bunk the name is
 * for; a bunk in no division (DIV-1.1), or a name copied at Finalize that is no longer this bunk's,
 * keeps the name as it is.
 */
export function bunkName(run, name, groupId) {
  const group = groupId ? run.groups.get(groupId) : null;
  if (!group || !group.divisionName || group.name !== name) return name;
  let same = 0;
  run.groups.forEach((g) => {
    if (g.name === name) same += 1;
  });
  return same > 1 ? `${name} (${group.divisionName})` : name;
}

/** A camper's bunk, or that they have none. */
export function bunkOf(run, camper, t) {
  if (!camper.group) return `No ${t.sIn("Group")}`;
  return bunkName(run, camper.group.name, camper.groupId);
}

/** The bunk beside a name that two campers share, by camper: nothing for a name of their own. */
export function toldApart(run, t) {
  const plain = ({ name }) => (name || "").trim().toLowerCase();
  const sharing = new Map();
  for (const camper of run.campers) {
    sharing.set(plain(camper), (sharing.get(plain(camper)) || 0) + 1);
  }
  return new Map(
    run.campers
      .filter((camper) => sharing.get(plain(camper)) > 1)
      .map((camper) => [camper.id, bunkOf(run, camper, t)])
  );
}

/**
 * Everything the screen needs about a run, worked out once: its times in order, which time each
 * camper takes at each day and block, each camper's choices with the time they are for.
 */
export function readRun(view) {
  const times = (view && view.times) || [];
  const groups = new Map(((view && view.groups) || []).map((g) => [g.id, g]));
  const offerings = (view && view.offerings) || [];
  const offeringById = new Map(offerings.map((o) => [o.id, o]));
  const offeringByActivity = new Map(offerings.map((o) => [o.activityId, o]));
  const timeByKey = new Map(times.map((t) => [t.key, t]));
  // day|block -> its times, in division order (as the server sends them).
  const bySlot = new Map();
  times.forEach((t) => {
    const slot = slotOf(t.day, t.blockId);
    if (!bySlot.has(slot)) bySlot.set(slot, []);
    bySlot.get(slot).push(t);
  });
  const campers = ((view && view.campers) || []).map((c) => ({
    ...c,
    group: c.groupId ? groups.get(c.groupId) || null : null
  }));
  const camperById = new Map(campers.map((c) => [c.id, c]));

  /** The time a camper takes at a day and block (ElectiveTimes.periodOf's rule), or null. */
  const timeOf = (camper, day, blockId) => {
    const here = bySlot.get(slotOf(day, blockId));
    if (!here) return null;
    if (!camper.groupId) return here[0];
    return (
      here.find((t) => (t.groupIds || []).includes(camper.groupId)) || null
    );
  };
  /** The times a camper takes, in the week's order. */
  const timesOf = (camper) =>
    [...bySlot.values()]
      .map((here) => {
        if (!camper.groupId) return here[0];
        return here.find((t) => (t.groupIds || []).includes(camper.groupId));
      })
      .filter(Boolean);

  // The offerings closed in the run's week (ELECT-4.13); none on a final run, which keeps its
  // rosters as finalized.
  const closedOfferings = new Set((view && view.closedOfferingIds) || []);

  return {
    view,
    times,
    closedOfferings,
    timeByKey,
    groups,
    offerings,
    offeringById,
    offeringByActivity,
    campers,
    camperById,
    timeOf,
    timesOf
  };
}

// ---------- a camper's choices, matched to the times ----------

const DAY_WORDS = (day) => {
  const label = dayLabel(day);
  // A camper's choice may still name the weekday in a numbered-days season.
  const weekday = weekdayName(day);
  return [
    foldName(label.label),
    foldName(label.short),
    foldName(weekday),
    foldName(weekday.slice(0, 3))
  ];
};

/** "Period 2", "2" and "Block 2" are one period (desktop preferenceCoordinateKeys.js). */
function periodAliases(text) {
  const raw = String(text || "").trim();
  const out = [foldName(raw)];
  if (/^\d+$/.test(raw)) {
    out.push(foldName(`Period ${raw}`), foldName(`Block ${raw}`));
  }
  const bare = raw.replace(/^(period|block)\s*/i, "");
  if (bare !== raw && /^\d+$/.test(bare)) out.push(foldName(bare));
  return out;
}

/**
 * The time a choice is for: the camper's time on that day in that period (desktop
 * resolvePreferenceCoordinates.js). A choice for no day and period is for the whole week (null).
 * One whose day or period this schedule doesn't have is also used for the whole week, and said:
 * { timeKey: null, unmatched: "No session at Tuesday Period 9 on this schedule." }.
 */
export function timeOfChoice(run, camper, choice, terms = buildTerms([])) {
  if (!choice.d && !choice.p) return { timeKey: null };
  if (!choice.d || !choice.p) {
    return {
      timeKey: null,
      unmatched: `Day or ${terms.sIn("TimeBlock")} missing: ${choice.d || "(no day)"} ${choice.p || `(no ${terms.sIn("TimeBlock")})`}.`
    };
  }
  const day = foldName(choice.d);
  const periods = periodAliases(choice.p);
  const found = run
    .timesOf(camper)
    .find(
      (t) =>
        DAY_WORDS(t.day).includes(day) &&
        (periods.includes(foldName(t.blockName)) ||
          (t.startTime && periods.includes(foldName(shortClock(t.startTime)))))
    );
  return found
    ? { timeKey: found.key }
    : {
        timeKey: null,
        unmatched: `No session at ${choice.d} ${choice.p} on this schedule.`
      };
}

/**
 * Each camper's choices as the engine takes them, the choices whose day and period didn't
 * match ({ camperId, text }), the choices of a linked choice that doesn't cover the camper,
 * counted as its activity ({ camperId, linkedChoiceId }, once each), and the campers whose saved
 * choices can't be read (camper Ids, ELECT-2.10: seated as having none, and said). Unordered
 * choices are a tie among equals (rank 1, never an order: desktop owner ruling 2026-09-29); a
 * choice "left out" was never saved.
 */
export function choicesOf(run, linked = linkedOf(run), t = buildTerms([])) {
  const choices = [];
  const unmatched = [];
  const uncovered = [];
  const unreadable = [];
  const saidUncovered = new Set();
  run.campers.forEach((camper) => {
    const read = parseChoices(camper.choices);
    if (read.outcome === CHOICES_READ.UNREADABLE) {
      unreadable.push(camper.id);
    }
    read.choices.forEach((c) => {
      const where = timeOfChoice(run, camper, c, t);
      if (where.unmatched) {
        unmatched.push({ camperId: camper.id, text: where.unmatched });
      }
      const base = {
        camperId: camper.id,
        key: c.a,
        timeId: where.timeKey,
        rank: c.k === "unordered" || c.r == null ? 1 : Number(c.r),
        rankKind: KIND[c.k] || null
      };
      // A linked choice named on the sheet (slice E8), or the activity it was saved as.
      const fromLinked = linkedRows(run, linked, camper, c, base);
      if (fromLinked && fromLinked.uncovered) {
        const once = `${camper.id}|${c.l}`;
        if (!saidUncovered.has(once)) {
          saidUncovered.add(once);
          uncovered.push({ camperId: camper.id, linkedChoiceId: c.l });
        }
      }
      choices.push(...(fromLinked ? fromLinked.rows : [base]));
    });
  });
  return { choices, unmatched, uncovered, unreadable };
}

/**
 * How a camper ranked an activity at a time (the engine's own rule: their choice for that time,
 * else their choice for the week, the best rank winning): { rank, kind } or null (not chosen).
 */
export function rankAt(choices, camperId, timeKey, activityId) {
  const better = (held, c) => {
    if (held == null || c.rank < held.rank) {
      return { rank: c.rank, kind: c.rankKind };
    }
    return held;
  };
  let atTime = null;
  let fallback = null;
  choices.forEach((c) => {
    if (c.camperId !== camperId || c.key !== activityId) return;
    if (c.timeId === timeKey) atTime = better(atTime, c);
    else if (c.timeId == null) fallback = better(fallback, c);
  });
  return atTime || fallback;
}

/** The words after an offering in By camper: none for a first choice (the mock-up's). */
export function rankWords(ranked) {
  if (!ranked) return "Not chosen";
  if (ranked.kind === UNORDERED_SET) return "One of their choices";
  if (ranked.rank === 1) return "";
  return ordinal(ranked.rank);
}

export function ordinal(n) {
  const tens = n % 100;
  const suffix =
    tens >= 11 && tens <= 13
      ? "th"
      : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th";
  return `${n}${suffix}`;
}

// ---------- the engine's input, and what is saved ----------

/**
 * The seat engine's input for this run (ADR 0016 choice 3): campers by Id, the times, each time's
 * offerings (keyed by their activity, as choices name them), choices, who takes which time, and
 * the locked seats that still fit, and the set's linked choices (slice E8, ./linked.js). Also the
 * locks that no longer fit (shown, never sent); the camper is not placed at their day and block,
 * which they still hold.
 */
export function engineInput(run, terms) {
  const linked = linkedOf(run);
  const { choices, unmatched } = choicesOf(run, linked, terms || undefined);
  const { locks: locked, stray } = locksOf(run);
  // Seats held beside the closed ones' campers, who alone are seated again (ELECT-4.13).
  const locks = locked.concat(
    heldOf(run).map(({ seat, time, offering }) => ({
      camperId: seat.camperId,
      timeId: time.key,
      activityId: offering.activityId
    }))
  );
  return {
    input: inputOf(run, linked, choices, { locks, stray }),
    unmatched,
    stray
  };
}

/**
 * What the engine is asked of a run's linked choices as it stands (linkedGiven): its input, with
 * only the seats someone locked as locks, never those held for Assign (ELECT-4.13). The camp's words
 * change only what is said of a choice, never which time it is for, so none are asked for.
 */
export function linkedQuestion(run) {
  const linked = linkedOf(run);
  return inputOf(run, linked, choicesOf(run, linked).choices, locksOf(run));
}

function inputOf(run, linked, choices, { locks, stray }) {
  const offerings = [];
  run.times.forEach((t) => {
    (t.offeringIds || []).forEach((id) => {
      const o = run.offeringById.get(id);
      if (!o) return;
      offerings.push({
        timeId: t.key,
        activityId: o.activityId,
        offeringId: o.id,
        key: o.activityId,
        name: o.name,
        seats: o.noLimit ? null : o.seats == null ? null : Number(o.seats),
        noLimit: !!o.noLimit,
        minimum: o.minimum == null ? null : Number(o.minimum)
      });
    });
  });
  return {
    campers: run.campers.map((c) => ({ id: c.id })),
    times: run.times.map((t) => ({
      id: t.key,
      date: t.day,
      blockOrder: t.blockOrder,
      divisionOrder: t.divisionOrder
    })),
    offerings,
    choices,
    // A lock that no longer fits still holds its camper's day and block: the engine gets no time
    // there, so nothing it places can trip over or replace the locked seat (ADR 0016).
    attendance: attendanceOf(run, stray),
    locks,
    linkedChoices: linked.linkedChoices,
    linkedChoiceTimes: linked.linkedChoiceTimes
  };
}

/** The times each camper is given to the engine: those they take, less those a stray lock holds. */
function attendanceOf(run, stray) {
  const held = new Set();
  stray.forEach((seat) => {
    const camper = run.camperById.get(seat.camperId);
    const time = camper ? run.timeOf(camper, seat.day, seat.blockId) : null;
    if (time) held.add(`${seat.camperId}|${time.key}`);
  });
  const attendance = {};
  run.campers.forEach((camper) => {
    attendance[camper.id] = run
      .timesOf(camper)
      .map((t) => t.key)
      .filter((key) => !held.has(`${camper.id}|${key}`));
  });
  return attendance;
}

/**
 * The draft's seats in something closed in the run's week (ELECT-4.13), locked or not, by hand or
 * not: their campers show as not placed until Assign seats them again. Nothing is saved by asking.
 */
export function closedSeatsOf(run) {
  return ((run.view && run.view.seats) || []).filter((seat) =>
    run.closedOfferings.has(seat.offeringId)
  );
}

/**
 * While anything is seated in something closed, Assign moves only those campers: every other seat
 * the run holds that still fits goes to the engine as a lock, so nobody else moves. Without a
 * closed seat this is empty, and Assign is as it always was.
 */
export function heldOf(run) {
  if (!closedSeatsOf(run).length) return [];
  const held = [];
  ((run.view && run.view.seats) || []).forEach((seat) => {
    if (seat.locked || run.closedOfferings.has(seat.offeringId)) return;
    const camper = run.camperById.get(seat.camperId);
    const time = camper ? run.timeOf(camper, seat.day, seat.blockId) : null;
    const offering = run.offeringById.get(seat.offeringId);
    if (time && offering && (time.offeringIds || []).includes(offering.id)) {
      held.push({ seat, time, offering });
    }
  });
  return held;
}

/** Locked seats: those at a time the camper still takes, in something offered then; the rest. */
export function locksOf(run) {
  const locks = [];
  const stray = [];
  ((run.view && run.view.seats) || []).forEach((seat) => {
    // A seat in something closed is no lock, locked or not: its camper is seated again (ELECT-4.13).
    if (!seat.locked || run.closedOfferings.has(seat.offeringId)) return;
    const camper = run.camperById.get(seat.camperId);
    const time = camper ? run.timeOf(camper, seat.day, seat.blockId) : null;
    const offering = run.offeringById.get(seat.offeringId);
    if (time && offering && (time.offeringIds || []).includes(offering.id)) {
      locks.push({
        camperId: seat.camperId,
        timeId: time.key,
        activityId: offering.activityId
      });
    } else {
      stray.push(seat);
    }
  });
  return { locks, stray };
}

/**
 * What Assign seats sends (ElectiveSeatSaves.AssignRequest): every seat the engine placed that is
 * not a lock (locks stay as they are), and what did not run, with how many it had and needed.
 */
export function assignRequest(run, result) {
  const seats = [];
  result.seats.forEach((s) => {
    if (s.locked) return;
    const time = run.timeByKey.get(s.timeId);
    const offering = run.offeringByActivity.get(s.activityId);
    if (!time || !offering) return;
    seats.push({
      camperId: s.camperId,
      day: time.day,
      blockId: time.blockId,
      offeringId: offering.id,
      linkedChoiceId: linkedIdOf(s.linkedChoiceId)
    });
  });
  // The seats held beside the closed ones' campers are sent as they are, so Assign deletes none.
  heldOf(run).forEach(({ seat }) => {
    seats.push({
      camperId: seat.camperId,
      day: seat.day,
      blockId: seat.blockId,
      offeringId: seat.offeringId,
      linkedChoiceId: seat.linkedChoiceId || null
    });
  });
  const dropped = result.dropped.map((f) => ({
    t: f.timeId,
    a: f.activityId,
    h: f.enrolled,
    m: f.minimum
  }));
  return {
    runId: run.view.run.id,
    revision: run.view.revision,
    seats,
    dropped,
    // What was closed when the seats were read: the save refuses if that has changed (ELECT-4.13).
    closedOfferingIds: [...run.closedOfferings].sort()
  };
}

/**
 * Who Assign moved out of something closed, from the seats before and the request it sends
 * (ELECT-4.13): one row for each camper, with where they were and where they are now (null when
 * nothing could be found for them). Worked out, not kept: it is there until the new seats are saved.
 */
export function movedOf(run, request) {
  const nowAt = new Map(
    request.seats.map((s) => [`${s.camperId}|${s.day}|${s.blockId}`, s])
  );
  return closedSeatsOf(run).map((seat) => {
    const camper = run.camperById.get(seat.camperId);
    const time = camper ? run.timeOf(camper, seat.day, seat.blockId) : null;
    const to =
      nowAt.get(`${seat.camperId}|${seat.day}|${seat.blockId}`) || null;
    return {
      camperId: seat.camperId,
      timeKey: time ? time.key : null,
      from: {
        offeringId: seat.offeringId,
        day: seat.day,
        blockId: seat.blockId
      },
      to: to
        ? { offeringId: to.offeringId, day: to.day, blockId: to.blockId }
        : null,
      was: seat.locked ? "locked" : seat.byHand ? "hand" : "assigned"
    };
  });
}

/**
 * Assign seats, worked out at once, as the connector (connect/electives.js) does it: the run read,
 * the engine run on it and what is saved. The screen takes the same steps, waiting for the engine
 * (place.js).
 */
export function planSeats(view, terms) {
  const run = readRun(view);
  return assignRequest(run, assignSeats(engineInput(run, terms).input));
}

/** What did not run when seats were last assigned: timeKey|activityId -> { had, needed }. */
export function droppedOf(view) {
  const result = new Map();
  if (!view || !view.dropped) return result;
  try {
    (JSON.parse(view.dropped) || []).forEach((d) => {
      result.set(`${d.t}|${d.a}`, { had: d.h, needed: d.m });
    });
  } catch {
    // Unreadable: nothing is shown as dropped rather than something wrong.
  }
  return result;
}

// ---------- the board: both views, the counter and the problems ----------

function seatWords(offering, t) {
  if (offering.noLimit) return "No limit";
  if (seatsUnset(offering)) return `Choose ${t.pIn("Seats")}`;
  const n = Number(offering.seats);
  return `${n} ${n === 1 ? t.sIn("Seats") : t.pIn("Seats")}`;
}

/**
 * Blank or 0 seats on a limited offering: the seat engine places it as no limit and says so
 * (NO_SEATS_SET; Greg, 2026-10-26: an offering on the table needs seats, 0 is not closed).
 */
function seatsUnset(offering) {
  return (
    !offering.noLimit &&
    (offering.seats == null || Number(offering.seats) === 0)
  );
}

/** The dots under a count: filled for each camper, open for each seat left (the mock-up's). */
function dotsFor(count, seats) {
  const total = seats == null ? count : Math.max(count, seats);
  if (total > MAX_DOTS) return [];
  return Array.from({ length: total }, (_, i) => ({
    key: `d${i}`,
    className: i < count ? "dot dot_on" : "dot"
  }));
}

/**
 * Both views and the problems, from the run and its seats. t: the camp's words. Columns are the
 * times, one per day and block (with the division when two share a day and block).
 */
export function buildBoard(run, t) {
  const view = run.view;
  const linked = linkedOf(run);
  const { choices, unmatched, uncovered, unreadable } = choicesOf(
    run,
    linked,
    t
  );
  const { locks, stray } = locksOf(run);
  const given = namedGiven(
    run,
    linked,
    givenOf(run, inputOf(run, linked, choices, { locks, stray }))
  );
  const strayIds = new Set(stray.map((s) => s.id));
  const dropped = droppedOf(view);
  const slotCount = new Map();
  run.times.forEach((time) => {
    const slot = slotOf(time.day, time.blockId);
    slotCount.set(slot, (slotCount.get(slot) || 0) + 1);
  });
  const divisionName = new Map(
    [...run.groups.values()].map((g) => [g.divisionId, g.divisionName])
  );
  const columns = run.times.map((time) => {
    const shared = slotCount.get(slotOf(time.day, time.blockId)) > 1;
    const division = shared ? divisionName.get(time.divisionId) : null;
    // Groups in no division: the time's groups under it, as the build screens name a column.
    const groups =
      shared && !division
        ? (time.groupIds || [])
            .map((id) => run.groups.get(id))
            .filter(Boolean)
            .map((g) => g.name)
            .join(", ")
        : "";
    const who = division || groups;
    return {
      key: time.key,
      time,
      // Everywhere a time is named (downloads, problems, a seat's dialog): with its division or
      // groups when it shares its day and block.
      label: who ? `${timeLabel(time)} · ${who}` : timeLabel(time),
      // The board's heading: the time, its groups on the line under it.
      heading: groups ? timeLabel(time) : null,
      groups,
      words: who ? `${timeWords(time)}, ${who}` : timeWords(time)
    };
  });
  const columnByKey = new Map(columns.map((c) => [c.key, c]));

  // Each seat at the time its camper takes there (stray locks have none).
  const seatAt = new Map();
  const byCell = new Map();
  ((view && view.seats) || []).forEach((seat) => {
    const camper = run.camperById.get(seat.camperId);
    if (!camper || strayIds.has(seat.id)) return;
    // In something closed: not placed until Assign seats the camper again (ELECT-4.13).
    if (run.closedOfferings.has(seat.offeringId)) return;
    const time = run.timeOf(camper, seat.day, seat.blockId);
    if (!time) return;
    const offering = run.offeringById.get(seat.offeringId);
    const ranked = offering
      ? rankAt(choices, camper.id, time.key, offering.activityId)
      : null;
    const placed = { seat, camper, time, offering, ranked };
    seatAt.set(`${camper.id}|${time.key}`, placed);
    const cell = `${time.key}|${seat.offeringId}`;
    if (!byCell.has(cell)) byCell.set(cell, []);
    byCell.get(cell).push(placed);
  });

  const problems = {
    unplaced: [],
    dropped: [],
    belowMinimum: [],
    overSeats: [],
    stray: [],
    ranks: new Map(),
    noBunk: 0,
    notOnSchedule: 0,
    unmatched,
    // ELECT-2.10: campers whose saved choices can't be read, never counted as having none.
    unreadable: unreadable.map((id) => run.camperById.get(id)).filter(Boolean),
    noOfferings: [],
    noSeats: run.offerings.filter((o) => !o.proposed && seatsUnset(o)),
    linked: linked.problems.concat(given.problems),
    // The engine couldn't say what became of the linked choices: said, never hidden (CORE-6.1).
    linkedUnchecked: given.unchecked,
    uncovered: uncovered.map((u) => {
      const camper = run.camperById.get(u.camperId);
      const use = linked.usable.get(u.linkedChoiceId);
      return {
        camper,
        linkedChoiceId: u.linkedChoiceId,
        name: use.choice.name,
        activity: use.offering.name,
        division: camper.group ? camper.group.divisionName : null
      };
    }),
    split: given.split.map((s) => ({
      ...s,
      camper: run.camperById.get(s.camperId)
    }))
  };

  const offeringRows = run.offerings
    .filter((o) => !o.proposed)
    .map((offering) => {
      const subs = [seatWords(offering, t)];
      if (offering.minimum != null) subs.push(`at least ${offering.minimum}`);
      return {
        key: offering.id,
        offering,
        name: offering.name,
        subs: subs.map((text, i) => ({ key: `s${i}`, text })),
        cells: columns.map((column) =>
          offeringCell(column, offering, byCell, dropped, problems)
        )
      };
    });
  columns.forEach((column) => {
    if (!(column.time.offeringIds || []).length) {
      problems.noOfferings.push(column);
    }
  });

  // By camper, a time is one column for every division: a camper takes one of them (timesOf).
  const camperTimes = [
    ...new Map(
      run.times.map((time) => [
        slotOf(time.day, time.blockId),
        { key: slotOf(time.day, time.blockId), label: timeLabel(time) }
      ])
    ).values()
  ];
  const attending = [];
  let placedCount = 0;
  const camperRows = run.campers.map((camper) => {
    const mine = new Map(
      run
        .timesOf(camper)
        .map((time) => [
          slotOf(time.day, time.blockId),
          columnByKey.get(time.key)
        ])
    );
    if (mine.size) attending.push(camper);
    else problems.notOnSchedule += 1;
    let complete = mine.size > 0;
    const cells = camperTimes.map(({ key }) => {
      const column = mine.get(key);
      if (!column) return { key, attends: false };
      const placed = seatAt.get(`${camper.id}|${column.key}`);
      if (!placed) {
        complete = false;
        problems.unplaced.push({ camper, column });
        return { key, attends: true, unplaced: true };
      }
      countRank(problems.ranks, placed.ranked);
      const words = rankWords(placed.ranked);
      return {
        key,
        attends: true,
        name: placed.offering ? placed.offering.name : "",
        words,
        locked: !!placed.seat.locked
      };
    });
    if (complete) placedCount += 1;
    if (!camper.groupId) problems.noBunk += 1;
    return { key: camper.id, camper, cells };
  });

  stray.forEach((seat) => {
    const camper = run.camperById.get(seat.camperId);
    if (camper) problems.stray.push({ camper, seat });
  });

  return {
    t,
    columns,
    camperTimes,
    columnByKey,
    offeringRows,
    camperSections: camperSections(camperRows, run, t),
    counter: {
      placed: placedCount,
      total: attending.length
    },
    problems,
    byCell,
    seatAt,
    choices
  };
}

function offeringCell(column, offering, byCell, dropped, problems) {
  const offered = (column.time.offeringIds || []).includes(offering.id);
  const here = byCell.get(`${column.key}|${offering.id}`) || [];
  const count = here.length;
  const limited = !seatsUnset(offering) && !offering.noLimit;
  const seats = limited ? Number(offering.seats) : null;
  const gone = dropped.get(`${column.key}|${offering.activityId}`);
  const cell = {
    key: `${column.key}|${offering.id}`,
    column,
    offering,
    offered,
    count,
    seats,
    roster: here
  };
  if (!offered) {
    return { ...cell, text: "Not offered", dots: [] };
  }
  if (count === 0 && gone) {
    problems.dropped.push({ offering, column, ...gone });
    return { ...cell, dropped: gone, look: true, dots: [] };
  }
  const over = limited && count > seats;
  const below =
    offering.minimum != null && count > 0 && count < Number(offering.minimum);
  if (over) problems.overSeats.push({ offering, column, count, seats });
  if (below) {
    problems.belowMinimum.push({
      offering,
      column,
      count,
      minimum: Number(offering.minimum)
    });
  }
  return {
    ...cell,
    of: limited ? `of ${seats}` : "",
    dots: dotsFor(count, seats),
    look: over || below,
    over,
    below,
    free: limited ? Math.max(0, seats - count) : null
  };
}

function countRank(ranks, ranked) {
  let key;
  if (!ranked) key = "notChosen";
  else if (ranked.kind === UNORDERED_SET) key = "oneOf";
  else if (ranked.rank === 1) return;
  else key = String(ranked.rank);
  ranks.set(key, (ranks.get(key) || 0) + 1);
}

/** By camper: one section per bunk (bunk order), then those with no bunk (the mock-up's). */
function camperSections(rows, run, t) {
  const byGroup = new Map();
  rows.forEach((row) => {
    const key = row.camper.groupId || "";
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key).push(row);
  });
  const byName = (a, b) =>
    compareText(
      (a.camper.name || "").toLowerCase(),
      (b.camper.name || "").toLowerCase()
    ) || compareText(a.camper.id, b.camper.id);
  const sections = [...run.groups.values()]
    .filter((g) => byGroup.has(g.id))
    .map((g) => ({
      key: g.id,
      name: bunkName(run, g.name, g.id),
      noBunk: false,
      rows: byGroup.get(g.id).sort(byName)
    }));
  if (byGroup.has("")) {
    sections.push({
      key: "none",
      name: `No ${t.sIn("Group")}`,
      noBunk: true,
      rows: byGroup.get("").sort(byName)
    });
  }
  return sections.map((s) => ({ ...s, count: s.rows.length }));
}

/**
 * The counter's list, in the mock-up's order: who couldn't be placed, what was dropped below its
 * minimum, then what else needs a look, then how many didn't get their first choice and how.
 * Each section { key, head, rows: [{ key, text, aside, target }] }.
 */
export function problemSections(board, t) {
  const p = board.problems;
  const sections = [];
  const add = (key, head, rows) => {
    if (rows.length) sections.push({ key, head, rows });
  };
  add(
    "unplaced",
    `${p.unplaced.length} couldn't be placed`,
    p.unplaced.map((u) => ({
      key: `u|${u.camper.id}|${u.column.key}`,
      text: u.camper.name,
      aside: u.column.label,
      target: { view: "camper", camperId: u.camper.id }
    }))
  );
  add(
    "dropped",
    `${p.dropped.length} dropped below minimum`,
    p.dropped.map((d) => ({
      key: `d|${d.offering.id}|${d.column.key}`,
      text: d.offering.name,
      aside: `${d.column.label} · ${d.had} of ${d.needed}`,
      target: { view: "offering", cell: `${d.column.key}|${d.offering.id}` }
    }))
  );
  add(
    "below",
    `${p.belowMinimum.length} kept below minimum`,
    p.belowMinimum.map((d) => ({
      key: `b|${d.offering.id}|${d.column.key}`,
      text: d.offering.name,
      aside: `${d.column.label} · ${d.count} of ${d.minimum}`,
      target: { view: "offering", cell: `${d.column.key}|${d.offering.id}` }
    }))
  );
  add(
    "over",
    `${p.overSeats.length} over ${t.pIn("Seats")}`,
    p.overSeats.map((d) => ({
      key: `o|${d.offering.id}|${d.column.key}`,
      text: d.offering.name,
      aside: `${d.column.label} · ${d.count} of ${d.seats}`,
      target: { view: "offering", cell: `${d.column.key}|${d.offering.id}` }
    }))
  );
  add(
    "stray",
    `${p.stray.length} ${p.stray.length === 1 ? "lock no longer applies" : "locks no longer apply"}`,
    p.stray.map((s) => ({
      key: `l|${s.seat.id}`,
      text: `${s.camper.name}'s lock no longer applies.`,
      aside: "",
      target: { view: "camper", camperId: s.camper.id },
      stray: s
    }))
  );
  // Blank or 0 seats: placed as no limit; the flag says what to do (the engine's NO_SEATS_SET).
  add(
    "noSeats",
    `${p.noSeats.length} ${p.noSeats.length === 1 ? "needs its" : "need their"} ${t.pIn("Seats")} chosen`,
    p.noSeats.map((o) => ({
      key: `s|${o.id}`,
      text: o.name,
      aside: `Choose how many ${t.pIn("Seats")} "${o.name}" has`,
      target: null
    }))
  );
  // Linked choices not given in full: a period this run can't give one (the rest are kept
  // together), or one set aside for another sharing its seats (filled one period at a time). The
  // count is of linked choices, never of the problems listed (one may have several).
  const linkedCount = new Set(p.linked.flatMap((l) => l.ids)).size;
  add(
    "linked",
    `${linkedCount} ${linkedCount === 1 ? t.sIn("LinkedChoice") : t.pIn("LinkedChoice")} not given in full`,
    p.linked.map((l) => ({
      key: `k|${l.key}`,
      text: l.name,
      aside: l.text,
      target: null
    }))
  );
  // Campers who asked for a linked choice but can't have it as a set (the engine's
  // UNSUPPORTED_LINKED_CHOICE for campers, in its words).
  add(
    "split",
    `${p.split.length} given their ${t.sIn("LinkedChoice")} one ${t.sIn("TimeBlock")} at a time`,
    p.split.map((s) => ({
      key: `p|${s.camperId}|${s.linkedChoiceId}|${s.reason}`,
      text: s.camper.name,
      aside: splitWords(s, board),
      target: { view: "camper", camperId: s.camperId }
    }))
  );
  // Campers a linked choice they asked for doesn't cover: counted as its activity (desktop
  // BUNDLE_TIER_NOT_COVERED, "treated as ordinary").
  add(
    "uncovered",
    `${p.uncovered.length} asked for ${article(t.sIn("LinkedChoice"))} not for their ${t.sIn("Division")}`,
    p.uncovered.map((u) => ({
      key: `c|${u.camper.id}|${u.linkedChoiceId}`,
      text: u.camper.name,
      aside: uncoveredWords(u),
      target: { view: "camper", camperId: u.camper.id }
    }))
  );
  add(
    "nothing",
    `${p.noOfferings.length} with nothing offered`,
    p.noOfferings.map((c) => ({
      key: `n|${c.key}`,
      text: c.label,
      aside: `Nothing is offered in this ${t.sIn("TimeBlock")}, so nobody was placed in it.`,
      target: null
    }))
  );
  const notFirst = [...p.ranks.values()].reduce((a, b) => a + b, 0);
  if (notFirst) {
    const order = [...p.ranks.keys()]
      .filter((k) => /^\d+$/.test(k))
      .sort((a, b) => Number(a) - Number(b));
    const rows = order.map((k) => ({
      key: `r|${k}`,
      text: `${RANK_NAMES[k] || `${ordinal(Number(k))}`} choice`,
      aside: String(p.ranks.get(k)),
      target: null
    }));
    if (p.ranks.get("oneOf")) {
      rows.push({
        key: "r|oneOf",
        text: "One of their choices",
        aside: String(p.ranks.get("oneOf")),
        target: null
      });
    }
    if (p.ranks.get("notChosen")) {
      rows.push({
        key: "r|not",
        text: "Not one they chose",
        aside: String(p.ranks.get("notChosen")),
        target: null
      });
    }
    sections.push({
      key: "ranks",
      head: `${notFirst} not their first choice`,
      rows
    });
  }
  const others = [];
  if (p.noBunk) {
    others.push({
      key: "x|bunk",
      text: `No ${t.sIn("Group")} on the sheet`,
      aside: String(p.noBunk),
      target: { view: "camper", camperId: null }
    });
  }
  if (p.notOnSchedule) {
    others.push({
      key: "x|off",
      text: `${t.sFirst("Group")} has no ${t.sIn("ElectiveSet")} this ${t.sIn("Week")}`,
      aside: String(p.notOnSchedule),
      target: null
    });
  }
  if (p.unreadable.length) {
    others.push({
      key: "x|unreadable",
      text: "Choices couldn't be read",
      aside: String(p.unreadable.length),
      // The first of them in By camper, as a camper who couldn't be placed is shown.
      target: { view: "camper", camperId: p.unreadable[0].id }
    });
  }
  if (p.linkedUnchecked) {
    others.push({
      key: "x|linkedUnchecked",
      text: `${t.pFirst("LinkedChoice")} couldn't be checked`,
      aside: "",
      target: null
    });
  }
  const seen = new Set();
  p.unmatched.forEach((u) => {
    if (seen.has(u.text)) return;
    seen.add(u.text);
    others.push({ key: `x|${u.text}`, text: u.text, aside: "", target: null });
  });
  add("others", "Also", others);
  return sections;
}

/** Why a linked choice a camper asked for counts as its activity for them. */
export function uncoveredWords(u) {
  return `"${u.name}" doesn't cover ${u.division || "them"}, so it counts as ${u.activity}`;
}

/** Why a camper was given their linked choice one period at a time. */
export function splitWords(s, board) {
  const t = board.t || buildTerms([]);
  if (s.reason === "absent") {
    return `Asked for "${s.name}" but doesn't attend every ${t.sIn("TimeBlock")} it covers`;
  }
  if (s.reason === "locked") {
    return `Asked for "${s.name}" but has a locked ${t.sIn("Seats")} in one of its ${t.pIn("TimeBlock")}`;
  }
  const column = board.columnByKey.get(s.timeKey);
  return `Asked for "${s.name}", which shares ${column ? column.label : article(t.sIn("TimeBlock"))} with "${s.keptName}", kept as a set`;
}

/** Whether anything in the problems needs a look (the counter's corner). */
export function needsLook(board) {
  const p = board.problems;
  return (
    p.linkedUnchecked ||
    p.unplaced.length +
      p.dropped.length +
      p.belowMinimum.length +
      p.overSeats.length +
      p.stray.length +
      p.noOfferings.length +
      p.noSeats.length +
      p.linked.length +
      p.split.length +
      p.uncovered.length +
      p.noBunk +
      p.notOnSchedule +
      p.unreadable.length +
      p.unmatched.length >
      0
  );
}

/** The other offerings a camper can be moved to at a time ("Move to…"), by name. */
export function moveTargets(run, time, offeringId) {
  return (time.offeringIds || [])
    .filter((id) => id !== offeringId)
    .map((id) => run.offeringById.get(id))
    .filter(Boolean)
    .map((o) => ({ value: o.id, label: o.name }));
}
