/**
 * Seeded random requests to "What Shoresh has learned" (the rulebook's learnedScreen calls,
 * rulebook/js/learnedScreenCalls.js), for the differential that holds today's c/learned and the Rust
 * core's typed learned screen to the same answers (__tests__/learned-screen.test.js).
 *
 * Questions of every family (recorded ones and new ones built part by part, with escapes, blanks and
 * unknown families), answers of every shape, setups and camp
 * words from the recorded cases, and histories of events and remembered answers that tie in time,
 * repeat ids, undo, forget patterns and move patterns between bands. Each seed makes one request of
 * every call. core/engine/src/learned_screen/requests.rs draws the same kinds for the Rust
 * invariants; the two are written apart, so each seed means something else in each.
 *
 * Left out, because the core answers them differently on purpose (register 130, 113, 206) or
 * JavaScript stops on them: names every JavaScript object holds ("constructor", "__proto__",
 * "toString" as a name or a family), saved dates the JavaScript date parser reads in its own way, a
 * stored question that is not text, a person's name that is a list or an object, a learnedIsAnswer
 * with no row, and a null among the remembered answers. core/engine/src/learned_screen/requests.rs
 * still draws all of them.
 */
import { keyPart, keyParts } from "c/patterns";
import { mulberry32 } from "../../force-app/main/default/lwc/engine/random";
import { headingTemplates } from "../js/headings";

export const FAMILIES = [
  "kind",
  "similar",
  "spellings",
  "list",
  "change",
  "ampm",
  "tueThu",
  "dash",
  "programDay",
  "cross",
  "choiceName",
  "columns",
  "deleted",
  "guessed",
  "whoAdd",
  "program",
  "division",
  "whichGroup",
  "move",
  "week",
  "usualPlace",
  "split",
  "pattern",
  ""
];

const DATES = [
  "2026-07-01T12:00:00Z",
  "2026-07-08T12:00:00Z",
  "2026-07-15T09:30:00Z",
  "2026-07-15T09:30:00.000Z",
  "1970-01-01T00:00:00Z",
  "not a date"
];

const SCREENS = [...new Set(headingTemplates().map((h) => h[0]))];
const COLUMNS = headingTemplates();

const sorted = (set) => [...set].sort();

function walk(value, visit) {
  if (Array.isArray(value)) {
    value.forEach((x) => walk(x, visit));
  } else if (value && typeof value === "object") {
    for (const [k, x] of Object.entries(value)) {
      visit(k, x);
      walk(x, visit);
    }
  }
}

/** What the recorded cases hold, to draw from. */
export function poolsOf(cases) {
  const questions = new Set();
  const parts = new Set();
  const ids = new Set();
  const answers = [];
  const setups = [];
  const terms = [];
  for (const c of cases) {
    walk(c.ask, (k, v) => {
      if (k === "question" && typeof v === "string") {
        questions.add(v);
      } else if (
        k === "answer" &&
        !(v && typeof v === "object" && !Array.isArray(v))
      ) {
        answers.push(v);
      } else if (
        k === "setup" &&
        v &&
        typeof v === "object" &&
        !Array.isArray(v)
      ) {
        setups.push(v);
      } else if (k === "terms" && Array.isArray(v) && v.length) {
        terms.push(v);
      } else if (k === "name" && typeof v === "string") {
        parts.add(v);
      } else if (k === "id" && typeof v === "string") {
        ids.add(v);
      }
    });
  }
  for (const q of questions) {
    keyParts(q).forEach((p) => parts.add(p));
  }
  [
    "",
    "Lunch",
    "Lunch 2",
    "Swim 1",
    "Big  Field ",
    "\u00a0arts",
    "\u{1F600} Gaga",
    "\uff21rts",
    "a|b",
    "back\\slash",
    "the file's week",
    "Juniors",
    "x:y:Swim",
    "Monday-Friday",
    "7"
  ].forEach((p) => parts.add(p));
  return {
    questions: sorted(questions),
    parts: sorted(parts),
    ids: sorted(ids),
    answers,
    setups,
    terms
  };
}

