//! Seeded random requests to the typed learned screen, and what it must keep on any of them
//! (convention point 5: they stand on their own, apart from any other copy of the screen). The
//! requests are of every call: questions of every family (recorded ones and new ones built part by
//! part, with escapes, blanks, unknown families and names every JavaScript object holds), answers of
//! every shape, setups and camp words from the recorded cases, and histories of events and
//! remembered answers that tie in time, repeat ids, undo, forget patterns and move patterns between
//! bands. The tests: the random requests reach every family, every kind of history line and every
//! pattern band; and the invariants below. Today's JavaScript is held to the same answers on
//! requests drawn the same way by `rulebook/differential/learnedRequests.js`.
//!
//! `DIFF_SEEDS` sets how many random seeds (2,000 by default), `DIFF_FROM` the first seed. Each
//! seed makes one request of every call.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss
)]

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use serde_json::{Value, json};

use crate::canonical::canonical;
use crate::headings::HEADINGS;
use crate::patterns::{key_part, key_parts};
use crate::random::Mulberry32;

/// Every call: (name, ask).
type Ask = fn(&Value) -> Value;
pub(super) const CALLS: [(&str, Ask); 7] = [
    ("learnedDescribe", super::ask_describe),
    ("learnedRow", super::ask_row),
    ("learnedPatternRows", super::ask_pattern_rows),
    ("learnedBuiltIn", super::ask_built_in),
    ("learnedMatches", super::ask_matches),
    ("learnedIsAnswer", super::ask_is_answer),
    ("learnedHistory", super::ask_history),
];

pub(super) fn recorded() -> Vec<(String, Value)> {
    let path =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../rulebook/cases/learnedScreen/cases.json");
    let doc: Value = serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
    doc["cases"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| (c["id"].as_str().unwrap().to_owned(), c["ask"].clone()))
        .collect()
}

/// What the recorded cases hold, to draw from.
pub(super) struct Pools {
    questions: Vec<String>,
    answers: Vec<Value>,
    setups: Vec<Value>,
    terms: Vec<Value>,
    parts: Vec<String>,
    ids: Vec<String>,
}

fn walk<'v>(v: &'v Value, out: &mut Vec<(&'v str, &'v Value)>) {
    match v {
        Value::Object(m) => {
            for (k, x) in m {
                out.push((k, x));
                walk(x, out);
            }
        }
        Value::Array(a) => a.iter().for_each(|x| walk(x, out)),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => {}
    }
}

pub(super) fn pools(cases: &[(String, Value)]) -> Pools {
    let mut p = Pools {
        questions: Vec::new(),
        answers: Vec::new(),
        setups: Vec::new(),
        terms: Vec::new(),
        parts: Vec::new(),
        ids: Vec::new(),
    };
    for (_, ask) in cases {
        let mut all = Vec::new();
        walk(ask, &mut all);
        for (k, v) in all {
            match (k, v) {
                ("question", Value::String(q)) => p.questions.push(q.clone()),
                ("answer", a) if !a.is_object() => p.answers.push(a.clone()),
                ("setup", s) if s.is_object() => p.setups.push(s.clone()),
                ("terms", t) if t.as_array().is_some_and(|a| !a.is_empty()) => {
                    p.terms.push(t.clone());
                }
                ("name", Value::String(n)) => p.parts.push(n.clone()),
                ("id", Value::String(i)) => p.ids.push(i.clone()),
                _ => {}
            }
        }
    }
    for q in p.questions.clone() {
        p.parts.extend(key_parts(&q));
    }
    p.parts.extend(
        [
            "",
            "constructor",
            "__proto__",
            "Lunch",
            "Lunch 2",
            "Swim 1",
            "Big  Field ",
            "\u{a0}arts",
            "😀 Gaga",
            "Ａrts",
            "a|b",
            "back\\slash",
            "the file's week",
            "Juniors",
            "x:y:Swim",
            "Monday-Friday",
            "7",
        ]
        .map(String::from),
    );
    for v in [&mut p.questions, &mut p.parts, &mut p.ids] {
        v.sort();
        v.dedup();
    }
    p
}

/// The seeded draws a random request is made with.
pub(super) struct Draw<'p> {
    pub(super) r: Mulberry32,
    pub(super) p: &'p Pools,
}

pub(super) const FAMILIES: [&str; 25] = [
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
    "toString",
    "",
];

