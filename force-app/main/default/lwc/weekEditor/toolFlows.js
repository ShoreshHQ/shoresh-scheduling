/**
 * The week editor's day and week tools, written apart from its page so the page's own file stays
 * well under Salesforce's size limit for one JavaScript file (docs/ci-setup.md): Clear day and
 * Clear week with their question, a tool made as one Undo step with its line, Rainy day…, and a
 * tool worked out again after Keep theirs.
 *
 * Each function takes the page (c/weekEditor) first. Read: editCtx, schedule, draft,
 * server, queue, busy, clearAsk, keepingVersion, restoring, rainyWith, stepSeq, lockBase,
 * stepRain, history, hasNoDays, isActivity, planName, replaced, t. Set: clearAsk, keepingVersion,
 * focusEditMenuAfterRender, focusToolUndoAfterRender, pulseKeys, toolNotice, conflict, queue,
 * historyVersion. Called: refuseWhileRestoring, say, reportError, trying, commit, runTool, isAwayOn, toolLabel,
 * toolWords, lockedText, rainFor, slotName, dayGroupName, slotKeyOf, toServerRuns,
 * refreshLocks, showServerAndWaiting, saveNext; and during (./stayPut), for a wait on the server.
 */
import { failed } from "c/errors";
import { dayLabel } from "c/scheduleViews";
import { cellKey as toolCellKey, replan, toolRuns } from "./tools";
import { toolStep } from "./handEdits";
import { marksAfter, rainReceipt } from "./rain";
import { clearCommand, rainMarksOf, rainyTool } from "./commands";
import { intentOf } from "./conflicts";
import { lockedSince } from "./locks";
import { during } from "./stayPut";

/**
 * Clear day and Clear week: with nothing to clear, only that is said. Otherwise its preview is
 * asked first (WEEK-6.15): what it takes off, what stays and the version it keeps. On Clear the
 * week is kept as a version named for what was pressed ("Before Clear Monday", "Before Clear
 * Week 1", WEEK-6.14), so what was cleared is there after Undo has gone, then the clear is
 * worked out again on the week as it is now and made as one Undo step. When the version can't
 * be kept, nothing is cleared and it says why.
 */
export function runClear(page, asked) {
  // The version is the week as saved: an edit still on its way, or an activity still being added,
  // would be missing from it.
  if (
    page.keepingVersion ||
    page.held ||
    page.clearAsk ||
    page.refuseWhileRestoring() ||
    !page.schedule
  ) {
    return;
  }
  page.trying("clear");
  const step = clearCommand(page.editCtx, asked);
  if (step.nothing) {
    page.say(step.nothing);
    return;
  }
  page.clearAsk = { asked, ...step.preview };
}

export async function handleClearAnswer(page, event) {
  if (!page.clearAsk) {
    return;
  }
  const { asked } = page.clearAsk;
  page.clearAsk = null;
  if (!event.detail.yes || page.held || !page.schedule) {
    page.focusEditMenuAfterRender = true;
    return;
  }
  await during(page, async (place) => {
    page.keepingVersion = true;
    try {
      await page.rainyWith(`Before Clear ${asked.name}`);
    } catch (e) {
      place.wrong(failed(`${asked.name} could not be cleared.`, e), "clear");
      page.focusEditMenuAfterRender = !place.left();
      return;
    } finally {
      page.keepingVersion = false;
    }
    if (place.left()) {
      place.notDone(`${asked.name} wasn't cleared`);
      return;
    }
    page.runTool(asked);
  });
}

/**
 * Makes a tool's change as one Undo step and shows "Cleared Monday · Undo" (with what stayed
 * or was left out); with nothing to change, says so instead. The week as the director saw it
 * goes with the change: after a question, the tool is worked out again around anyone else's.
 */
