/**
 * The grid's edits of several cells, worked out with their words: a placement moved or swapped
 * (dragged onto another cell), taken out whole, copied and pasted, and the day and week tools
 * (tools.js). Pure: no screen. The week editor makes each one through here, and so does Shoresh's
 * connector for a person's AI (docs/protocol/api.md API-1.38 to API-1.40), so the two can never
 * edit, refuse or say anything differently.
 *
 * ctx (editContextOf): { week (the days shown), t (the camp's words), nameOf(slot, day),
 * dayNameOf(dateValue), isAwayOn(week, d, g, b), isLocked({ day, group, block }), liveLocks (the
 * locked cells' keys, or null where nothing is locked, Manual Build), replaced (the days a special
 * day replaces, by date), setUp (where setup puts each fixed and recurring activity, or null),
 * electivePlaces (each elective set's places) }.
 * A position is { day, group, block }: indexes into the week, that day's groups and its time blocks.
 */
import { dayLabel, groupNamesShown, handKey } from "c/scheduleViews";
import {
  OPEN,
  editRun,
  identity,
  isMovable,
  isPlacedOverlay,
  isSetTime,
  owner,
  placement
} from "./slotEdits";
import { REFUSED, moveEdit, removeEdit, resizeEdit } from "./moves";
import { eventRuns, replacedDays, rowsCovered } from "./specials";
import { LEFT_OUT, replan, toolRuns } from "./tools";
import { rainCounts } from "./rain";
import { isLockedAt, lockKey, lockedOnly, noteRows } from "./locks";
import { dayNameOf } from "./measure";
import { electivePlacesOf, setUpOf } from "./manualChecks";

/**
 * A hand edit is always made (Greg, 2026-10-26, engine care Q4): the director knows what can
 * happen in the real world. A fixed or recurring activity can be moved, covered or cleared by
 * hand, and anything can go where a group is away or not at camp then; the Why list reminds them
 * ("Update to match setup" reads the week again after such an edit: savedNotice). Bulk tools
 * (copy a day, paste, a rainy day) still leave those cells as they are.
 */
const SET_TIME_BY_HAND = true;
const NEVER_AWAY = () => false;

/**
 * What a slot's identity is called: the day's saved name, else the activity's, the special
 * event's or the elective set's (find: { activity, event, elective }, each by identity, and t).
 */
export function nameOfSlot(slot, day, find) {
  if (slot === OPEN) {
    return "Open";
  }
  const item = owner(slot);
  const saved = day.items.find((i) => identity(i) === item);
  if (saved) {
    return saved.name;
  }
  const named = find.activity(item) || find.event(item) || find.elective(item);
  if (named) {
    return named.name;
  }
  if (item.startsWith("E:")) {
    return `${find.t.sFirst("ElectiveSet")} (removed)`;
  }
  return item.startsWith("S:")
    ? `${find.t.sFirst("SpecialEvent")} (removed)`
    : `${find.t.sFirst("Activity")} (removed)`;
}

/** Whether a group isn't at camp in a block of a day (indexes) of some week: the draft's away blocks. */
export function isAwayIn(draft, week, d, g, b) {
  const day = week[d];
  const groupId = day.groups[g].id;
  const blockId = day.blocks[b].id;
  return ((draft && draft.away) || []).some(
    (entry) => entry.groupId === groupId && entry.blockIds.includes(blockId)
  );
}

/**
 * What the edits here work with (ctx above), from what a screen holds: the draft (its schedule,
 * activities, away blocks, specials and setUpCells), t (the camp's words), setup (the season's
 * special events and elective sets a cell can name), locks (the live locks, or null: none),
 * planName (a special day's or event's own schedule) and replaced (the days a special day
 * replaces, if already worked out). The week editor and Shoresh's connector both build it here,
 * so a person and their AI edit the same week the same way.
 */
