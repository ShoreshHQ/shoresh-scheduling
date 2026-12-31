/**
 * undo_last_change (API-1.14, API-1.148, API-1.176): Undo as the screen's Undo, held here and
 * nowhere else. The screen holds its Undo in the page, only while it is open; the connector holds
 * it in this process, while it runs, never in the camp's records. An AI app runs one connector for all its
 * chats, so what is held may come from an earlier chat: each step keeps when it was made (made),
 * and the person's Yes names the change and that time. Each change's answer says what its Undo
 * needs (AgentUndoHeld: the schedule (a week's draft, or a special day's or event's plan), the
 * change's label, when it was made, the revision just after it, and its kind). A week's hand
 * edit is held as the editor's own hand-edit module leaves it (handEditSave.js heldEdit), and its
 * runs back are worked out there when Undo is asked (undoOf): the runs reversed, each cell's mark
 * (locked, changed by hand) taken back to what it was before the edit, one the read hadn't shown
 * included (the answer's marks_found), unless a Lock or Unlock chose that cell since
 * (lockChosen).
 * A special plan's cell edit is held the same way, without locks (its page has none).
 *
 * As the editor's history, each schedule keeps its hand edits, newest last, up to the screen's
 * limit (history.js LIMIT, which a held edit carries):
 *   - "edit": a hand edit, one more step;
 *   - "lock" (a Lock or Unlock) and "kept" (Set It Up): the history goes on past it, as the screen's
 *     does (the week is shown again, Undo kept); the cells a Lock reached keep their locks on any
 *     Undo of a step before it; a build's Undo is no longer offered (the week moved on);
 *   - "build" (Rebuild, Start Over: Undo with the version its save kept) and "none" (no Undo: Generate,
 *     Try Another, Fill the Open Cells, Update to Match Setup, Restore, a special plan's frame change
 *     or import): the history starts over with that change alone;
 *   - "undone": Undo's own answer; the step leaves, and the one before is next.
 */

// By sign-in, then by schedule: { steps (newest last), locks (the week's locks as the connector
// last left them, a Set of "date|groupId|blockId", or null), seq (the last step's id), chosenAt
// (cell -> the last step's id when a Lock or Unlock chose it) }.
const held = new Map();

function schedulesOf(org) {
  const key = org || "";
  if (!held.has(key)) held.set(key, new Map());
  return held.get(key);
}

function stateOf(org, schedule) {
  const all = schedulesOf(org);
  if (!all.has(schedule)) {
    all.set(schedule, {
      steps: [],
      locks: null,
      seq: 0,
      chosenAt: new Map()
    });
  }
  return all.get(schedule);
}

/** An answer's body without what its Undo needs, and that, if it says it. */
function takeUndo(response) {
  let parsed;
  try {
    parsed = JSON.parse(response.body);
  } catch {
    return { response, undo: null };
  }
  if (!parsed || Array.isArray(parsed) || !parsed.undo) {
    return { response, undo: null };
  }
  const { undo, ...rest } = parsed;
  return { response: { ...response, body: JSON.stringify(rest) }, undo };
}

/** A step as Undo is asked for it: what the screen's history would send. */
function stepOf(undo, extra = {}) {
  return {
    kind: undo.kind,
    label: undo.label,
    made: undo.made ?? null,
    seen: undo.seen ?? null,
    version: undo.version ?? null,
    version_name: undo.version_name ?? null,
    ...extra
  };
}

/**
 * What a change just made leaves for Undo. A week's hand edit ("edit") comes with back, as the
 * editor's heldEdit makes it: { sent (its runs as the server took them), before and after (the
 * week's locks either side of it, or null on Manual Build), rain (a rainy day's marks from before
 * it, or null), limit (how many steps the screen's history keeps) }, and without it nothing is
 * held; a Lock with keys (the cells its choice reached).
 */
