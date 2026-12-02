/**
 * What each remembered question is, in camp words (repo ADR 0021). A remembered answer's key
 * starts with its family (ADR 0006 §19-21: "kind|Lunch", "deleted|Activity||Riflery"); each
 * family belongs to one of the desktop's groups (learnedView.js GROUPS) where they match, else to
 * one of Salesforce's own ("Things you deleted", "Rules Shoresh guessed") or to Other, so nothing
 * remembered is hidden. Choices are the answers the screen may change it to; LearnedChoices.cls
 * checks the same list on the server. A family answered with a name or a value has none: it can
 * only be forgotten, and the next import asks again.
 */
import { article, capital } from "./engine.shoreshTerms.shoreshTerms.mjs";
import { UNUSED, listScreen } from "./engine.shoreshLists.shoreshLists.mjs";
import { keyParts } from "./engine.shoreshPatterns.shoreshPatterns.mjs";
import { clockText, compareNames } from "./engine.shoreshImportEngine.shoreshImportEngine.mjs";

export const GROUPS = [
  { key: "classify", label: "Classification" },
  { key: "exclusion", label: "All camp except..." },
  { key: "value", label: "Values" },
  { key: "split", label: "Splits and merges" },
  { key: "pref_label", label: "Elective sheet labels" },
  { key: "pref_columns", label: "Elective sheet columns" },
  { key: "deleted", label: "Things you deleted" },
  { key: "guessed", label: "Rules Shoresh guessed" },
  { key: "other", label: "Other" }
];

// After Forget, what happens next time (desktop LearnedRow.jsx: "Shoresh will ask this question
// again.").
const ASKS_AGAIN = "Shoresh will ask this question again.";
const COMES_BACK = "It can come back next import.";
// A guess forgotten loses its Guessed mark on the setup screen (SetupGuesses).
const NO_LONGER_GUESSED = "It's no longer marked Guessed.";

const KEEP_OR_CHANGE = ["keep", "change"];
// Words for answers no family gives its own (a place ticked, a new one).
const PLAIN = {
  add: "Added",
  new: "Added as new",
  keep: "Kept as it is",
  leave: "Left out"
};
// Deleted kinds (ADR 0006 §20) and the camp word for each.
const DELETED_TERM = { ProgramGroup: "Group" };

const quoted = (name) => `“${name}”`;
function withProgram(name, program) {
  return program ? `${name} (${program})` : name;
}

// Import last year's week question for a file that names no week (c/shoreshImportEngine
// version.js): the key keeps its words; the screen says what it was.
const FILE_WEEK = "the file's week";
const LAST_YEAR = "Last year's schedule";

// A time block in a cell key: "name:<name>", "<start>-<end>" in minutes after midnight (a "?"
// when morning or evening is still asked), or a time block's Id. Shown as the camp's time block
// at those times, else as the times.
function blockWords(key, spell) {
  if (key.startsWith("name:")) {
    return spell(key.slice(5));
  }
  const times = /^(\d+)-(\d*)\??$/.exec(key);
  if (!times) {
    return (spell.nameOf && spell.nameOf(key)) || key;
  }
  const [start, end] = [Number(times[1]), times[2] ? Number(times[2]) : null];
  const block = spell.blockAt && spell.blockAt(start, end);
  return (
    block ||
    (end === null ? clockText(start) : `${clockText(start)}–${clockText(end)}`)
  );
}

// "cross|<week>|<group>|<day>|<time block>": the cell, "Bunk 3, Tuesday, Period 2".
function cellName(p, spell) {
  return [p[1], p[2], p[3], p[4] && blockWords(p[4], spell)]
    .filter(Boolean)
    .join(", ");
}

/** The parts of a key (c/shoreshPatterns, shared with the pattern layer). */
export { keyParts };

function classification(p, t) {
  const words = {
    fixed: capital(article(t.sIn("FixedActivity"))),
    recurring: capital(article(t.sIn("RecurringActivity"))),
    activity: capital(article(t.sIn("Activity")))
  };
  return {
    group: "classify",
    name: withProgram(p[1], p[2]),
    words,
    choices: ["fixed", "recurring", "activity"]
  };
}