export function editContextOf({
  draft,
  t,
  setup,
  locks = null,
  planName,
  replaced
}) {
  const week = draft.schedule.days;
  const events = (setup && setup.special && setup.special.specialEvents) || [];
  const sets = (setup && setup.electives && setup.electives.sets) || [];
  const named = (record) => record && { name: record.Name };
  const shownGroups = groupNamesShown({ days: week }, setup);
  const find = {
    activity: (item) =>
      (draft.activities || []).find((a) => `A:${a.id}` === item),
    event: (item) => named(events.find((e) => `S:${e.Id}` === item)),
    elective: (item) => named(sets.find((e) => `E:${e.Id}` === item)),
    t
  };
  return {
    week,
    t,
    nameOf: (slot, day) => nameOfSlot(slot, day, find),
    // DIV-1.4: two groups of one name with their divisions, "Bunk 4 (Hilltop)", in every line.
    groupNameOf: (grp) => shownGroups.get(grp.id) || grp.name,
    dayNameOf: (dateValue) => dayNameOf(dateValue, planName),
    isAwayOn: (w, d, g, b) => isAwayIn(draft, w, d, g, b),
    // Any block of the placement locked locks the cell (LOCK-4.1).
    isLocked: (slot) => isLockedAt(week, locks, slot),
    liveLocks: locks,
    replaced: replaced || replacedDays(draft),
    setUp: setUpOf(draft),
    // Each elective set's places, for the room a rainy day counts (rain.js rainModel).
    electivePlaces: electivePlacesOf(setup, draft)
  };
}

/** "Bunk 3 · Monday · Period 2" */
export function slotName(ctx, slot, block = slot.block) {
  const day = ctx.week[slot.day];
  return [
    ctx.groupNameOf(day.groups[slot.group]),
    ctx.dayNameOf(day.dateValue),
    day.blocks[block].name
  ].join(" · ");
}

/** "Locked: Bunk 3 · Monday · Period 2" */
export function lockedWords(ctx, slot) {
  return `Locked: ${slotName(ctx, slot)}`;
}

/** The first locked cell runs ({ day, group, first, after }) would change, or null. */
export function firstLocked(ctx, runs) {
  for (const run of runs) {
    for (let i = 0; i < run.after.length; i++) {
      const slot = { day: run.day, group: run.group, block: run.first + i };
      if (ctx.isLocked(slot)) {
        return slot;
      }
    }
  }
  return null;
}

/** A refused move, in a few words. */
export function refusalWords(ctx, reason, name, slot) {
  const day = ctx.week[slot.day];
  const t = ctx.t;
  switch (reason) {
    case REFUSED.SET_TIME:
      return `${ctx.nameOf(placement(day, slot.group, slot.block).slot, day)} stays where it is set up.`;
    case REFUSED.AWAY:
      return `${ctx.groupNameOf(day.groups[slot.group])} isn't at camp then.`;
    case REFUSED.SWAP_LONG:
      return `Longer ${t.pIn("Activity")} don't swap.`;
    case REFUSED.FIXED_HERE:
      return `${ctx.nameOf(placement(day, slot.group, slot.block).slot, day)} stays where it is.`;
    case REFUSED.NO_SWAP:
      // The desktop's words (useSlotMutations.js): elective and event cells never swap. A camp
      // with its own word for electives (wiki decision 66) sees it, plural so no article is
      // built from it; the standard word keeps the desktop's sentence.
      return t.sFirst("Elective") === "Elective"
        ? "Can’t swap with an elective or an event. Move it to an empty cell instead."
        : `Can’t swap with ${t.pIn("Elective")} or events. Move it to an empty cell instead.`;
    default:
      return `${name} doesn't fit there.`;
  }
}

/**
 * The placement at `from` dragged onto `to`: moved there when it is Open, else swapped with what
 * is there. { runs, label }, { refused } (its words; `locked` the locked cell when a Lock stopped
 * it), or null when it is put down where it already is.
 */
export function moveStep(ctx, from, to) {
  const fromDay = ctx.week[from.day];
  const name = ctx.nameOf(
    placement(fromDay, from.group, from.block).slot,
    fromDay
  );
  const result = moveEdit(ctx.week, from, to, NEVER_AWAY, SET_TIME_BY_HAND);
  if (!result) {
    return null;
  }
  if (result.refused) {
    return {
      refused: refusalWords(ctx, result.refused, name, result.at || to)
    };
  }
  const locked = firstLocked(ctx, result.runs);
  if (locked) {
    return { refused: lockedWords(ctx, locked), locked };
  }
  const day = ctx.week[to.day];
  const there = placement(day, to.group, to.block).slot;
  return {
    runs: result.runs,
    label:
      there === OPEN
        ? `Moved ${name} to ${slotName(ctx, to)}`
        : `Swapped ${name} and ${ctx.nameOf(there, day)}`
  };
}

