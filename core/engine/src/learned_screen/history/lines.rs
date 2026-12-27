//! The history's lines: what each says (`howOf`), and `finish`: newest first, each question's and
//! pattern's newest line, and the rows that act on what is now.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use crate::js::{compare_text, num, truthy};
use crate::order::sort_by;
use crate::patterns::{self, patterns_of, short_date};
use crate::terms::Terms;

use super::super::answer_row::{Answer, learned_row};
use super::super::describe::Group;
use super::super::pattern_row::{Pattern, pattern_row};
use super::super::spell::Spell;
use super::events::{StoredAnswer, key, order_key};

/// What a line tells: an event's kind, or a pattern's step.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum LineKind {
    Answered,
    Changed,
    Forgotten,
    Undone,
    Auto,
    Suggested,
    Steady,
    Demoted,
}

impl LineKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Answered => "answered",
            Self::Changed => "changed",
            Self::Forgotten => "forgotten",
            Self::Undone => "undone",
            Self::Auto => "auto",
            Self::Suggested => "suggested",
            Self::Steady => "steady",
            Self::Demoted => "demoted",
        }
    }
}

/// `heldBy`: what holds now, in words.
fn held_by(row: &Answer, group: Group) -> String {
    match group {
        Group::Deleted => format!("Deleted by {}", row.who.words()),
        Group::Guessed => "Guessed in an import".into(),
        Group::Classify
        | Group::Split
        | Group::Value
        | Group::Other
        | Group::PrefColumns
        | Group::PrefLabel => {
            if row.who.by_you {
                "Answered as before".into()
            } else {
                format!("Answered as before \u{b7} {}", row.who.words())
            }
        }
    }
}

/// `howOf`: a line's state, in words; `group` none for a pattern's line; `count` the agreeing
/// answers for a pattern's step.
pub(super) fn how_of(kind: LineKind, row: &Answer, group: Option<Group>, count: usize) -> String {
    match (kind, group) {
        (LineKind::Changed, Some(g)) if !matches!(g, Group::Deleted | Group::Guessed) => {
            format!("Set by {}", row.who.words())
        }
        (LineKind::Answered | LineKind::Changed | LineKind::Undone, None) => {
            format!("Undone by {}", row.who.words())
        }
        (LineKind::Answered | LineKind::Changed | LineKind::Undone, Some(g)) => held_by(row, g),
        (LineKind::Forgotten, Some(Group::Deleted)) => "Can come back".into(),
        (LineKind::Forgotten, Some(Group::Guessed)) => "No longer guessed".into(),
        (LineKind::Forgotten, _) => "Asks first".into(),
        (LineKind::Auto, _) => format!(
            "Auto-applied in the {} import",
            short_date(row.answered_on.as_ref())
        ),
        (LineKind::Suggested, _) => format!("Became Suggested (after {count} answers)"),
        (LineKind::Steady, _) => format!("Became Steady (after {count} answers)"),
        (LineKind::Demoted, _) => "Demoted (an answer disagreed)".into(),
    }
}

/// What a line shows now, when it acts on what is now.
#[derive(Debug, Clone)]
enum Current {
    /// The answer as it is remembered now.
    Answer(Value),
    /// The pattern as it is now.
    Pattern(Value),
}

/// One line of the history.
#[derive(Debug, Clone)]
pub(super) struct Line {
    pub key: String,
    pub kind: LineKind,
    pub when: String,
    pub time: f64,
    pub question: Option<Value>,
    pub title: String,
    pub how: String,
    /// The answer it acts on; none on a pattern's step.
    pub answer_id: Option<Value>,
    pub pattern: Option<String>,
    pub group: Option<Group>,
    /// A pattern's step: its template and antecedent.
    pub derived: Option<(String, String)>,
    current: Option<Current>,
}

impl Line {
    pub fn new(
        key: String,
        kind: LineKind,
        when: String,
        time: f64,
        title: String,
        how: String,
    ) -> Self {
        Self {
            key,
            kind,
            when,
            time,
            question: None,
            title,
            how,
            answer_id: None,
            pattern: None,
            group: None,
            derived: None,
            current: None,
        }
    }