/** The seeded draws one seed's requests are made with. */
class Draw {
  constructor(seed, pools) {
    this.r = mulberry32(seed);
    this.p = pools;
  }

  chance(p) {
    return this.r() < p;
  }

  below(n) {
    return Math.min(Math.floor(this.r() * n), Math.max(n - 1, 0));
  }

  pick(list) {
    return list[this.below(list.length)];
  }

  part() {
    return this.pick(this.p.parts);
  }

  /** A value of any shape, now and then, in place of a usual one. */
  odd() {
    return this.pick([null, 0, 3, 1.5, true, false, "", ["a", null], { x: 1 }]);
  }

  /** A family's own slot, or any part. */
  slot(family, i) {
    if (this.chance(0.4)) {
      return this.part();
    }
    switch (`${family}:${i}`) {
      case "change:1":
        return this.pick(["fixed", "recurring", "block", "runsIn", "days"]);
      case "change:2": {
        const id = this.pick(this.p.ids);
        return this.pick([id, "new:Swim", "a:b:Arts", ""]);
      }
      case "change:3": {
        const a = this.pick(this.p.ids);
        const b = this.pick(this.p.ids);
        return this.pick([`${a},${b}`, a, ""]);
      }
      case "columns:1":
        return this.pick([this.pick(SCREENS), "electives"]);
      case "deleted:1":
        return this.pick(["ProgramGroup", "Activity", "Location", "Division"]);
      case "guessed:5":
        return this.pick(["often", "who", "fits", "division", "name"]);
      case "cross:4":
        return this.pick([
          "name:Period 2",
          "540-600",
          "540-",
          "540-600?",
          "600-660",
          "720-780",
          "tb1",
          "1-2-3",
          "-5",
          "abc",
          "0-1439"
        ]);
      case "similar:1":
        return "activity";
      case "pattern:1":
        return this.pick(["numbered", "meal", "spelling", "list", "together"]);
      default:
        return this.part();
    }
  }

  question() {
    if (this.chance(0.4)) {
      return this.pick(this.p.questions);
    }
    const family = this.pick(FAMILIES);
    const n = this.below(8);
    const parts = [family];
    for (let i = 1; i <= n; i++) {
      const part = this.slot(family, i);
      parts.push(this.chance(0.8) ? keyPart(part) : part);
    }
    return parts.join("|");
  }

  answerFor(question) {
    if (this.chance(0.1)) {
      return this.odd();
    }
    if (this.chance(0.25)) {
      return this.pick(this.p.answers);
    }
    const parts = keyParts(question);
    const family = parts[0] || "";
    const screen = parts[1] || "";
    const columns = COLUMNS.filter((h) => h[0] === screen).map((h) => h[1]);
    switch (family) {
      case "kind":
        return this.pick(["fixed", "recurring", "activity", "other"]);
      case "similar":
        return this.pick(["a", "b", "different"]);
      case "spellings":
        return this.pick([parts[2] || "", "different"]);
      case "list":
        return this.pick(["one", "several", "add"]);
      case "change":
        return this.pick(["keep", "change"]);
      case "ampm":
        return this.pick(["morning", "evening"]);
      case "tueThu":
        return this.pick(["Tuesday", "Thursday"]);
      case "dash":
        return this.pick(["range", "list"]);
      case "programDay":
        return this.pick(["add", "drop"]);
      case "choiceName":
        return this.pick(["leave", "same|Arts", "same|", "new"]);
      case "columns":
        return columns.length && this.chance(0.7)
          ? this.pick(columns)
          : this.pick(["unused", "nothing"]);
      case "deleted":
        return "deleted";
      case "guessed":
        return this.pick([
          "2-3",
          "2-none",
          "1-1",
          "3-",
          "4",
          "everyone",
          "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
          "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
          "Junior Camp/Bunk 3|p1",
          "Junior Camp/|Bunk 3",
          "Edah A"
        ]);
      case "whoAdd":
        return this.pick([
          "group|Junior Camp|Edah A",
          "division|Junior Camp",
          "group"
        ]);
      case "program":
        return this.pick(["new", "keep"]);
      case "move":
        return this.pick(["move", "keep", "new"]);
      case "usualPlace":
        return this.pick(["none", "Field"]);
      default:
        return this.part();
    }
  }