/** The placement at a cell taken out whole: { runs, label }, { refused, locked }, or null. */
export function takeOutStep(ctx, slot) {
  const day = ctx.week[slot.day];
  const name = ctx.nameOf(placement(day, slot.group, slot.block).slot, day);
  const result = removeEdit(ctx.week, slot, SET_TIME_BY_HAND);
  if (!result) {
    return null;
  }
  const locked = firstLocked(ctx, result.runs);
  if (locked) {
    return { refused: lockedWords(ctx, locked), locked };
  }
  return {
    runs: result.runs,
    label: `Cleared ${name} · ${slotName(ctx, slot)}`
  };
}

/** Whether a placement can be picked up by hand: an activity, or a fixed or recurring one. */
export function canMove(slot) {
  return isMovable(slot, SET_TIME_BY_HAND);
}

/**
 * A cell given what it should hold (next, for length blocks; OPEN clears it): { runs, label },
 * { refused, locked }, or null when nothing changes. A longer activity stops at a locked cell, as
 * it stops at a filled one, and the label says how far it went.
 */
export function placeStep(ctx, slot, next, length) {
  const day = ctx.week[slot.day];
  const run = editRun(
    day,
    slot.group,
    slot.block,
    next,
    length,
    NEVER_AWAY,
    (block) => ctx.isLocked({ ...slot, block }),
    SET_TIME_BY_HAND
  );
  if (!run) {
    return null;
  }
  const runs = [{ day: slot.day, group: slot.group, ...run }];
  const locked = firstLocked(ctx, runs);
  if (locked) {
    return { refused: lockedWords(ctx, locked), locked };
  }
  let label =
    next === OPEN
      ? `Cleared ${slotName(ctx, slot, run.first)}`
      : `Placed ${ctx.nameOf(next, day)} · ${slotName(ctx, slot, run.first)}`;
  const placed = run.after.filter((s) => s !== OPEN).length;
  if (next !== OPEN && placed < (length || 1)) {
    // Not enough room for its whole length: placed as far as it goes, and said so.
    label += ` (${placed} of ${length})`;
  }
  // A fixed or recurring activity typed over is said, never replaced silently (LOCK-4.9).
  const covered = [
    ...new Set(
      run.before
        .map((s) => owner(s))
        .filter((s) => s !== OPEN && s !== next && isSetTime(s))
    )
  ];
  if (next !== OPEN && covered.length) {
    label += ` in place of ${covered.map((s) => ctx.nameOf(s, day)).join(" and ")}`;
  }
  return { runs, label };
}

/**
 * Cells drawn as one (an event across bunks) cleared together: { runs }, { refused, locked }, or
 * null when nothing changes.
 */
export function clearAllStep(ctx, slots) {
  const runs = [];
  slots.forEach((slot) => {
    const run = editRun(
      ctx.week[slot.day],
      slot.group,
      slot.block,
      OPEN,
      1,
      NEVER_AWAY,
      () => false,
      SET_TIME_BY_HAND
    );
    if (run) {
      runs.push({ day: slot.day, group: slot.group, ...run });
    }
  });
  if (!runs.length) {
    return null;
  }
  const locked = firstLocked(ctx, runs);
  return locked ? { refused: lockedWords(ctx, locked), locked } : { runs };
}

/**
 * The placement at a cell made to end at lastBlock: { runs, label }, { refused } (with `locked`
 * when a Lock stopped it), or null when nothing changes.
 */
export function resizeStep(ctx, slot, lastBlock) {
  const day = ctx.week[slot.day];
  const at = placement(day, slot.group, slot.block);
  const name = ctx.nameOf(at.slot, day);
  if (lastBlock < at.first) {
    return { refused: `${name} can't end before it starts.` };
  }
  const result = resizeEdit(
    ctx.week,
    slot,
    lastBlock,
    NEVER_AWAY,
    SET_TIME_BY_HAND
  );
  if (!result) {
    return null;
  }
  if (result.refused) {
    return { refused: refusalWords(ctx, result.refused, name, slot) };
  }
  const locked = firstLocked(ctx, result.runs);
  if (locked) {
    return { refused: lockedWords(ctx, locked), locked };
  }
  const length = lastBlock - at.first + 1;
  const word = length === 1 ? ctx.t.sIn("TimeBlock") : ctx.t.pIn("TimeBlock");
  return {
    runs: result.runs,
    label: `${name} runs ${length} ${word} · ${slotName(ctx, { ...slot, block: at.first })}`
  };
}

