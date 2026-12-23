//! A pattern's row (`view.js` patternRow, progressLine, patternFlag): one pattern the camp's
//! answers make ([`crate::patterns::patterns_of`]), as the screen lists it. The pattern is taken
//! as the patterns work it out ([`Pattern::of`]); no JSON is read.

use serde_json::{Map, Value, json};

use crate::js::compare_text;
use crate::patterns::{self, BAR_INSTANCES, Band, Evaluation, Group, Missing};
use crate::patterns::{in_order, join_names, short_date};
use crate::terms::{Terms, article};

use super::answer_row::Who;
use super::text::capital;

/// More answers to suggest again after a disagreement (`SUGGEST_AGAIN_ANSWERS`).
const SUGGEST_AGAIN_ANSWERS: u64 = 2;

/// The only answer Shoresh fills in on its own (`AUTO_ANSWER`).
const AUTO_ANSWER: &str = "fixed";

const PATTERN_FORGOTTEN: &str = "It won't be suggested again. Its answers stay.";

/// One answer a pattern names.
#[derive(Debug, Clone)]
struct Instance {
    name: String,
    who: Who,
    /// `answeredOn || ""`.
    answered_on: String,
}

/// One pattern, as the patterns work it out ([`crate::patterns::patterns_of`]).
#[derive(Debug, Clone)]
pub(crate) struct Pattern {
    pub template: &'static str,
    pub antecedent: String,
    verdict: &'static str,
    shape: bool,
    agree: usize,
    pub disagree: usize,
    /// How many of the answers agree with the latest: those of its progress.
    pub agreeing: usize,
    pub band: Band,
    missing: Vec<Missing>,
    /// The answers it names: its supporters, else (when its latest import disagrees) them all.
    shown: Vec<Instance>,
}

impl Pattern {
    /// A pattern the answers show, with its evaluation.
    pub fn of(group: &Group<'_, '_>, ev: &Evaluation<'_, '_, '_>) -> Self {
        let shown: &[patterns::Instance<'_, '_>] = if ev.supporters.is_empty() {
            &group.instances
        } else {
            ev.supporters
        };
        Self {
            template: group.family.as_str(),
            antecedent: group.antecedent.clone(),
            verdict: ev.verdict,
            shape: ev.shape.is_some(),
            agree: ev.agree,
            disagree: ev.disagree,
            agreeing: ev.supporters.len(),
            band: ev.band,
            missing: ev.missing.clone(),
            shown: shown
                .iter()
                .map(|i| Instance {
                    name: i.name.clone(),
                    who: i.answer.who.clone(),
                    answered_on: i.answer.answered_on.clone(),
                })
                .collect(),
        }
    }

    /// `pattern:<template>:<antecedent>`.
    pub fn id(&self) -> String {
        format!("pattern:{}:{}", self.template, self.antecedent)
    }

    fn numbered_or_meal(&self) -> bool {
        self.template == "numbered" || self.template == "meal"
    }

    /// `fillsIn`: a steady fixed-activity pattern of one shape fills in on its own (MEMO-5.1).
    fn fills_in(&self) -> bool {
        self.numbered_or_meal() && self.verdict == AUTO_ANSWER && self.shape
    }

    /// `progressLine`: how close it is to pre-selecting, in words (MEMO-6.7).
    fn progress_line(&self) -> String {
        let (agreeing, needed) = (self.agreeing, BAR_INSTANCES);
        let count = if agreeing > needed {
            format!("{agreeing} answers ({needed} needed)")
        } else {
            format!("{agreeing} of {needed} answers")
        };
        if self.band == Band::Ask && self.disagree > 0 {
            return format!(
                "Your latest answer disagrees - {SUGGEST_AGAIN_ANSWERS} more agreeing answers to suggest again"
            );
        }
        let still: Vec<&str> = self
            .missing
            .iter()
            .filter_map(|m| match m {
                // Said by its count, not as what is still needed.
                Missing::MoreAnswers => None,
                Missing::AnotherImport => Some("needs one more import"),
                Missing::Explicit => Some("needs one answer you picked yourself"),
            })
            .collect();
        if self.band == Band::Established && still.is_empty() {
            let how = if self.fills_in() {
                "auto-applied where the name sits the same way"
            } else {
                "suggested every time"
            };
            return format!("{count} - {how}");
        }
        if still.is_empty() {
            count
        } else {
            format!("{count} - {}", still.join(", "))
        }
    }