const DATES: [&str; 6] = [
    "2026-07-01T12:00:00Z",
    "2026-07-08T12:00:00Z",
    "2026-07-15T09:30:00Z",
    "2026-07-15T09:30:00.000Z",
    "1970-01-01T00:00:00Z",
    "not a date",
];

impl Draw<'_> {
    fn f(&mut self) -> f64 {
        self.r.next_draw()
    }
    fn chance(&mut self, p: f64) -> bool {
        self.f() < p
    }
    fn below(&mut self, n: usize) -> usize {
        ((self.f() * n as f64) as usize).min(n.saturating_sub(1))
    }
    fn pick<T: Clone>(&mut self, list: &[T]) -> T {
        list[self.below(list.len())].clone()
    }
    fn s(&mut self, list: &[&str]) -> String {
        self.pick(list).to_string()
    }
    fn part(&mut self) -> String {
        self.pick(&self.p.parts)
    }

    /// A value of any shape, now and then, in place of a usual one.
    fn odd(&mut self) -> Value {
        self.pick(&[
            Value::Null,
            json!(0),
            json!(3),
            json!(1.5),
            json!(true),
            json!(false),
            json!(""),
            json!(["a", null]),
            json!({ "x": 1 }),
        ])
    }

    /// A family's own slot, or any part.
    fn slot(&mut self, family: &str, i: usize) -> String {
        if self.chance(0.4) {
            return self.part();
        }
        let screens: Vec<&str> = HEADINGS.iter().map(|h| h.0).collect();
        match (family, i) {
            ("change", 1) => self.s(&["fixed", "recurring", "block", "runsIn", "days"]),
            ("change", 2) => {
                let id = self.pick(&self.p.ids);
                self.pick(&[id, "new:Swim".into(), "a:b:Arts".into(), String::new()])
            }
            ("change", 3) => {
                let (a, b) = (self.pick(&self.p.ids), self.pick(&self.p.ids));
                self.pick(&[format!("{a},{b}"), a, String::new()])
            }
            ("columns", 1) => {
                let s = self.pick(&screens);
                self.pick(&[s.to_string(), "electives".into()])
            }
            ("deleted", 1) => self.s(&["ProgramGroup", "Activity", "Location", "Division"]),
            ("guessed", 5) => self.s(&["often", "who", "fits", "division", "name"]),
            ("cross", 4) => self.s(&[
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
                "0-1439",
            ]),
            ("similar", 1) => "activity".into(),
            ("pattern", 1) => self.s(&["numbered", "meal", "spelling", "list", "together"]),
            _ => self.part(),
        }
    }

    fn question(&mut self) -> String {
        if self.chance(0.4) {
            return self.pick(&self.p.questions);
        }
        let family = self.s(&FAMILIES);
        let n = self.below(8);
        let mut parts = vec![family.clone()];
        for i in 1..=n {
            let part = self.slot(&family, i);
            parts.push(if self.chance(0.8) {
                key_part(&part)
            } else {
                part
            });
        }
        parts.join("|")
    }

    fn answer_for(&mut self, question: &str) -> Value {
        if self.chance(0.1) {
            return self.odd();
        }
        if self.chance(0.25) {
            return self.pick(&self.p.answers);
        }
        let parts = key_parts(question);
        let family = parts.first().cloned().unwrap_or_default();
        let screen = parts.get(1).cloned().unwrap_or_default();
        let columns: Vec<&str> = HEADINGS
            .iter()
            .filter(|h| h.0 == screen)
            .map(|h| h.1)
            .collect();
        let s: String = match family.as_str() {
            "kind" => self.s(&["fixed", "recurring", "activity", "other"]),
            "similar" => self.s(&["a", "b", "different"]),
            "spellings" => {
                let some = parts.get(2).cloned().unwrap_or_default();
                self.pick(&[some, "different".into()])
            }
            "list" => self.s(&["one", "several", "add"]),
            "change" => self.s(&["keep", "change"]),
            "ampm" => self.s(&["morning", "evening"]),
            "tueThu" => self.s(&["Tuesday", "Thursday"]),
            "dash" => self.s(&["range", "list"]),
            "programDay" => self.s(&["add", "drop"]),
            "choiceName" => self.s(&["leave", "same|Arts", "same|", "new"]),
            "columns" if !columns.is_empty() && self.chance(0.7) => self.pick(&columns).into(),
            "columns" => self.s(&["unused", "nothing"]),
            "deleted" => "deleted".into(),
            "guessed" => self.s(&[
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
                "Edah A",
            ]),
            "whoAdd" => self.s(&["group|Junior Camp|Edah A", "division|Junior Camp", "group"]),
            "program" => self.s(&["new", "keep"]),
            "move" => self.s(&["move", "keep", "new"]),
            "usualPlace" => self.s(&["none", "Field"]),
            _ => self.part(),
        };
        json!(s)
    }

    fn setup(&mut self) -> Value {
        if self.chance(0.4) || self.p.setups.is_empty() {
            return self.pick(&[Value::Null, json!({}), json!(false)]);
        }
        self.pick(&self.p.setups)
    }

    fn terms(&mut self) -> Value {
        if self.chance(0.4) || self.p.terms.is_empty() {
            return json!([]);
        }
        self.pick(&self.p.terms)
    }

    /// Sometimes leaves a field out, else sets it.
    fn put(&mut self, o: &mut serde_json::Map<String, Value>, k: &str, v: Value) {
        if !self.chance(0.12) {
            o.insert(k.into(), v);
        }
    }

    fn who(&mut self, o: &mut serde_json::Map<String, Value>) {
        let by_you = self.pick(&[json!(true), json!(false), json!(1), Value::Null]);
        self.put(o, "byYou", by_you);
        let by_name = if self.chance(0.7) {
            self.pick(&[json!("Dana"), json!("Avi"), json!(""), json!(0)])
        } else {
            // Truthy and not text, and white space around and between words.
            self.pick(&[
                json!(7),
                json!(1.5),
                json!(true),
                json!([1, 2]),
                json!({ "a": 1 }),
                json!(" "),
                json!("\t\n"),
                json!("\u{a0}"),
                json!("  Dana  "),
                json!("Dana Levi"),
                json!("\u{a0}Avi\u{2003}Cohen"),
            ])
        };
        self.put(o, "byName", by_name);
        let on = self.pick(&[
            json!("2026-07-01"),
            json!("2026-07-08"),
            json!("2026-7-1"),
            json!(""),
            Value::Null,
        ]);
        self.put(o, "answeredOn", on);
    }

    /// A question for a history: from a few the seed keeps, so they meet again.
    fn history_question(&mut self, few: &[String]) -> String {
        if self.chance(0.85) {
            self.pick(few)
        } else {
            self.question()
        }
    }

    fn few_questions(&mut self) -> Vec<String> {
        let names = ["Swim", "Lunch", "Golf", "Gaga"];
        let mut few = Vec::new();
        for _ in 0..(2 + self.below(6)) {
            let q = match self.below(7) {
                0 | 1 => format!("kind|{} {}", self.s(&names), 1 + self.below(4)),
                2 => format!(
                    "kind|{}",
                    self.s(&["Lunch", "Dinner", "Breakfast", "Snack"])
                ),
                3..=5 => format!(
                    "pattern|{}|{}",
                    self.s(&["numbered", "meal"]),
                    self.s(&["swim", "lunch", "golf", "meal", "gaga"])
                ),
                _ => self.question(),
            };
            few.push(q);
        }
        few
    }

    fn record(
        &mut self,
        few: &[String],
        ids: &[Value],
        i: usize,
    ) -> serde_json::Map<String, Value> {
        let mut o = serde_json::Map::new();
        let q = self.history_question(few);
        let a = if self.chance(0.7) {
            json!(self.s(&["fixed", "fixed", "fixed", "recurring", "activity"]))
        } else {
            self.answer_for(&q)
        };
        let q = if self.chance(0.05) {
            self.odd()
        } else {
            json!(q)
        };
        self.put(&mut o, "question", q);
        self.put(&mut o, "answer", a);
        let saved = if self.chance(0.8) {
            json!(DATES[self.below(DATES.len())])
        } else {
            // Unparsable, or not text.
            self.pick(&[
                json!(""),
                json!(0),
                json!(1_782_864_000_000_i64),
                json!(true),
                json!(["2026-07-01"]),
                json!("2026-13-45"),
                json!("2026-07-01T25:00:00Z"),
                json!(" 2026-07-01"),
                json!("2026-07-01 12:00"),
            ])
        };
        self.put(&mut o, "savedAt", saved);
        self.who(&mut o);
        let shape = if self.chance(0.6) {
            json!("s1")
        } else {
            self.pick(&[Value::Null, json!(""), json!("s2"), json!({ "a": 1 })])
        };
        self.put(&mut o, "shape", shape);
        let from = self.pick(&[json!(true), json!(false), Value::Null]);
        self.put(&mut o, "fromSuggestion", from);
        let id = if self.chance(0.85) {
            json!(format!("x{i:02}"))
        } else {
            self.pick(ids)
        };
        self.put(&mut o, "id", id);
        o
    }

    fn history(&mut self) -> Value {
        let few = self.few_questions();
        let ids = [
            json!("a1"),
            json!("a2"),
            json!("a3"),
            json!(""),
            Value::Null,
            json!(7),
            json!("pattern:numbered:swim"),
        ];
        let mut events = Vec::new();
        for i in 0..self.below(20) {
            let mut o = self.record(&few, &ids, i);
            let what = self.pick(&[
                json!("answered"),
                json!("answered"),
                json!("answered"),
                json!("changed"),
                json!("forgotten"),
                json!("undone"),
                json!("undone"),
                json!("auto"),
                json!("moved"),
                json!(5),
            ]);
            self.put(&mut o, "what", what);
            let answer_id = if self.chance(0.5) {
                json!(format!(
                    "a:{}",
                    o.get("question").and_then(Value::as_str).unwrap_or("")
                ))
            } else {
                self.pick(&ids)
            };
            self.put(&mut o, "answerId", answer_id);
            if self.chance(0.05) {
                o.insert("older".into(), json!(true));
            }
            events.push(Value::Object(o));
        }
        let mut answers = Vec::new();
        for i in 0..self.below(8) {
            let mut o = self.record(&few, &ids, 50 + i);
            if self.chance(0.5) {
                let q = o.get("question").and_then(Value::as_str).unwrap_or("");
                o.insert("id".into(), json!(format!("a:{q}")));
            }
            let learned = self.pick(&[json!(true), json!(false), Value::Null]);
            self.put(&mut o, "fromLearned", learned);
            answers.push(Value::Object(o));
        }
        if self.chance(0.03) {
            answers.push(self.odd());
        }
        json!({
            "call": "learnedHistory",
            "events": events,
            "answers": answers,
            "terms": self.terms(),
            "setup": self.setup(),
        })
    }

    pub(super) fn requests(&mut self) -> Vec<Value> {
        let q = self.question();
        let a = self.answer_for(&q);
        let q = if self.chance(0.05) {
            self.odd()
        } else {
            json!(q)
        };
        let describe = json!({
            "call": "learnedDescribe", "question": q, "answer": a,
            "terms": self.terms(), "setup": self.setup(),
        });
        let few = self.few_questions();
        let mut row = self.record(&few, &[json!("r1")], 0);
        let q = self.question();
        row.insert("question".into(), json!(q));
        let a = self.answer_for(&q);
        self.put(&mut row, "answer", a);
        let row = json!({
            "call": "learnedRow", "row": row, "terms": self.terms(), "setup": self.setup(),
        });
        let mut rows = Vec::new();
        for i in 0..self.below(12) {
            rows.push(Value::Object(self.record(&few, &[json!("r1")], i)));
        }
        let pattern_rows =
            json!({ "call": "learnedPatternRows", "rows": rows, "terms": self.terms() });
        let words = [
            json!("Lunch is a fixed activity"),
            json!("Asks first"),
            json!("Jul 8"),
            json!("Suggested"),
            json!(""),
            json!(5),
            Value::Null,
        ];
        let mut line = serde_json::Map::new();
        for k in ["title", "how", "when", "flag"] {
            let w = self.pick(&words);
            self.put(&mut line, k, w);
        }
        let query = self.pick(&[
            json!(""),
            json!("  "),
            json!("lunch"),
            json!("LUNCH "),
            json!("jul"),
            json!("x"),
            json!(5),
            Value::Null,
            json!("\u{a0}fixed\u{2003}"),
        ]);
        let matches = json!({ "call": "learnedMatches", "row": line, "query": query });
        let (q, odd) = (self.question(), self.odd());
        let marker = self.pick(&[
            json!(q),
            json!("pattern|numbered|swim"),
            json!("pattern|"),
            json!("Pattern|x"),
            odd,
        ]);
        let is_answer = if self.chance(0.1) {
            json!({ "call": "learnedIsAnswer" })
        } else {
            json!({ "call": "learnedIsAnswer", "row": { "question": marker } })
        };
        let built_in = json!({ "call": "learnedBuiltIn", "terms": self.terms() });
        vec![
            describe,
            row,
            pattern_rows,
            built_in,
            matches,
            is_answer,
            self.history(),
        ]
    }
}

