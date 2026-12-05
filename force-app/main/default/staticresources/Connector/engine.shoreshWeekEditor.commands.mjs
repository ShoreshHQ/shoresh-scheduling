/**
 * The week editor's commands, as the screen and an AI's tools both give them (API-1.38, API-1.19):
 * "this command on this day or range" turned into the tool or step the editor makes. The week
 * editor calls them from its grid and Edit menu; the connector (connect/cells.js, shipped beside
 * it) calls them once it has found the cells an AI named. So a rainy day, an event or elective set
 * put over cells, a copy, a paste and a clear are put together once, and the two can't drift apart.
 * Focus, Undo and saving stay with whoever calls.
 *
 * ctx: editContextOf's (handEdits.js). A range is { day, groups, top, bottom }: a day's index, its
 * groups' indexes side by side (sideBySide) and the first and last time block asked for, in either
 * order.
 */
import { identity, owner, placement } from "./engine.shoreshWeekEditor.slotEdits.mjs";
import { rowsCovered } from "./engine.shoreshWeekEditor.specials.mjs";
import {
  clearPreview,
  copyStep,
  pasteTool,
  placeOverStep,
  slotName,
  toolStep
} from "./engine.shoreshWeekEditor.handEdits.mjs";
import { marksAfter, rainModel } from "./engine.shoreshWeekEditor.rain.mjs";

/**
 * Rainy day (ADR 0019): the tool that switches a day's outdoor activities to their rain plans,
 * on the week as it is now. draft: the week's draft, whose setup the rain model reads. A Lock
 * beats a switch (Generated): the cells locked now are left as they are.
 */
export function rainyTool(ctx, draft, date) {
  const name = ctx.dayNameOf(date);
  return {
    kind: "rain",
    dates: [date],
    name,
    label: `Rainy ${name}`,
    model: rainModel(draft, ctx.week, ctx.electivePlaces),
    locks: ctx.liveLocks ? new Set(ctx.liveLocks) : null
  };
}

/**
 * The marks a rainy day leaves on its day (ADR 0019 choice 9): { date, before, after }, the day's
 * marks as read and as they are once the tool's result is made.
 */
export function rainMarksOf(week, tool, result) {
  const date = tool.dates[0];
  const day = week.find((d) => d.dateValue === date);
  const before = (day && day.rain) || [];
  return { date, before, after: marksAfter(before, result.marks) };
}

/** Rainy day as one step (toolStep's), with the marks it leaves (rainMarksOf). */
export function rainyDay(ctx, draft, date) {
  const step = toolStep(ctx, rainyTool(ctx, draft, date));
  return step.nothing
    ? step
    : { ...step, marks: rainMarksOf(ctx.week, step.tool, step.result) };
}

/**
 * Clear day for every group of a day, or for one group (g), named as Manual Build's Edit menu
 * names it ("Monday", "Bunk 1 · Monday"). Its groupId is the group's id, where Manual Build's is
 * the group's key (its id, or its name when it has none).
 */
export function clearDayTool(ctx, d, g) {
  const day = ctx.week[d];
  const name = ctx.dayNameOf(day.dateValue);
  const tool = { kind: "clear", dates: [day.dateValue], name };
  if (g === undefined) {
    return tool;
  }
  const grp = day.groups[g];
  return {
    ...tool,
    groupId: grp.id,
    name: `${ctx.groupNameOf(grp)} · ${name}`
  };
}

/** Clear week: every day of the week, named as the week is. */
export function clearWeekTool(ctx, weekName) {
  return {
    kind: "clear",
    dates: ctx.week.map((day) => day.dateValue),
    name: weekName,
    inWeek: true
  };
}

/**
 * A clear worked out on the week shown: { nothing }, or its step (toolStep's) with the preview it
 * is asked with first (WEEK-6.15, clearPreview).
 */
export function clearCommand(ctx, tool) {
  const step = toolStep(ctx, tool);
  return step.nothing ? step : { ...step, preview: clearPreview(ctx, step) };
}

/**
 * An event ("S:<Id>") or elective set ("E:<Id>", eachBlock) put over cells ({ slot }), widened to
 * the whole placements they cover (rowsCovered), in the order of the week: placeOverStep's
 * { runs, label } or { refused }, with the rows it covers.
 */
export function placeOver(ctx, cells, item, name, eachBlock = false) {
  const rows = rowsCovered(ctx.week, cells).sort(
    (a, b) => a.day - b.day || a.group - b.group
  );
  return { ...placeOverStep(ctx, rows, item, name, eachBlock), rows };
}

/** placeOver on every cell of a range. */
export function placeOverRange(ctx, range, item, name, eachBlock = false) {
  const { top, bottom } = ordered(range);
  const cells = [];
  range.groups.forEach((g) => {
    for (let b = top; b <= bottom; b++) {
      cells.push({ slot: { day: range.day, group: g, block: b } });
    }
  });
  return placeOver(ctx, cells, item, name, eachBlock);
}

/** Groups' indexes in the day's order, or null when they are not side by side as it shows them. */
export function sideBySide(groups) {
  const sorted = [...groups].sort((a, b) => a - b);
  return sorted.every((g, i) => i === 0 || g === sorted[i - 1] + 1)
    ? sorted
    : null;
}

/** The day's saved item a slot is, if the day has it. */
export function savedItemOf(slot, day) {
  return day.items.find((i) => identity(i) === owner(slot));
}

/** Copy: what cells ([{ row, column, slot }]) hold, for Paste (copyStep's { clip, said } or { refused }). */
export function copyCells(ctx, cells) {
  return copyStep(ctx, cells, savedItemOf);
}

/**
 * Copy of a range, as the grid chooses a block of cells: widened to the whole placements at its
 * top and bottom, one cell per placement, sitting where it is on that day's grid.
 */
export function copyRange(ctx, range) {
  let { top, bottom } = ordered(range);
  const day = ctx.week[range.day];
  range.groups.forEach((g) => {
    const first = placement(day, g, top);
    const last = placement(day, g, bottom);
    top = Math.min(top, first.first);
    bottom = Math.max(bottom, last.first + last.length - 1);
  });
  const cells = [];
  range.groups.forEach((g) => {
    for (let b = top; b <= bottom; b++) {
      if (placement(day, g, b).first === b) {
        cells.push({
          row: b,
          column: g,
          slot: { day: range.day, group: g, block: b }
        });
      }
    }
  });
  return copyCells(ctx, cells);
}

/**
 * Paste of what was copied with its top left at a cell ({ day, group, block }), on that day's grid,
 * as one step (toolStep's).
 */
export function pasteOnDay(ctx, clip, to) {
  const target = ctx.week[to.day];
  const slotAt = (row, column) => {
    return target.groups[column] && target.blocks[row]
      ? { day: to.day, group: column, block: row }
      : null;
  };
  return toolStep(
    ctx,
    pasteTool(
      ctx,
      clip,
      { row: to.block, column: to.group },
      slotAt,
      slotName(ctx, to)
    )
  );
}

function ordered({ top, bottom }) {
  return bottom < top ? { top: bottom, bottom: top } : { top, bottom };
}
