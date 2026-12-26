import { allowed, areaAt, canPlace } from "./engine.engine.weekOptions.mjs";
import { daysProvenAsTheyAre } from "./engine.engine.weekSearch.mjs";

/** Times each two of a group's cells are tried: a trade can make room for another. */
const MOST_TIMES = 8;

const actAt = (st, s) => st.actById.get(st.assigned.get(st.keyOf(s)));

const fits = (st, act, s) =>
  canPlace(st, act, s.groupId, s.dayIndex, s.blockId);
const lift = (st, act, s) => st.unplace(act, s.groupId, s.dayIndex, s.blockId);

const put = (st, act, s) => st.place(act, s.groupId, s.dayIndex, s.blockId);

/** How often the area changes in a day's areas, block by block (GEN-4.6): none is passed over. */
function changes(areas) {
  let [last, n] = [null, 0];
  for (const area of areas) {
    if (area) {
      n += last && area !== last ? 1 : 0;
      last = area;
    }
  }
  return n;
}

/** Whether one day of the week is the day before the other: Friday and Monday aren't. */
const backToBack = (one, next) =>
  !!one &&
  !!next &&
  !!one.weekday &&
  !!next.weekday &&
  next.weekday === (one.weekday % 7) + 1;

/** Whether both cells' days count toward the activity's early-week goal, or neither does. */
function countsAlike(st, act, x, y) {
  const days = act.early && st.earlyDays.get(`${act.id}|${x.groupId}`);
  return !days || days.has(x.dayIndex) === days.has(y.dayIndex);
}

/** The days next to this cell's that the group has the activity on, but for the day it leaves. */
function nextTo(st, act, at, leaves) {
  const d = at.dayIndex;
  return [
    [d - 1, d],
    [d, d + 1]
  ].filter(([one, next]) => {
    const other = one === d ? next : one;
    return (
      other !== leaves.dayIndex &&
      backToBack(st.days[one], st.days[next]) &&
      st.onDay(at.groupId, other, act.id)
    );
  }).length;
}

/** Whether something set up for an Open cell's group could go in it as the week stands. */
const takesOne = (st, s) =>
  s.eligibleActs.some((act) =>
    allowed(st, act, s.groupId, s.dayIndex, s.blockId)
  );

/** What a trade must leave as it is, read once: the Open cells, and who leads what. */
function readRest(st) {
  const open = new Map(st.days.map((day) => [day.index, []]));
  for (const { key } of st.openCells) {
    const s = st.freeSlotByKey.get(key);
    open.get(s.dayIndex).push([s, takesOne(st, s)]);
  }
  const ledBy = (act) => new Set((act.leaders || []).map((l) => l.id));
  const ledWith = new Map(
    st.acts.map((act) => {
      const own = ledBy(act);
      const shares = (o) => o !== act && [...ledBy(o)].some((x) => own.has(x));
      return [act.id, own.size ? st.acts.filter(shares) : []];
    })
  );
  return { open, ledWith, asTheyAre: daysProvenAsTheyAre(st) };
}

/** Whether someone who leads the activity in this cell leads another one then (CORE-6.20). */
const leadsTwo = (st, rest, s) =>
  rest.ledWith
    .get(actAt(st, s).id)
    .some(
      (o) =>
        (st.activityUsers.get(`${o.id}|${s.dayIndex}|${s.blockId}`) || [])
          .length > 0
    );

/** Whether the rest of the week is as it was, now that these two cells have traded. */
const restIsAsItWas = (st, rest, x, y) =>
  !leadsTwo(st, rest, x) &&
  !leadsTwo(st, rest, y) &&
  [...new Set([x.dayIndex, y.dayIndex])].every((d) =>
    rest.open.get(d).every(([s, took]) => takesOne(st, s) === took)
  );

