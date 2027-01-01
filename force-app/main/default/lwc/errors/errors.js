/*
 * Error words, in the desktop's shape (writeErrorMessage.js describeWriteFailure): what didn't
 * happen and whether anything was lost, in camp words, then why.
 *
 * The why is only ever Shoresh's own words: the refusals our Apex writes on purpose
 * (ScreenErrors, SchedulingException, trigger and validation messages, all sent as an
 * AuraHandledException) and the refusals these screens make themselves (refusal()). Anything
 * else (a platform message naming objects, fields or status codes, a stack trace, a script
 * error, a dropped connection) never reaches the director: the why becomes "Try again." with a
 * support code after it (CORE-6.15), and the raw detail is kept under that code in the camp's
 * org (ErrorCodes) and goes to the browser console.
 */
import keepFromScreen from "@salesforce/apex/ErrorCodes.keepFromScreen";

const TRY_AGAIN = "Try again.";
// For a caller that can't say what it was doing (failed() is the usual way in).
const NOTHING_HAPPENED = "That didn't work. Try again.";
// Salesforce stops one request that reads or saves too much (a governor limit), and everything
// it did is rolled back. Trying again does the same, so the director is told plainly.
// Shoresh support's address, the one place it is written (Help in Settings uses it too).
export const SUPPORT_EMAIL = "imshoresh@gmail.com";
export const TOO_BIG = `This camp is bigger than Salesforce lets Shoresh handle in one go, so trying again won't help. Open Help in Settings, or write to ${SUPPORT_EMAIL}.`;
const LIMIT_TYPE = /(^|\.)LimitException$/;
const LIMIT_WORDS =
  /^(?:Too many [A-Za-z ]+:|Apex CPU time limit exceeded|Apex heap size too large)/;

// The exception type our Apex sends its own words as. Any other type is the platform's.
const OURS = /(^|\.)AuraHandledException$/;

// Text that is the platform's or the code's, never ours, even when it arrives as a message:
// status codes (FIELD_CUSTOM_VALIDATION_EXCEPTION), field and object names (Week__c), DML and
// script wording, stack lines, and Lightning's own transport and server failures.
const MACHINE_WORDS = [
  /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/,
  /__[a-z]\b/i,
  /\b(?:Insert|Update|Upsert|Delete|Undelete|Merge) failed\b/i,
  /\bfirst error:/i,
  /\bline \d+, column \d+/i,
  /\bClass\.[A-Za-z_]/,
  /\bSystem\.[A-Za-z]+Exception\b/,
  /Script-thrown exception/i,
  /internal server error/i,
  /Disconnected or Canceled/i,
  // An Apex method by name (a page left open across an upgrade asks for one that is gone).
  /No apex action available/i,
  /\b(?:undefined|null) is not\b|\bis not a function\b|Cannot read propert/i
];

// CORE-6.25: a save done whose screen couldn't be read again (doneButUnshown).
export const DONE_UNSHOWN =
  "Done, but the screen couldn't show it yet. Reload the page.";

/** The online door's mark on a save it kept and couldn't read back (door/shared/errors.ts shownAfter). */
function doorSaysDone(error) {
  return !!error && typeof error === "object" && error.doneUnshown === true;
}

// The door's done answer, with the support code of what stopped the read back, when it has one.
function doorDone(error) {
  return `${DONE_UNSHOWN}${error.cause ? codeOnly(error.cause) : ""}`;
}

// Quoted names (a bunk, an activity) are the camp's own words and may hold anything.
const QUOTED = /"[^"]*"|“[^”]*”/g;

// Where the screen can go on from what the save answered, as if it had been read (CORE-6.25): the
// online door sends that answer with a save it couldn't read back. Anything else is thrown on.
export function answerIfDone(error) {
  if (doorSaysDone(error) && error.answer !== undefined) {
    return error.answer;
  }
  throw error;
}

/**
 * An import's save refused because someone else changed the setup since its review read it
 * (ImportSeen.CHANGED; CORE-6.29, CORE-6.33): the review is read again and shown as it is now.
 */
export function changedSinceOpened(error) {
  const body = error && error.body;
  return /^Changed by someone else since you opened/.test(
    (body && body.message) || ""
  );
}