  setup() {
    if (this.chance(0.4) || !this.p.setups.length) {
      return this.pick([null, {}, false]);
    }
    return this.pick(this.p.setups);
  }

  terms() {
    if (this.chance(0.4) || !this.p.terms.length) {
      return [];
    }
    return this.pick(this.p.terms);
  }

  /** Sometimes leaves a field out, else sets it. */
  put(o, k, v) {
    if (!this.chance(0.12)) {
      o[k] = v;
    }
  }

  who(o) {
    this.put(o, "byYou", this.pick([true, false, 1, null]));
    const byName = this.chance(0.7)
      ? this.pick(["Dana", "Avi", "", 0])
      : // Truthy and not text, and white space around and between words.
        this.pick([
          7,
          1.5,
          true,
          " ",
          "\t\n",
          "\u00a0",
          "  Dana  ",
          "Dana Levi",
          "\u00a0Avi\u2003Cohen"
        ]);
    this.put(o, "byName", byName);
    this.put(
      o,
      "answeredOn",
      this.pick(["2026-07-01", "2026-07-08", "2026-07-15", "", null])
    );
  }

  /** A question for a history: from a few the seed keeps, so they meet again. */
  historyQuestion(few) {
    return this.chance(0.85) ? this.pick(few) : this.question();
  }

  fewQuestions() {
    const names = ["Swim", "Lunch", "Golf", "Gaga"];
    const few = [];
    for (let i = 0; i < 2 + this.below(6); i++) {
      switch (this.below(7)) {
        case 0:
        case 1:
          few.push(`kind|${this.pick(names)} ${1 + this.below(4)}`);
          break;
        case 2:
          few.push(
            `kind|${this.pick(["Lunch", "Dinner", "Breakfast", "Snack"])}`
          );
          break;
        case 3:
        case 4:
        case 5:
          few.push(
            `pattern|${this.pick(["numbered", "meal"])}|${this.pick(["swim", "lunch", "golf", "meal", "gaga"])}`
          );
          break;
        default:
          few.push(this.question());
      }
    }
    return few;
  }

  record(few, ids, i) {
    const o = {};
    const q = this.historyQuestion(few);
    const a = this.chance(0.7)
      ? this.pick(["fixed", "fixed", "fixed", "recurring", "activity"])
      : this.answerFor(q);
    this.put(o, "question", q);
    this.put(o, "answer", a);
    this.put(
      o,
      "savedAt",
      this.chance(0.8)
        ? DATES[this.below(DATES.length)]
        : // Unparsable, or not text.
          this.pick([
            "",
            0,
            1782864000000,
            true,
            ["2026-07-01"],
            "2026-13-45",
            "2026-07-01T25:00:00Z",
            "2026-07-01T12:00:00+02:00"
          ])
    );
    this.who(o);
    this.put(
      o,
      "shape",
      this.chance(0.6) ? "s1" : this.pick([null, "", "s2", { a: 1 }])
    );
    this.put(o, "fromSuggestion", this.pick([true, false, null]));
    this.put(
      o,
      "id",
      this.chance(0.85) ? `x${String(i).padStart(2, "0")}` : this.pick(ids)
    );
    return o;
  }