export function runTool(page, asked, { keepFocus = false } = {}) {
  // A day a special day replaces is left as it is: its cells are out of sight (ADR 0014). A
  // paste leaves locked cells (Generated) as they are, and lists them (handEdits.js toolStep).
  const step = toolStep(page.editCtx, asked);
  if (step.nothing) {
    page.say(step.nothing);
    return;
  }
  const { tool, result, label, said, locked } = step;
  const seen = page.schedule.days;
  const rain = tool.kind === "rain";
  const rainMarks = rain ? rainMarksOf(seen, tool, result) : null;
  if (!page.commit(result.runs, label, null, rainMarks)) {
    // Refused: nothing is said as done, and no Undo is offered for it.
    return;
  }
  const entry = page.queue[page.queue.length - 1];
  if (entry && entry.stepId === page.stepSeq) {
    // The week as the director saw it goes with the change, for working it out again.
    entry.tool = locked
      ? { ...tool, seen, kept: new Set(), locked }
      : { ...tool, seen, kept: new Set() };
    // What stayed or was left out is said with the save too.
    entry.extra = said;
  }
  if (rain) {
    // What changed shows on the grid: each cell switched to its rain plan pulses once.
    const day = result.week.find((d) => d.dateValue === tool.dates[0]);
    page.pulseKeys = result.rain.switches.map((x) =>
      toolCellKey(day, x.g, x.b)
    );
  }
  showToolNotice(page, label, said, page.stepSeq, rain ? ": " : ". ");
  // Its Undo is the most useful next stop, and the menu or button that ran it may be held
  // while it saves (which drops focus). A shortcut on the grid keeps focus where it is.
  page.focusToolUndoAfterRender = !keepFocus;
}

/** A step just made on the grid says what it replaced, with its Undo; nothing replaced, no line. */
export function sayReplaced(page, label, said) {
  if (said) {
    showToolNotice(page, label, said, page.stepSeq);
  }
}

function showToolNotice(page, label, said, stepId, joiner = ". ") {
  page.toolNotice = {
    label,
    text: said ? `${label}${joiner}${said}` : label,
    stepId
  };
}

/**
 * "Rainy Day…" in Build, with the week's days under it (a day that can't be read, or that a
 * special day replaces, left out, as on the desktop). Not on a special
 * day's own schedule. Held in Activity View, which is read-only (so Build never comes and goes with
 * the view), and while the version is kept, an edit saves, or the host restores.
 */
export function rainyItem(page) {
  if (!page.rainyWith || !page.schedule || page.hasNoDays || page.planName) {
    return null;
  }
  const replaced = page.replaced;
  const children = page.schedule.days
    .filter((day) => !day.problem && !replaced.has(day.dateValue))
    .map((day) => ({
      value: `rainy:${day.dateValue}`,
      label: dayLabel(day.dateValue).label,
      dataId: `rainy-day-${day.dateValue}`
    }));
  return {
    value: "rainy",
    label: "Rainy Day…",
    dataId: "rainy-day",
    disabled:
      page.isActivity || !!page.restoring || page.keepingVersion || page.held,
    children
  };
}

/**
 * Rainy day (desktop applyRainyDay): with nothing to switch or mark, only the receipt is said.
 * Otherwise the week is first kept as a version, "Before rainy Monday" (so the dry day is there
 * after Undo has gone), then the day is worked out again on the week as it is now and switched
 * as one Undo step, with the receipt and its Undo on the line.
 */
export async function runRainyDay(page, date) {
  if (
    page.keepingVersion ||
    page.held ||
    page.refuseWhileRestoring() ||
    !page.schedule
  ) {
    return;
  }
  page.trying("rain");
  const isAway = (week, d, g, b) => page.isAwayOn(week, d, g, b);
  const first = rainyTool(page.editCtx, page.draft, date);
  const planned = toolRuns(first, page.schedule.days, { isAway });
  if (!planned.rain.switches.length && !planned.rain.full.length) {
    page.say(rainReceipt(first.label, planned.rain));
    return;
  }
  await during(page, async (place) => {
    page.keepingVersion = true;
    try {
      await page.rainyWith(`Before rainy ${first.name}`);
    } catch (e) {
      place.wrong(failed("The rainy day could not be applied.", e), "rain");
      return;
    } finally {
      page.keepingVersion = false;
    }
    if (place.left()) {
      place.notDone(`The rainy ${first.name} wasn't applied`);
      return;
    }
    page.runTool(rainyTool(page.editCtx, page.draft, date));
  });
}

