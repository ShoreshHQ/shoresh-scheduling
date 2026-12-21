/**
 * Makes the rulebook's learned-answer cases (rulebook/cases/learned/cases.json; rulebook/README.md,
 * "A rules case"): asks, with replies from this file's reading of today's Apex (LearnedChoices,
 * LearnedAnswers.forgetPattern, ImportAnswers.keyOf and rememberEach, SetupGuessValues), which
 * LearnedCasesTest then holds Apex to. Run by `npm run rulebook:learned`, then
 * `npm run rulebook:apex`; never by CI.
 */
const fs = require("fs");
const crypto = require("crypto");
const out =
  process.argv[2] ||
  require("path").join(__dirname, "..", "cases", "learned", "cases.json");
const sha = (s) =>
  crypto.createHash("sha256").update(Buffer.from(s, "utf8")).digest("hex");
const SP = [
  9, 10, 11, 12, 13, 0x1c, 0x1d, 0x1e, 0x1f, 0x20, 0x1680, 0x2000, 0x2001,
  0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2008, 0x2009, 0x200a, 0x2028,
  0x2029, 0x205f, 0x3000
];
const javaSpace = (c) => SP.includes(c.codePointAt(0));
const isBlank = (v) => v == null || [...v].every(javaSpace);
const part = (v) =>
  v == null ? "" : v.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
const BY = {
  kind: ["fixed", "recurring", "activity"],
  similar: ["a", "b", "different"],
  ampm: ["morning", "evening"],
  tueThu: ["Tuesday", "Thursday"],
  dash: ["range", "list"],
  programDay: ["add", "drop"],
  list: ["one", "several"]
};
// MEMO-4.4. A similar pair with one name the camp's is offered what the screen offers
// (c/learned kinds.js similar): the "same" it has now ("a", else "b") and "different".
function allowed(q, current, names) {
  const fam = isBlank(q) ? "" : q.split("|")[0];
  if (fam === "similar" && names === "oneIsCamps")
    return [current === "a" ? "a" : "b", "different"];
  if (fam.toLowerCase() === "change")
    return q.startsWith("change|block|") ? null : ["keep", "change"];
  return Object.prototype.hasOwnProperty.call(BY, fam) ? BY[fam] : null;
}
const NOT = "That isn't a pattern Shoresh knows.";
const T = ["numbered", "meal", "spelling", "list", "together"];
function reply(ask) {
  switch (ask.call) {
    case "learnedAllows": {
      const c = allowed(ask.question, ask.current, ask.names);
      return {
        answer: { allowed: !!c && ask.answer != null && c.includes(ask.answer) }
      };
    }
    case "forgetPattern":
      if (
        !T.includes(ask.template) ||
        isBlank(ask.antecedent) ||
        ask.antecedent.length > 1000
      )
        return {
          failure: { kind: "refused", problem: { says: "notAPattern" } }
        };
      return {
        answer: {
          question: `pattern|${part(ask.template)}|${part(ask.antecedent)}`
        }
      };
    case "answerKey":
      return { answer: { key: `${ask.campId}:${sha(ask.question)}` } };
    case "answersRemember": {
      const rows = new Map(
        ask.saved.map((r) => [r.question, { answer: r.answer, kept: true }])
      );
      const given = new Map();
      for (const [q, a] of ask.answers) given.set(q, a.slice(0, 255));
      for (const [q, a] of given) {
        const r = rows.get(q);
        if (!r || r.answer !== a) rows.set(q, { answer: a, kept: false });
      }
      const qs = [...rows.keys()].sort();
      return {
        answer: {
          answers: qs.map((q) => ({
            question: q,
            answer: rows.get(q).answer,
            kept: rows.get(q).kept
          }))
        }
      };
    }
    case "guessOften": {
      const w = (n) => (n == null ? "" : String(Math.trunc(n)));
      return {
        answer: { value: `${w(ask.min)}-${ask.noMax ? "none" : w(ask.max)}` }
      };
    }
    case "guessWho": {
      if (!ask.targets.length) return { answer: { value: "everyone" } };
      const j = [...ask.targets].sort().join("|");
      return { answer: { value: j.length <= 255 ? j : "sha256:" + sha(j) } };
    }
    case "guessTarget":
      return {
        answer: {
          value: `${ask.program ?? ""}/${ask.name ?? ""}`.toLowerCase()
        }
      };
    case "guessPeriods":
      return {
        answer: {
          value: ask.times
            .map((t) => `${t.weekday ?? ""}/${t.block ?? "null"}`.toLowerCase())
            .sort()
            .join("|")
        }
      };
    case "guessOf": {
      const q = ask.question;
      if (q == null || !q.startsWith("guessed|"))
        return { answer: { guess: null } };
      const parts = q.split("|");
      while (parts.length && parts[parts.length - 1] === "") parts.pop();
      if (parts.length < 7 || !ask.record) return { answer: { guess: null } };
      const field = parts[parts.length - 2];
      const FIELDS = {
        Activity: ["often", "who"],
        Location: ["fits"],
        Group: ["division"],
        LinkedChoice: ["periods"]
      };
      const ok = (FIELDS[ask.record.kind] || []).includes(field);
      return { answer: { guess: ok ? `${ask.record.id}|${field}` : null } };
    }
    case "keyPart":
      return { answer: { value: part(ask.value) } };
  }
  throw new Error(ask.call);
}
const C = [];
const add = (prefix, name, protocol, ask) => {
  const n = C.filter((c) => c.id.startsWith(prefix)).length + 1;
  const c = {
    id: `${prefix}-${String(n).padStart(3, "0")}`,
    name,
    protocol,
    ask,
    reply: reply(ask)
  };
  if (c.reply.failure) c.says = NOT;
  C.push(c);
};
// current and names (neither, oneIsCamps) are asked only of a similar pair's cases.
const A = (name, question, answer, current, names) =>
  add("allows", name, ["MEMO-4.4"], {
    call: "learnedAllows",
    question,
    ...(names === undefined ? {} : { current, names }),
    answer
  });