/// What a new answer reached: families asked, groups, line kinds, words of state, pattern bands.
pub(super) fn reached(request: &Value, answer: &Value, out: &mut BTreeSet<String>) {
    let call = request["call"].as_str().unwrap();
    let first = |s: &str| s.split([' ', '(', ':']).next().unwrap_or("").to_string();
    match call {
        "learnedDescribe" => {
            let family = key_parts(request["question"].as_str().unwrap_or(""))
                .first()
                .cloned()
                .unwrap_or_default();
            if FAMILIES.contains(&family.as_str()) {
                out.insert(format!("family:{family}"));
            }
            out.insert(format!("group:{}", answer["group"].as_str().unwrap()));
            out.insert(format!(
                "choices:{}",
                answer["choices"].as_array().unwrap().len()
            ));
        }
        "learnedRow" => {
            out.insert(format!("who:{}", first(answer["who"].as_str().unwrap())));
        }
        "learnedPatternRows" => {
            for p in answer.as_array().unwrap() {
                out.insert(format!("flag:{}", p["flag"].as_str().unwrap()));
                let progress = p["progress"].as_str().unwrap();
                out.insert(format!(
                    "progress:{}",
                    progress.rsplit(" - ").next().unwrap_or("")
                ));
            }
        }
        "learnedMatches" | "learnedIsAnswer" => {
            out.insert(format!("{call}:{answer}"));
        }
        "learnedHistory" => {
            for line in answer.as_array().unwrap() {
                out.insert(format!("kind:{}", line["kind"].as_str().unwrap()));
                out.insert(format!("how:{}", first(line["how"].as_str().unwrap())));
                if line.get("patternNow").is_some() {
                    out.insert("current:pattern".into());
                }
                if line.get("answer").is_some() {
                    out.insert("current:answer".into());
                }
            }
        }
        _ => {}
    }
}

