//! "What Shoresh has learned" as one row per answer, newest first (MEMO-7.2, MEMO-7.5, MEMO-7.6;
//! repo ADR 0023), ported from the screens' `c/learned` `history.js` historyLines. The rows come
//! from the camp's stored events ([`events`]); the patterns' steps (became Suggested, became
//! Steady, demoted) are worked out by replaying the events in order and reading the patterns
//! ([`crate::patterns`]) after each save. Pure: the same history and answers always give the
//! same rows.
//!
//! JavaScript's `Map` is kept where its order counts (what is remembered, in the order the
//! patterns read it): a key is the value as written, a missing one apart from null.

mod events;
mod lines;

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use crate::canonical::js_number;
use crate::js::{JsMap, text, truthy};
use crate::patterns::{self, Band, evaluate, key_parts, patterns_of, read_answers, short_date};
use crate::terms::Terms;

use super::answer_row::learned_row;
use super::pattern_row::{Pattern, pattern_row};
use super::spell::Spell;
use events::{Event, Remembered, StoredAnswer, What, all_events, key};
use lines::{Line, LineKind, finish, how_of};

/// `pattern:<template>:<antecedent>` of a forgotten pattern's marker.
fn marker_id(question: Option<&Value>) -> String {
    let parts = key_parts(&text(question));
    let part = |i: usize| parts.get(i).cloned().unwrap_or_else(|| "undefined".into());
    format!("pattern:{}:{}", part(1), part(2))
}

/// What the replay keeps: what is remembered now, by question and by answer id; the answers
/// stored now, by id; each pattern's title, band and disagreeing answers after the last save.
struct Replay<'a> {
    state: JsMap<Remembered, String>,
    by_answer: HashMap<String, Remembered>,
    stored: HashMap<String, Remembered>,
    titles: HashMap<String, String>,
    bands: HashMap<String, (Band, usize)>,
    t: &'a Terms,
    spell: &'a Spell,
    lines: Vec<Line>,
}