A("A kind question may be changed to another kind", "kind|Lunch", "fixed");
A("Capitals count in the answer", "kind|Lunch", "Fixed");
A("A kind question takes no other family's answer", "kind|Lunch", "keep");
A("A remembered change may be kept or changed", "change|activity|Swim", "keep");
A(
  "A time block's change can only be forgotten",
  "change|block|Swim A",
  "change"
);
A("Capitals count in a time block's family", "change|Block|Swim A", "keep");
A(
  "A question answered with a name can only be forgotten",
  "program|Junior Camp",
  "Junior Camp"
);
A(
  "A guessed value can only be forgotten",
  "guessed|s1|Activity||Swim|often|a1",
  "2-3"
);
A(
  "A deleted item can only be forgotten",
  "deleted|Activity||Riflery",
  "deleted"
);
A("Capitals count in the family", "Kind|Lunch", "fixed");
A("A family with nothing after it is still its family", "kind", "recurring");
A("A blank question has no answers", "   ", "fixed");
A("No question has no answers", null, "fixed");
A("No answer is never allowed", "kind|Lunch", null);
A(
  "Similar names, neither the camp's: the other spelling",
  "similar|Archery|Archary",
  "b",
  "a",
  "neither"
);
A("Similar names: different", "similar|Archery|Archary", "different");
A("Morning or evening", "ampm|7:00", "evening");
A("Tuesday or Thursday, in their capitals", "tueThu|Tu", "Tuesday");
A("Tuesday or Thursday, not in other capitals", "tueThu|Tu", "tuesday");
A("A dash: range or list", "dash|1-3", "range");
A("A program day: add or drop", "programDay|Sunday", "drop");
A("A list: one or several", "list|Swim, Art", "several");
A(
  "The change family ignores capitals, as Apex == does",
  "Change|activity|Swim",
  "keep"
);
A(
  "A time block's change in other capitals can be kept or changed (startsWith counts capitals)",
  "CHANGE|block|A",
  "keep"
);
const SIM = "similar|Archery|Archary";
A("Similar names, neither the camp's: the same one", SIM, "a", "b", "neither");
A(
  "Similar names, neither the camp's: different",
  SIM,
  "different",
  "a",
  "neither"
);
A(
  'Similar names, one the camp\'s: its own "same" (a)',
  SIM,
  "a",
  "a",
  "oneIsCamps"
);
A(
  "Similar names, one the camp's: not the other \"same\" (the screen doesn't offer it)",
  SIM,
  "b",
  "a",
  "oneIsCamps"
);
A(
  'Similar names, one the camp\'s: its own "same" (b)',
  SIM,
  "b",
  "b",
  "oneIsCamps"
);
A(
  'Similar names, one the camp\'s: not the other "same" when it is b',
  SIM,
  "a",
  "b",
  "oneIsCamps"
);
A(
  "Similar names, one the camp's: different, from a",
  SIM,
  "different",
  "a",
  "oneIsCamps"
);
A(
  "Similar names, one the camp's: different, from b",
  SIM,
  "different",
  "b",
  "oneIsCamps"
);
A(
  'Similar names, one the camp\'s: an answer that is neither a nor "a" is read as b',
  SIM,
  "b",
  "different",
  "oneIsCamps"
);
A(
  "Similar names, one the camp's: no answer now reads as b, so not a",
  SIM,
  "a",
  null,
  "oneIsCamps"
);
A(
  "Similar names, one the camp's: capitals count in a",
  SIM,
  "A",
  "a",
  "oneIsCamps"
);
A(
  "Similar names, one the camp's: capitals count in the answer now (A reads as b)",
  SIM,
  "b",
  "A",
  "oneIsCamps"
);
A(
  "Another family ignores the camp's name",
  "kind|Lunch",
  "fixed",
  "a",
  "oneIsCamps"
);
const F = (name, template, antecedent) =>
  add("pattern", name, ["MEMO-4.5", "MEMO-3.1"], {
    call: "forgetPattern",
    template,
    antecedent
  });
