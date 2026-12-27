/**
 * Seeded random requests to the patterns and suggestions calls (rulebook/js/patternCalls.js), for
 * the differential that holds today's c/patterns and the Rust core's typed patterns
 * (core/engine/src/patterns/) to the same answers (__tests__/patterns.test.js). Each seed makes one
 * request of each of the ten calls. Today's JavaScript is the reference, known quirks included.
 *
 * What the requests hold: remembered answers about numbered names, meals, camp words, names that
 * differ by spelling, ending or one letter, lists and splits, with forgotten patterns, ties in
 * time, answers that disagree, cards of every kind and not of a kind, answers a camp has forgotten
 * or vetoed, and names with accents, capitals, tabs, non-breaking spaces and numbers.
 * core/engine/src/patterns/random.rs draws the same kinds for the core's own checks; the two are
 * written apart, so each seed means something else in each.
 *
 * Left out, because the core answers them differently on purpose (registers 113, 130, 206) or
 * JavaScript stops on them: a saved date that is a number or true, or a date-time with no zone
 * (JavaScript reads it in the machine's time zone); a row that is not an object, a card with a
 * number for an id, an answer that is a number or a list; a person's name that is missing or not
 * text (in the list of who answered; a null "byName" is drawn); a whose with no row; a remembered
 * entry that is not an object or has no text key (JavaScript's own order for those has no answer);
 * fields of the wrong kind (a list where an object belongs, or the other way round); and U+0085
 * (next line) in a name, which JavaScript ranks as a line break and the core by its code. Drawn,
 * and so compared: a null question, a null person's name in "byName", dates such as "bad" and
 * "2026-13-01", and names that differ only by an accent (written whole or as a separate mark), by
 * capitals, or by Hebrew vowel points, side by side in one request. The core's own random checks
 * (random.rs) still draw all of the left-out kinds.
 */
import { mulberry32 } from "../../force-app/main/default/lwc/engine/random";
import { answerOf } from "../js/patternCalls";

export const CALLS = [
  "patternTemplates",
  "patterns",
  "patternSuggestions",
  "builtInSuggestion",
  "autoAnswers",
  "withLearning",
  "whose",
  "fromAnswers",
  "staleAuto",
  "autoAppliedIn"
];

const STEMS = [
  "Lunch",
  "Snack",
  "Menucha",
  "Swim",
  "Swimming",
  "Arts & Crafts",
  "arts and crafts",
  "Music",
  "Musik",
  "Bunk A",
  "Bunk B",
  "Ab",
  "Group 2A",
  "Caf\u00e9",
  "\u00c9clair",
  "Eagle",
  "Zip",
  "Art",
  "Climb",
  "Climbers",
  "Canoe",
  "Canoes"
];
const WORDS = [
  "Carpool",
  "Car Pool",
  "Flag",
  "Shabbat",
  "Oneg",
  "Archery",
  "Ropes",
  "Line-Up",
  "Gaga",
  "Snack Shack",
  "Bus",
  "All Camp Program"
];
const KINDS = ["fixed", "recurring", "activity"];
// Spellings of one name that differ only by an accent (whole, or a separate mark), by capitals, or
// by Hebrew vowel points: a sort that sees them is not a sort by the reading order.
const FAMILIES = [
  ["\u00c9clair", "Eclair", "E\u0301clair", "eclair", "ECLAIR", "Eagle"],
  ["Caf\u00e9", "Cafe", "Cafe\u0301", "CAF\u00c9", "cafe"],
  [
    "\u05e9\u05dc\u05d5\u05dd",
    "\u05e9\u05b8\u05c1\u05dc\u05d5\u05b9\u05dd",
    "\u05e9\u05dc\u05d5\u05dc"
  ],
  ["Swim", "swim", "SWIM", "Swimm", "Sw\u00efm"]
];
const PROGRAMS = ["", "Day Camp", "Teen|Travel", "Mini\\Camp", "day  camp"];
const FOCUS = ["Lunch", "Swim", "Flagpole", "Snack"];