/**
 * An error these screens raise in their own words (a cell Excel can't hold, a refusal the
 * week editor passes on): its message is shown as it is.
 */
export function refusal(message) {
  const error = new Error(message);
  error.ownWords = true;
  return error;
}

function looksOurs(text) {
  if (typeof text !== "string" || !text.trim()) {
    return false;
  }
  const words = text.replace(QUOTED, '""');
  return !MACHINE_WORDS.some((pattern) => pattern.test(words));
}

/** Shoresh's own message from one server answer, or null. */
function ownServerWords(body) {
  if (!body || !looksOurs(body.message)) {
    return null;
  }
  if (body.exceptionType && !OURS.test(body.exceptionType)) {
    return null;
  }
  return body.message;
}

/** Shoresh's own words inside an error, or null when there are none. */
function ownWords(error) {
  if (!error) {
    return null;
  }
  if (typeof error === "string") {
    // Only these screens pass a string: a reason already in camp words.
    return looksOurs(error) ? error : null;
  }
  if (error.ownWords) {
    return looksOurs(error.message) ? error.message : null;
  }
  const body = error.body;
  if (Array.isArray(body)) {
    const messages = body.map(ownServerWords);
    return messages.length && messages.every(Boolean)
      ? messages.join(" ")
      : null;
  }
  return ownServerWords(body);
}

/** Whether a server answer is Salesforce's governor limit stopping the request. */
function hitLimit(error) {
  const bodies = error && error.body;
  return (Array.isArray(bodies) ? bodies : [bodies]).some(
    (body) =>
      Boolean(body) &&
      (LIMIT_TYPE.test(body.exceptionType || "") ||
        LIMIT_WORDS.test(body.message || ""))
  );
}

// ---------- support codes (CORE-6.15) ----------

// Letters and digits that can't be heard or read as another; the same set as ErrorCodes.cls.
const CODE_LETTERS = "ACDEFGHJKMNPQRTUVWXY34679";
// The most detail kept with one code (the Error Log's Detail field).
const MOST_DETAIL = 32000;
// One error shown twice (its why, then its failed() sentence) keeps one code.
const codes = new WeakMap();

function newCode() {
  const picks = new Uint32Array(6);
  const random = typeof window !== "undefined" ? window.crypto : null;
  if (random && random.getRandomValues) {
    random.getRandomValues(picks);
  } else {
    picks.forEach((_, i) => {
      picks[i] = Math.floor(Math.random() * CODE_LETTERS.length);
    });
  }
  const letters = Array.from(
    picks,
    (n) => CODE_LETTERS[n % CODE_LETTERS.length]
  );
  return `${letters.slice(0, 3).join("")}-${letters.slice(3).join("")}`;
}

/** What support needs to know about an error the screen met on its own. */
function detailOf(error) {
  let text;
  if (error instanceof Error) {
    // An error while a screen was drawn also names the components it was drawn in (LWC's
    // wcStack: tag names only), so support can tell which part of the page failed.
    const drawnIn = error.wcStack ? `in ${error.wcStack} ` : "";
    text = `${error.name}: ${error.message} ${drawnIn}${error.stack || ""}`;
  } else {
    try {
      text = JSON.stringify(error);
    } catch {
      text = String(error);
    }
  }
  const where =
    typeof window !== "undefined" && window.location
      ? window.location.pathname
      : "";
  return `${where} ${text}`.slice(0, MOST_DETAIL);
}

/**
 * The code shown for an error Shoresh can't explain, kept with its detail in the camp's org.
 * Keeping it never gets in the way: a screen that can't reach Salesforce still shows the code,
 * and the detail is in the console.
 */
function supportCode(error, said) {
  const known = error && typeof error === "object" ? codes.get(error) : null;
  if (known) {
    return known;
  }
  const code = newCode();
  if (error && typeof error === "object") {
    codes.set(error, code);
  }
  console.error(`Shoresh ${code}: ${said}`, error);
  Promise.resolve()
    .then(() => keepFromScreen({ code, detail: `${said} ${detailOf(error)}` }))
    .then((kept) => {
      // Shown before Salesforce answers: when it couldn't keep it (one person's hourly cap, or
      // the camp's event allowance used up), the console says so, with the detail above.
      if (kept === false) {
        console.error(`Shoresh ${code}: not kept in this camp's Salesforce.`);
      }
    })
    .catch(() => {});
  return code;
}

