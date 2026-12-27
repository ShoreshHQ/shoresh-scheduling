/**
 * Seeded random synthetic elective camps for the elective seat solver: the input of
 * `c/electiveEngine` `assignSeats`, asked of today's JavaScript and of the Rust core's door
 * (`{"call":"assignSeats","input":…}`) by `__tests__/seats.test.js`, and the answers compared whole.
 *
 * THE JAVASCRIPT IS THE REFERENCE, KNOWN BUGS INCLUDED. A comparison says the two engines agree,
 * never that either is right: where `assignSeats` is wrong the core is held to the same wrong
 * answer until Greg decides otherwise.
 *
 * What a camp holds: campers (some with no choices, some away at a time), elective times (by
 * date, block and division, with ties), offerings (with seats, none or blank or 0 as no limit,
 * `noLimit`, a minimum nobody can meet), linked choices of one or several periods (taken together
 * or not at all) with their periods, choices (whole-week and per time, repeated, with ranks that
 * tie, are 0, negative or up to 1001, and each rank kind), and locked seats (some at a time the
 * run doesn't have). One camp in three is plain (whole ranks, few blanks) so the deeper rules
 * are reached too; one in twenty-five is wide (25 to 55 campers); one in a hundred is a real camp (150 to 400
 * campers, 8 to 25 offerings over several times, 3 to 5 choices each).
 *
 * Ranks are whole numbers only. Today's JavaScript does not finish on fractional ranks (0.1 and
 * 0.7 beside 1000 leave rounding errors, a path looks a hair cheaper, `prev` closes into a circle
 * and the walk back pushes moves until memory runs out: register row 209). No camp can save one:
 * `choicesReader/headings.js` reads whole numbers of one or two digits and `SheetChoice.r` is an
 * Integer, so only a choices field edited by hand in Salesforce could hold one. Fractional and
 * odd seat counts, a blank or odd `noLimit` and minimums nobody can meet stay in: JavaScript
 * answers them, they are harmless, and they reach rules whole-number camps don't.
 *
 * Left out, because the door reads a request more strictly than the JavaScript on purpose
 * (core/README.md, "the door's `assignSeats`"): an id that is not text, a record without its ids,
 * a field of the wrong kind. The core's own random camps (`seats/random.rs`) draw those.
 */
import { Draw } from "./draw";

const CAMPERS = [
  "c1",
  "c2",
  "c10",
  "9",
  "10",
  "c|1",
  "c",
  "C1",
  "",
  "\u{1F600}",
  "\uFF5E",
  "c3",
  "c4",
  "c5"
];
const TIMES = ["t2", "t1", "t1\u0000a", "10", "9", "t|1", "t1|a"];
const ACTIVITIES = ["x", "a\u0000x", "a1", "a2", "7", "10", "a|x", "\u{1F600}"];
const KEYS = ["k1", "k2", "k|1", "7", "k3", "", "k4"];
const LINKED = ["l1", "l2", "10", "9", "l|1"];
export const KINDS = [
  "cell-choice",
  "ordered-fallback",
  "unordered-set",
  "other"
];

function rank(r, plain) {
  if (plain || r.chance(0.8)) {
    return 1 + r.below(3);
  }
  return r.pick([0, -1, 1000, 1001, 7]);
}