function drawOf(seed) {
  const next = mulberry32(seed);
  const d = {
    f: next,
    chance: (p) => next() < p,
    below: (n) => Math.min(Math.floor(next() * n), n - 1),
    of: (list) => list[d.below(list.length)]
  };
  return d;
}

/** A name a camp might write. */
function name(r) {
  const base = r.chance(0.6) ? r.of(STEMS) : r.of(WORDS);
  let spaced;
  switch (r.below(8)) {
    case 0:
      spaced = ` ${base}\u00a0`;
      break;
    case 1:
      spaced = base.toUpperCase();
      break;
    case 2:
      spaced = `${base}\t`;
      break;
    default:
      spaced = base;
  }
  switch (r.below(6)) {
    case 0:
    case 1:
      return `${spaced} ${1 + r.below(12)}`;
    case 2:
      return `${spaced}${r.below(3)}`;
    case 3:
      return `${spaced} 0${r.below(10)}`;
    default:
      return spaced;
  }
}

/** A remembered question's key. */
function question(r) {
  switch (r.below(12)) {
    case 0:
    case 1:
    case 2:
    case 3:
    case 4: {
      const program = r.of(PROGRAMS);
      return program === "" && r.chance(0.5)
        ? `kind|${name(r)}`
        : `kind|${name(r)}|${program}`;
    }
    case 5:
      return `kin\\d|${name(r)}|${r.of(PROGRAMS)}`;
    case 6:
    case 7: {
      const fam = r.of(["activity", "place", "", "a\\|b"]);
      const pairs = [
        ["Swim", "Swimming"],
        ["Music", "Musik"],
        ["Art", "Arts"],
        ["Canoe", "Canoes"],
        ["Tenis", "Tennis"],
        ["Climb", "Climbers"],
        ["Art 1", "Art 2"],
        ["\u00c9clair", "Eclair"]
      ];
      let a;
      let b;
      if (r.chance(0.4)) {
        [a, b] = r.of(pairs);
      } else {
        a = name(r);
        b = name(r);
      }
      if (r.chance(0.2)) {
        b = a.toLowerCase();
      }
      return `similar|${fam}|x|y|${a}|${b}`;
    }
    case 8:
      return `list|${r.of([
        "Swim; Art",
        "Swim, Art",
        "Swim / Art",
        "Swim/Art",
        "Swim /Art",
        "Swim"
      ])}`;
    case 9:
      return `split|${r.of(["Bunk 1", "", "Teens"])}`;
    case 10: {
      const t = r.of(["numbered", "meal", "spelling", "list", "together"]);
      const a = r.of([
        "lunch",
        "meal",
        "snack",
        "activity|spelling",
        ";",
        "group",
        "meal|day camp"
      ]);
      return r.chance(0.2) ? `pattern|${t}` : `pattern|${t}|${a}`;
    }
    default:
      return r.of([
        "",
        "kind",
        "kind|",
        "similar|a",
        "x|y",
        "list|",
        "kind||Day Camp"
      ]);
  }
}

function answerFor(r, q, lean) {
  if (r.chance(0.08)) {
    return r.of([null, "", "fixed"]);
  }
  if (q.startsWith("kind") || q.startsWith("kin\\")) {
    return r.chance(0.75) ? lean : r.of(KINDS);
  }
  if (q.startsWith("similar")) {
    return r.of(["a", "a", "b", "different", "maybe"]);
  }
  if (q.startsWith("list")) {
    return r.of(["one", "one", "several", "x"]);
  }
  if (q.startsWith("split")) {
    return r.of(["split", "keep", "keep"]);
  }
  return r.of(KINDS);
}

/** A saved date or none. Only the shapes both engines read the same way (see the header). */
function date(r, imports) {
  if (r.chance(0.85)) {
    return r.of(imports);
  }
  return r.of([
    null,
    "",
    "bad",
    "2026-02-30",
    "2026-07-01",
    "2026-07-01T12:00:00+02:00",
    "2026-13-01",
    "2026-07-00"
  ]);
}

function truthyish(r) {
  return r.of([null, true, false, 1, 0, "", "y"]);
}

function focus(r) {
  return r.chance(0.5) ? r.of(FOCUS) : null;
}