/** "Aspen to Oak · Wednesday · 9:00 to 10:35": where a range of rows is, for Undo and the line. */
export function rangeName(ctx, rows) {
  const first = rows[0];
  const last = rows[rows.length - 1];
  const day = ctx.week[first.day];
  const groupsSaid =
    rows.length === 1 || first.group === last.group
      ? ctx.groupNameOf(day.groups[first.group])
      : `${ctx.groupNameOf(day.groups[first.group])} to ${ctx.groupNameOf(day.groups[last.group])}`;
  const dayNames = [...new Set(rows.map((r) => r.day))]
    .map((d) => ctx.dayNameOf(ctx.week[d].dateValue))
    .join(", ");
  const top = Math.min(...rows.map((r) => r.first));
  const bottom = Math.max(...rows.map((r) => r.last));
  const blocks =
    top === bottom
      ? day.blocks[top].name
      : `${day.blocks[top].name} to ${day.blocks[bottom].name}`;
  return [groupsSaid, dayNames, blocks].join(" · ");
}

/**
 * A special event or elective set (its identity, called name) put over rows (rowsCovered):
 * { runs, label, said } (no runs when nothing changes; said: the hand edits it replaces, replacedText)
 * or { refused, locked }. Only a Lock stops a hand edit. eachBlock: as eventRuns.
 */
export function placeOverStep(ctx, rows, item, name, eachBlock = false) {
  const result = eventRuns(
    ctx.week,
    rows,
    item,
    {
      isAway: NEVER_AWAY,
      isLocked: (slot) => ctx.isLocked(slot),
      coversSetTime: SET_TIME_BY_HAND
    },
    eachBlock
  );
  return result.refused
    ? { refused: lockedWords(ctx, result.at), locked: result.at }
    : {
        runs: result.runs,
        label: `Placed ${name} · ${rangeName(ctx, rows)}`,
        said: replacedText(ctx, ctx.week, result.runs)
      };
}

/**
 * Delete on a cell (the screen's Delete, Open picked for it, an AI's take_out_cell on what has no
 * move of its own: API-1.154): a locked placement is refused; in Daily View (sideBySide), a placed
 * event or elective set drawn as one with groups side by side (the same over the same blocks,
 * unlocked) goes from all of them as one step (clearAllStep); anything else is that cell cleared
 * (placeStep with Open). Group View draws one group, so Delete there clears its cell alone. name:
 * what the cell shows, when a screen draws more than the name (an elective set's count).
 * { runs, label }, { refused, locked }, or null on an Open cell or when nothing changes.
 */
export function deleteStep(ctx, slot, { sideBySide = true, name } = {}) {
  const day = ctx.week[slot.day];
  const at = placement(day, slot.group, slot.block);
  if (at.slot === OPEN) {
    return null;
  }
  const first = { ...slot, block: at.first };
  if (ctx.isLocked(first)) {
    return { refused: lockedWords(ctx, first), locked: first };
  }
  const drawnWith = (g) => {
    if (g < 0 || g >= day.groups.length) return false;
    const there = placement(day, g, at.first);
    return (
      there.slot === at.slot &&
      there.first === at.first &&
      there.length === at.length &&
      !ctx.isLocked({ ...first, group: g })
    );
  };
  let top = slot.group;
  let bottom = slot.group;
  if (sideBySide && isPlacedOverlay(at.slot)) {
    while (drawnWith(top - 1)) top -= 1;
    while (drawnWith(bottom + 1)) bottom += 1;
  }
  if (top === bottom) {
    return placeStep(ctx, first, OPEN, 1);
  }
  const cells = [];
  for (let g = top; g <= bottom; g++) {
    cells.push({ slot: { ...first, group: g } });
  }
  const step = clearAllStep(
    ctx,
    cells.map((c) => c.slot)
  );
  if (!step || step.refused) {
    return step;
  }
  return {
    runs: step.runs,
    label: `Cleared ${name || ctx.nameOf(at.slot, day)} · ${rangeName(ctx, rowsCovered(ctx.week, cells))}`
  };
}