impl Replay<'_> {
    /// One event: what it leaves remembered, and its line. Returns the pattern it touched, when
    /// it is a forgotten pattern's marker.
    fn event(&mut self, e: &Event, step: f64) -> Option<String> {
        let id_key = key(e.answer_id.as_ref());
        let question = key(e.question.as_ref());
        let mut source = &e.row;
        let mut back_row = None;
        let mut touched = None;
        let kind = match e.what {
            What::Answered | What::Changed => {
                self.state.set(question, e.row.clone());
                self.by_answer.insert(id_key, e.row.clone());
                if e.what == What::Answered {
                    LineKind::Answered
                } else {
                    LineKind::Changed
                }
            }
            What::Forgotten if e.marker => {
                self.state.set(question, e.row.clone());
                self.by_answer.insert(id_key, e.row.clone());
                touched = Some(marker_id(e.question.as_ref()));
                LineKind::Forgotten
            }
            What::Forgotten => {
                self.state.delete(&question);
                LineKind::Forgotten
            }
            What::Undone => {
                let back = if truthy(e.answer_id.as_ref()) {
                    self.by_answer
                        .get(&id_key)
                        .cloned()
                        .or_else(|| {
                            self.stored
                                .get(&id_key)
                                .map(|a| a.restored(e.answer_id.as_ref()))
                        })
                        .or_else(|| (!e.marker).then(|| e.row.clone()))
                } else {
                    None
                };
                if let Some(back) = back {
                    self.state.set(question, back.clone());
                    self.by_answer.insert(id_key, back.clone());
                    back_row = Some(back);
                } else {
                    self.state.delete(&question);
                }
                if e.marker {
                    touched = Some(marker_id(e.question.as_ref()));
                }
                LineKind::Undone
            }
            What::Auto => LineKind::Auto,
            What::Other => return None,
        };
        if let Some(back) = &back_row {
            source = back;
        }
        let when = short_date(e.row.answer.answered_on.as_ref());
        let mut line = if e.marker {
            let id = marker_id(e.question.as_ref());
            let title = self
                .titles
                .get(&id)
                .filter(|s| !s.is_empty())
                .cloned()
                .unwrap_or_else(|| {
                    key_parts(&text(e.question.as_ref()))
                        .get(2)
                        .cloned()
                        .unwrap_or_default()
                });
            let how = how_of(kind, &e.row.answer, None, 0);
            let mut line = Line::new(format!("e:{}", e.id), kind, when, step, title, how);
            line.answer_id = Some(e.answer_id_or_null());
            line.pattern = Some(id);
            line
        } else {
            let shown = learned_row(&e.row.answer, self.t, self.spell);
            let how = how_of(kind, &source.answer, Some(shown.group), 0);
            let mut line = Line::new(format!("e:{}", e.id), kind, when, step, shown.title, how);
            line.answer_id = Some(if kind == LineKind::Auto {
                Value::Null
            } else {
                e.answer_id_or_null()
            });
            line.group = Some(shown.group);
            line
        };
        line.question = e.question.clone();
        self.lines.push(line);
        touched
    }

    /// After a save: each pattern's step since the last one, as the next import would read it.
    fn patterns_after(&mut self, first: &Event, step: f64, markers: &HashSet<String>) {
        let remembered: Vec<patterns::Answer<'_>> =
            self.state.values().map(Remembered::patterned).collect();
        let mut now = HashMap::new();
        for p in patterns_of(&remembered)
            .iter()
            .map(|g| Pattern::of(g, &evaluate(g)))
        {
            let id = p.id();
            let title = pattern_row(&p, self.t).title;
            self.titles.insert(id.clone(), title.clone());
            now.insert(id.clone(), (p.band, p.disagree));
            let (was_band, was_disagree) = self.bands.get(&id).copied().unwrap_or((Band::Ask, 0));
            let kind = if p.band > was_band {
                Some(if p.band == Band::Established {
                    LineKind::Steady
                } else {
                    LineKind::Suggested
                })
            } else if p.band < was_band && !markers.contains(&id) && p.disagree > was_disagree {
                // Only an answer this save added that disagrees demotes (MEMO-4.1).
                Some(LineKind::Demoted)
            } else {
                None
            };
            if let Some(kind) = kind {
                let how = how_of(kind, &first.row.answer, None, p.agreeing);
                let mut line = Line::new(
                    format!("p:{id}:{}", js_number(step)),
                    kind,
                    short_date(first.row.answer.answered_on.as_ref()),
                    step,
                    title,
                    how,
                );
                line.pattern = Some(id);
                line.derived = Some((p.template.to_string(), p.antecedent.clone()));
                self.lines.push(line);
            }
        }
        self.bands = now;
    }
}

/// `historyLines`: the rows, newest first, one per question and pattern.
pub(crate) fn history_lines(
    events: &[Value],
    answers: &[Value],
    t: &Terms,
    spell: &Spell,
) -> Vec<Value> {
    let parsed: Vec<StoredAnswer> = answers.iter().map(StoredAnswer::read).collect();
    let mut replay = Replay {
        state: JsMap::new(),
        by_answer: HashMap::new(),
        stored: parsed
            .iter()
            .map(|a| (key(a.event.answer_id.as_ref()), a.stored.clone()))
            .collect(),
        titles: HashMap::new(),
        bands: HashMap::new(),
        t,
        spell,
        lines: Vec::new(),
    };
    let ordered = all_events(events, &parsed);
    // One save at a time: the events saved at the same moment.
    for group in ordered.chunk_by(|a, b| a.time == b.time) {
        let Some(first) = group.first() else {
            continue;
        };
        let step = first.time;
        let markers: HashSet<String> = group.iter().filter_map(|e| replay.event(e, step)).collect();
        if group.iter().all(|e| e.what == What::Auto) {
            continue;
        }
        replay.patterns_after(first, step, &markers);
    }
    finish(replay.lines, &parsed, &read_answers(answers), t, spell)
}
