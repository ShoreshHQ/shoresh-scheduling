/**
 * A run as the server reads it, matched up (ElectiveSeats.RunView): its times in order, which time
 * each camper takes at each day and block, each camper's bunk and the name it is shown by. The first
 * part of the Elective seats screen's working; the rest reads what this gives (choiceTimes.js,
 * asking.js, board.js). Pure: no server calls, no clock, no chance.
 */

export const slotOf = (day, blockId) => `${day}|${blockId}`;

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

/** The other offerings a camper can be moved to at a time ("Move to…"), by name. */
export function moveTargets(run, time, offeringId) {
  return (time.offeringIds || [])
    .filter((id) => id !== offeringId)
    .map((id) => run.offeringById.get(id))
    .filter(Boolean)
    .map((o) => ({ value: o.id, label: o.name }));
}