/**
 * A run as the server takes it: the day's date, the group's and first block's Ids, and every
 * cell's block (blockIds), so it lands on those blocks or comes back as a conflict, now and
 * when it is undone or redone.
 */
export function serverRunOf(run, week) {
  const day = week[run.day];
  return {
    day: day.dateValue,
    groupId: day.groups[run.group].id,
    firstBlockId: day.blocks[run.first].id,
    before: run.before,
    after: run.after,
    blockIds: day.blocks
      .slice(run.first, run.first + run.after.length)
      .map((b) => b.id)
  };
}

/** Runs as the server takes them, each noted with its whole row after it (for the locks it brings). */
export function serverRunsOf(runs, week) {
  const serverRuns = runs.map((run) => serverRunOf(run, week));
  noteRows(week, serverRuns);
  return serverRuns;
}

// ---------- copy and paste (Greg decision 45) ----------

/** "Swim", "3 activities and 2 Open": what was copied, in a line. */
export function copiedWords(t, items, opens) {
  if (items.length === 1 && !opens.length) {
    return items[0].name;
  }
  const open = opens.length ? `${opens.length} Open` : "";
  if (!items.length) {
    return opens.length === 1 ? "Open" : open;
  }
  const placed = `${items.length} ${items.length === 1 ? t.sIn("Activity") : t.pIn("Activity")}`;
  return open ? `${placed} and ${open}` : placed;
}

/**
 * Copy: what cells ([{ row, column, slot }], where they sit on the grid) hold, by where they sit,
 * for Paste, fixed and recurring activities and times a bunk isn't at camp included (a paste is
 * a hand edit, Greg 2026-10-26). { clip, said }, or { refused } when there is nothing to copy.
 * savedItem(slot, day): the day's saved item a slot is, if any.
 */
export function copyStep(ctx, cells, savedItem) {
  const items = [];
  const opens = [];
  cells.forEach((cell) => {
    const day = ctx.week[cell.slot.day];
    const at = placement(day, cell.slot.group, cell.slot.block);
    if (at.slot === OPEN) {
      opens.push({ row: cell.row, column: cell.column });
      return;
    }
    const saved = savedItem(at.slot, day);
    items.push({
      row: cell.row,
      column: cell.column,
      slot: at.slot,
      length: at.length,
      name: ctx.nameOf(at.slot, day),
      gone: !!(saved && saved.gone)
    });
  });
  if (!items.length && !opens.length) {
    return { refused: "Nothing to copy there." };
  }
  const all = [...items, ...opens];
  const top = Math.min(...all.map((c) => c.row));
  const left = Math.min(...all.map((c) => c.column));
  const offset = ({ row, column, ...rest }) => ({
    ...rest,
    dr: row - top,
    dc: column - left
  });
  return {
    clip: { items: items.map(offset), opens: opens.map(offset) },
    said: `Copied ${copiedWords(ctx.t, items, opens)}.`
  };
}

/**
 * Paste: the tool that puts what was copied in with its top left at `origin` ({ row, column }),
 * by Copy day to…'s rules (tools.js pasteEdit). slotAt(row, column): the position at a row and
 * column of the grid, or null; where: the words for where it goes.
 */
export function pasteTool(ctx, clip, origin, slotAt, where) {
  const items = [];
  const outside = [];
  const opens = [];
  const dates = new Set();
  clip.items.forEach((c) => {
    const at = slotAt(origin.row + c.dr, origin.column + c.dc);
    const day = at && ctx.week[at.day];
    if (!at || at.block + c.length > day.blocks.length) {
      outside.push({ slot: c.slot, name: c.name });
      return;
    }
    dates.add(day.dateValue);
    items.push({
      date: day.dateValue,
      groupId: day.groups[at.group].id,
      blockIds: day.blocks
        .slice(at.block, at.block + c.length)
        .map((b) => b.id),
      slot: c.slot,
      gone: c.gone,
      name: c.name
    });
  });
  clip.opens.forEach((c) => {
    const at = slotAt(origin.row + c.dr, origin.column + c.dc);
    if (at) {
      const day = ctx.week[at.day];
      dates.add(day.dateValue);
      opens.push(
        lockKey(day.dateValue, day.groups[at.group].id, day.blocks[at.block].id)
      );
    }
  });
  return {
    kind: "paste",
    dates: [...dates],
    items,
    opens,
    outside,
    what: copiedWords(ctx.t, clip.items, clip.opens),
    where
  };
}