  history() {
    const few = this.fewQuestions();
    const ids = ["a1", "a2", "a3", "", null, 7, "pattern:numbered:swim"];
    const events = [];
    for (let i = 0, n = this.below(20); i < n; i++) {
      const o = this.record(few, ids, i);
      this.put(
        o,
        "what",
        this.pick([
          "answered",
          "answered",
          "answered",
          "changed",
          "forgotten",
          "undone",
          "undone",
          "auto",
          "moved",
          5
        ])
      );
      this.put(
        o,
        "answerId",
        this.chance(0.5)
          ? `a:${typeof o.question === "string" ? o.question : ""}`
          : this.pick(ids)
      );
      if (this.chance(0.05)) {
        o.older = true;
      }
      events.push(o);
    }
    const answers = [];
    for (let i = 0, n = this.below(8); i < n; i++) {
      const o = this.record(few, ids, 50 + i);
      if (this.chance(0.5)) {
        o.id = `a:${typeof o.question === "string" ? o.question : ""}`;
      }
      this.put(o, "fromLearned", this.pick([true, false, null]));
      answers.push(o);
    }
    return {
      call: "learnedHistory",
      events,
      answers,
      terms: this.terms(),
      setup: this.setup()
    };
  }

  /** One request of every call. */
  requests() {
    const q = this.question();
    const a = this.answerFor(q);
    const describe = {
      call: "learnedDescribe",
      question: this.chance(0.05) ? this.odd() : q,
      answer: a,
      terms: this.terms(),
      setup: this.setup()
    };
    const few = this.fewQuestions();
    const row = this.record(few, ["r1"], 0);
    const rq = this.question();
    row.question = rq;
    this.put(row, "answer", this.answerFor(rq));
    const learnedRow = {
      call: "learnedRow",
      row,
      terms: this.terms(),
      setup: this.setup()
    };
    const rows = [];
    for (let i = 0, n = this.below(12); i < n; i++) {
      rows.push(this.record(few, ["r1"], i));
    }
    const patternRows = {
      call: "learnedPatternRows",
      rows,
      terms: this.terms()
    };
    const words = [
      "Lunch is a fixed activity",
      "Asks first",
      "Jul 8",
      "Suggested",
      "",
      5,
      null
    ];
    const line = {};
    for (const k of ["title", "how", "when", "flag"]) {
      this.put(line, k, this.pick(words));
    }
    const query = this.pick([
      "",
      "  ",
      "lunch",
      "LUNCH ",
      "jul",
      "x",
      5,
      null,
      "\u00a0fixed\u2003"
    ]);
    const matches = { call: "learnedMatches", row: line, query };
    const mq = this.question();
    const odd = this.odd();
    const marker = this.pick([
      mq,
      "pattern|numbered|swim",
      "pattern|",
      "Pattern|x",
      odd
    ]);
    const isAnswer = { call: "learnedIsAnswer", row: { question: marker } };
    const builtIn = { call: "learnedBuiltIn", terms: this.terms() };
    return [
      describe,
      learnedRow,
      patternRows,
      builtIn,
      matches,
      isAnswer,
      this.history()
    ];
  }
}

/** The requests one seed makes. Plain JSON: what the door is sent. */
export function requestsOf(seed, pools) {
  return JSON.parse(JSON.stringify(new Draw(seed, pools).requests()));
}