    fn to_json(&self) -> Value {
        let mut f = Map::new();
        f.insert("key".into(), json!(self.key));
        f.insert("kind".into(), json!(self.kind.as_str()));
        f.insert("when".into(), json!(self.when));
        f.insert("time".into(), num(self.time));
        if let Some(q) = &self.question {
            f.insert("question".into(), q.clone());
        }
        f.insert("title".into(), json!(self.title));
        f.insert("how".into(), json!(self.how));
        if let Some(id) = &self.answer_id {
            f.insert("answerId".into(), id.clone());
        }
        if let Some(p) = &self.pattern {
            f.insert("pattern".into(), json!(p));
        }
        if let Some(g) = self.group {
            f.insert("group".into(), json!(g.as_str()));
        }
        if let Some((template, antecedent)) = &self.derived {
            f.insert("template".into(), json!(template));
            f.insert("antecedent".into(), json!(antecedent));
            f.insert("derived".into(), json!(true));
        }
        match &self.current {
            Some(Current::Answer(row)) => {
                f.insert("current".into(), json!(true));
                f.insert("answer".into(), row.clone());
            }
            Some(Current::Pattern(row)) => {
                f.insert("current".into(), json!(true));
                f.insert("patternNow".into(), row.clone());
            }
            None => {}
        }
        Value::Object(f)
    }

    /// The line's question or pattern, as a key (none: a line of its own).
    fn what_key(&self) -> Option<String> {
        match &self.pattern {
            Some(p) if !p.is_empty() => Some(key(Some(&json!(p)))),
            _ => truthy(self.question.as_ref()).then(|| key(self.question.as_ref())),
        }
    }
}

/// `finish`: the lines newest first (a pattern's step before the event, then by title, then as
/// made), one per question and per pattern, its newest; the newest line of each answer and
/// pattern that is still there shows it as it is now.
pub(super) fn finish(
    lines: Vec<Line>,
    answers: &[StoredAnswer],
    remembered: &[patterns::Answer<'_>],
    t: &Terms,
    spell: &Spell,
) -> Vec<Value> {
    let mut indexed: Vec<(usize, Line)> = lines.into_iter().enumerate().collect();
    sort_by(&mut indexed, |(i, a), (j, b)| {
        order_key(b.time)
            .total_cmp(&order_key(a.time))
            .then_with(|| u8::from(a.derived.is_none()).cmp(&u8::from(b.derived.is_none())))
            .then_with(|| compare_text(&a.title, &b.title))
            .then_with(|| i.cmp(j))
    });
    let mut kept: HashSet<String> = HashSet::new();
    let mut sorted: Vec<Line> = Vec::new();
    for (_, line) in indexed {
        if let Some(k) = line.what_key()
            && !kept.insert(k)
        {
            continue;
        }
        sorted.push(line);
    }
    let live: HashMap<String, &Answer> = answers
        .iter()
        .filter(|a| !a.event.marker)
        .map(|a| (key(a.event.answer_id.as_ref()), &a.event.row.answer))
        .collect();
    let groups = patterns_of(remembered);
    let patterns: HashMap<String, Pattern<'_, '_, '_>> = groups
        .iter()
        .map(Pattern::of)
        .map(|p| (key(Some(&json!(p.id()))), p))
        .collect();
    let mut seen: HashSet<String> = HashSet::new();
    for line in &mut sorted {
        let acts = matches!(
            line.kind,
            LineKind::Answered | LineKind::Changed | LineKind::Undone
        );
        let answer_key = key(line.answer_id.as_ref());
        if acts && let Some(a) = live.get(&answer_key) {
            if seen.insert(answer_key) {
                line.current = Some(Current::Answer(learned_row(a, t, spell).to_json()));
            }
            continue;
        }
        if line.derived.is_some() {
            let pattern_key = key(line.pattern.as_ref().map(|p| json!(p)).as_ref());
            if let Some(p) = patterns.get(&pattern_key)
                && seen.insert(pattern_key)
            {
                line.current = Some(Current::Pattern(pattern_row(p, t).to_json()));
            }
        }
    }
    sorted.iter().map(Line::to_json).collect()
}