function focused(r, f) {
  if (!f || !r.chance(0.6)) {
    return null;
  }
  return r.below(5) === 0
    ? `similar|activity|x|y|${f}|${f}s`
    : `kind|${f} ${1 + r.below(9)}|`;
}

/** A camp's remembered answers. */
function rows(r, f) {
  const imports = [];
  const count = 1 + r.below(4);
  for (let i = 0; i < count; i++) {
    imports.push(
      `2026-0${6 + r.below(3)}-${String(1 + i * 3).padStart(2, "0")}T1${r.below(3)}:00:00Z`
    );
  }
  const lean = r.of(KINDS);
  const shapes = ["name", "name", "", null, "list"];
  const n = r.below(26);
  const out = [];
  for (let i = 0; i < n; i++) {
    const fq = focused(r, f);
    const q = fq === null ? question(r) : fq;
    const steady = fq !== null;
    const row = {};
    row[r.chance(0.15) ? "question" : "key"] = q;
    row.answer = answerFor(r, q, lean);
    row.savedAt = date(r, imports);
    if (r.chance(0.3)) {
      row.fromLearned = truthyish(r);
    }
    if (r.chance(0.4)) {
      row.fromSuggestion = truthyish(r);
    }
    if (steady && r.chance(0.9)) {
      row.shape = "name";
    } else if (r.chance(0.7)) {
      row.shape = r.of(shapes);
    }
    if (r.chance(0.5)) {
      row.byYou = truthyish(r);
    }
    if (r.chance(0.7)) {
      row.byName = r.of(["Dana Levi", " Ari\u00a0Ben ", "", null]);
    }
    if (r.chance(0.7)) {
      row.answeredOn = date(r, imports);
    }
    if (r.chance(0.05)) {
      row.verdict = "old";
      row.name = "old name";
    }
    out.push(row);
  }
  return out;
}

/** An import's questions. */
function cards(r, f) {
  const n = r.below(10);
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = {};
    const fq = focused(r, f);
    let id;
    switch (r.below(12)) {
      case 0:
        id = null;
        break;
      case 2:
        id = "";
        break;
      default:
        id = fq !== null ? fq : question(r);
    }
    if (!r.chance(0.05)) {
      c.id = id;
    }
    const options = KINDS.filter(() => r.chance(0.8)).map((value) => ({
      value
    }));
    for (const extra of [
      { value: "a" },
      { value: "same" },
      { value: "different" },
      { value: "one" },
      { value: "several" },
      { value: "keep" },
      { value: "split" },
      {}
    ]) {
      if (r.chance(0.3)) {
        options.push(extra);
      }
    }
    if (!r.chance(0.05)) {
      c.options = options;
    }
    if (r.chance(0.7)) {
      const k = r.below(5);
      if (k === 0) {
        c.learn = 0;
      } else if (k === 1) {
        c.learn = { same: r.of(["a", "", null, "b"]) };
      } else {
        c.learn = {
          shape: r.of(["name", "name", "name", "list", ""]),
          same: r.of(["a", "b", ""])
        };
      }
    }
    if (r.chance(0.2)) {
      c.answer = truthyish(r);
    }
    out.push(c);
  }
  return out;
}

/** An object by card id: some cards' ids, with offers that are and are not there. */
function byIds(r, cardList, real) {
  const m =
    real && typeof real === "object" && !Array.isArray(real) ? { ...real } : {};
  for (const c of cardList) {
    if (r.chance(0.3)) {
      const key = c.id === undefined ? "undefined" : String(c.id);
      m[key] = r.of([
        { value: "fixed", from: "pattern" },
        { value: "a" },
        {},
        0,
        "",
        1,
        { value: null }
      ]);
    }
  }
  if (r.chance(0.3)) {
    m["gone|question"] = { value: "fixed" };
  }
  if (r.chance(0.1)) {
    m.undefined = { value: "fixed" };
  }
  return m;
}

function remember(r, cardList) {
  const out = cardList
    .filter((c) => typeof c.id === "string" && r.chance(0.7))
    .map((c) => {
      const e = { answer: r.of(["fixed", "a", "recurring", null]), extra: 1 };
      e.key = c.id;
      if (r.chance(0.1)) {
        delete e.answer;
      }
      return e;
    });
  return out;
}