// "similar|<kind>|<fold>|<fold>|<name>|<name>". The import's pair puts the file's two names in
// its own order (c/shoreshImportEngine names.js similarPairs, INGEST-5.12): "a" keeps the first, "b"
// the second (mergesFrom). When one of them is a name the camp has, the import keeps the camp's
// spelling whichever "same" is chosen (its one "same" keeps the answer's letter), so there is one.
function similar(p, answer, spell) {
  const [first, second] = [p[4] || p[2], p[5] || p[3]].sort(compareNames);
  const name = `${quoted(first)} and ${quoted(second)}`;
  const different = "Different: keep both";
  const isCamp = spell.isCamp || (() => false);
  const camp = [first, second].find(isCamp);
  if (camp) {
    const same = `Same: keep ${quoted(spell(camp))}`;
    return {
      group: "split",
      name,
      words: { a: same, b: same, different },
      choices: [answer === "a" ? "a" : "b", "different"]
    };
  }
  return {
    group: "split",
    name,
    words: {
      a: `Same: keep ${quoted(first)}`,
      b: `Same: keep ${quoted(second)}`,
      different
    },
    choices: ["a", "b", "different"]
  };
}

// INGEST-2.31: three spellings or more, one name chosen for them all. Answered with a name, so
// it can only be forgotten (LearnedChoices).
function spellings(p, answer) {
  const names = p.slice(2);
  const words = { different: "Different: keep them all" };
  if (names.includes(answer)) {
    words[answer] = `Same: call them all ${quoted(answer)}`;
  }
  return {
    group: "split",
    name: names.map(quoted).join(", "),
    words,
    choices: []
  };
}

function oneOrSeveral(p, t) {
  return {
    group: "split",
    name: p[1],
    words: {
      one: `Kept as one ${t.sIn("Activity")}`,
      several: "Split into choices"
    },
    choices: ["one", "several"]
  };
}

// Import last year's "change|fixed|<timetable>|<name>|..." and Import a list's
// "change|<screen>|<name>|<column>|<to>": kept as it is, or the file's value.
function changeName(p, spell) {
  if (p[1] === "fixed" || p[1] === "recurring") {
    return p[3];
  }
  if (p[1] === "block") {
    return `${p[2]}, ${p[3]}`;
  }
  if (p[1] === "runsIn") {
    return runsInName(p, spell);
  }
  return p[2];
}

// "change|runsIn|<item Id, or a new item's key>|<week Ids>": the item and the weeks by name.
function runsInName(p, spell) {
  const nameOf = spell.nameOf || (() => null);
  const item =
    nameOf(p[2]) || (p[2].includes(":") ? p[2].split(":").pop() : "");
  const weeks = p[3]
    .split(",")
    .map((id) => nameOf(id))
    .filter(Boolean);
  const off = weeks.length
    ? `, off in ${weeks.join(", ")}`
    : ", weeks it runs in";
  return `${item || "An item"}${off}`;
}

function change(p, spell) {
  return {
    group: "value",
    name: changeName(p, spell),
    words: { keep: "Kept the current value", change: "Used the file’s value" },
    choices: p[1] === "block" ? [] : KEEP_OR_CHANGE
  };
}

function valueOf(name, words) {
  return { group: "value", name, words, choices: Object.keys(words) };
}

function choiceName(p, answer) {
  const words = { leave: "Left out" };
  if (answer.startsWith("same|")) {
    words[answer] = `Read as ${answer.slice(5)}`;
  }
  return { group: "pref_label", name: p[1], words, choices: [] };
}

function columns(p, answer, t) {
  let heading = answer === UNUSED ? "Not used" : answer;
  try {
    const column = listScreen(p[1], t).columns.find((c) => c.key === answer);
    heading = column ? column.heading : heading;
  } catch {
    // A screen this version doesn't know: the answer as saved.
  }
  return {
    group: p[1] === "electives" ? "pref_columns" : "other",
    name: p[2],
    words: { [answer]: heading },
    choices: []
  };
}

function deleted(p, t) {
  const term = DELETED_TERM[p[1]] || p[1];
  return {
    group: "deleted",
    name: withProgram(p[3], p[2]),
    words: { deleted: `${t.s(term)} deleted` },
    choices: [],
    forgotten: COMES_BACK
  };
}

// Times a week as saved ("2-3", "1-1", "2-" or "2-none": no most) as a director says it.
function oftenWords(answer) {
  const [low, high] = answer.split("-");
  if (!high || high === "none") {
    return `${low} or more a week`;
  }
  return low === high ? `${low} a week` : `${low}–${high} a week`;
}

// Who as saved ("everyone", or "<program>/<name>" lower case, joined by "|", or a digest) in the
// camp's own spelling: "Seniors (Main)".
function whoWords(answer, spell) {
  if (answer === "everyone") {
    return "Everyone";
  }
  if (/^(sha256:)?[0-9a-f]{64}$/.test(answer)) {
    return "a long list";
  }
  return answer
    .split("|")
    .map((target) => {
      const [program, name] = target.split("/");
      return name ? withProgram(spell(name), spell(program)) : spell(target);
    })
    .join(", ");
}