/// What every run must reach.
pub(super) fn must_reach() -> Vec<String> {
    let mut all: Vec<String> = FAMILIES.iter().map(|f| format!("family:{f}")).collect();
    for g in [
        "classify",
        "split",
        "value",
        "other",
        "pref_columns",
        "pref_label",
        "deleted",
        "guessed",
    ] {
        all.push(format!("group:{g}"));
    }
    for k in [
        "answered",
        "changed",
        "forgotten",
        "undone",
        "auto",
        "suggested",
        "steady",
        "demoted",
    ] {
        all.push(format!("kind:{k}"));
    }
    for h in [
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
        "Demoted",
    ] {
        all.push(format!("how:{h}"));
    }
    for f in [
        "Steady: auto-applied where the name sits the same way; Undo in the import",
        "Steady: suggested every time",
        "Suggested",
        "Still asks",
    ] {
        all.push(format!("flag:{f}"));
    }
    for p in [
        "needs one more import",
        "needs one answer you picked yourself",
        "auto-applied where the name sits the same way",
        "suggested every time",
        "2 more agreeing answers to suggest again",
    ] {
        all.push(format!("progress:{p}"));
    }
    all.extend(
        [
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
            "choices:3",
        ]
        .map(String::from),
    );
    all
}

#[test]
fn random_requests_reach_every_rule() {
    let cases = recorded();
    let p = pools(&cases);
    let (seeds, from) = seeds();
    let mut got = BTreeSet::new();
    for seed in from..from + seeds {
        let mut d = Draw {
            r: Mulberry32::new(seed),
            p: &p,
        };
        for request in d.requests() {
            let answer = ask_of(&request);
            reached(&request, &answer, &mut got);
        }
    }
    let missing: Vec<String> = must_reach()
        .into_iter()
        .filter(|m| !got.contains(m))
        .collect();
    assert!(missing.is_empty(), "never reached: {missing:?}");
}