const forSupport = (code) => ` For support: ${code}.`;

/**
 * The why and what kind it is: Shoresh's own words ("own"), "too big" when Salesforce's limits
 * stopped it ("limit"), or "Try again." ("unexplained").
 */
function explain(error) {
  if (hitLimit(error)) {
    return { why: TOO_BIG, kind: "limit" };
  }
  const own = ownWords(error);
  if (own && own.startsWith(NOTHING_HAPPENED)) {
    // A bare errorMessage() passed along to failed(): its subject says what didn't happen. Its
    // support code, if it has one, stays.
    return { why: TRY_AGAIN + own.slice(NOTHING_HAPPENED.length), kind: "own" };
  }
  if (own) {
    return { why: own, kind: "own" };
  }
  return { why: TRY_AGAIN, kind: "unexplained" };
}

/** The why with a support code after it when Shoresh couldn't explain it (CORE-6.15). */
function withCode(error, { why, kind }) {
  if (kind === "own") {
    return why;
  }
  const said =
    kind === "limit"
      ? "stopped by a Salesforce limit"
      : "not shown to the director";
  return why + forSupport(supportCode(error, said));
}

/**
 * The why: Shoresh's own words, "too big" when Salesforce's limits stopped it, or "Try again.";
 * the last two end with a support code.
 */
export function reasonOf(error) {
  if (doorSaysDone(error)) {
    return doorDone(error);
  }
  return withCode(error, explain(error));
}

// A sign-in that ended: Lightning may say it before or after the request reached Apex, so what
// happened to the request is unknown.
const SESSION_ENDED =
  /session (?:has )?expired|invalid session|INVALID_SESSION_ID/i;
// An Apex method the server doesn't have (a page left open across an upgrade): nothing ran.
const NO_ACTION = /No apex action available/i;

/** Whether Salesforce answered with an exception from Apex: the request threw, all of it undone. */
function apexThrew(error) {
  const bodies = error && error.body;
  const list = Array.isArray(bodies) ? bodies : [bodies];
  return (
    list.length > 0 &&
    list.every(
      (body) =>
        Boolean(body) &&
        !SESSION_ENDED.test(body.message || "") &&
        ((typeof body.exceptionType === "string" &&
          body.exceptionType.trim() !== "") ||
          NO_ACTION.test(body.message || ""))
    )
  );
}

/**
 * Whether a failed request's outcome is known: Shoresh's own words (a refusal its server or these
 * screens made: the request threw, so all of it was undone), Salesforce's limit (it stops the
 * whole request), any other exception Apex answered with (a DmlException, a
 * NullPointerException: it threw, so all of it was undone), or an Apex method the server doesn't
 * have (nothing ran). Anything else leaves it unknown: no answer (a dropped connection, a
 * timeout, "Disconnected or Canceled"), a script error in the screen, or a sign-in that ended.
 */
export function outcomeKnown(error) {
  return explain(error).kind !== "unexplained" || apexThrew(error);
}

/**
 * The why on its own, for a caller with no subject to put in front of it: Shoresh's own words,
 * or "That didn't work. Try again." Prefer failed(), which names what didn't happen.
 */
export function errorMessage(error) {
  if (doorSaysDone(error)) {
    return doorDone(error);
  }
  const found = explain(error);
  return found.kind === "unexplained"
    ? withCode(error, { ...found, why: NOTHING_HAPPENED })
    : withCode(error, found);
}

// A subject that says the change was made (the screen only couldn't show it): never a refusal.
const DONE = /^Done\b/;
// The door's done-but-unshown answer (CORE-6.44), never a name that starts with "Done".
const DONE_BUT = /^Done, but\b/;

/**
 * What didn't happen, then why (word walk W4: never "Not saved. Nothing was
 * saved. Your changes are still here."): failed("Bunk 1 · Monday wasn't saved.", e) ->
 * "Bunk 1 · Monday wasn't saved. Bunk 1 isn't at camp then.", or "… Try again." when the
 * server's text isn't ours. The subject is said whole: a camp's names ("Dr. Seuss Day") may
 * hold a full stop, so it is never cut at one (CORE-6.18).
 */
