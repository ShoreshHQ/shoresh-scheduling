//! `patternGroups`: every pattern a camp's answers show, newest answer first, in key order.
//! Answers saved at or before the pattern was last forgotten don't count (MEMO-4.5).

use std::collections::HashMap;

use crate::js::compare_text;

use super::answers::Answer;
use super::keys::key_parts;
use super::templates::{Family, group_key, templates_of};
use crate::order::sort_by;

/// One answer as one pattern reads it: the answer, what it says, and the question in camp words.
#[derive(Debug)]
pub struct Instance<'b, 'a> {
    /// The answer.
    pub answer: &'b Answer<'a>,
    /// What it says.
    pub verdict: &'static str,
    /// The question in camp words.
    pub name: String,
}

/// One pattern the answers show: `{ template, antecedent, instances }`.
#[derive(Debug)]
pub struct Group<'b, 'a> {
    /// The template.
    pub family: Family,
    /// Which pattern of the template.
    pub antecedent: String,
    /// Its answers, newest first.
    pub instances: Vec<Instance<'b, 'a>>,
}

/// The patterns, in key order, with an index by key.
pub struct Groups<'b, 'a> {
    /// The patterns, in key order (by code unit).
    pub list: Vec<Group<'b, 'a>>,
    by_key: HashMap<String, usize>,
}

impl<'b, 'a> Groups<'b, 'a> {
    /// Where the pattern with this key is in the list, if the answers show it.
    pub fn position(&self, key: &str) -> Option<usize> {
        self.by_key.get(key).copied()
    }
}

/// When each pattern was last forgotten: a later marker for the same pattern wins. Markers are
/// few, so a list.
fn forgotten(answers: &[Answer<'_>]) -> Vec<(String, i64)> {
    let mut out: Vec<(String, i64)> = Vec::new();
    for a in answers.iter().filter(|a| a.forgets()) {
        let parts = key_parts(&a.question);
        let part = |i: usize| parts.get(i).map_or("undefined", String::as_str);
        let key = group_key(part(1), part(2));
        match out.iter_mut().find(|(k, _)| *k == key) {
            Some(v) => v.1 = a.at,
            None => out.push((key, a.at)),
        }
    }
    out
}

/// `patternGroups`.
pub fn pattern_groups<'b, 'a>(answers: &'b [Answer<'a>]) -> Groups<'b, 'a> {
    let vetoed = forgotten(answers);
    let mut newest_first: Vec<&Answer<'a>> = answers.iter().collect();
    sort_by(&mut newest_first, |a, b| {
        b.at.cmp(&a.at)
            .then_with(|| compare_text(&a.question, &b.question))
    });
    let mut keyed: Vec<(String, Group<'b, 'a>)> = Vec::new();
    let mut at_key: HashMap<String, usize> = HashMap::new();
    for answer in newest_first {
        for t in templates_of(&answer.question, answer.answer) {
            let Some(verdict) = t.verdict else {
                continue;
            };
            let key = t.key();
            if vetoed.iter().any(|(k, at)| *k == key && answer.at <= *at) {
                continue;
            }
            let i = *at_key.entry(key.clone()).or_insert_with(|| {
                keyed.push((
                    key,
                    Group {
                        family: t.family,
                        antecedent: t.antecedent.clone(),
                        instances: Vec::new(),
                    },
                ));
                keyed.len() - 1
            });
            if let Some((_, g)) = keyed.get_mut(i) {
                g.instances.push(Instance {
                    answer,
                    verdict,
                    name: t.name,
                });
            }
        }
    }
    // Keys are unique, so this order is total.
    sort_by(&mut keyed, |a, b| compare_text(&a.0, &b.0));
    let by_key = keyed
        .iter()
        .enumerate()
        .map(|(i, (k, _))| (k.clone(), i))
        .collect();
    Groups {
        list: keyed.into_iter().map(|(_, g)| g).collect(),
        by_key,
    }
}