/** The group's areas on these two cells' days, with these two activities in the cells. */
function areasWith(st, areas, x, act, y, other) {
  const days = new Map(
    [x, y].map(({ dayIndex }) => [dayIndex, [...areas[dayIndex]]])
  );
  days.get(x.dayIndex)[st.blockIdx(x.dayIndex, x.blockId)] = act.area;
  days.get(y.dayIndex)[st.blockIdx(y.dayIndex, y.blockId)] = other.area;
  return days;
}

/** Whether trading leaves the group fewer changes of area on those days. */
function fewerChanges(st, areas, a, b, x, y) {
  if ((a.area || null) === (b.area || null)) {
    return false;
  }
  const after = areasWith(st, areas, x, b, y, a);
  const more = [...after].map(([d, l]) => changes(l) - changes(areas[d]));
  return more.reduce((n, by) => n + by, 0) < 0;
}

/**
 * Trades what is in two of a group's cells, when that is better; whether it did. What it would gain
 * is counted first, from the two cells alone, so the limits are only asked about a trade worth having.
 */
function trade(st, rest, areas, x, y) {
  const [a, b] = [actAt(st, x), actAt(st, y)];
  if (a === b || !countsAlike(st, a, x, y) || !countsAlike(st, b, x, y)) {
    return false;
  }
  const oneDay = x.dayIndex === y.dayIndex;
  if (
    !oneDay &&
    (rest.asTheyAre.has(x.dayIndex) || rest.asTheyAre.has(y.dayIndex))
  ) {
    return false;
  }
  const days = oneDay
    ? 0
    : nextTo(st, a, y, x) +
      nextTo(st, b, x, y) -
      nextTo(st, a, x, y) -
      nextTo(st, b, y, x);
  if (days > 0 || (days === 0 && !fewerChanges(st, areas, a, b, x, y))) {
    return false;
  }
  lift(st, a, x);
  lift(st, b, y);
  if (fits(st, b, x)) {
    put(st, b, x);
    if (fits(st, a, y)) {
      put(st, a, y);
      if (restIsAsItWas(st, rest, x, y)) {
        areasWith(st, areas, x, b, y, a).forEach((l, d) => (areas[d] = l));
        return true;
      }
      lift(st, a, y);
    }
    lift(st, b, x);
  }
  put(st, a, x);
  put(st, b, y);
  return false;
}

/** Tries each two of a group's cells once, in order; whether any traded. */
function tradeEach(st, rest, areas, own) {
  let any = false;
  own.forEach((x, i) => {
    own.slice(i + 1).forEach((y) => {
      any = trade(st, rest, areas, x, y) || any;
    });
  });
  return any;
}

/**
 * The last tie-breaks (Greg, 2026-12-25; docs/engine/protocol.md 8.33, 8.34): the week is built, and
 * nothing a goal, a limit, a lock or a hand edit decides is still open. Two of a group's own
 * one-block sessions trade cells when that leaves everything else as it is and the group has the
 * same activity on back-to-back days less often, or as often with fewer changes of area.
 *
 * What a trade can't change: how many times a group has each activity, so its weekly minimums and
 * limits; which cells are filled; an early-week goal. What it is refused for: someone would lead
 * two activities at once, or a cell left Open would need another reason (readRest). Left alone: a
 * cell the build tells the director it changed.
 *
 * Returns whether anything moved.
 */
export function breakLastTies(st) {
  const rest = readRest(st);
  const said = new Set(
    st.searchMoves.map((m) => st.cellKey(m.groupId, m.dayIndex, m.blockId))
  );
  let moved = false;
  for (const group of st.model.groupIds) {
    const own = (st.openSlotsByGroup.get(group) || []).filter(
      (s) =>
        st.assigned.has(st.keyOf(s)) &&
        actAt(st, s).span === 1 &&
        !said.has(st.keyOf(s))
    );
    const areas = st.days.map(({ index }) =>
      st.blocksOf(index).map((b) => areaAt(st, group, index, b.id))
    );
    for (let n = 0; n < MOST_TIMES; n++) {
      if (!tradeEach(st, rest, areas, own)) {
        break;
      }
      moved = true;
    }
  }
  return moved;
}