// "guessed|<season>|<kind>|<program or set>|<name>|<field>|<record Id>" (SetupGuessValues),
// named as the record is called now, answered with the value saved.
function guessedWords(field, answer, t, spell) {
  if (field === "often") {
    return oftenWords(answer);
  }
  if (field === "who") {
    return `Who: ${whoWords(answer, spell)}`;
  }
  if (field === "fits") {
    return `${t.s("GroupsThatFit")}: ${answer}`;
  }
  return field === "division" ? `${t.s("Division")}: ${answer}` : answer;
}

function guessed(p, answer, t, spell) {
  return {
    group: "guessed",
    name: withProgram(p[4], p[3]),
    words: { [answer]: guessedWords(p[5], answer, t, spell) },
    choices: [],
    forgotten: NO_LONGER_GUESSED
  };
}

function whoAdd(p, answer, t) {
  const [kind, program, division] = answer.split("|");
  const text =
    kind === "group"
      ? `${capital(article(t.sIn("Group")))} in ${division}`
      : `${capital(article(t.sIn("Division")))} in ${program}`;
  return {
    group: "other",
    name: p[p.length - 1],
    words: { [answer]: text },
    choices: []
  };
}

function named(name, words = {}) {
  return { group: "other", name, words, choices: [] };
}

const FAMILIES = {
  kind: (p, a, t) => classification(p, t),
  similar: (p, a, t, spell) => similar(p, a, spell),
  spellings: (p, a) => spellings(p, a),
  list: (p, a, t) => oneOrSeveral(p, t),
  change: (p, a, t, spell) => change(p, spell),
  ampm: (p) =>
    valueOf(p[2], { morning: "In the morning", evening: "In the evening" }),
  tueThu: (p) => valueOf(p[2], { Tuesday: "Tuesday", Thursday: "Thursday" }),
  dash: (p) =>
    valueOf(`${p[2]} (${p[3]})`, {
      range: "Every day between",
      list: "Just those two days"
    }),
  programDay: (p) =>
    valueOf(`${p[1]} on ${p[2]}`, {
      add: `Added ${p[2]}`,
      drop: `Without ${p[2]}`
    }),
  cross: (p, a, t, spell) => ({ ...named(cellName(p, spell)), group: "value" }),
  choiceName: (p, a) => choiceName(p, a),
  columns: (p, a, t) => columns(p, a, t),
  deleted: (p, a, t) => deleted(p, t),
  guessed: (p, a, t, spell) => guessed(p, a, t, spell),
  whoAdd: (p, a, t) => whoAdd(p, a, t),
  program: (p, a, t) =>
    named(p[1].split(",").join(", "), { new: `A new ${t.sIn("Program")}` }),
  division: (p) => named(p[1]),
  whichGroup: (p) => named(`${p[1]} in ${p[2]}`),
  move: (p) =>
    named(p[1], {
      move: `Moved to ${p[3]}`,
      keep: `Kept in ${p[2]}`,
      new: `A new one in ${p[3]}`
    }),
  week: (p) => named(p[1] === FILE_WEEK ? LAST_YEAR : p[1]),
  usualPlace: (p, a, t) =>
    named(withProgram(p[1], p[2]), {
      none: `No usual ${t.sIn("Location")}`
    })
};

/**
 * One remembered answer in camp words: { group, name, answer (its words), choices: [{ value,
 * label }], forgotten (what Forget means) }. answer: the saved answer. spell: a key part as the
 * camp writes that name now (keys keep some names lower-cased), else as stored.
 */
export function describe(key, answer, t, spell = (name) => name) {
  const text = String(answer ?? "");
  const [family0, ...rest] = keyParts(String(key ?? ""));
  // The two names of a similar pair are the question itself: shown as the file wrote them.
  // Runs-in names its item and weeks by Id (runsInName).
  const raw =
    family0 === "similar" || family0 === "spellings" || rest[0] === "runsIn";
  const p = [family0, ...(raw ? rest : rest.map(spell))];
  const family = FAMILIES[p[0]];
  const kind = family
    ? family(p, text, t, spell)
    : named(p.slice(1).join(", "));
  const words = { ...PLAIN, ...kind.words };
  return {
    group: kind.group,
    name: kind.name || p.join(", "),
    answer: words[text] ?? text,
    choices: kind.choices.map((value) => ({
      value,
      label: words[value] ?? value
    })),
    forgotten: kind.forgotten || ASKS_AGAIN
  };
}
