/**
 * What the connector's modules share: a refusal with nothing done, what a screen reads as the
 * screen gets it, and a name as camps type it.
 */

/** Something changed since it was read or reviewed: nothing was saved (409). By default, the setup since the review. */
function changedSince(
  text = "Someone changed the setup since the file was reviewed, so nothing was saved. Review the file again (without save) and use the new seen."
) {
  return { ok: false, status: 409, text };
}

function refused(text) {
  return { ok: false, status: 400, text };
}

// A time as the web address gives it ("09:00:00.000Z"), and the fields that hold one (a time
// block's start and end; namespaced or not).
const WEB_TIME = /^(\d\d):(\d\d):(\d\d)\.(\d{3})Z$/;
const TIME_FIELD = /(^|__)(Start|End)Time__c$/;

/**
 * What the screen reads before a file, as the screen gets it (API-1.99): Salesforce gives a
 * screen a time as milliseconds after midnight, and the web address as "09:00:00.000Z", so each
 * time field's is made the screen's number. The setup's time blocks are then matched by their
 * times, as on the screen, not added again, and a file made from them shows their times.
 */
function asTheScreenReads(value, key = "") {
  if (Array.isArray(value)) return value.map((v) => asTheScreenReads(v));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, asTheScreenReads(v, k)])
    );
  }
  const time =
    TIME_FIELD.test(key) && typeof value === "string" && WEB_TIME.exec(value);
  if (!time) return value;
  const [hours, minutes, seconds, ms] = time.slice(1).map(Number);
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + ms;
}

/**
 * A name as camps type it (API-1.25): letters and digits only, lower case, with "&" and "+" read as
 * "and". The import's foldName and Apex's IncomingBatch.fold are the same rule; all three pass
 * RuleExamples.json's foldedNames.
 */
function foldName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/&|\+/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

/**
 * The one way a name finds what it names (API-1.25; Apex's FoundByName, its twin): the items
 * spelled exactly as asked; with none spelled so, the ones that read the same (foldName); else
 * none. One found is the one; two or more are asked about (sameNameSaid), never one picked.
 * nameOf: an item's name (the item itself by default). Both pass RuleExamples.json's
 * foundByName.
 */
function foundByName(items, asked, nameOf = (item) => item) {
  const list = items || [];
  if (!String(asked ?? "").trim()) return [];
  const exact = list.filter((item) => nameOf(item) === asked);
  if (exact.length) return exact;
  const folded = foldName(asked);
  return folded ? list.filter((item) => foldName(nameOf(item)) === folded) : [];
}

/**
 * The question two or more found for one name ask, in the server's words
 * (FoundByName.sameNameSaid, kept in step by RuleExamples.json's sameNameSaid); things: what
 * they are, plural, in the camp's words.
 */
function sameNameSaid(names, things) {
  const quoted = names.map((n) => `"${n}"`);
  const unsure = ", so Shoresh can't tell which you mean. Nothing was changed.";
  if (new Set(quoted).size === 1) {
    return `There are ${quoted.length} ${things} called ${quoted[0]}${unsure}`;
  }
  const last = quoted.pop();
  return `${quoted.join(", ")} and ${last} are ${quoted.length === 1 ? "both" : "all"} ${things} with that name${unsure}`;
}

/**
 * What there is, said after a name that finds nothing (API-1.182): "The groups: Bunk 1, Bunk 2.",
 * with "; " between when a name holds a comma, or "There are no groups yet." Like Apex's
 * AgentWeeks.namesSaid, which always joins with ", "; nothing ties the two together.
 */
function namesSaid(things, names) {
  if (!names.length) return `There are no ${things} yet.`;
  const between = names.some((n) => String(n).includes(",")) ? "; " : ", ";
  return `The ${things}: ${names.join(between)}.`;
}

/**
 * A name that finds nothing, said one way (API-1.182): blank, "Say which group (group)."; else
 * 'There is no group called "Bunk 9" on that day.', then what there is (namesSaid). Like Apex's
 * FoundByName.noneSaid, whose words differ; nothing ties the two together. what: { one, many } in the camp's words (CORE-1.0); input: the field that names
 * one; where: where it was looked for (" on that day"), or nothing.
 */
function noneSaid(asked, what, names, { where = "", input } = {}) {
  const said = String(asked ?? "").trim();
  const first = said
    ? `There is no ${what.one} called "${said.slice(0, 80)}"${where}.`
    : `Say which ${what.one}${input ? ` (${input})` : ""}.`;
  return `${first} ${namesSaid(what.many, names)}`;
}

/**
 * The one item a name finds (foundByName), or why not, said one way (API-1.182): { item, at }, or
 * { problem }: two or more found, the server's question naming each (sameNameSaid); none (or a
 * blank name), noneSaid. names: the names an item answers to, its own name first (a string or a
 * list; the item itself by default); one, many, where, input: as noneSaid.
 */
function oneNamed(
  items,
  asked,
  { names = (item) => item, one, many, where, input }
) {
  const list = items || [];
  const namesOf = (item) => [].concat(names(item));
  const named = list.flatMap((item, at) =>
    namesOf(item).map((name) => ({ at, name }))
  );
  const found = [
    ...new Set(foundByName(named, asked, (n) => n.name).map((n) => n.at))
  ];
  if (found.length === 1) return { item: list[found[0]], at: found[0] };
  const own = (at) => namesOf(list[at])[0];
  if (found.length > 1) {
    return { problem: sameNameSaid(found.map(own), many) };
  }
  return {
    problem: noneSaid(
      asked,
      { one, many },
      list.map((_, at) => own(at)),
      {
        where,
        input
      }
    )
  };
}

/** The connector version a text names ("1.0.48"), or null. */
function versionIn(text) {
  const found = /\b\d+\.\d+\.\d+\b/.exec(text || "");
  return found ? found[0] : null;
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

module.exports = {
  versionIn,
  scriptError,
  changedSince,
  refused,
  asTheScreenReads,
  foldName,
  foundByName,
  sameNameSaid,
  namesSaid,
  noneSaid,
  oneNamed
};