// ---------- the tools' words ----------

/** "N <what>: a; b; …; and M more." with at most five named, or null. */
export function listText(list, what, name) {
  if (!list.length) {
    return null;
  }
  const named = list.slice(0, 5).map(name);
  const more = list.length - named.length;
  return `${list.length} ${what}: ${named.join("; ")}${more > 0 ? `; and ${more} more` : ""}.`;
}

/** The things a placement is named by in a line: "Swim · Bunk 3 · Tuesday". */
function placementName(ctx, week, dayIndex, group, slot) {
  const day = week[dayIndex];
  return `${ctx.nameOf(slot, day)} · ${ctx.groupNameOf(day.groups[group])} · ${ctx.dayNameOf(day.dateValue)}`;
}

/** "2 stayed: Archery · Bunk 1 · Monday (removed); …" (at most five named). */
function stayedText(ctx, week, stayed) {
  const why = {
    [LEFT_OUT.GONE]: "removed",
    [LEFT_OUT.NOT_SET_UP]: "not set up yet",
    [LEFT_OUT.AWAY]: "not at camp then"
  };
  return listText(
    stayed,
    "stayed",
    (o) => `${placementName(ctx, week, o.day, o.group, o.slot)} (${why[o.why]})`
  );
}

/** "2 left out: Swim · Bunk 3 · Tuesday: not at camp then; …" (at most five named). */
function leftOutText(ctx, week, from, leftOut) {
  const source = week[from];
  const why = (o) => {
    const target = ctx.dayNameOf(week[o.day].dateValue);
    switch (o.why) {
      case LEFT_OUT.AWAY:
        return "not at camp then";
      case LEFT_OUT.NO_BLOCK:
        return `${target} has no ${source.blocks[o.missing].name}`;
      case LEFT_OUT.NO_GROUP:
        return `not on ${target}`;
      case LEFT_OUT.GONE:
        return "removed";
      case LEFT_OUT.NOT_SET_UP:
        return "not set up yet";
      default:
        return `${ctx.nameOf(o.blocking, week[o.day])} is set up there`;
    }
  };
  return listText(
    leftOut,
    "left out",
    (o) =>
      `${ctx.nameOf(o.slot, source)} · ${ctx.groupNameOf(source.groups[o.group])} · ${ctx.dayNameOf(week[o.day].dateValue)}: ${why(o)}`
  );
}

/** "2 left out: Swim · Bunk 2 · Tuesday: not at camp then; Boating: no room there." */
function pasteLeftOutText(ctx, week, leftOut) {
  const why = (o) => {
    switch (o.why) {
      case LEFT_OUT.AWAY:
        return "not at camp then";
      case LEFT_OUT.GONE:
        return "removed";
      case LEFT_OUT.NOT_SET_UP:
        return "not set up yet";
      case LEFT_OUT.NO_ROOM:
        return "no room there";
      default:
        return `${ctx.nameOf(o.blocking, week[o.day])} is set up there`;
    }
  };
  return listText(leftOut, "left out", (o) => {
    const where =
      o.day === null
        ? ""
        : ` · ${ctx.groupNameOf(week[o.day].groups[o.group])} · ${ctx.dayNameOf(week[o.day].dateValue)}`;
    return `${o.name}${where}: ${why(o)}`;
  });
}

/**
 * The placements changed by hand that runs take the place of, each once: { day, group, slot }. A
 * cell cleared by hand counts only when something goes in it. None on Manual Build (no marks).
 */
function replacedByHand(ctx, week, runs) {
  const locks = ctx.liveLocks;
  const found = new Map();
  if (!locks || !locks.size) {
    return [];
  }
  runs.forEach((run) => {
    const day = week[run.day];
    const groupId = day.groups[run.group].id;
    run.after.forEach((after, i) => {
      const at = placement(day, run.group, run.first + i);
      const key = `${run.day}|${run.group}|${at.first}`;
      if (after === run.before[i] || found.has(key)) {
        return;
      }
      const byHand = day.blocks
        .slice(at.first, at.first + at.length)
        .some((b) => locks.has(handKey(lockKey(day.dateValue, groupId, b.id))));
      if (byHand) {
        found.set(key, { day: run.day, group: run.group, slot: at.slot });
      }
    });
  });
  return [...found.values()];
}