/**
 * After Keep theirs, or when the saved week has changed under a tool (a fixed activity now in
 * a cell it clears, say): the tool is worked out again on the server's week (tools.js replan),
 * never touching a cell someone else changed since the director looked or one kept in an
 * earlier round, and the rest is made as the same Undo step, before the edits that waited
 * (coordinator, 2026-10-17). The line says what wasn't made, counting activities (the camp's
 * word) for both reasons: "Cleared Monday, except 1 activity that changed and 1 activity that
 * is locked".
 */
export function replanTool(page, entry) {
  const { tool, stepId } = entry;
  page.queue = page.queue.filter((w) => w.stepId !== stepId);
  const saved = page.server.days;
  // Cells someone locked since the director looked are never covered: left out, and said.
  const locked = new Set([
    ...(tool.locked || []),
    ...(entry.seen ? lockedSince(page.lockBase, entry) : [])
  ]);
  const result = replan(
    tool,
    tool.seen,
    saved,
    tool.kept,
    (week, d, g, b) => page.isAwayOn(week, d, g, b),
    locked
  );
  const label = page.toolLabel(tool);
  const rain = tool.kind === "rain";
  if (!result.runs.length && !(rain && result.marks.length)) {
    page.history.forget(stepId);
    page.historyVersion += 1;
    page.showServerAndWaiting();
    const those = `those ${page.t.pIn("Activity")}`;
    page.say(
      result.lockedCells.length && !result.missed
        ? `${label}: nothing done, ${those} are locked.`
        : `${label}: nothing done, someone else changed ${those} first.`
    );
    page.saveNext();
    return;
  }
  const serverRuns = page.toServerRuns(result.runs, saved);
  const step = { id: stepId, runs: serverRuns, label };
  if (rain) {
    // The marks this switch now leaves; its Undo still puts back the ones from before.
    const record = page.stepRain.get(stepId);
    page.stepRain.set(stepId, {
      date: tool.dates[0],
      before: record ? record.before : [],
      after: marksAfter(record ? record.before : [], result.marks)
    });
  }
  if (!page.history.replace(stepId, step)) {
    page.history.ensure(step);
  }
  page.refreshLocks(stepId, serverRuns);
  page.historyVersion += 1;
  // Both counts in one word, the camp's for activities (one word per idea).
  const activities = (n, one, many) =>
    `${n} ${n === 1 ? `${page.t.sIn("Activity")} that ${one}` : `${page.t.pIn("Activity")} that ${many}`}`;
  const lockedCount = result.lockedCells.length;
  const exceptions = [
    result.missed
      ? activities(result.missedPlacements, "changed", "changed")
      : null,
    lockedCount ? activities(lockedCount, "is locked", "are locked") : null
  ].filter(Boolean);
  const except = exceptions.length
    ? `${label}, except ${exceptions.join(" and ")}`
    : label;
  const said = [
    page.toolWords(tool, result),
    page.lockedText(tool, saved, result.lockedCells)
  ]
    .filter(Boolean)
    .join(" ");
  const rainMarks = page.rainFor(stepId, "edit");
  page.queue = [
    {
      edit: rainMarks
        ? { runs: serverRuns, rain: rainMarks }
        : { runs: serverRuns },
      key: null,
      label: except,
      stepId,
      kind: "edit",
      baseLabel: label,
      // Still what the director saw when they made it: the locks that came since stay unseen.
      seen: entry.seen,
      intent: intentOf(
        saved,
        serverRuns,
        (at) => page.slotName({ day: at.dayIndex, group: at.g }, at.block),
        (at) => page.dayGroupName({ day: at.dayIndex, group: at.g })
      ),
      slotKey: page.slotKeyOf(result.runs[0], serverRuns[0]),
      tool: { ...tool, kept: result.kept, locked },
      extra: said
    },
    ...page.queue
  ];
  page.showServerAndWaiting();
  showToolNotice(page, except, said, stepId, rain ? ": " : ". ");
  page.saveNext();
}
