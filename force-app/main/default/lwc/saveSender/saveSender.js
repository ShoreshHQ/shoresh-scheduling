/**
 * The one way a screen sends a save (CORE-6.44). Every save ends in exactly one of four outcomes,
 * and the screen says what it does for each; a screen that leaves one out is refused before
 * anything is sent, so no save can be said as "not saved" when it was done, or offered again
 * when no answer came.
 *
 * - saved(result): answered done, and the screen read again.
 * - doneUnshown({ error, read, result }): done, but the screen couldn't show it (the read after
 *   it failed, or the door's answer said so: c/errors isDoneUnshown). It counts as done: nothing
 *   is left to send again. The screen is read again once (none more after a read that failed).
 * - cantTell({ error, read }): no answer says what happened (CORE-6.25). It may have been done,
 *   so it is never offered to send again; the screen is read again once.
 * - refused({ error }): Shoresh's refusal or Salesforce's limit undid all of it. Nothing is read.
 *
 * read is a promise of { ok, error } for that one read, started only once the handler has
 * returned, so a screen notes what it has before the read redraws it. While it isn't ok, a
 * doneUnshown keeps its Done line (c/errors doneButUnshown).
 *
 * sendSave({ save, readAgain, answered, answerShows }, outcomes): save() sends it; readAgain()
 * reads the screen again (left out: nothing to read); answered(result), if given, hears the answer
 * as soon as it comes, before the read; answerShows: the save's own answer is what the screen
 * shows (the week as saved), so an answered save is not read again. Gives back the outcome's name once its handler and read are done.
 */
import { isDoneUnshown, outcomeKnown } from "c/errors";

export const OUTCOMES = Object.freeze([
  "saved",
  "doneUnshown",
  "cantTell",
  "refused"
]);

/** The outcomes given, each a function, and nothing else; otherwise it throws. */
function checked(outcomes) {
  if (!outcomes || typeof outcomes !== "object") {
    throw new TypeError(
      `sendSave needs one handler for each of ${OUTCOMES.join(", ")}.`
    );
  }
  const missing = OUTCOMES.filter(
    (name) => typeof outcomes[name] !== "function"
  );
  const unknown = Object.keys(outcomes).filter(
    (name) => !OUTCOMES.includes(name)
  );
  if (missing.length || unknown.length) {
    throw new TypeError(
      `sendSave needs one handler for each of ${OUTCOMES.join(", ")}` +
        (missing.length ? `; missing ${missing.join(", ")}` : "") +
        (unknown.length ? `; not an outcome: ${unknown.join(", ")}` : "") +
        "."
    );
  }
  return outcomes;
}

/** Reads the screen again, once: { ok: true } or { ok: false, error }. */
async function readOnce(readAgain) {
  if (!readAgain) {
    return { ok: true };
  }
  try {
    await readAgain();
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

/**
 * A screen's handler, heard so that its own mistake never rejects the save: the screen's chain of
 * saves goes on, and the mistake goes to the console, as any other the screen meets. A handler
 * that finishes at once is not waited for, so the screen redraws as soon as it would without the
 * sender.
 */
function hear(handler, heard) {
  const failedIn = (mistake) =>
    console.error("Shoresh: a save's outcome couldn't be shown.", mistake);
  try {
    const handled = handler(heard);
    return handled && typeof handled.then === "function"
      ? handled.then(undefined, failedIn)
      : null;
  } catch (mistake) {
    failedIn(mistake);
    return null;
  }
}

/** The handler hears it first; only then is the screen read, and both are waited for. */
async function thenRead(handler, readAgain, heard) {
  let go;
  const read = new Promise((resolve) => {
    go = resolve;
  }).then(() => readOnce(readAgain));
  const handled = hear(handler, { ...heard, read });
  go();
  await Promise.all([handled, read]);
}

export async function sendSave(
  { save, readAgain, answered, answerShows = false },
  outcomes
) {
  const on = checked(outcomes);
  let result;
  try {
    result = await save();
  } catch (error) {
    if (isDoneUnshown(error)) {
      await thenRead(on.doneUnshown, readAgain, { error });
      return "doneUnshown";
    }
    if (!outcomeKnown(error)) {
      await thenRead(on.cantTell, readAgain, { error });
      return "cantTell";
    }
    await hear(on.refused, { error });
    return "refused";
  }
  if (answered) {
    try {
      answered(result);
    } catch (error) {
      // Done, but the screen broke taking the answer: said as done, and read again once.
      await thenRead(on.doneUnshown, readAgain, { error, result });
      return "doneUnshown";
    }
  }
  const read = answerShows ? { ok: true } : await readOnce(readAgain);
  if (!read.ok) {
    await hear(on.doneUnshown, {
      error: read.error,
      read: Promise.resolve(read),
      result
    });
    return "doneUnshown";
  }
  const heard = hear(on.saved, result);
  if (heard) {
    await heard;
  }
  return "saved";
}