/** "Replaced 2 changed by hand: Swim · Bunk 1 · Monday; Cleared by hand · Bunk 2 · Monday." or null. */
function replacedText(ctx, week, runs) {
  const said = listText(
    replacedByHand(ctx, week, runs),
    "changed by hand",
    (o) =>
      o.slot === OPEN
        ? `Cleared by hand · ${ctx.groupNameOf(week[o.day].groups[o.group])} · ${ctx.dayNameOf(week[o.day].dateValue)}`
        : placementName(ctx, week, o.day, o.group, o.slot)
  );
  return said && `Replaced ${said}`;
}

/** A tool's words for what stayed, was left out or replaced, from its result (tools.js toolRuns). */
export function toolWords(ctx, tool, result) {
  if (tool.kind === "rain") {
    return rainCounts(
      result.rain,
      replacedByHand(ctx, result.week, result.runs).length
    );
  }
  if (tool.kind === "clear") {
    return stayedText(ctx, result.week, result.stayed);
  }
  if (tool.kind === "paste") {
    return (
      [
        replacedText(ctx, result.week, result.runs),
        pasteLeftOutText(ctx, result.week, result.leftOut)
      ]
        .filter(Boolean)
        .join(" ") || null
    );
  }
  const from = result.week.findIndex((d) => d.dateValue === tool.from);
  return from < 0 ? null : leftOutText(ctx, result.week, from, result.leftOut);
}

/**
 * The placements a tool left out because they are locked, in the words of the other lists:
 * "1 stayed: Swim · Bunk 1 · Monday (locked)." for a clear (what stays in the cell), "1 left
 * out: Swim · Bunk 1 · Tuesday: locked." for a copy (what was being copied there). Null when
 * none.
 */
export function lockedText(ctx, tool, week, cells) {
  const named = cells
    .map(({ key, slot }) => {
      const [date, groupId, blockId] = key.split("|");
      const d = week.findIndex((x) => x.dateValue === date);
      const g = d < 0 ? -1 : week[d].groups.findIndex((x) => x.id === groupId);
      const b = d < 0 ? -1 : week[d].blocks.findIndex((x) => x.id === blockId);
      return d < 0 || g < 0 || b < 0 ? null : { d, g, b, slot };
    })
    .filter(Boolean);
  return tool.kind === "clear"
    ? listText(
        named,
        "stayed",
        (o) => `${placementName(ctx, week, o.d, o.g, o.slot)} (locked)`
      )
    : listText(
        named,
        "left out",
        (o) => `${placementName(ctx, week, o.d, o.g, o.slot)}: locked`
      );
}

/** "Cleared Monday", "Copied Monday to Tuesday": a tool's words for Undo and the line. */
export function toolLabel(tool) {
  if (tool.kind === "rain") {
    return tool.label;
  }
  if (tool.kind === "paste") {
    return `Pasted ${tool.what} · ${tool.where}`;
  }
  return tool.kind === "clear"
    ? `Cleared ${tool.name}`
    : `Copied ${tool.fromName} to ${tool.toName}`;
}

/**
 * Clear's preview before it is made (WEEK-6.15), worked out on the week shown: "Clear Monday?",
 * then what it takes off, a line for each group's day in the order of the week ("Bunk 1 · Monday:
 * Swim, Color War, Chugim"), what stays and why, and the version it keeps first (WEEK-6.14). The
 * screen asks it, and an AI's clear_day and clear_week say it (API-1.143). step: toolStep's.
 */
export function clearPreview(ctx, step) {
  const { tool, result, said } = step;
  const week = result.week;
  const byRow = new Map();
  result.cleared.forEach((c) => {
    const key = `${c.day}|${c.group}`;
    if (!byRow.has(key)) {
      byRow.set(key, []);
    }
    byRow.get(key).push(c);
  });
  const rows = [...byRow.values()].map((placed) => {
    const { day, group } = placed[0];
    const names = placed
      .sort((a, b) => a.block - b.block)
      .map((c) => ctx.nameOf(c.slot, week[day]));
    return `${ctx.groupNameOf(week[day].groups[group])} · ${ctx.dayNameOf(week[day].dateValue)}: ${names.join(", ")}`;
  });
  return {
    heading: `Clear ${tool.name}?`,
    lines: [
      ...rows,
      ...(said ? [said] : []),
      `The week as it is now is kept in Versions as "Before Clear ${tool.name}".`
    ],
    confirmLabel: "Clear",
    // How many of the lines are group days (the rest: what stays, the version kept).
    rows: rows.length
  };
}

