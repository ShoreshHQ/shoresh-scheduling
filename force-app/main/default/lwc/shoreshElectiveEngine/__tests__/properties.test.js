/**
 * Rules that hold for every camp, checked on 300 made-up ones (data/electiveCamp.js): one seat per
 * camper per time, never over an offering's seats, locks kept exactly, seats only where a camper
 * attends, a dropped offering is empty, a linked choice is all or nothing, and nobody is left
 * out while a seat they could take is free (desktop owner ruling R3).
 */
import { assignSeats } from "c/shoreshElectiveEngine";
import { randomElectiveCamp } from "./data/electiveCamp";

const at = (...parts) => parts.join("|");

function check(input) {
  const out = assignSeats(input);
  expect(out.ok).toBe(true);
  const timeIds = new Set(input.times.map((t) => t.id));
  const offeringAt = new Map(
    input.offerings.map((o) => [at(o.timeId, o.activityId), o])
  );
  const limit = (o) => (o.noLimit || !o.seats ? Infinity : o.seats);

  // One seat per camper per time.
  const seatOf = new Map();
  for (const s of out.seats) {
    expect(seatOf.has(at(s.camperId, s.timeId))).toBe(false);
    seatOf.set(at(s.camperId, s.timeId), s);
    expect(timeIds.has(s.timeId)).toBe(true);
  }

  // Locks come back exactly, marked locked; nothing else is marked locked.
  for (const l of input.locks) {
    expect(seatOf.get(at(l.camperId, l.timeId))).toMatchObject({
      activityId: l.activityId,
      locked: true,
      flags: []
    });
  }
  expect(out.seats.filter((s) => s.locked).length).toBe(input.locks.length);

  const dropped = new Set(out.dropped.map((f) => at(f.timeId, f.activityId)));
  const used = new Map();
  for (const s of out.seats) {
    const k = at(s.timeId, s.activityId);
    used.set(k, (used.get(k) || 0) + 1);
    if (s.locked) {
      continue;
    }
    // Only where the camper attends, only in something offered there, never in a dropped one.
    expect(input.attendance[s.camperId]).toContain(s.timeId);
    expect(offeringAt.has(k)).toBe(true);
    expect(dropped.has(k)).toBe(false);
    expect(s.rank == null).toBe(s.flags.includes("NOT_REQUESTED"));
    if (s.flags.includes("NOT_TOP_CHOICE")) {
      expect(s.rank).toBeGreaterThan(1);
    }
  }

  // Never over the seats, except where locks alone already fill it.
  const locked = new Map();
  for (const l of input.locks) {
    const k = at(l.timeId, l.activityId);
    locked.set(k, (locked.get(k) || 0) + 1);
  }
  for (const [k, n] of used) {
    const o = offeringAt.get(k);
    if (o) {
      expect(n).toBeLessThanOrEqual(Math.max(limit(o), locked.get(k) || 0));
    }
  }

  // An attending camper is left unplaced only when every offering still running at that time is
  // full (the seats screen says who couldn't be placed).
  for (const time of input.times) {
    const here = input.offerings.filter((o) => o.timeId === time.id);
    if (!here.length) {
      continue;
    }
    for (const c of input.campers) {
      if (!input.attendance[c.id].includes(time.id)) {
        continue;
      }
      const k = at(c.id, time.id);
      if (!seatOf.has(k)) {
        for (const o of here) {
          const ok = at(o.timeId, o.activityId);
          if (!dropped.has(ok)) {
            expect(used.get(ok) || 0).toBeGreaterThanOrEqual(limit(o));
          }
        }
      }
    }
  }

  // A linked choice is all of the times this run can give it (in the run, its offering offered
  // there) or none; and one offering's seats at a time are never held by two linked choices.
  const holders = new Map();
  for (const s of out.seats.filter((x) => x.linkedChoiceId)) {
    const k = at(s.timeId, s.activityId);
    if (!holders.has(k)) holders.set(k, new Set());
    holders.get(k).add(s.linkedChoiceId);
    for (const m of input.linkedChoiceTimes.filter(
      (x) =>
        x.linkedChoiceId === s.linkedChoiceId &&
        offeringAt.has(at(x.timeId, x.activityId))
    )) {
      expect(seatOf.get(at(s.camperId, m.timeId))).toMatchObject({
        linkedChoiceId: s.linkedChoiceId,
        activityId: m.activityId
      });
    }
  }
  for (const ids of holders.values()) {
    expect(ids.size).toBe(1);
  }
  return out;
}