/// How many seeds (`DIFF_SEEDS`) from which (`DIFF_FROM`).
pub(super) fn seeds() -> (u32, u32) {
    let get = |name: &str, default: u32| {
        std::env::var(name)
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(default)
    };
    (get("DIFF_SEEDS", 2000), get("DIFF_FROM", 1))
}

/// The typed screen's answer to a request.
pub(super) fn ask_of(request: &Value) -> Value {
    let name = request["call"].as_str().unwrap();
    let (_, ask) = CALLS.iter().find(|c| c.0 == name).unwrap();
    ask(request)
}

/// Invariants on the typed screen's own answers, on the same random requests.
#[test]
fn invariants() {
    let cases = recorded();
    let p = pools(&cases);
    for seed in 1..400 {
        let mut d = Draw {
            r: Mulberry32::new(seed),
            p: &p,
        };
        for request in d.requests() {
            let name = request["call"].as_str().unwrap();
            let answer = ask_of(&request);
            // Same request, same answer.
            assert_eq!(
                canonical(&answer),
                canonical(&ask_of(&request)),
                "seed {seed}"
            );
            match name {
                "learnedDescribe" => {
                    let forgotten = answer["forgotten"].as_str().unwrap();
                    assert!(
                        [
                            super::describe::ASKS_AGAIN,
                            super::describe::COMES_BACK,
                            super::describe::NO_LONGER_GUESSED
                        ]
                        .contains(&forgotten)
                    );
                }
                "learnedPatternRows" => {
                    for row in answer.as_array().unwrap() {
                        assert!(row["meter"].as_u64().unwrap() <= 3, "seed {seed}");
                    }
                }
                "learnedMatches" => {
                    let q = &request["query"];
                    if !crate::js::truthy(Some(q))
                        || q.as_str().is_some_and(|s| s.trim().is_empty())
                    {
                        assert_eq!(answer, json!(true), "seed {seed}");
                    }
                }
                "learnedHistory" => history_invariants(seed, &answer),
                _ => {}
            }
        }
    }
}

