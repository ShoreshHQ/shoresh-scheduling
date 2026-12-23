//! `evaluate`: how far a pattern has come (MEMO-3.2, MEMO-4.1): its band, what is still missing,
//! and the one shape its answers share (MEMO-3.3).

use serde_json::Value;

use super::groups::{Group, Instance};

/// The bar (`LEARNING_BAR`): three answers, from two imports, one picked without a suggestion.
pub const BAR_INSTANCES: usize = 3;
const BAR_IMPORTS: usize = 2;
const BAR_EXPLICIT: usize = 1;

/// How far a pattern has come, in that order: it asks, it suggests, or it is steady.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Band {
    /// Not yet two agreeing answers.
    Ask,
    /// Agreeing, short of the bar.
    Suggest,
    /// Steady: past the bar.
    Established,
}

impl Band {
    /// The band as the screens write it.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Established => "established",
            Self::Suggest => "suggest",
            Self::Ask => "ask",
        }
    }
}

/// What a pattern is still missing to be steady.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Missing {
    /// Fewer than three agreeing answers.
    MoreAnswers,
    /// Answers from fewer than two imports.
    AnotherImport,
    /// No answer picked without a suggestion.
    Explicit,
}

impl Missing {
    /// The word the screens read.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::MoreAnswers => "more_answers",
            Self::AnotherImport => "another_import",
            Self::Explicit => "explicit",
        }
    }
}

/// A pattern's evaluation.
pub struct Evaluation<'g, 'b, 'a> {
    /// Its band.
    pub band: Band,
    /// What its newest answer says.
    pub verdict: &'static str,
    /// How many answers say the same, and how many don't.
    pub agree: usize,
    /// How many answers say otherwise.
    pub disagree: usize,
    /// The newest answers, as long as they agree: whole imports at a time.
    pub supporters: &'g [Instance<'b, 'a>],
    /// How many of the newest supporters came from different imports.
    pub imports: usize,
    /// How many of those were picked without a suggestion.
    pub explicit: usize,
    /// What it still lacks.
    pub missing: Vec<Missing>,
    /// The one shape the newest supporters share, if they share one.
    pub shape: Option<&'a Value>,
}

/// `evaluate`.
pub fn evaluate<'g, 'b, 'a>(group: &'g Group<'b, 'a>) -> Evaluation<'g, 'b, 'a> {
    let instances = group.instances.as_slice();
    let verdict = instances.first().map_or("", |i| i.verdict);
    // Supporters run while each import (answers saved at one time) agrees throughout.
    let mut run = 0;
    while let Some(first) = instances.get(run) {
        let end = run
            + instances
                .get(run..)
                .unwrap_or_default()
                .iter()
                .take_while(|i| i.answer.at == first.answer.at)
                .count();
        if instances
            .get(run..end)
            .unwrap_or_default()
            .iter()
            .any(|i| i.verdict != verdict)
        {
            break;
        }
        run = end;
    }
    let supporters = instances.get(..run).unwrap_or_default();
    let window = supporters.get(..run.min(BAR_INSTANCES)).unwrap_or_default();
    let mut times: Vec<i64> = Vec::new();
    let mut explicit = 0;
    for i in window.iter().filter(|i| i.answer.imported) {
        if !times.contains(&i.answer.at) {
            times.push(i.answer.at);
        }
        explicit += usize::from(i.answer.explicit);
    }
    let imports = times.len();
    let band = if instances.len() >= 2 && run >= 2 {
        if run >= BAR_INSTANCES && imports >= BAR_IMPORTS && explicit >= BAR_EXPLICIT {
            Band::Established
        } else {
            Band::Suggest
        }
    } else {
        Band::Ask
    };
    let mut missing = Vec::new();
    if run < BAR_INSTANCES {
        missing.push(Missing::MoreAnswers);
    }
    if imports < BAR_IMPORTS {
        missing.push(Missing::AnotherImport);
    }
    if explicit < BAR_EXPLICIT {
        missing.push(Missing::Explicit);
    }
    let mut shapes: Vec<Option<&Value>> = Vec::new();
    for i in window {
        if !shapes.contains(&i.answer.shape) {
            shapes.push(i.answer.shape);
        }
    }
    let shape = match shapes.as_slice() {
        [one] => *one,
        _ => None,
    };
    let agree = instances.iter().filter(|i| i.verdict == verdict).count();
    Evaluation {
        band,
        verdict,
        agree,
        disagree: instances.len() - agree,
        supporters,
        imports,
        explicit,
        missing,
        shape,
    }
}
