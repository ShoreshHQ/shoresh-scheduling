//! How a suggestion's card names the answers behind it (MEMO-6.5): whose they were, which
//! questions in reading order, and when (`patterns.js` whose, fromAnswers; `c/terms` listed).

use std::cmp::Ordering;

use serde_json::Value;

use crate::js::{js_space, text, truthy};
use crate::letters;

use super::dates::short_date;

/// The bar's answers (`LEARNING_BAR.instances`): how many answers a card names.
pub const SHOWN: usize = 3;

/// `whose`: whose answer, as a card says it: "your", "Dana's", "a former user's".
pub fn whose(row: &Value) -> String {
    if truthy(row.get("byYou")) {
        return "your".into();
    }
    let by = row.get("byName");
    let by = if truthy(by) { text(by) } else { String::new() };
    let first: String = by
        .trim_matches(js_space)
        .chars()
        .take_while(|c| !js_space(*c))
        .collect();
    if first.is_empty() {
        "a former user's".into()
    } else {
        format!("{first}'s")
    }
}

/// One answer a card names: the question in camp words, whose it was, and the day.
pub struct Named {
    /// The question in camp words, when there is one.
    pub name: Option<String>,
    /// Whose answer ([`whose`]).
    pub who: String,
    /// The day it was answered, shortly ("Jul 3"), or "".
    pub on: String,
}

impl Named {
    /// An answer as a row has it, its name as text when it has one.
    pub fn read(row: &Value) -> Self {
        Self::with_name(row, row.get("name").map(|n| text(Some(n))))
    }

    /// An answer whose question in camp words is already known.
    pub fn with_name(row: &Value, name: Option<String>) -> Self {
        Self {
            name,
            who: whose(row),
            on: short_date(row.get("answeredOn")),
        }
    }
}

/// `c/terms` listed: "A", "A and B", "A, B and C".
fn listed(names: &[String]) -> String {
    match names.split_last() {
        Some((last, rest)) if names.len() >= 3 => format!("{} and {last}", rest.join(", ")),
        _ => names.join(" and "),
    }
}

/// `joinNames`: "A, B and C", or "A, B, C and 2 more".
pub fn join_names(names: &[String], total: usize) -> String {
    let shown = names.get(..names.len().min(3)).unwrap_or_default();
    let more = total.saturating_sub(shown.len());
    if more > 0 {
        format!("{} and {more} more", shown.join(", "))
    } else {
        listed(shown)
    }
}

/// One step of a name's reading order: white space, then punctuation and symbols in the order
/// `localeCompare` puts ASCII's, then a number (by its value), then a letter.
#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum Step {
    Space(u32),
    Mark(usize),
    Number(usize, String),
    Letter(char),
    Other(char),
}

/// ASCII's punctuation and symbols in the order `localeCompare` puts them.
const MARKS: &str = "_-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$";

fn steps_of(name: &str) -> Vec<Step> {
    let mut out = Vec::new();
    let mut chars = name.chars().peekable();
    while let Some(c) = chars.next() {
        if c.is_ascii_digit() {
            let mut digits = String::from(c);
            while let Some(d) = chars.next_if(char::is_ascii_digit) {
                digits.push(d);
            }
            let value = digits.trim_start_matches('0').to_string();
            out.push(Step::Number(value.len(), value));
        } else if js_space(c) {
            out.push(Step::Space(u32::from(c)));
        } else if let Some(at) = MARKS.find(c) {
            out.push(Step::Mark(at));
        } else if c.is_ascii_alphabetic() {
            out.push(Step::Letter(c.to_ascii_lowercase()));
        } else {
            match letters::word_fold(c) {
                // An accent: nothing at this strength.
                Some("") => {}
                Some(fold) if fold.chars().all(|f| f.is_ascii_lowercase()) => {
                    out.extend(fold.chars().map(Step::Letter));
                }
                _ => out.extend(c.to_lowercase().map(Step::Other)),
            }
        }
    }
    out
}

/// `inOrder`: names in reading order ("Lunch 2" before "Lunch 10"), as `localeCompare` with
/// numeric and base orders a camp's names: capitals and accents aside, numbers by value. Past
/// ASCII's letters, punctuation and accented Latin letters, a name is ordered by its code
/// points, where a browser uses its full collation (register 115). A name that isn't there goes
/// last.
pub fn in_order(names: &mut [Option<String>]) {
    names.sort_by(|a, b| match (a, b) {
        (Some(a), Some(b)) => steps_of(a).cmp(&steps_of(b)),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => Ordering::Equal,
    });
}

/// `fromAnswers`: whose answers and when, as a card words them: "your answers for Lunch 1,
/// Lunch 2 and Lunch 3 on Jul 3 and Oct 12", or "answers for ... (yours Jul 3, Dana's Oct 12)".
/// `shown` are the first answers, at most [`SHOWN`]; `total` counts them all.
pub fn from_answers(shown: &[Named], total: usize) -> String {
    let mut names: Vec<Option<String>> = shown.iter().map(|r| r.name.clone()).collect();
    in_order(&mut names);
    let names: Vec<String> = names.into_iter().map(Option::unwrap_or_default).collect();
    let names = join_names(&names, total);
    let mut people: Vec<&str> = Vec::new();
    for r in shown {
        if !people.contains(&r.who.as_str()) {
            people.push(&r.who);
        }
    }
    if let [one] = people.as_slice() {
        let mut dates: Vec<String> = Vec::new();
        for r in shown {
            if !r.on.is_empty() && !dates.contains(&r.on) {
                dates.push(r.on.clone());
            }
        }
        let on = if dates.is_empty() {
            String::new()
        } else {
            format!(" on {}", join_names(&dates, dates.len()))
        };
        return format!("{one} answers for {names}{on}");
    }
    let mut stamps: Vec<String> = Vec::new();
    for r in shown {
        let who = if r.who == "your" { "yours" } else { &r.who };
        let stamp = format!("{who} {}", r.on).trim_matches(js_space).to_string();
        if !stamps.contains(&stamp) {
            stamps.push(stamp);
        }
    }
    format!("answers for {names} ({})", stamps.join(", "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_in_reading_order() {
        let mut names = vec![
            Some("Lunch 10".to_string()),
            None,
            Some("lunch 2".to_string()),
            Some("Lunch-1".to_string()),
        ];
        in_order(&mut names);
        assert_eq!(
            names,
            vec![
                Some("lunch 2".to_string()),
                Some("Lunch 10".to_string()),
                Some("Lunch-1".to_string()),
                None
            ]
        );
    }
}