function tryAnswer(request) {
  try {
    return answerOf(JSON.parse(JSON.stringify(request)));
  } catch {
    return undefined;
  }
}

/** One random request of this call. */
function requestOf(r, call) {
  const f = focus(r);
  switch (call) {
    case "patternTemplates": {
      const q = question(r);
      return {
        call,
        question: r.chance(0.05) ? null : q,
        answer: answerFor(r, q, "fixed")
      };
    }
    case "patterns":
      return { call, rows: rows(r, f) };
    case "patternSuggestions":
    case "autoAnswers": {
      const cs = cards(r, f);
      const remembered = {};
      for (const c of cs) {
        if (r.chance(0.15)) {
          remembered[c.id === undefined ? "undefined" : String(c.id)] = "fixed";
        }
      }
      const rs = rows(r, f);
      const undone = cs
        .filter(() => r.chance(0.15))
        .map((c) => c.id)
        .filter((id) => id !== undefined);
      return { call, cards: cs, rows: rs, remembered, undone };
    }
    case "builtInSuggestion": {
      const cs = cards(r, f);
      const card = cs.length ? cs[cs.length - 1] : null;
      if (card && r.chance(0.5)) {
        card.id = `kind|${name(r)}|`;
      }
      return { call, card };
    }
    case "withLearning":
    case "staleAuto":
    case "autoAppliedIn": {
      const cs = cards(r, f);
      const rs = rows(r, f);
      const realAuto = tryAnswer({ call: "autoAnswers", cards: cs, rows: rs });
      const realSuggestions = tryAnswer({
        call: "patternSuggestions",
        cards: cs,
        rows: rs
      });
      return {
        call,
        remember: remember(r, cs),
        cards: cs,
        suggestions: byIds(r, cs, realSuggestions),
        auto: byIds(r, cs, realAuto)
      };
    }
    case "whose": {
      const rs = rows(r, f);
      return { call, row: rs.length ? rs[0] : { key: question(r) } };
    }
    case "fromAnswers": {
      const family = r.of(FAMILIES);
      const rs = rows(r, f).map((row) => {
        row.name = r.chance(0.45) ? r.of(family) : name(r);
        return row;
      });
      return { call, supporters: rs };
    }
    default:
      throw new Error(`No pattern call ${call}`);
  }
}

/** The requests one seed makes: one of each call. */
export function requestsOf(seed) {
  const r = drawOf(seed);
  return CALLS.map((call) => requestOf(r, call));
}

/** Everything the random requests must reach, together. */
export const MUST_REACH = [
  "patternTemplates: numbered",
  "patternTemplates: meal",
  "patternTemplates: spelling",
  "patternTemplates: list",
  "patternTemplates: together",
  "patterns: numbered",
  "patterns: meal",
  "patterns: spelling",
  "patterns: list",
  "patterns: together",
  "band established",
  "band suggest",
  "band ask",
  "missing more_answers",
  "missing another_import",
  "missing explicit",
  "a shared shape",
  "a disagreeing answer",
  "no supporters",
  "a forgotten pattern beside patterns",
  "patternSuggestions: band established",
  "patternSuggestions: band suggest",
  "patternSuggestions: band knew",
  "autoAnswers: band established",
  "builtInSuggestion: a suggestion",
  "builtInSuggestion: none",
  "from: several people",
  "from: one person",
  "from: one person, with days",
  "from: and more",
  "autoAnswers: undone",
  "withLearning: shape",
  "withLearning: suggested",
  "withLearning: auto left out",
  "staleAuto: stale",
  "autoAppliedIn: saved",
  "whose: your",
  "whose: former",
  "fromAnswers: worded",
  "fromAnswers: names that differ only by capitals",
  "fromAnswers: names that differ only by an accent",
  "fromAnswers: names that differ only by Hebrew points"
];