fn history_invariants(seed: u32, answer: &Value) {
    let lines = answer.as_array().unwrap();
    let mut whats = BTreeSet::new();
    let mut currents = BTreeSet::new();
    let mut last = f64::INFINITY;
    for line in lines {
        // Newest first.
        let time = line["time"].as_f64().unwrap();
        assert!(time <= last, "seed {seed}: lines out of time order");
        last = time;
        // One line per question and per pattern.
        let what = line
            .get("pattern")
            .filter(|p| p.as_str().is_some_and(|s| !s.is_empty()))
            .or_else(|| line.get("question"))
            .filter(|q| crate::js::truthy(Some(q)));
        if let Some(what) = what {
            assert!(
                whats.insert(canonical(what)),
                "seed {seed}: two lines for {what}"
            );
        }
        // What is now shows once, on an answer's line or a pattern's step.
        if let Some(row) = line.get("answer") {
            let kind = line["kind"].as_str().unwrap();
            assert!(
                ["answered", "changed", "undone"].contains(&kind),
                "seed {seed}"
            );
            assert!(currents.insert(canonical(&line["answerId"])), "seed {seed}");
            assert!(row.is_object());
        }
        if line.get("patternNow").is_some() {
            assert_eq!(line["derived"], json!(true), "seed {seed}");
            assert!(currents.insert(canonical(&line["pattern"])), "seed {seed}");
        }
    }
}

/// A request the random ones reach too rarely (found by a machine-made mistake they missed): a
/// save that undoes a forgotten pattern's marker while an older answer disagrees. The pattern's
/// band falls, but no demoted line (MEMO-4.1; the guard in `patterns_after`).
#[test]
fn a_save_that_undoes_a_marker_demotes_nothing() {
    let marker_save = json!({
        "call": "learnedHistory", "terms": null, "setup": null,
        "events": [
            {},
            { "question": "pattern|meal|meal", "savedAt": "2026-07-15T09:30:00.000Z", "what": "undone" },
            { "answer": "activity", "answerId": "a:kind|Lunch 3", "question": "kind|Lunch 3", "what": "undone" },
            { "answer": "activity", "question": "kind|Dinner", "what": "answered" },
        ],
        "answers": [
            { "answer": "fixed", "question": "kind|Lunch 3", "savedAt": "2026-07-15T09:30:00.000Z" },
        ],
    });
    let n = canonical(&ask_of(&marker_save));
    assert!(!n.contains("demoted"), "{n}");
}