F("A numbered pattern's marker", "numbered", "Lunch");
F("Each part of the marker is escaped", "together", "Swim|Art\\Craft");
F("A meal pattern with a white space Java doesn't count as blank", "meal", " ");
F("The longest antecedent kept", "spelling", "x".repeat(1000));
F("A template off the menu is refused", "colour", "Lunch");
F("A template in other capitals is refused", "Meal", "Lunch");
F("No template is refused", null, "Lunch");
F("A blank antecedent is refused", "list", " \t");
F("An empty antecedent is refused", "list", "");
F("No antecedent is refused", "list", null);
F("An antecedent longer than 1,000 is refused", "spelling", "x".repeat(1001));
const K = (name, question) =>
  add("key", name, ["MEMO-2.1"], {
    call: "answerKey",
    campId: "camp1",
    question
  });
K("An answer's key is its camp and the question's digest", "kind|Lunch");
K("The digest is of the question's UTF-8", "kind|Café ☕ \u{1F3D5}");
K("Capitals give another key", "kind|lunch");
const R = (name, saved, answers) =>
  add("remember", name, ["MEMO-2.1"], {
    call: "answersRemember",
    saved,
    answers
  });
R("A new answer is added", [], [["kind|Lunch", "fixed"]]);
R(
  "The same answer again is left, with who gave it and when",
  [{ question: "kind|Lunch", answer: "fixed" }],
  [["kind|Lunch", "fixed"]]
);
R(
  "Another answer replaces it",
  [{ question: "kind|Lunch", answer: "fixed" }],
  [["kind|Lunch", "activity"]]
);
R(
  "An answer in other capitals replaces it",
  [{ question: "kind|Lunch", answer: "fixed" }],
  [["kind|Lunch", "Fixed"]]
);
R(
  "A question in other capitals is another question",
  [{ question: "kind|Lunch", answer: "fixed" }],
  [["kind|lunch", "fixed"]]
);
R(
  "A later answer to the same question wins",
  [{ question: "kind|Lunch", answer: "activity" }],
  [
    ["kind|Lunch", "fixed"],
    ["kind|Lunch", "activity"]
  ]
);
R(
  "A question not given is left",
  [
    { question: "kind|Lunch", answer: "fixed" },
    { question: "kind|Swim", answer: "activity" }
  ],
  [["kind|Swim", "recurring"]]
);
R("A long answer is cut to 255", [], [["program|Long", "y".repeat(300)]]);
R(
  "A long answer cut to what is saved is the same answer",
  [{ question: "program|Long", answer: "y".repeat(255) }],
  [["program|Long", "y".repeat(300)]]
);
R(
  "Nothing given leaves every answer",
  [{ question: "kind|Lunch", answer: "fixed" }],
  []
);
R(
  "Answers are listed by question, capitals first",
  [{ question: "kind|swim", answer: "fixed" }],
  [
    ["kind|Swim", "activity"],
    ["ampm|7:00", "morning"]
  ]
);
R(
  "A saved answer of none is replaced by any answer given",
  [
    { question: "kind|Lunch", answer: null },
    { question: "kind|Swim", answer: null }
  ],
  [["kind|Lunch", "fixed"]]
);
const G = (prefix, name, ask) => add(prefix, name, ["MEMO-8.1"], ask);
G("often", "Times a week, fewest and most", {
  call: "guessOften",
  min: 2,
  max: 3,
  noMax: false
});
G("often", "Times a week with no most set", {
  call: "guessOften",
  min: 2,
  max: null,
  noMax: false
});
G("often", "Times a week with no weekly maximum", {
  call: "guessOften",
  min: 2,
  max: 5,
  noMax: true
});
G("often", "Times a week with neither set", {
  call: "guessOften",
  min: null,
  max: null,
  noMax: false
});
G("often", "Times a week keep their whole part", {
  call: "guessOften",
  min: 2.7,
  max: 3.2,
  noMax: false
});
G("who", "No target is everyone", { call: "guessWho", targets: [] });
G("who", "Targets in order", {
  call: "guessWho",
  targets: ["summit/bunk 2", "base/bunk 1"]
});
G("who", "Targets sort by code unit", {
  call: "guessWho",
  targets: ["b/x", "B/x", "a/y"]
});
G("who", "A who list of 255 is kept as it is", {
  call: "guessWho",
  targets: ["p/" + "a".repeat(126), "p/" + "b".repeat(124)]
});
G("who", "A who list longer than 255 is kept as its digest", {
  call: "guessWho",
  targets: ["p/" + "a".repeat(126), "p/" + "b".repeat(125)]
});
G("target", "A group by its program, lower case", {
  call: "guessTarget",
  program: "Summit",
  name: "Bunk 2"
});
G("target", "No program", {
  call: "guessTarget",
  program: null,
  name: "Bunk 2"
});
G("target", "Lower case beyond English letters", {
  call: "guessTarget",
  program: "ÉTÉ",
  name: "X"
});
G("periods", "A linked choice's periods, lower case and sorted", {
  call: "guessPeriods",
  times: [
    { weekday: "Tuesday", block: "Swim A" },
    { weekday: "Monday", block: "Art" }
  ]
});
G("periods", "A period with no weekday", {
  call: "guessPeriods",
  times: [
    { weekday: null, block: "Art" },
    { weekday: "Monday", block: "Art" }
  ]
});
G("periods", "A period whose time block has no name", {
  call: "guessPeriods",
  times: [{ weekday: "Monday", block: null }]
});
G("part", "A bar in a name is escaped", { call: "keyPart", value: "Swim|Art" });
G("part", "A backslash in a name is escaped", {
  call: "keyPart",
  value: "Arts\\Crafts"
});
G("part", "No name is nothing", { call: "keyPart", value: null });
const Q = (name, question, record) =>
  add("guess", name, ["MEMO-8.1"], { call: "guessOf", question, record });