describe("seat assignment properties", () => {
  it("hold on 300 random camps", () => {
    let seats = 0;
    let linked = 0;
    let dropped = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const out = check(randomElectiveCamp(seed));
      seats += out.seats.length;
      linked += out.seats.filter((s) => s.linkedChoiceId).length;
      dropped += out.dropped.length;
    }
    // Not vacuous: the camps seat people, place linked choices and drop offerings.
    expect(seats).toBeGreaterThan(2500);
    expect(linked).toBeGreaterThan(25);
    expect(dropped).toBeGreaterThan(25);
  }, 60000);

  it("ELECT-6.6: a seat the camper didn't ask for says why, and the why is true, on 300 random camps", () => {
    const reasons = new Map();
    for (let seed = 1; seed <= 300; seed++) {
      const input = randomElectiveCamp(seed);
      const out = assignSeats(input);
      const limit = (o) => (o.noLimit || !o.seats ? Infinity : o.seats);
      const used = new Map();
      for (const s of out.seats) {
        const k = at(s.timeId, s.activityId);
        used.set(k, (used.get(k) || 0) + 1);
      }
      const dropped = new Set(
        out.dropped.map((f) => at(f.timeId, f.activityId))
      );
      // What the camper asked for at a time: a row for that time, else a whole-week row.
      const askedAt = (camperId, timeId) => {
        const mine = input.choices.filter((c) => c.camperId === camperId);
        return new Set(
          mine
            .filter(
              (c) =>
                c.timeId === timeId ||
                (c.timeId == null &&
                  !mine.some((x) => x.key === c.key && x.timeId === timeId))
            )
            .map((c) => c.key)
        );
      };
      for (const s of out.seats) {
        if (
          s.locked ||
          s.linkedChoiceId ||
          !s.flags.includes("NOT_REQUESTED")
        ) {
          continue;
        }
        const asked = askedAt(s.camperId, s.timeId);
        const choices = input.offerings.filter(
          (o) => o.timeId === s.timeId && asked.has(o.key)
        );
        const didNotRun = choices.filter((o) =>
          dropped.has(at(o.timeId, o.activityId))
        ).length;
        const full = choices.filter(
          (o) =>
            !dropped.has(at(o.timeId, o.activityId)) &&
            (used.get(at(o.timeId, o.activityId)) || 0) >= limit(o)
        ).length;
        // Never seated outside their choices while one of them still had room.
        expect(didNotRun + full).toBe(choices.length);
        const expected =
          choices.length === 0
            ? "NO_CHOICE_OFFERED"
            : full === 0
              ? "CHOICES_DID_NOT_RUN"
              : didNotRun === 0
                ? "CHOICES_FULL"
                : "CHOICES_FULL_OR_DID_NOT_RUN";
        expect({ seed, reason: s.notRequestedReason }).toEqual({
          seed,
          reason: expected
        });
        reasons.set(expected, (reasons.get(expected) || 0) + 1);
      }
    }
    // Not vacuous: every reason comes up.
    expect([...reasons.keys()].sort()).toEqual([
      "CHOICES_DID_NOT_RUN",
      "CHOICES_FULL",
      "CHOICES_FULL_OR_DID_NOT_RUN",
      "NO_CHOICE_OFFERED"
    ]);
  }, 60000);

  it("leave the inputs as they were", () => {
    const input = randomElectiveCamp(42);
    const before = JSON.stringify(input);
    assignSeats(input);
    expect(JSON.stringify(input)).toBe(before);
  });
});
