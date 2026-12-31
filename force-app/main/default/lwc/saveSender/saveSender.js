/**
 * The one way a screen sends a save (CORE-6.44). Every save ends in exactly one of four outcomes,
 * and the screen says what it does for each; a screen that leaves one out is refused before
 * anything is sent, so no save can be said as "not saved" when it was done, or offered again
 * when no answer came.
 *
 * - saved(result): answered done, and the screen read again. A save answered done but not shown
 *   (DoneUnshownAnswer) is read again first; read, it simply is a saved one: answered and saved
 *   hear the save's own answer (its answer), or, with none, what readAgain gave back.
 * - doneUnshown({ error, read, result }): done, but the screen couldn't show it: the read after it
 *   failed, or, for a save that needs its own answer (needsAnswer: one that adds a record, whose
 *   new Id only that answer holds), none came. It counts as done: nothing is left to send again,
 *   nothing more is read, and read then never says ok, so the Done line stays.
 * - cantTell({ error, read }): no answer says what happened (CORE-6.25). It may have been done,
 *   so it is never offered to send again; the screen is read again once.
 * - refused({ error }): Shoresh's refusal or Salesforce's limit undid all of it. Nothing is read.
 *
 * read is a promise of { ok, error } for that one read, started only once the handler has
 * returned, so a screen notes what it has before the read redraws it. While it isn't ok, a
 * doneUnshown keeps its Done line (c/errors doneButUnshown).
 *
 * fallback: { notDone, show }, required: when the screen's own handler breaks, show(words) is
 * given the Done line (saved, done but not shown) or saveFailed(notDone) (can't tell, refused),
 * and the outcome given back is "broken".
 *
 * sendSave({ save, readAgain, answered, answerShows, fallback, nothingSaved, needsAnswer }, outcomes): save() sends it; readAgain()
 * reads the screen again (left out: nothing to read; giving back null: it couldn't, so it isn't
 * counted as read); answered(result), if given, hears the answer
 * as soon as it comes, before the read; answerShows: the save's own answer is what the screen
 * shows (the week as saved), so an answered save is not read again. Gives back the outcome's name once its handler and read are done.
 */
/**
 * The door's answer to a save it kept and couldn't read back (door/shared/errors.ts shownAfter).
 * @typedef {object} DoneUnshownAnswer
 * @property {true} doneUnshown
 * @property {*} [cause] what stopped the read back (its support code is said: c/errors)
 * @property {*} [answer] the save's own answer; missing when it couldn't be read either, so a
 *   save that needs it (needsAnswer) must handle its absence: it ends done but not shown.
 */
import {
  doneButUnshown,
  failed,
  isDoneUnshown,
  outcomeKnown,
  saveFailed
} from "c/errors";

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
    const reading = readAgain();
    // null: nothing read (the screen has moved on), never counted as read.
    if (reading === null) {
      return { ok: false, error: null };
    }
    return { ok: true, value: await reading };
  } catch (error) {
    return { ok: false, error };
  }
}

/** What the screen shows when its own handler for an outcome breaks: never nothing. */
function fallbackWords(kind, error, notDone) {
  if (kind === "saved" || kind === "doneUnshown") {
    return doneButUnshown(error);
  }
  return saveFailed(notDone, error);
}

/** The screen's fallback, given: { notDone, show }; otherwise it throws. */
function checkedFallback(fallback) {
  if (
    !fallback ||
    typeof fallback.show !== "function" ||
    typeof fallback.notDone !== "string"
  ) {
    throw new TypeError(
      "sendSave needs a fallback: { notDone, show } for when a handler breaks."
    );
  }
  return fallback;
}

/**
 * A screen's handler, heard so that its own mistake never rejects the save: the screen's chain of
 * saves goes on, the mistake goes to the console, and the screen's fallback words are shown
 * (fallbackWords). Resolves whether the handler broke. A handler that finishes at once is not
 * waited for, so the screen redraws as soon as it would without the sender.
 */
function hear(handler, heard, kind, fallback) {
  const broke = (mistake) => {
    console.error("Shoresh: a save's outcome couldn't be shown.", mistake);
    fallback.show(
      fallbackWords(kind, (heard && heard.error) || mistake, fallback.notDone)
    );
    return true;
  };
  try {
    const handled = handler(heard);
    return handled && typeof handled.then === "function"
      ? handled.then(() => false, broke)
      : false;
  } catch (mistake) {
    return broke(mistake);
  }
}

/** The handler hears it first; only then is the screen read, and both are waited for. */
async function thenRead(handler, readAgain, heard, kind, fallback, forced) {
  let go;
  const read = new Promise((resolve) => {
    go = resolve;
  })
    .then(() => readOnce(readAgain))
    .then((done) => forced || done);
  const handled = hear(handler, { ...heard, read }, kind, fallback);
  go();
  const [broke] = await Promise.all([handled, read]);
  return broke ? "broken" : kind;
}

export async function sendSave(
  {
    save,
    readAgain,
    answered,
    answerShows = false,
    fallback,
    nothingSaved,
    needsAnswer = false
  },
  outcomes
) {
  const on = checked(outcomes);
  const said = checkedFallback(fallback);
  let result;
  let reread = null;
  try {
    result = await save();
  } catch (error) {
    if (isDoneUnshown(error)) {
      // Done: read again once. Read, it is a saved one, heard with what the read gave back.
      const read = await readOnce(readAgain);
      const hasAnswer = !!error && error.answer !== undefined;
      if (!read.ok || (needsAnswer && !hasAnswer)) {
        const broke = await hear(
          on.doneUnshown,
          {
            error,
            read: Promise.resolve(read.ok ? { ok: false, error } : read)
          },
          "doneUnshown",
          said
        );
        return broke ? "broken" : "doneUnshown";
      }
      result = hasAnswer ? error.answer : read.value;
      reread = read;
    }
    if (!reread) {
      if (!outcomeKnown(error)) {
        return thenRead(on.cantTell, readAgain, { error }, "cantTell", said);
      }
      return (await hear(on.refused, { error }, "refused", said))
        ? "broken"
        : "refused";
    }
  }
  if (answered) {
    try {
      answered(result);
    } catch (error) {
      if (nothingSaved && nothingSaved(result)) {
        // The answer saved nothing (someone else's change came first): never said as done.
        console.error("Shoresh: a save's answer couldn't be shown.", error);
        said.show(failed(said.notDone, error));
        return "broken";
      }
      // Done, but the screen broke taking the answer: logged, said as done, and the Done line
      // stays even when the read again works (what the screen shows may be wrong).
      console.error("Shoresh: a save's answer couldn't be shown.", error);
      return thenRead(
        on.doneUnshown,
        reread ? null : readAgain,
        { error, result },
        "doneUnshown",
        said,
        { ok: false, error }
      );
    }
  }
  const read =
    reread || (answerShows ? { ok: true } : await readOnce(readAgain));
  if (!read.ok) {
    const broke = await hear(
      on.doneUnshown,
      { error: read.error, read: Promise.resolve(read), result },
      "doneUnshown",
      said
    );
    return broke ? "broken" : "doneUnshown";
  }
  const heard = hear(on.saved, result, "saved", said);
  return heard === true || (heard && (await heard)) ? "broken" : "saved";
}

/**
 * Whether a save that adds a record may have made it, so it is never sent again: anything but a
 * refusal (or not sent at all). A broken handler counts, since what happened can't be shown.
 */
export function mayHaveMade(outcome) {
  return (
    outcome === "saved" ||
    outcome === "doneUnshown" ||
    outcome === "cantTell" ||
    outcome === "broken"
  );
}