/** Note what a request and its answer reached, into the set. */
export function reached(request, answer, got) {
  const call = request.call;
  const hit = (what) => got.add(what);
  const text = JSON.stringify(answer === undefined ? null : answer);
  if (call === "patternTemplates" || call === "patterns") {
    for (const t of ["numbered", "meal", "spelling", "list", "together"]) {
      if (text.includes(`"template":"${t}"`)) {
        hit(`${call}: ${t}`);
      }
    }
    for (const a of ["|spelling", "|ending", "|letter"]) {
      if (text.includes(a)) {
        hit(`${call}: alike ${a}`);
      }
    }
  }
  if (call === "patterns" && Array.isArray(answer)) {
    for (const p of answer) {
      hit(`band ${p.band}`);
      for (const m of (p.progress && p.progress.missing) || []) {
        hit(`missing ${m}`);
      }
      if (p.shape) {
        hit("a shared shape");
      }
      if (p.disagree > 0) {
        hit("a disagreeing answer");
      }
      if (Array.isArray(p.supporters) && p.supporters.length === 0) {
        hit("no supporters");
      }
    }
    if (
      request.rows.some(
        (x) => x && typeof x.key === "string" && x.key.startsWith("pattern|")
      ) &&
      answer.length > 0
    ) {
      hit("a forgotten pattern beside patterns");
    }
  }
  if (
    call === "patternSuggestions" ||
    call === "autoAnswers" ||
    call === "builtInSuggestion"
  ) {
    let list = [];
    if (call === "builtInSuggestion") {
      list = answer ? [answer] : [];
      hit(`builtInSuggestion: ${answer ? "a suggestion" : "none"}`);
    } else if (answer && typeof answer === "object") {
      list = Object.values(answer);
    }
    for (const s of list) {
      if (!s || typeof s !== "object") {
        continue;
      }
      hit(`${call}: band ${s.band}`);
      const from = typeof s.from === "string" ? s.from : "";
      if (from.startsWith("answers for")) {
        hit("from: several people");
      } else if (from.includes(" on ")) {
        hit("from: one person, with days");
      } else if (from.includes("answers for")) {
        hit("from: one person");
      }
      if (from.includes(" more")) {
        hit("from: and more");
      }
    }
    if (
      call === "autoAnswers" &&
      answer &&
      Object.keys(answer).length === 0 &&
      Array.isArray(request.undone) &&
      request.undone.length > 0
    ) {
      hit("autoAnswers: undone");
    }
  }
  if (call === "withLearning" && Array.isArray(answer)) {
    for (const e of answer) {
      if (e && e.shape !== undefined) {
        hit("withLearning: shape");
      }
      if (e && e.suggested !== undefined) {
        hit("withLearning: suggested");
      }
    }
    if (answer.length < request.remember.length) {
      hit("withLearning: auto left out");
    }
  }
  if (call === "staleAuto" && Array.isArray(answer) && answer.length) {
    hit("staleAuto: stale");
  }
  if (call === "autoAppliedIn" && Array.isArray(answer) && answer.length) {
    hit("autoAppliedIn: saved");
  }
  if (call === "whose" && typeof answer === "string") {
    if (answer === "your") {
      hit("whose: your");
    } else if (answer.startsWith("a former")) {
      hit("whose: former");
    }
  }
  if (call === "fromAnswers") {
    const shown = request.supporters.slice(0, 3).map((x) => x.name);
    const base = (n) =>
      n
        .normalize("NFD")
        .replace(/[\u0300-\u036f\u05b0-\u05c7]/g, "")
        .toLowerCase();
    for (let i = 0; i < shown.length; i++) {
      for (let j = i + 1; j < shown.length; j++) {
        const [a, b] = [shown[i], shown[j]];
        if (a === b) {
          continue;
        }
        if (a.toLowerCase() === b.toLowerCase()) {
          hit("fromAnswers: names that differ only by capitals");
        } else if (base(a) === base(b)) {
          hit(
            /[\u05b0-\u05c7]/.test(a + b)
              ? "fromAnswers: names that differ only by Hebrew points"
              : "fromAnswers: names that differ only by an accent"
          );
        }
      }
    }
  }
  if (
    call === "fromAnswers" &&
    typeof answer === "string" &&
    answer.includes("answers for")
  ) {
    hit("fromAnswers: worded");
  }
}