/** One camp's seat run, as the input of assignSeats. */
export function campOf(seed) {
  const r = new Draw(seed);
  const plain = r.chance(0.33);
  const gap = plain ? 0 : 0.08;
  const wide = r.chance(0.04);
  // One camp in a hundred is a real one: 150 to 400 campers, 8 to 25 offerings over several
  // times, each camper asking for 3 to 5.
  const real = r.chance(0.01);

  const camperIds = real
    ? Array.from({ length: 150 + r.below(251) }, (_, i) => `c${i}`)
    : wide
      ? Array.from({ length: 25 + r.below(30) }, (_, i) => `c${i}`)
      : Array.from({ length: r.below(10) }, () => r.pick(CAMPERS));
  const campers = camperIds.map((id) => ({ id }));
  // Choices and locks may name someone not in the list.
  camperIds.push(r.pick(CAMPERS));

  const timeIds = real
    ? TIMES.slice(0, 3 + r.below(3))
    : Array.from({ length: 1 + r.below(5) }, () => r.pick(TIMES));
  const times = timeIds.map((id) => {
    const row = { id };
    r.maybe(
      row,
      "date",
      r.pick(["2027-07-06", "2027-07-07", "2027-07-10", ""]),
      gap
    );
    r.maybe(row, "blockOrder", r.pick([0, 1, 2, 1.5, 10]), gap);
    r.maybe(row, "divisionOrder", r.pick([0, 1, -2]), gap);
    return row;
  });
  // Rows below may name a time the run doesn't have.
  const namedTimes = [...timeIds];
  if (r.chance(0.3)) {
    namedTimes.push(r.pick(TIMES));
  }

  const offerings = [];
  const total = 8 + r.below(18);
  for (const t of namedTimes) {
    for (
      let n = real ? Math.ceil(total / timeIds.length) : r.below(6);
      n > 0;
      n--
    ) {
      const a = r.below(ACTIVITIES.length);
      const row = { timeId: t, activityId: ACTIVITIES[a] };
      let key = r.chance(0.8) ? KEYS[a % KEYS.length] : r.pick(KEYS);
      if (real) {
        // Each offering its own activity and key, so the choices have many to choose among.
        row.activityId = `a${offerings.length}`;
        key = `k${offerings.length}`;
      }
      r.maybe(row, "key", key, gap);
      if (r.chance(0.3)) {
        r.maybe(row, "offeringId", r.pick(["o1", "o2", ACTIVITIES[a]]), gap);
      }
      const seats =
        plain || r.chance(0.8)
          ? real
            ? 8 + r.below(40)
            : wide
              ? 3 + r.below(8)
              : r.below(4)
          : r.pick([-1, 1.5, 0.5, 1e300]);
      r.maybe(row, "seats", seats, gap);
      if (r.chance(0.15)) {
        row.noLimit = r.pick([true, false, 0, 1, "", "no", null]);
      }
      if (r.chance(0.5)) {
        const m = real
          ? 5 + r.below(20)
          : wide
            ? 2 + r.below(12)
            : 1 + r.below(4);
        const minimum =
          plain || r.chance(0.8) ? m : r.pick([0, -1, 1.5, 99, 0.5]);
        r.maybe(row, "minimum", minimum, gap);
      }
      offerings.push(row);
    }
  }

  if (real) {
    offerings.length = Math.min(offerings.length, total);
  }

  const linkedChoices = [];
  const linkedChoiceTimes = [];
  for (let n = r.pick([0, 0, 1, 2, 3, 4]); n > 0; n--) {
    let id = r.pick(LINKED);
    const row = { id };
    r.maybe(row, "key", r.pick(KEYS), 0.1);
    r.maybe(
      row,
      "name",
      r.pick(["Pottery", "Archery", "l1", "\u{1F600}", "\uFF5E"]),
      0.3
    );
    // One linked choice's copies for several divisions share its key.
    if (linkedChoices.length > 0 && r.chance(0.3)) {
      row.key = linkedChoices[0].key;
    }
    linkedChoices.push(row);
    if (r.chance(0.05)) {
      id = r.pick(LINKED);
    }
    for (let m = r.below(5); m > 0; m--) {
      let t;
      let a;
      let named = null;
      if (offerings.length > 0 && r.chance(0.9)) {
        const o = offerings[r.below(offerings.length)];
        t = o.timeId;
        a = o.activityId;
        named = o.offeringId ?? null;
      } else {
        t = r.pick(TIMES);
        a = r.pick(ACTIVITIES);
      }
      const period = { linkedChoiceId: id, timeId: t, activityId: a };
      if (typeof named === "string" && r.chance(0.9)) {
        period.offeringId = named;
        // An offering named by its id, its activity another: a period with no seats.
        if (r.chance(0.1)) {
          period.activityId = r.pick(ACTIVITIES);
        }
      }
      linkedChoiceTimes.push(period);
    }
  }

  const choices = [];
  for (const c of camperIds) {
    for (let n = real ? 3 + r.below(3) : r.below(6); n > 0; n--) {
      const row = {};
      r.maybe(row, "camperId", c, gap / 4);
      const byLinked = linkedChoices.length > 0 && r.chance(0.4);
      r.maybe(
        row,
        "key",
        real ? r.pick(offerings).key : r.pick(KEYS),
        byLinked ? 0.6 : gap
      );
      if (byLinked) {
        row.linkedChoiceId = r.chance(0.9)
          ? linkedChoices[r.below(linkedChoices.length)].id
          : r.pick(LINKED);
      }
      if (r.chance(0.5)) {
        row.timeId = r.pick(namedTimes);
      }
      r.maybe(row, "rank", rank(r, plain), gap);
      r.maybe(row, "rankKind", r.pick(KINDS), 0.1);
      choices.push({ ...row });
      // The same choice again, another rank or kind.
      if (r.chance(0.15)) {
        if (r.chance(0.5)) {
          row.rankKind = r.pick(KINDS);
        } else {
          row.rank = rank(r, plain);
        }
        choices.push(row);
      }
    }
  }

  const locks = [];
  for (let n = r.pick([0, 0, 0, 1, 2, 5]); n > 0; n--) {
    let t;
    let a;
    if (offerings.length > 0 && r.chance(0.85)) {
      const o = offerings[r.below(offerings.length)];
      t = o.timeId;
      a = o.activityId;
    } else {
      t = r.pick(namedTimes);
      a = r.pick(ACTIVITIES);
    }
    locks.push({ camperId: r.pick(camperIds), timeId: t, activityId: a });
  }

  const input = {
    campers,
    times,
    offerings,
    choices,
    locks,
    linkedChoices,
    linkedChoiceTimes
  };
  if (r.chance(0.4)) {
    const attendance = {};
    for (const c of camperIds) {
      if (r.chance(0.92)) {
        const here = namedTimes.filter(() => r.chance(0.8));
        attendance[c] = r.chance(0.04) ? null : here;
      }
    }
    input.attendance = attendance;
  }
  return input;
}

