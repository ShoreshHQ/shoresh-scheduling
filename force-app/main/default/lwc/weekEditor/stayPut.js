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

const OTHER_OPENED = "another schedule was opened first";

/** "In Week 1: …", the first of a sentence of its own kept as it was written. */
function inPlace(where, text) {
  return where ? `In ${where}: ${text}` : text;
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
    named: (text) => (left() ? inPlace(where, text) : text),
    /** Says that something was not done here, because another was opened first. */
    notDone: (what) =>
      page.reportError(inPlace(where, `${what}: ${OTHER_OPENED}.`))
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

/** The schedule is being left: see leave() above. */
export function leavePlace(page) {
  if (!page.leaving) {
    page.leaving = { where: nameOfPlace(page), said: null };
  }
  // Held until this is done, so what is said here is said before the next one opens.
  page.waits += 1;
  page.closeEditor();
  // A Clear only asked about was never said yes to.
  page.clearAsk = null;
  if (page.conflict) {
    const { entry, rows } = page.conflict;
    page.conflict = null;
    keepTheirsUnasked(page, entry, rows);
    page.saveNext();
  }
  page.waits -= 1;
  page.tell();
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
 * What the page says went wrong while its schedule is being left: named, and after what was said
 * before, since nobody could act on that yet. Null (all is well again) takes nothing away.
 */
export function leavingWords(page, message) {
  const { leaving } = page;
  if (!message) {
    return null;
  }
  leaving.said = leaving.said
    ? `${leaving.said} ${message}`
    : inPlace(leaving.where, message);
  return leaving.said;
}

/**
 * Another schedule is about to be shown: edits still waiting here are not sent to it. With the
 * screens' hold there are none; if there are, they are counted and said, never dropped unsaid.
 */
export function dropWaiting(page) {
  const { queue, conflict, saving } = page;
  const where = nameOfPlace(page);
  page.leaving = null;
  // The one saving is on its way, and is answered for in saveNext.
  const unsent = saving ? queue.slice(1) : queue;
  if (queue.length) {
    page.queue = [];
  }
  const words = [];
  if (conflict) {
    page.conflict = null;
    words.push(theirsKept(conflict.rows));
  }
  if (unsent.length) {
    const many = unsent.length > 1;
    words.push(
      `${unsent.length} ${many ? "changes weren't" : "change wasn't"} sent: ${OTHER_OPENED}.`
    );
  }
  if (words.length) {
    page.reportError(inPlace(where, words.join(" ")));
  }
}
