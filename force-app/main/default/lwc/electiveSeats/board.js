/**
 * The Elective seats screen's two views, the counter and its problems, from a run and its seats,
 * in the camp's words (desktop runStateCopy.js, notRequestedReasons.js, findingDisplayMessage.js;
 * Greg's approved mock-ups design-research/electives-r1 seats-*): "13 of 15", "Dropped had 4 of
 * 6", "2nd", "Not chosen", "One of their choices", "2 couldn't be placed", "Second choice".
 * Pure: no server calls, no clock, no chance.
 */
import { UNORDERED_SET } from "c/electiveEngine";
import { article, buildTerms } from "c/terms";
import { dayLabel, shortClock } from "c/scheduleViews";
import { inputOf, locksOf } from "./asking";
import { chosenOf } from "./chosen";
import {
  awayWords,
  CHOICES_READ,
  gapProblems,
  namedGiven
} from "./chosenWords";
import { givenOf } from "./given";
import { bunkName, slotOf } from "./reading";

// A roster's dots: one per seat, up to this many; beyond, the count alone says it.
const MAX_DOTS = 40;

const RANK_NAMES = {
  2: "Second",
  3: "Third",
  4: "Fourth",
  5: "Fifth"
};

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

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
  const chosen = chosenOf(run);
  const { locks, stray } = locksOf(run);
  const given = namedGiven(
    run,
    chosen.linked,
    givenOf(run, inputOf(run, chosen.asked, { locks, stray }))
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
      ? chosen.rankAt(camper.id, time.key, offering.activityId)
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
    unmatched: run.campers.flatMap(({ id }) =>
      chosen
        .of(id)
        .choices.filter(({ away }) => away)
        .map((one) => ({ camperId: id, text: awayWords(one, t) }))
    ),
    // ELECT-2.10: campers whose saved choices can't be read, never counted as having none.
    unreadable: run.campers.filter(
      ({ id }) => chosen.of(id).outcome === CHOICES_READ.UNREADABLE
    ),
    noOfferings: [],
    noSeats: run.offerings.filter((o) => !o.proposed && seatsUnset(o)),
    linked: gapProblems(run, chosen).concat(given.problems),
    // The engine couldn't say what became of the linked choices: said, never hidden (CORE-6.1).
    linkedUnchecked: given.unchecked,
    uncovered: chosen.uncovered.map((u) => {
      const camper = run.camperById.get(u.camperId);
      const use = chosen.linked.get(u.linkedChoiceId);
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
      // Not known how they ranked it: the counter says so, never "Not chosen" (CORE-6.1).
      if (chosen.known) countRank(problems.ranks, placed.ranked);
      const words = chosen.known ? rankWords(placed.ranked) : "";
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
    chosen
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