/** What a new answer reached: families asked, groups, line kinds, words of state, pattern bands. */
export function reached(request, answer, out) {
  const first = (s) => String(s).split(/[ (:]/)[0];
  switch (request.call) {
    case "learnedDescribe": {
      const family = keyParts(String(request.question ?? ""))[0] || "";
      if (FAMILIES.includes(family)) {
        out.add(`family:${family}`);
      }
      out.add(`group:${answer.group}`);
      out.add(`choices:${answer.choices.length}`);
      break;
    }
    case "learnedRow":
      out.add(`who:${first(answer.who)}`);
      break;
    case "learnedPatternRows":
      for (const p of answer) {
        out.add(`flag:${p.flag}`);
        out.add(`progress:${p.progress.split(" - ").pop()}`);
      }
      break;
    case "learnedMatches":
    case "learnedIsAnswer":
      out.add(`${request.call}:${answer}`);
      break;
    case "learnedHistory":
      for (const line of answer) {
        out.add(`kind:${line.kind}`);
        out.add(`how:${first(line.how)}`);
        if (line.patternNow !== undefined) {
          out.add("current:pattern");
        }
        if (line.answer !== undefined) {
          out.add("current:answer");
        }
      }
      break;
    default:
  }
}

/** What every run must reach. */
export const MUST_REACH = [
  ...FAMILIES.map((f) => `family:${f}`),
  ...[
    "classify",
    "split",
    "value",
    "other",
    "pref_columns",
    "pref_label",
    "deleted",
    "guessed"
  ].map((g) => `group:${g}`),
  ...[
    "answered",
    "changed",
    "forgotten",
    "undone",
    "auto",
    "suggested",
    "steady",
    "demoted"
  ].map((k) => `kind:${k}`),
  ...[
    "Set",
    "Undone",
    "Answered",
    "Deleted",
    "Guessed",
    "Can",
    "No",
    "Asks",
    "Auto-applied",
    "Became",
    "Demoted"
  ].map((h) => `how:${h}`),
  ...[
    "Steady: auto-applied where the name sits the same way; Undo in the import",
    "Steady: suggested every time",
    "Suggested",
    "Still asks"
  ].map((f) => `flag:${f}`),
  ...[
    "needs one more import",
    "needs one answer you picked yourself",
    "auto-applied where the name sits the same way",
    "suggested every time",
    "2 more agreeing answers to suggest again"
  ].map((p) => `progress:${p}`),
  "who:Answered",
  "who:Deleted",
  "who:Guessed",
  "current:answer",
  "current:pattern",
  "learnedMatches:true",
  "learnedMatches:false",
  "learnedIsAnswer:true",
  "learnedIsAnswer:false",
  "choices:0",
  "choices:2",
  "choices:3"
];

function patternRows(list) {
  return {
    call: "learnedPatternRows",
    terms: [],
    rows: list.map(([question, answer], i) => ({
      question,
      answer,
      savedAt: "2026-07-01T12:00:00Z",
      byYou: true,
      id: `r${i}`
    }))
  };
}

/**
 * Requests the random ones reach too rarely, each found by a machine-made mistake the random ones
 * missed. A save that undoes a forgotten pattern's marker while an older answer disagrees: the
 * pattern's band falls, but no demoted line (MEMO-4.1; the guard in the core's `patterns_after`).
 */
export const PINNED = [
  {
    call: "learnedHistory",
    terms: null,
    setup: null,
    events: [
      {},
      {
        question: "pattern|meal|meal",
        savedAt: "2026-07-15T09:30:00.000Z",
        what: "undone"
      },
      {
        answer: "activity",
        answerId: "a:kind|Lunch 3",
        question: "kind|Lunch 3",
        what: "undone"
      },
      { answer: "activity", question: "kind|Dinner", what: "answered" }
    ],
    answers: [
      {
        answer: "fixed",
        question: "kind|Lunch 3",
        savedAt: "2026-07-15T09:30:00.000Z"
      }
    ]
  },
  // Two similar names answered "same": the pattern says "The same name" (a machine-made mistake
  // only the old comparison caught).
  {
    call: "learnedPatternRows",
    terms: [],
    rows: [1, 2].map((i) => ({
      question: "similar|activity|x|y|Swim|swim",
      answer: "a",
      savedAt: "2026-07-01T12:00:00Z",
      byYou: true,
      id: `r${i}`
    }))
  },
  // verdict_words (core pattern_row.rs): similar names kept apart, lists read as one or as several
  patternRows([
    ["similar|activity|x|y|Swim|swim", "different"],
    ["similar|activity|x|y|Golf|golf", "different"]
  ]),
  patternRows([
    ["list|Swim, Golf", "one"],
    ["list|Arts, Crafts", "one"]
  ]),
  patternRows([
    ["list|Swim, Golf", "several"],
    ["list|Arts, Crafts", "several"]
  ]),
  // groups read as split, and (their own request) as one
  patternRows([
    ["split|Bunk 1", "split"],
    ["split|Bunk 2", "split"]
  ]),
  patternRows([
    ["split|Bunk 1", "keep"],
    ["split|Bunk 2", "keep"]
  ])
];
