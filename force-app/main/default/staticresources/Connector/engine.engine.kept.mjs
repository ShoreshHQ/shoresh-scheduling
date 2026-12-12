/**
 * What a build keeps of the grid it starts from (docs/engine/protocol.md step 2), for the files
 * that need to know: weekFixed.js lays it down, sameness.js asks which places it takes up.
 */

export function lockKey(date, groupId, blockId) {
  return `${date}|${groupId}|${blockId}`;
}

/** What a group's row holds, each thing once: [{ first, length, item }], in time order. */
export function runsOf(row) {
  const runs = [];
  let current = null;
  row.forEach((cell, b) => {
    if (cell && cell.carriesOn) {
      current.length += 1;
      return;
    }
    current = cell ? { first: b, length: 1, item: cell.item } : null;
    if (current) {
      runs.push(current);
    }
  });
  return runs;
}

/**
 * Whether the build keeps this: a full build clears every activity that isn't locked (a lock on
 * any of its cells, or a group setup no longer has); everything else stays.
 */
export function keeps(model, day, groupId, run) {
  if (
    run.item.kind !== "A" ||
    model.mode === "fillOpen" ||
    !model.groups.has(groupId)
  ) {
    return true;
  }
  for (let i = 0; i < run.length; i++) {
    const blockId = day.blocks[run.first + i].id;
    if (model.locks.has(lockKey(day.date, groupId, blockId))) {
      return true;
    }
  }
  return false;
}

/** The places of the activities off this week that the build keeps (rule 2.10): a Set of Ids. */
export function placesKeptOffWeek(model) {
  const places = new Set();
  if (!model.everyActivity) {
    return places;
  }
  const running = new Set(model.acts.map((a) => a.id));
  for (const day of model.days) {
    for (const [groupId, row] of day.cells) {
      for (const run of runsOf(row)) {
        if (
          run.item.kind === "A" &&
          !running.has(run.item.id) &&
          keeps(model, day, groupId, run)
        ) {
          places.add(model.everyActivity.get(run.item.id)?.locationId);
        }
      }
    }
  }
  return places;
}