    /// `patternFlag`: its band as what it does at the next import.
    fn flag(&self) -> &'static str {
        match self.band {
            Band::Established if self.fills_in() => {
                "Steady: auto-applied where the name sits the same way; Undo in the import"
            }
            Band::Established => "Steady: suggested every time",
            Band::Suggest => "Suggested",
            Band::Ask => "Still asks",
        }
    }
}

fn kind_term(verdict: &str) -> Option<&'static str> {
    match verdict {
        "fixed" => Some("FixedActivity"),
        "recurring" => Some("RecurringActivity"),
        "activity" => Some("Activity"),
        _ => None,
    }
}

/// `verdictWords`: what a pattern's answers say.
fn verdict_words(template: &str, verdict: &str, t: &Terms) -> String {
    match template {
        "numbered" | "meal" => capital(&article(&t.s_in(kind_term(verdict).unwrap_or_default()))),
        "spelling" if verdict == "same" => "The same name".into(),
        "spelling" => "Different names".into(),
        "list" if verdict == "one" => format!("Kept as one {}", t.s_in("Activity")),
        "list" => "Split into choices".into(),
        _ if verdict == "split" => format!("Split into its {}", t.p_in("Group")),
        _ => format!("Kept as one {}", t.s_in("Group")),
    }
}

/// A pattern's row.
#[derive(Debug, Clone)]
pub(crate) struct PatternRow {
    id: String,
    template: String,
    antecedent: String,
    group: Option<&'static str>,
    pub title: String,
    who: String,
    progress: String,
    confidence: String,
    meter: usize,
    band: &'static str,
    flag: &'static str,
    answered_on: String,
}

impl PatternRow {
    pub fn to_json(&self) -> Value {
        let mut out = Map::new();
        out.insert("id".into(), json!(self.id));
        out.insert("pattern".into(), json!(true));
        out.insert("template".into(), json!(self.template));
        out.insert("antecedent".into(), json!(self.antecedent));
        if let Some(group) = self.group {
            out.insert("group".into(), json!(group));
        }
        out.insert("title".into(), json!(self.title));
        out.insert("who".into(), json!(self.who));
        out.insert("progress".into(), json!(self.progress));
        out.insert("confidence".into(), json!(self.confidence));
        out.insert("meter".into(), json!(self.meter));
        out.insert("band".into(), json!(self.band));
        out.insert("flag".into(), json!(self.flag));
        out.insert("forgotten".into(), json!(PATTERN_FORGOTTEN));
        out.insert("answeredOn".into(), json!(self.answered_on));
        Value::Object(out)
    }
}

/// `patternRow`: one pattern as a row of its group.
pub(crate) fn pattern_row(p: &Pattern, t: &Terms) -> PatternRow {
    let mut names: Vec<Option<&str>> = p.shown.iter().map(|r| Some(r.name.as_str())).collect();
    in_order(&mut names);
    let names: Vec<String> = names
        .into_iter()
        .map(|n| n.unwrap_or_default().to_string())
        .collect();
    let mut authors: Vec<String> = Vec::new();
    for r in &p.shown {
        let who = r.who.words();
        if !authors.contains(&who) {
            authors.push(who);
        }
    }
    let mut latest = "";
    for r in &p.shown {
        if compare_text(&r.answered_on, latest).is_gt() {
            latest = &r.answered_on;
        }
    }
    let joined = join_names(&names, names.len());
    let title = match kind_term(p.verdict) {
        Some(term) if p.numbered_or_meal() => {
            if names.len() > 1 {
                format!("{joined} are {}", t.p_in(term))
            } else {
                format!("{joined} is {}", article(&t.s_in(term)))
            }
        }
        _ => format!("{}: {joined}", verdict_words(p.template, p.verdict, t)),
    };
    let group = match p.template {
        "numbered" | "meal" => Some("classify"),
        "spelling" | "list" | "together" => Some("split"),
        _ => None,
    };
    let earlier = if p.disagree > 0 {
        format!(", {} earlier disagreed", p.disagree)
    } else {
        String::new()
    };
    PatternRow {
        id: p.id(),
        template: p.template.to_string(),
        antecedent: p.antecedent.clone(),
        group,
        title,
        who: format!(
            "Answered by {}, latest {}",
            join_names(&authors, authors.len()),
            short_date(Some(&json!(latest)))
        ),
        progress: p.progress_line(),
        confidence: format!("{} agree{earlier}", p.agree),
        meter: p.agreeing.min(BAR_INSTANCES),
        band: p.band.as_str(),
        flag: p.flag(),
        answered_on: latest.to_string(),
    }
}
