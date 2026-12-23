//! `describe` (`kinds.js`): one remembered question and its answer in camp words. The question's
//! key is split into its parts, each part spelled as the camp writes it now, and the family
//! ([`super::families`]) says what the question is; then the answer and each choice get their
//! words.

use serde_json::{Value, json};

use crate::patterns::key_parts;
use crate::terms::Terms;

use super::families::family_kind;
use super::spell::Spell;

/// Where a remembered question sits on the screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Group {
    Classify,
    Split,
    Value,
    Other,
    PrefColumns,
    PrefLabel,
    Deleted,
    Guessed,
}

impl Group {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Classify => "classify",
            Self::Split => "split",
            Self::Value => "value",
            Self::Other => "other",
            Self::PrefColumns => "pref_columns",
            Self::PrefLabel => "pref_label",
            Self::Deleted => "deleted",
            Self::Guessed => "guessed",
        }
    }
}

/// After Forget, what happens next time.
pub(super) const ASKS_AGAIN: &str = "Shoresh will ask this question again.";
pub(super) const COMES_BACK: &str = "It can come back next import.";
pub(super) const NO_LONGER_GUESSED: &str = "It's no longer marked Guessed.";

/// Words for answers no family gives its own (`PLAIN`).
const PLAIN: [(&str, &str); 4] = [
    ("add", "Added"),
    ("new", "Added as new"),
    ("keep", "Kept as it is"),
    ("leave", "Left out"),
];

/// What one remembered question is, before its answer's words: its family's reading.
pub(super) struct Kind {
    pub group: Group,
    pub name: Option<String>,
    /// Each answer's words, by answer.
    pub words: Vec<(String, String)>,
    /// The answers the screen offers, in order.
    pub choices: Vec<String>,
    pub forgotten: &'static str,
}

impl Kind {
    pub fn new(group: Group, name: Option<String>, words: Vec<(String, String)>) -> Self {
        Self {
            group,
            name,
            words,
            choices: Vec::new(),
            forgotten: ASKS_AGAIN,
        }
    }

    /// Offers these answers.
    pub fn offering(mut self, choices: &[&str]) -> Self {
        self.choices = choices.iter().map(|c| (*c).to_string()).collect();
        self
    }

    /// Offers every answer it has words for.
    pub fn offering_all(mut self) -> Self {
        self.choices = self.words.iter().map(|(key, _)| key.clone()).collect();
        self
    }

    /// The answer's words: the family's own, else the plain ones.
    fn word(&self, value: &str) -> Option<String> {
        self.words
            .iter()
            .find(|(key, _)| key == value)
            .map(|(_, w)| w.clone())
            .or_else(|| {
                PLAIN
                    .iter()
                    .find(|(key, _)| *key == value)
                    .map(|(_, w)| (*w).to_string())
            })
    }
}

/// Answer words from pairs.
pub(super) fn words(pairs: &[(&str, String)]) -> Vec<(String, String)> {
    pairs
        .iter()
        .map(|(k, v)| ((*k).to_string(), v.clone()))
        .collect()
}

/// Sets one answer's words, in place if it has some.
pub(super) fn set_word(list: &mut Vec<(String, String)>, key: &str, value: String) {
    match list.iter_mut().find(|(k, _)| k == key) {
        Some(e) => e.1 = value,
        None => list.push((key.to_string(), value)),
    }
}

/// One answer the screen offers.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Choice {
    pub value: String,
    pub label: String,
}

/// One remembered answer in camp words.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Described {
    pub group: Group,
    pub name: String,
    pub answer: String,
    pub choices: Vec<Choice>,
    pub forgotten: &'static str,
}

impl Described {
    /// `{ group, name, answer, choices: [{ value, label }], forgotten }`.
    pub fn to_json(&self) -> Value {
        json!({
            "group": self.group.as_str(),
            "name": self.name,
            "answer": self.answer,
            "choices": choices_json(&self.choices),
            "forgotten": self.forgotten,
        })
    }
}

/// The choices as the screen reads them.
pub(crate) fn choices_json(choices: &[Choice]) -> Value {
    choices
        .iter()
        .map(|c| json!({ "value": c.value, "label": c.label }))
        .collect()
}

/// `describe`: the question's key and its answer, as text.
pub(crate) fn describe(key: &str, answer: &str, t: &Terms, spell: &Spell) -> Described {
    let mut parts = key_parts(key).into_iter();
    let family = parts.next().unwrap_or_default();
    let rest: Vec<String> = parts.collect();
    // The two names of a similar pair are the question itself; runs-in names by Id.
    let raw =
        family == "similar" || family == "spellings" || rest.first().is_some_and(|r| r == "runsIn");
    let mut p = vec![family];
    p.extend(
        rest.iter()
            .map(|r| if raw { r.clone() } else { spell.spell(r) }),
    );
    let k = family_kind(&p, answer, t, spell);
    let name = k
        .name
        .clone()
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| p.join(", "));
    Described {
        group: k.group,
        name,
        answer: k.word(answer).unwrap_or_else(|| answer.to_string()),
        choices: k
            .choices
            .iter()
            .map(|value| Choice {
                value: value.clone(),
                label: k.word(value).unwrap_or_else(|| value.clone()),
            })
            .collect(),
        forgotten: k.forgotten,
    }
}
