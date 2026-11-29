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
  const kept = String(detail ?? "").slice(0, MOST_DETAIL);
  log(`Shoresh ${code}: ${kept}`);
  let ok = false;
  try {
    const response = await send(KEEP, { code, detail: kept });
    ok = response?.status === 200;
  } catch {
    ok = false;
  }
  if (!ok) {
    log(
      `Shoresh ${code}: not kept in the camp's Salesforce, so it wasn't given`
    );
    return plain;
  }
  return `${plain} For support: ${code}.`;
}

/**
 * Whether an error is the connector's own script failing (a bug), not a refusal it says in words
 * on purpose: those are thrown as Error (or cells.js Refused) with their sentence.
 */
function scriptError(e) {
  return (
    e instanceof TypeError ||
    e instanceof ReferenceError ||
    e instanceof RangeError ||
    e instanceof SyntaxError ||
    e instanceof EvalError ||
    e instanceof URIError ||
    !(e instanceof Error)
  );
}

/** What support needs to know of a script error in one tool: where, its kind, message and stack. */
function scriptDetail(name, e) {
  return e instanceof Error
    ? `${name}: ${e.name}: ${e.message}\n${e.stack || ""}`
    : `${name}: ${String(e)}`;
}

module.exports = {
  CODE_LETTERS,
  NOTHING_HAPPENED,
  newCode,
  withoutCode,
  supportSaid,
  scriptError,
  scriptDetail
};