export function failed(what, error) {
  if (doorSaysDone(error)) {
    return doorDone(error);
  }
  return `${String(what || "")} ${reasonOf(error)}`;
}

// ---------- a save that failed (CORE-6.25) ----------

// The connector's words for the same case (API-1.126, API-1.166), said by every screen's saves,
// naming what may have been done ("Drama was added").
const cantTellWhether = (whether) =>
  `Shoresh can't tell whether ${whether || "this was done"}.`;
const LOOK_FIRST =
  "Reload the page to see whether it went through before trying again.";

/**
 * Whether a save that failed may have been done all the same: it was sent (sent, true unless
 * the caller says it never left the screen), and either the server took it to go on in the
 * background (accepted: only following it failed) or no answer says what happened (outcomeKnown).
 */
function mayBeDone(error, { sent = true, accepted = false } = {}) {
  return sent && (accepted || !outcomeKnown(error));
}

/** The support code alone (CORE-6.15), " For support: K7Q-4MX.", or "" for Shoresh's own words. */
function codeOnly(error) {
  const why = reasonOf(error);
  const at = why.lastIndexOf(" For support: ");
  return at < 0 ? "" : why.slice(at);
}

// "Week 1 wasn't rebuilt." / "Week 1 was not published." / "The cells weren't filled."
const NOT_DONE = /^(.+?) (was|were)(?:n't| not) ([^.:]+)\.$/;

// A generic phrase's opening word ("That version", "The open cells"): said mid-sentence in lower
// case. A name ("The Big Hike", '"Color War"') starts with a capital after it, or a quote, and
// keeps its case.
const GENERIC_START = /^(The|That|This|These|Those) (?=[a-z])/;

/**
 * What may have been done, read from what didn't happen when it says it plainly: "Week 1
 * wasn't rebuilt." -> "Week 1 was rebuilt", "That version wasn't deleted." -> "that version
 * was deleted"; otherwise null (the caller names it, or "this"). A screen that knows the name
 * says it itself (whether), rather than have it read here.
 */
function doneOf(notDone) {
  const m = NOT_DONE.exec(String(notDone || ""));
  if (!m) {
    return null;
  }
  const subject = m[1].replace(GENERIC_START, (word) => word.toLowerCase());
  return `${subject} ${m[2]} ${m[3]}`;
}

/** "Shoresh can't tell whether Drama was added.", where to look first, and the support code. */
function cantTell(notDone, error, { whether, look }) {
  const named = whether || doneOf(notDone);
  return `${cantTellWhether(named)} ${look || LOOK_FIRST}${codeOnly(error)}`;
}

/**
 * CORE-6.25: a save answered done whose screen then couldn't be read again. It was done, so it
 * says so (said: "Done, but the screen couldn't show it yet. Reload the page.", or the screen's
 * own words for it), never "Try again." or a why: only the support code, when there is one.
 */
export function doneButUnshown(error, said = DONE_UNSHOWN) {
  return `${said}${codeOnly(error)}`;
}

/**
 * CORE-6.44: a save the online app's door answered done whose screen it couldn't read again: it
 * comes back as Shoresh's own words that start "Done, but" (doneButUnshown's sentence; a camp's
 * name such as "Done Day" in a refusal is not one). It was done,
 * so it is never said as not saved, nor sent again (c/saveSender).
 */
export function isDoneUnshown(error) {
  // The online door marks it (door/shared/errors.ts shownAfter): { doneUnshown: true, cause }.
  if (doorSaysDone(error)) {
    return true;
  }
  const own = ownWords(error);
  return explain(error).kind === "own" && !!own && DONE_BUT.test(own);
}

/**
 * A plain statement of something that couldn't be done (not a save), with only the support code
 * after it, never "Try again." ("This camp's earlier answers couldn't be read…").
 */
export function saidWithCode(said, error) {
  return `${said}${codeOnly(error)}`;
}

/**
 * CORE-6.25: the words for a save (any change sent to Salesforce) that failed, said whole like
 * failed(). What didn't happen, then why, only when that is known (outcomeKnown: Shoresh's own
 * refusal, or Salesforce's limit, undid all of it; or it was never sent). With no answer (a
 * dropped connection, a timeout, a screen that broke after sending), or a save the server took
 * to go on in the background, it may have been done, so it says so, never that it wasn't:
 * "Shoresh can't tell whether Drama was added." (whether: what may have been done; the design
 * guide's errors name what failed; left out, read from notDone when it says "X wasn't Y.",
 * else "this was done"), then where to look before trying again (look; by default
 * reload the page), then the support code (CORE-6.15).
 * options: { whether, look, sent, accepted } (mayBeDone).
 */
export function saveFailed(notDone, error, options = {}) {
  if (isDoneUnshown(error)) {
    return doneButUnshown(error);
  }
  return mayBeDone(error, options)
    ? cantTell(notDone, error, options)
    : failed(notDone, error);
}

/** saveFailed() where the place it is shown already names what failed (refusedBecause). */
export function saveRefusedBecause(notDone, error, options = {}) {
  if (isDoneUnshown(error)) {
    return doneButUnshown(error);
  }
  return mayBeDone(error, options)
    ? cantTell(notDone, error, options)
    : refusedBecause(notDone, error);
}

/**
 * The why alone, where the place it is shown already names what failed (a field, a table row,
 * a delete refused): Shoresh's own reason ('"Bunk 3": That name is already used. Pick
 * another.'), or, when the server's text isn't ours, failed()'s "Bunks not saved. Try again."
 */
export function refusedBecause(what, error) {
  const subject = String(what || "");
  const found = explain(error);
  if (
    DONE.test(subject) ||
    found.kind !== "own" ||
    found.why.startsWith(TRY_AGAIN) ||
    found.why.startsWith(TOO_BIG)
  ) {
    return failed(subject, error);
  }
  return found.why;
}

// ---------- the floating refusal (word walk W4) ----------

// The one component whose refusal floats at the window's foot now: a newer one puts it away, so
// two never sit on top of each other.
let floating = null;
// Where the cursor was when each refusal first showed: Close takes it back there.
const cameFrom = new WeakMap();

/** The element with focus, looking inside components (their shadow roots). */
export function focusedNow() {
  let el = document.activeElement;
  while (el && el.shadowRoot && el.shadowRoot.activeElement) {
    el = el.shadowRoot.activeElement;
  }
  return el;
}

/** A place the cursor can't usefully go back to: nowhere, or a refusal's own Close. */
export function nowhere(el) {
  return (
    !el ||
    el === document.body ||
    (el.dataset && el.dataset.id === "error-close")
  );
}

/**
 * Called from a component's `error` setter with the message being shown (or null): the newest
 * floating refusal on the page replaces any other component's, and where the cursor was when it
 * first showed is kept for Close. `showing` is the message on screen before this one. A component
 * with something that has to stay (Camp Setup's changes not made, CORE-6.39) has makeWay() instead:
 * it lets go of the rest and moves what stays clear of the newer one.
 */
export function floatRefusal(owner, message, showing) {
  if (!message) {
    if (floating === owner) {
      floating = null;
    }
    return;
  }
  if (!showing) {
    const from = focusedNow();
    if (nowhere(from)) {
      cameFrom.delete(owner);
    } else {
      cameFrom.set(owner, from);
    }
  }
  const older = floating;
  floating = owner;
  if (older && older !== owner) {
    if (typeof older.makeWay === "function") {
      older.makeWay();
    } else {
      older.error = null;
    }
  }
}

/**
 * Shows that a file or a paste was refused. It may have come with the cursor anywhere (a drop, or
 * ⌘V on the heading), so Close goes to `closeRefusal`'s fallback, Choose a file, not back there.
 */
export function refuseFile(owner, message) {
  owner.error = message;
  cameFrom.delete(owner);
}

/**
 * Close on a floating refusal: it goes, and the cursor goes back to the control that caused it,
 * or, when that is gone or can't take it, to `fallback()` (the screen's heading), never to the
 * top of the page (WCAG 2.4.3).
 */
export function closeRefusal(owner, fallback) {
  const from = cameFrom.get(owner);
  cameFrom.delete(owner);
  owner.error = null;
  if (from && from.isConnected && typeof from.focus === "function") {
    from.focus();
  }
  if (!from || nowhere(focusedNow())) {
    const target = fallback ? fallback() : null;
    if (target && typeof target.focus === "function") {
      target.focus();
    }
  }
}