function hold(org, undo, back = null) {
  if (!undo || !undo.schedule) return;
  // A hand edit is held only with heldEdit's back: its runs, locks and Undo's limit.
  if (undo.kind === "edit" && !back) return;
  const state = stateOf(org, undo.schedule);
  const steps = state.steps;
  const top = steps[steps.length - 1];
  if (undo.kind === "undone") {
    const taken = steps.pop();
    if (taken && taken._locksAfterUndo) state.locks = taken._locksAfterUndo;
    const left = steps.filter((step) => step.kind === "edit");
    if (!taken || taken.kind !== "edit" || !left.length) {
      // A build undone is a whole week back: Undo starts over, as on the screen.
      state.steps = [];
      return;
    }
    // The step before it is undone next, from the week as this Undo left it.
    left[left.length - 1].seen = undo.seen ?? null;
    state.steps = left;
    return;
  }
  if (undo.kind === "lock" || undo.kind === "kept") {
    // Nothing held for the week: nothing to go on past, so nothing is kept (Undo there says so).
    if (!top) return;
    if (undo.kind === "lock") {
      if (!back) {
        // Which cells the Lock reached couldn't be worked out: no Undo is risked past it.
        state.steps = [stepOf({ ...undo, kind: "none" })];
        return;
      }
      for (const key of back.keys) state.chosenAt.set(key, state.seq);
      if (state.locks) {
        const next = new Set(state.locks);
        back.keys.forEach((key) =>
          back.locks ? next.add(key) : next.delete(key)
        );
        state.locks = next;
      }
    }
    if (top && top.kind === "edit") {
      top.seen = undo.seen ?? null;
    } else if (top && top.kind === "build") {
      // The week moved on since the build: its Undo is no longer offered, as on the screen.
      state.steps = [{ ...top, kind: "none" }];
    }
    return;
  }
  if (undo.kind === "edit") {
    state.seq += 1;
    const step = stepOf(undo, { id: state.seq });
    step.sent = back.sent;
    step.before = back.before;
    step.after = back.after;
    step.rain = back.rain;
    state.locks = back.after;
    state.steps = [...steps.filter((each) => each.kind === "edit"), step].slice(
      -back.limit
    );
    return;
  }
  state.steps = [stepOf(undo)];
  state.locks = null;
  state.chosenAt = new Map();
}

/**
 * What Undo would take back in each schedule changed through the connector, by schedule, as the
 * screen's history would send it now. m: the week editor's modules (needed for a week's hand
 * edit; null when none is held).
 */
function heldNow(org, m = null) {
  const tops = {};
  for (const [schedule, state] of schedulesOf(org)) {
    const step = state.steps[state.steps.length - 1];
    if (!step) continue;
    const { id, sent, before, after, _locksAfterUndo, ...said } = step;
    if (sent && m) {
      // The editor's own: the runs back; each cell the step changed the lock of goes back to
      // before it, unless a Lock or Unlock chose it since; every other cell keeps its lock now.
      const undo = m.undoOf(step, state.locks, state.chosenAt);
      said.runs = undo.runs;
      if (undo.locks) step._locksAfterUndo = undo.locks;
    }
    if (!said.rain) delete said.rain;
    tops[schedule] = { schedule, ...said };
  }
  return tops;
}

/** Whether any schedule's Undo needs the week editor's modules to be worked out. */
function needsEditor(org) {
  for (const state of schedulesOf(org).values()) {
    const step = state.steps[state.steps.length - 1];
    if (step && step.sent) return true;
  }
  return false;
}

/** Nothing held anywhere (the AI app just opened, or the command line's one command). */
function nothingHeld(org) {
  return [...schedulesOf(org).values()].every((state) => !state.steps.length);
}

/** Forgets everything held (a test's connector started again). */
function forgetAll() {
  held.clear();
}

module.exports = {
  takeUndo,
  hold,
  heldNow,
  needsEditor,
  nothingHeld,
  forgetAll
};
