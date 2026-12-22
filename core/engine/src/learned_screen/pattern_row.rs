//! A pattern's row (`view.js` patternRow, progressLine, patternFlag): one pattern the camp's
//! answers make ([`crate::patterns::patterns_of`]), as the screen lists it. Its reader,
//! [`Pattern::read`], is the one place a pattern's fields are read by name.

use serde_json::{Map, Value, json};

use crate::js::{compare_text, text, truthy};
use crate::suggestions::{in_order, join_names, short_date};
use crate::terms::{Terms, article};

use super::answer_row::Who;
use super::spell::list;
use super::text::capital;

/// The bar's answers (`LEARNING_BAR.instances`).
const BAR_INSTANCES: u64 = 3;

/// More answers to suggest again after a disagreement (`SUGGEST_AGAIN_ANSWERS`).
const SUGGEST_AGAIN_ANSWERS: u64 = 2;

/// The only answer Shoresh fills in on its own (`AUTO_ANSWER`).
const AUTO_ANSWER: &str = "fixed";

const PATTERN_FORGOTTEN: &str = "It won't be suggested again. Its answers stay.";

/// How far a pattern has come: it asks, it suggests, or it is steady, in that order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Band {
    Ask,
    Suggest,
    Established,
}

impl Band {
    /// A band as the patterns write it; anything else asks.
    fn read(band: &str) -> Self {
        match band {
            "suggest" => Self::Suggest,
            "established" => Self::Established,
            _ => Self::Ask,
        }
    }
}

/// What a pattern still needs, of what the screen says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Missing {
    AnotherImport,
    Explicit,
}

/// One answer a pattern names.
#[derive(Debug, Clone)]
struct Instance {
    name: String,
    who: Who,
    /// `answeredOn || ""`.
    answered_on: String,
}

/// One pattern, read once.
#[derive(Debug, Clone)]
pub(crate) struct Pattern {
    pub template: String,
    pub antecedent: String,
    /// Its verdict when it is text, else "".
    verdict: String,
    shape: bool,
    agree: u64,
    pub disagree: u64,
    /// Its progress: agreeing answers of those needed, its band (as written, for the row and
    /// for "ask", which only a band written so means; and read).
    pub agreeing: u64,
    needed: u64,
    band_text: String,
    pub band: Band,
    missing: Vec<Missing>,
    /// The answers it names: its supporters, else (when its latest import disagrees) them all.
    shown: Vec<Instance>,
}

fn get_u64(v: Option<&Value>) -> u64 {
    v.and_then(Value::as_u64).unwrap_or_default()
}

fn or_empty_text(value: Option<&Value>) -> String {
    if truthy(value) {
        text(value)
    } else {
        String::new()
    }
}

impl Pattern {
    pub fn read(p: &Value) -> Self {
        let progress = p.get("progress");
        let at = |k: &str| progress.and_then(|x| x.get(k));
        let band_text = text(at("band"));
        let supporters = list(p.get("supporters"));
        let shown = if supporters.is_empty() {
            list(p.get("instances"))
        } else {
            supporters
        };
        Self {
            template: text(p.get("template")),
            antecedent: text(p.get("antecedent")),
            verdict: p
                .get("verdict")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            shape: truthy(p.get("shape")),
            agree: get_u64(p.get("agree")),
            disagree: get_u64(p.get("disagree")),
            agreeing: get_u64(at("agreeing")),
            needed: get_u64(at("needed")),
            band: Band::read(&band_text),
            band_text,
            missing: list(at("missing"))
                .iter()
                .filter_map(|m| match m.as_str() {
                    Some("another_import") => Some(Missing::AnotherImport),
                    Some("explicit") => Some(Missing::Explicit),
                    _ => None,
                })
                .collect(),
            shown: shown
                .iter()
                .map(|r| Instance {
                    name: text(r.get("name")),
                    who: Who::read(r),
                    answered_on: or_empty_text(r.get("answeredOn")),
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
        let (agreeing, needed) = (self.agreeing, self.needed);
        let count = if agreeing > needed {
            format!("{agreeing} answers ({needed} needed)")
        } else {
            format!("{agreeing} of {needed} answers")
        };
        if self.band_text == "ask" && self.disagree > 0 {
            return format!(
                "Your latest answer disagrees - {SUGGEST_AGAIN_ANSWERS} more agreeing answers to suggest again"
            );
        }
        let still: Vec<&str> = self
            .missing
            .iter()
            .map(|m| match m {
                Missing::AnotherImport => "needs one more import",
                Missing::Explicit => "needs one answer you picked yourself",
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
    meter: u64,
    band: String,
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
    let mut names: Vec<Option<String>> = p.shown.iter().map(|r| Some(r.name.clone())).collect();
    in_order(&mut names);
    let names: Vec<String> = names.into_iter().map(Option::unwrap_or_default).collect();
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
    let title = match kind_term(&p.verdict) {
        Some(term) if p.numbered_or_meal() => {
            if names.len() > 1 {
                format!("{joined} are {}", t.p_in(term))
            } else {
                format!("{joined} is {}", article(&t.s_in(term)))
            }
        }
        _ => format!("{}: {joined}", verdict_words(&p.template, &p.verdict, t)),
    };
    let group = match p.template.as_str() {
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
        template: p.template.clone(),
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
        band: p.band_text.clone(),
        flag: p.flag(),
        answered_on: latest.to_string(),
    }
}