Q(
  "Times a week guessed for an activity",
  "guessed|s1|Activity||Swim|often|a1",
  { id: "a1", kind: "Activity" }
);
Q("Who can do an activity, guessed", "guessed|s1|Activity||Swim|who|a1", {
  id: "a1",
  kind: "Activity"
});
Q("How many groups fit a place, guessed", "guessed|s1|Location||Pool|fits|l1", {
  id: "l1",
  kind: "Location"
});
Q(
  "A group's division, guessed",
  "guessed|s1|Group|Junior Camp|Bunk 1|division|g1",
  { id: "g1", kind: "Group" }
);
Q(
  "A linked choice's periods, guessed",
  "guessed|s1|LinkedChoice|Set A|Swim + Art|periods|k1",
  { id: "k1", kind: "LinkedChoice" }
);
Q(
  "A field the record's kind can't have guessed",
  "guessed|s1|Activity||Swim|fits|a1",
  { id: "a1", kind: "Activity" }
);
Q("A field in other capitals", "guessed|s1|Activity||Swim|Often|a1", {
  id: "a1",
  kind: "Activity"
});
Q("A record of a kind with no guesses", "guessed|s1|Camp||Maple|often|c1", {
  id: "c1",
  kind: "Camp"
});
Q(
  "A last part that names no record",
  "guessed|s1|Activity||Swim|often|nope",
  null
);
Q("Fewer than seven parts", "guessed|s1|Activity|Swim|often|a1", {
  id: "a1",
  kind: "Activity"
});
Q(
  "Empty parts at the end are dropped",
  "guessed|s1|Activity||Swim|often|a1||",
  { id: "a1", kind: "Activity" }
);
Q(
  "An escaped bar in a name still splits",
  "guessed|s1|Activity||Swim\\|Art|often|a1",
  { id: "a1", kind: "Activity" }
);
Q("Not a guess's question", "kind|Lunch", null);
Q("No question", null, null);
fs.writeFileSync(
  out,
  '{"area":"learned",\n"cases":[\n' +
    C.map((c) => JSON.stringify(c)).join(",\n") +
    "\n]}\n"
);
console.log(C.length);