/// Two similar names answered "same" make a pattern that says "The same name" (the same request as
/// the second of `PINNED` in `rulebook/differential/learnedRequests.js`, which today's JavaScript
/// answers the same way). Found by a machine-made mistake only the old copy's comparison caught.
#[test]
fn a_pattern_of_similar_names_answered_same_says_so() {
    let rows: Vec<Value> = [1, 2]
        .iter()
        .map(|i| {
            json!({
                "question": "similar|activity|x|y|Swim|swim", "answer": "a",
                "savedAt": "2026-07-01T12:00:00Z", "byYou": true, "id": format!("r{i}"),
            })
        })
        .collect();
    let answer = canonical(&ask_of(
        &json!({ "call": "learnedPatternRows", "terms": [], "rows": rows }),
    ));
    assert!(
        answer.contains("\"title\":\"The same name: “Swim” / “swim” and “Swim” / “swim”\""),
        "{answer}"
    );
}

/// What the core answers where JavaScript stops with an error or reads a name off its own
/// objects, pinned by exact answers (register 130): `rulebook/differential` leaves these requests
/// out, so nothing else holds them once the JavaScript goes.
#[test]
fn answers_where_javascript_stops_or_reads_its_own_objects() {
    let describe = |question: &str, answer: &str| {
        ask_of(&json!({
            "call": "learnedDescribe", "question": question, "answer": answer,
            "terms": [], "setup": null,
        }))
    };
    // A "program" key with no list of programs is named by its parts.
    let a = describe("program", "new");
    assert_eq!(
        (a["name"].as_str(), a["answer"].as_str()),
        (Some("program"), Some("A new program")),
        "{a}"
    );
    // A "change|runsIn" key missing its item, or its weeks.
    let a = describe("change|runsIn", "keep");
    assert_eq!(a["name"].as_str(), Some("An item, weeks it runs in"), "{a}");
    let a = describe("change|runsIn|a:b", "keep");
    assert_eq!(a["name"].as_str(), Some("b, weeks it runs in"), "{a}");
    // A name every JavaScript object holds is read as any other name.
    let a = describe("constructor|x", "a");
    assert_eq!(
        (a["group"].as_str(), a["name"].as_str()),
        (Some("other"), Some("x")),
        "{a}"
    );
    let a = describe("kind|x", "constructor");
    assert_eq!(a["answer"].as_str(), Some("constructor"), "{a}");
}

/// Names that make a pattern of lists, of similar names kept apart and of groups: the same
/// requests as the last five of `PINNED` in `rulebook/differential/learnedRequests.js`, which
/// today's JavaScript answers the same way.
#[test]
fn patterns_of_lists_similar_names_and_groups_say_what_they_are() {
    let titles = |list: &[(&str, &str)]| {
        let rows: Vec<Value> = list
            .iter()
            .enumerate()
            .map(|(i, (q, a))| {
                json!({
                    "question": q, "answer": a, "savedAt": "2026-07-01T12:00:00Z",
                    "byYou": true, "id": format!("r{i}"),
                })
            })
            .collect();
        let answer = ask_of(&json!({ "call": "learnedPatternRows", "terms": [], "rows": rows }));
        answer
            .as_array()
            .unwrap()
            .iter()
            .map(|p| p["title"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    assert_eq!(
        titles(&[
            ("similar|activity|x|y|Swim|swim", "different"),
            ("similar|activity|x|y|Golf|golf", "different"),
        ]),
        ["Different names: “Golf” / “golf” and “Swim” / “swim”"]
    );
    assert_eq!(
        titles(&[("list|Swim, Golf", "one"), ("list|Arts, Crafts", "one")]),
        ["Kept as one activity: Arts, Crafts and Swim, Golf"]
    );
    assert_eq!(
        titles(&[
            ("list|Swim, Golf", "several"),
            ("list|Arts, Crafts", "several")
        ]),
        ["Split into choices: Arts, Crafts and Swim, Golf"]
    );
    assert_eq!(
        titles(&[("split|Bunk 1", "split"), ("split|Bunk 2", "split")]),
        ["Split into its groups: Bunk 1 and Bunk 2"]
    );
    assert_eq!(
        titles(&[("split|Bunk 1", "keep"), ("split|Bunk 2", "keep")]),
        ["Kept as one group: Bunk 1 and Bunk 2"]
    );
}