/** What a run reached: each thing is named, and counted over all the runs. */
export const MUST_REACH = [
  "several times",
  "a real-sized camp",
  "a camper with no choices",
  "a camper away at a time they chose",
  "a one-time elective seat",
  "a linked choice of several periods",
  "a linked choice placed whole",
  "a linked choice set aside",
  ...["shared", "absent", "locked"].map((why) => `not given whole: ${why}`),
  "a linked choice whole in one copy, not in another",
  "a locked seat kept",
  "a lock at a time the run doesn't have",
  "a seat from a whole-week choice",
  "a choice repeated with another rank",
  "an offering with no limit",
  "an offering with a minimum nobody can meet",
  "an offering dropped for its minimum",
  "a seat not asked for",
  "a seat not the top choice",
  "a seat with a reason it wasn't asked for",
  ...KINDS.map((k) => `rank kind ${k}`)
];

export function reached(input, answer, given, got) {
  const seats = (answer && answer.seats) || [];
  const times = input.times || [];
  const ids = new Set((input.campers || []).map((c) => c.id));
  const choices = input.choices || [];
  const timeIds = new Set(times.map((t) => t.id));
  const hit = (name, yes) => {
    if (yes) {
      got.set(name, (got.get(name) || 0) + 1);
    }
  };
  hit("several times", timeIds.size > 1);
  hit(
    "a real-sized camp",
    ids.size >= 150 &&
      (input.offerings || []).length >= 8 &&
      timeIds.size > 2 &&
      choices.length >= 3 * ids.size
  );
  hit(
    "a camper with no choices",
    [...ids].some((id) => !choices.some((c) => c.camperId === id))
  );
  const att = input.attendance;
  hit(
    "a camper away at a time they chose",
    !!att &&
      choices.some(
        (c) =>
          c.timeId &&
          Array.isArray(att[c.camperId]) &&
          !att[c.camperId].includes(c.timeId)
      )
  );
  hit(
    "a one-time elective seat",
    seats.some((s) => !s.linkedChoiceId && !s.locked)
  );
  const periods = new Map();
  for (const m of input.linkedChoiceTimes || []) {
    if (!periods.has(m.linkedChoiceId)) {
      periods.set(m.linkedChoiceId, new Set());
    }
    periods.get(m.linkedChoiceId).add(m.timeId);
  }
  hit(
    "a linked choice of several periods",
    [...periods.values()].some((t) => t.size > 1)
  );
  hit(
    "a linked choice placed whole",
    seats.some((s) => s.linkedChoiceId)
  );
  const { setAside, split } = given;
  hit("a linked choice set aside", setAside.length > 0);
  for (const { reason } of split) {
    hit(`not given whole: ${reason}`, true);
  }
  // Someone seated by one copy, away at some of another's times.
  hit(
    "a linked choice whole in one copy, not in another",
    seats.some(
      (s) =>
        s.linkedChoiceId &&
        input.attendance &&
        input.linkedChoices.some((other) => {
          const mine = input.linkedChoices.find(
            (l) => l.id === s.linkedChoiceId
          );
          const at = [...(periods.get(other.id) || [])].filter((t) =>
            timeIds.has(t)
          );
          const here = input.attendance[s.camperId] || [];
          return (
            other.id !== mine.id &&
            other.key != null &&
            other.key === mine.key &&
            at.some((t) => here.includes(t)) &&
            at.some((t) => !here.includes(t))
          );
        })
    )
  );
  hit(
    "a locked seat kept",
    seats.some((s) => s.locked)
  );
  hit(
    "a lock at a time the run doesn't have",
    (input.locks || []).some((l) => !timeIds.has(l.timeId))
  );
  hit(
    "a seat from a whole-week choice",
    seats.some((s) =>
      choices.some(
        (c) =>
          c.camperId === s.camperId &&
          c.key === s.key &&
          c.timeId == null &&
          !c.linkedChoiceId
      )
    )
  );
  const seen = new Set();
  hit(
    "a choice repeated with another rank",
    choices.some((c) => {
      const k = JSON.stringify([c.camperId, c.key, c.timeId, c.linkedChoiceId]);
      const again = seen.has(k);
      seen.add(k);
      return again;
    })
  );
  hit(
    "an offering with no limit",
    (input.offerings || []).some(
      (o) => o.noLimit === true || !o.seats || o.seats === 0
    )
  );
  hit(
    "an offering with a minimum nobody can meet",
    (input.offerings || []).some((o) => o.minimum > ids.size)
  );
  hit(
    "an offering dropped for its minimum",
    ((answer && answer.dropped) || []).length > 0
  );
  hit(
    "a seat not asked for",
    seats.some((s) => (s.flags || []).includes("NOT_REQUESTED"))
  );
  hit(
    "a seat not the top choice",
    seats.some((s) => (s.flags || []).includes("NOT_TOP_CHOICE"))
  );
  hit(
    "a seat with a reason it wasn't asked for",
    seats.some((s) => s.notRequestedReason)
  );
  for (const k of KINDS) {
    hit(
      `rank kind ${k}`,
      choices.some((c) => c.rankKind === k)
    );
  }
}
