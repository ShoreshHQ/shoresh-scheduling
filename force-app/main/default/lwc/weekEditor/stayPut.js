/**
 * Which schedule the week editor's work belongs to (CORE-6.40), written apart from its page so the
 * page's own file stays well under Salesforce's size limit for one JavaScript file
 * (docs/ci-setup.md).
 *
 * - A screen never leaves a week until the editor has let it go: held says that work on it is still
 *   on its way (an edit saving, an activity being added, a Clear's safety copy, a question open),
 *   and the screen's pickers wait for it.
 * - A screen told to show another schedule from outside says so with leave(): what is on its way
 *   goes on, a question is answered "keep theirs", and what goes wrong is told naming the schedule.
 * - The second guard, for a schedule changed in spite of that: during() remembers the one its work
 *   began on, and the work asks place.left() after each wait.
 *
 * Each function takes the page (c/weekEditor) first. Read: schedule, planName, programName,
 * weekName, setup, conflict, editor, clearAsk. Set: waits, leaving, clearAsk. Called: tell,
 * closeEditor, reportError, abandon, replanTool, and saveNext (./saveQueue).
 */

/**
 * What went wrong with work whose schedule has been left (or is being left): one sentence each,
 * naming it. The page of screens keeps them all until they are closed, so none takes another's
 * place and nothing done on the next schedule takes them away. Fires: leftproblem { message },
 * which the screen passes on, also once it is off the page.
 */
function tellLeft(page, where, text) {
  page.dispatchEvent(
    new CustomEvent("leftproblem", {
      detail: { message: where ? `In ${where}: ${text}` : text }
    })
  );
}

/** What the schedule on screen is called: a special one's name, or its week (and program, of several). */
function nameOfPlace(page) {
  if (page.planName) {
    return page.planName;
  }
  const several = ((page.setup && page.setup.programs) || []).length > 1;
  return [several ? page.programName : null, page.weekName]
    .filter(Boolean)
    .join(", ");
}

function idOf(page) {
  return page.schedule && page.schedule.schedule
    ? page.schedule.schedule.id
    : null;
}

/** The schedule open now, to ask about after a wait. */
export function placeOf(page) {
  const id = idOf(page);
  const where = nameOfPlace(page);
  const left = () => idOf(page) !== id;
  return {
    id,
    /** Another schedule (or none yet) is open instead. */
    left,
    /** Words about it, with its name once another is open. */
    named: (text) => (left() && where ? `In ${where}: ${text}` : text),
    /** Something went wrong with work on it: said here, or as left once another is open. */
    wrong: (text, tried) => {
      if (left()) {
        tellLeft(page, where, text);
      } else {
        page.reportError(text, tried);
      }
    },
    /** Says that something was not done here, because it was left first. */
    notDone: (what) =>
      tellLeft(page, where, `${what}: that schedule was no longer open.`)
  };
}

/**
 * Work on the schedule open now that waits on the server: held until it ends, however it ends.
 * work is given its place.
 */
export async function during(page, work) {
  const place = placeOf(page);
  page.waits += 1;
  page.tell();
  try {
    return await work(place);
  } finally {
    page.waits -= 1;
    page.tell();
  }
}

/**
 * Steps made at once, with nothing let go between them: the host is told that the schedule is free
 * only after the last, so it reads nothing before what they queue is on its way.
 */
export function heldThrough(page, steps) {
  page.waits += 1;
  try {
    return steps();
  } finally {
    page.waits -= 1;
    page.tell();
  }
}

/**
 * The one way an open question ends with an answer, whoever gives it: act does what the answer
 * asks (it is given the question: entry, rows, made), and what is queued then is sent, all held
 * through. Nothing else clears a question, but a week taken off the editor (dropWaiting).
 */
export function answerQuestion(page, act) {
  const question = page.conflict;
  if (!question) {
    // Answered already (a second press before the question went): nothing is asked of it again.
    return;
  }
  heldThrough(page, () => {
    page.conflict = null;
    act(question);
    page.saveNext();
  });
}

/** The schedule is being left: see leave() above. */
export function leavePlace(page) {
  if (!page.leaving) {
    page.leaving = { where: nameOfPlace(page) };
  }
  // Held until this is done, so what is said here is said before the next one opens.
  heldThrough(page, () => {
    page.closeEditor();
    // A Clear only asked about was never said yes to.
    page.clearAsk = null;
    if (page.conflict) {
      answerQuestion(page, ({ entry, rows }) =>
        keepTheirsUnasked(page, entry, rows)
      );
    }
  });
}

function theirsKept(rows) {
  const where = rows.map((row) => row.where).join(", ");
  return `Your change to ${where} wasn't made. Someone else changed ${rows.length === 1 ? "it" : "them"} first, and theirs was kept.`;
}

/**
 * "Keep theirs" for a question nobody can answer any more, said with its cells. As when it is
 * chosen, the rest of a day or week tool is still made.
 */
export function keepTheirsUnasked(page, entry, rows) {
  page.reportError(theirsKept(rows));
  if (entry.tool) {
    page.replanTool(entry);
  } else {
    page.abandon(entry);
  }
}

/**
 * What the page says went wrong while its schedule is being left. Null (all is well again) takes
 * nothing away.
 */
export function wrongWhileLeaving(page, message) {
  if (message) {
    tellLeft(page, page.leaving.where, message);
  }
}

/**
 * The week goes off the editor: edits still waiting here are not sent to whatever is shown next.
 * With the screens' hold there are none; if there are, they are counted and said, never dropped
 * unsaid.
 */
export function dropWaiting(page) {
  const { queue, conflict, saving } = page;
  const where = nameOfPlace(page);
  page.leaving = null;
  // The one saving is on its way, and is answered for in saveNext.
  const unsent = saving ? queue.length - 1 : queue.length;
  if (queue.length) {
    page.queue = [];
  }
  if (conflict) {
    page.conflict = null;
    tellLeft(page, where, theirsKept(conflict.rows));
  }
  if (unsent > 0) {
    tellLeft(
      page,
      where,
      unsent > 1
        ? `${unsent} changes weren't sent. Make them again if they are still needed.`
        : "1 change wasn't sent. Make it again if it is still needed."
    );
  }
}
