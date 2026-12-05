/**
 * Support codes for problems only the connector met (CORE-6.15, API-1.84, API-1.166): its own
 * working out (an import plan that can't be made) or a script error in it. Salesforce never saw
 * these, so the connector keeps the code itself, through Shoresh's own door
 * (/v1/keep_support_code, ErrorCodes.keepFromConnector), as a screen keeps its own. The code is
 * said ("For support: K7Q-4MX.") only when that door kept it; otherwise the sentence is said with
 * no code, never one that leads nowhere. Either way the detail goes to the connector's own log.
 */
const crypto = require("crypto");

// Letters and digits that can't be heard or read as another: the same set as ErrorCodes.cls and
// c/shoreshErrors (support.test.js keeps the three the same).
const CODE_LETTERS = "ACDEFGHJKMNPQRTUVWXY34679";
const CODE = new RegExp(`^[${CODE_LETTERS}]{3}-[${CODE_LETTERS}]{3}$`);
// " For support: K7Q-4MX." as c/shoreshErrors forSupport writes it.
const SAID = / For support: ([A-Z0-9]{3}-[A-Z0-9]{3})\./g;
// The most detail kept with one code (the Error Log's Detail field holds 32,768).
const MOST_DETAIL = 32000;
const KEEP = "keep_support_code";
// What a person never reads in a detail: control characters (all but the line break a stack
// needs; a tab becomes a space) and invisible marks that can hide or reorder text. The same as
// ErrorCodes.cls UNSEEN, so a detail is kept the same whoever strips it.
const unseen = (c) =>
  (c <= 0x1f && c !== 0x0a) ||
  c === 0x7f ||
  (c >= 0x200b && c <= 0x200f) ||
  (c >= 0x202a && c <= 0x202e) ||
  (c >= 0x2060 && c <= 0x2069) ||
  c === 0xfeff;
// Salesforce refusing the door itself: the person hasn't Shoresh Scheduler (its classes).
const NO_CLASS_ACCESS = /access to the Apex class/;
// What the screens say when they can't say what didn't happen (c/shoreshErrors NOTHING_HAPPENED).
const NOTHING_HAPPENED = "That didn't work. Try again.";

/** A new code, "K7Q-4MX". */
function newCode(pick = crypto.randomInt) {
  const letters = Array.from(
    { length: 6 },
    () => CODE_LETTERS[pick(CODE_LETTERS.length)]
  );
  return `${letters.slice(0, 3).join("")}-${letters.slice(3).join("")}`;
}

/** A detail as a person reads it: a tab is a space, a Windows line break a line break, nothing unseen. */
function seen(detail) {
  return String(detail ?? "")
    .replace(/\t/g, " ")
    .replace(/\r\n/g, "\n")
    .split("")
    .filter((ch) => !unseen(ch.charCodeAt(0)))
    .join("");
}

/** The text without any support code in it. */
function withoutCode(text) {
  return text ? text.replace(SAID, "") : text;
}

/** One line to the connector's own log (standard error: Claude desktop keeps it, API-1.29). */
const toLog = (line) => process.stderr.write(`${line}\n`);

/**
 * The one way the connector says a problem only it met: `words` (a code the screens' own module
 * already put in them is used again, so its line in the log matches; it was never kept), kept
 * with `detail` through the door as the person (`send(api, body)`, client.js), and said with
 * "For support: <code>." only when kept. Never throws.
 */
async function supportSaid(words, detail, { send, log = toLog }) {
  const plain = withoutCode(String(words ?? ""));
  const given = [...String(words ?? "").matchAll(SAID)].map((m) => m[1]);
  const code = CODE.test(given[0] ?? "") ? given[0] : newCode();
  const kept = seen(detail).slice(0, MOST_DETAIL);
  log(`Shoresh ${code}: ${kept}`);
  let response = null;
  try {
    response = await send(KEEP, { code, detail: kept });
  } catch {
    response = null;
  }
  if (response?.status !== 200) {
    const why = NO_CLASS_ACCESS.test(String(response?.body ?? ""))
      ? " (keeping support codes needs the Shoresh Scheduler permission set)"
      : "";
    log(
      `Shoresh ${code}: not kept in the camp's Salesforce${why}, so it wasn't given`
    );
    return plain;
  }
  return `${plain} For support: ${code}.`;
}

/**
 * Whether an error is the connector's own script failing (a bug), or Node's own failure (a file or
 * a module it couldn't open, MODULE_NOT_FOUND's require stack included: its message names this
 * computer's folders), not a refusal it says in
 * words on purpose: those are thrown as Error (or cells.js Refused) with their sentence.
 */
function scriptError(e) {
  return (
    typeof e?.syscall === "string" ||
    /^ERR_|^MODULE_NOT_FOUND$/.test(String(e?.code ?? "")) ||
    e instanceof TypeError ||
    e instanceof ReferenceError ||
    e instanceof RangeError ||
    e instanceof SyntaxError ||
    e instanceof EvalError ||
    e instanceof URIError ||
    !(e instanceof Error)
  );
}

/**
 * What support needs to know of a script error in one tool: where, its kind, its message and its
 * stack, with nothing of this computer's or the camp's in it (API-1.166). A stack's places are
 * file names only (a folder can name the person); a message's quoted text, in any quotes, is
 * left out (Node's JSON.parse quotes what it read, a TypeError the property it read), and a SyntaxError's message, which is about what was read,
 * is left out whole.
 */
function scriptDetail(name, e) {
  if (!(e instanceof Error)) return `${name}: ${typeof e} thrown`;
  const message =
    e instanceof SyntaxError
      ? ""
      : `: ${String(e.message).replace(/"[^"]*"?|“[^”]*”?|(?<!\w)'[^']*'?|‘[^’]*’?|`[^`]*`?/g, "…")}`;
  const stack = String(e.stack || "")
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .map((line) => {
      // A frame is "at name (where)" or "at where"; where may hold spaces (a folder's name).
      const named = /^(\s+at .*?\()(.*)\)\s*$/.exec(line);
      const [lead, where] = named
        ? [named[1], named[2]]
        : [/^\s+at /.exec(line)[0], line.replace(/^\s+at /, "")];
      return `${lead}${where.split(/[\\/]/).pop()}${named ? ")" : ""}`;
    })
    .join("\n");
  return `${name}: ${e.name}${message}\n${stack}`;
}

module.exports = {
  CODE_LETTERS,
  NOTHING_HAPPENED,
  newCode,
  withoutCode,
  supportSaid,
  scriptError,
  scriptDetail,
  seen
};