/** What a tool says when it changes nothing. */
export function toolNothing(tool, said) {
  if (tool.kind === "rain") {
    return `${tool.label}: ${said || rainCounts({ switches: [], full: [], noPlan: [], spans: [], locked: [] })}`;
  }
  if (tool.kind === "paste") {
    return said
      ? `Nothing pasted. ${said}`
      : `Nothing to paste: ${tool.where} already matches.`;
  }
  if (tool.kind === "clear") {
    const where = `${tool.inWeek ? "in" : "on"} ${tool.name}`;
    return said
      ? `Nothing cleared ${where}. ${said}`
      : `Nothing to clear ${where}.`;
  }
  if (said) {
    return `Nothing copied. ${said}`;
  }
  const to = tool.toName === "all other days" ? "All other days" : tool.toName;
  return `${to} ${tool.toName === "all other days" ? "already match" : "already matches"} ${tool.fromName}.`;
}

/**
 * A tool without the days a special day replaces: { tool, replacedNote }, the note naming
 * them ("Friday is Visiting Day: left as it is."); no tool when nothing is left to do.
 */
export function withoutReplaced(ctx, tool) {
  const replaced = ctx.replaced;
  const hit = new Set();
  const keep = (date) => {
    if (replaced.has(date)) {
      hit.add(date);
      return false;
    }
    return true;
  };
  if (tool.kind === "copy" && replaced.has(tool.from)) {
    const special = replaced.get(tool.from);
    return {
      tool: null,
      replacedNote: `${dayLabel(tool.from).label} is ${special.name}: open it to change that day.`
    };
  }
  const next = { ...tool, dates: (tool.dates || []).filter(keep) };
  if (tool.kind === "paste") {
    next.items = (tool.items || []).filter((item) => keep(item.date));
    next.opens = (tool.opens || []).filter((key) =>
      keep(String(key).split("|")[0])
    );
  }
  const note = hit.size
    ? [...hit]
        .sort()
        .map((date) => `${dayLabel(date).label} is ${replaced.get(date).name}`)
        .join(", ") + ": left as it is."
    : null;
  const empty =
    !next.dates.length ||
    (tool.kind === "paste" && !next.items.length && !next.opens.length);
  return { tool: empty ? null : next, replacedNote: note };
}

/**
 * A tool worked out on the week shown: { nothing } (what it says when it changes nothing), or
 * { tool, result, label, said, locked }. A day a special day replaces is left as it is; every tool
 * (paste, clear, copy day) leaves locked cells (Generated) as they are, and lists them: a Lock
 * beats what a tool would do (LOCK-4.5, LOCK-4.13). A rainy day leaves them by its own locks.
 */
export function toolStep(ctx, asked) {
  const { tool: found, replacedNote } = withoutReplaced(ctx, asked);
  // A clear puts back what setup has where something was typed over it (LOCK-4.9).
  const tool =
    found && found.kind === "clear" && ctx.setUp
      ? { ...found, setUp: ctx.setUp }
      : found;
  if (!tool) {
    return { nothing: replacedNote || toolNothing(asked, null) };
  }
  const seen = ctx.week;
  const isAway = ctx.isAwayOn;
  const locks = lockedOnly(tool.kind === "rain" ? null : ctx.liveLocks);
  const locked = locks.size ? locks : null;
  const result = locked
    ? replan(tool, seen, seen, new Set(), isAway, locked)
    : toolRuns(tool, seen, { isAway });
  const said =
    [
      toolWords(ctx, tool, result),
      locked ? lockedText(ctx, tool, seen, result.lockedCells) : null,
      replacedNote
    ]
      .filter(Boolean)
      .join(" ") || null;
  // A rainy day whose cells are all full still leaves its marks (one Undo step).
  if (!result.runs.length && !(tool.kind === "rain" && result.marks.length)) {
    return { nothing: toolNothing(tool, said) };
  }
  return { tool, result, label: toolLabel(tool), said, locked };
}
