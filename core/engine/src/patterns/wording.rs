//! How a suggestion's card names the answers behind it (MEMO-6.5): whose they were, which
//! questions in reading order, and when (`patterns.js` whose, fromAnswers; `c/terms` listed).

use std::cmp::Ordering;

use crate::js::js_space;
use crate::letters;

use super::answers::Who;
use crate::order::sort_by;

/// The bar's answers (`LEARNING_BAR.instances`): how many answers a card names.
pub const SHOWN: usize = 3;

/// `whose`: whose answer, as a card says it: "your", "Dana's", "a former user's".
pub fn whose(who: &Who) -> String {
    if who.by_you {
        return "your".into();
    }
    let first: String = who
        .by_name
        .as_deref()
        .unwrap_or_default()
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

/// One answer a card names: the question in camp words, whose it was, and the day. Borrowed from
/// the answer, or from what the door read of it.
pub struct Named<'a> {
    /// The question in camp words, when there is one.
    pub name: Option<&'a str>,
    /// Whose answer.
    pub who: &'a Who,
    /// The day it was answered, shortly ("Jul 3"), or "".
    pub on: &'a str,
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

/// What `localeCompare` (base strength) skips: a soft hyphen, zero-width and direction marks, and the
/// marks that sit on a letter in Hebrew (vowel points, cantillation), Arabic (vowel signs),
/// Cyrillic and the like. Another script's marks are not listed (they are ordered by code), and the
/// Latin accents are read through `word_fold`.
fn counts_for_nothing(c: char) -> bool {
    matches!(
        c,
        '\u{ad}'
            | '\u{483}'..='\u{489}'
            | '\u{591}'..='\u{5bd}'
            | '\u{5bf}'
            | '\u{5c1}'..='\u{5c2}'
            | '\u{5c4}'..='\u{5c5}'
            | '\u{5c7}'
            | '\u{610}'..='\u{61a}'
            | '\u{61c}'
            | '\u{640}'
            | '\u{64b}'..='\u{65f}'
            | '\u{670}'
            | '\u{6d6}'..='\u{6dd}'
            | '\u{6df}'..='\u{6e4}'
            | '\u{6e7}'..='\u{6e8}'
            | '\u{6ea}'..='\u{6ed}'
            | '\u{180a}'..='\u{180f}'
            | '\u{200b}'..='\u{200f}'
            | '\u{202a}'..='\u{202e}'
            | '\u{2060}'..='\u{2064}'
            | '\u{2066}'..='\u{206f}'
            | '\u{20d0}'..='\u{20f0}'
            | '\u{fe00}'..='\u{fe0f}'
            | '\u{fe20}'..='\u{fe2f}'
            | '\u{feff}'
    )
}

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
        } else if counts_for_nothing(c) {
            // Skipped: `localeCompare` ranks it with nothing at this strength.
        } else if js_space(c) {
            // Every kind of space ranks as a space; a tab, a line break and the like rank below it, in
            // code order.
            let code = u32::from(c);
            out.push(Step::Space(
                if code < 0x20 || matches!(code, 0x2028 | 0x2029) {
                    code
                } else {
                    0x20
                },
            ));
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
pub fn in_order<S: AsRef<str>>(names: &mut [Option<S>]) {
    sort_by(names, |a, b| match (a, b) {
        (Some(a), Some(b)) => steps_of(a.as_ref()).cmp(&steps_of(b.as_ref())),
        (Some(_), None) => Ordering::Less,
        (None, Some(_)) => Ordering::Greater,
        (None, None) => Ordering::Equal,
    });
}

/// `fromAnswers`: whose answers and when, as a card words them: "your answers for Lunch 1,
/// Lunch 2 and Lunch 3 on Jul 3 and Oct 12", or "answers for ... (yours Jul 3, Dana's Oct 12)".
/// `shown` are the first answers, at most [`SHOWN`]; `total` counts them all.
pub fn from_answers(shown: &[Named<'_>], total: usize) -> String {
    let mut names: Vec<Option<&str>> = shown.iter().map(|r| r.name).collect();
    in_order(&mut names);
    let names: Vec<String> = names
        .into_iter()
        .map(|n| n.unwrap_or_default().to_string())
        .collect();
    let names = join_names(&names, total);
    let whose_each: Vec<String> = shown.iter().map(|r| whose(r.who)).collect();
    let mut people: Vec<&str> = Vec::new();
    for who in &whose_each {
        if !people.contains(&who.as_str()) {
            people.push(who);
        }
    }
    if let [one] = people.as_slice() {
        let mut dates: Vec<String> = Vec::new();
        for r in shown {
            if !r.on.is_empty() && !dates.iter().any(|d| d == r.on) {
                dates.push(r.on.to_string());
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
    for (r, who) in shown.iter().zip(&whose_each) {
        let who = if who == "your" { "yours" } else { who };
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

    /// Every answer here is what Node's `localeCompare` (numeric, base) gives: every kind of space
    /// ranks as a space, a tab and a line break rank below it, a soft hyphen and a zero-width space
    /// count for nothing.
    #[test]
    fn spaces_rank_as_javascript_ranks_them() {
        let order = |names: &[&str]| {
            let mut v: Vec<Option<String>> = names.iter().map(|n| Some((*n).to_string())).collect();
            in_order(&mut v);
            v.into_iter().flatten().collect::<Vec<_>>()
        };
        // A non-breaking space is no later than a space (seed 1128 of the patterns comparison).
        assert_eq!(
            order(&[" Snack Shack\u{a0}", " Snack\u{a0} 12", "\u{c9}clair 6"]),
            [" Snack\u{a0} 12", " Snack Shack\u{a0}", "\u{c9}clair 6"]
        );
        // The same name with each space: a tie, so the order given stays.
        for space in ["\u{a0}", "\u{202f}", "\u{2007}", "\u{2009}", "\u{3000}"] {
            let (a, b) = (format!("a{space}b"), "a b".to_string());
            assert_eq!(order(&[&a, &b]), [a.clone(), b.clone()]);
            assert_eq!(order(&[&b, &a]), [b, a]);
        }
        // A tab and a line break come before a space; a space before a letter.
        assert_eq!(order(&["a b", "a\tb", "a\nb"]), ["a\tb", "a\nb", "a b"]);
        // Nothing to count: "a<soft hyphen>b" is "ab", after "a b".
        assert_eq!(order(&["a\u{ad}b", "a b"]), ["a b", "a\u{ad}b"]);
        assert_eq!(
            order(&["ab", "a\u{200b}b", "a\u{feff}b"]),
            ["ab", "a\u{200b}b", "a\u{feff}b"]
        );
        assert_eq!(order(&["a\u{200b}c", "ab"]), ["ab", "a\u{200b}c"]);
    }

    /// Node's `localeCompare` (numeric, base): an accented letter sorts with its plain letter, not
    /// after "z".
    #[test]
    fn accented_letters_sort_with_their_letters() {
        let mut names: Vec<Option<&str>> = vec![Some("Zip"), Some("\u{c9}clair"), Some("Eagle")];
        in_order(&mut names);
        assert_eq!(names, [Some("Eagle"), Some("\u{c9}clair"), Some("Zip")]);
        let mut names: Vec<Option<&str>> = vec![
            Some("Zip"),
            Some("\u{c9}b\u{e8}ne"),
            Some("Eb"),
            Some("\u{c9}clair"),
        ];
        in_order(&mut names);
        assert_eq!(
            names,
            [
                Some("Eb"),
                Some("\u{c9}b\u{e8}ne"),
                Some("\u{c9}clair"),
                Some("Zip")
            ]
        );
    }

    /// Node's `localeCompare` (numeric, base): a mark on a letter counts for nothing, so an accent
    /// written as a separate mark, and Hebrew with its vowel points, order as without.
    #[test]
    fn marks_on_letters_count_for_nothing() {
        fn order<'a>(names: &[&'a str]) -> Vec<&'a str> {
            let mut v: Vec<Option<&'a str>> = names.iter().map(|n| Some(*n)).collect();
            in_order(&mut v);
            v.into_iter().flatten().collect()
        }
        // "eb" (with the accent) before "ec"; the same name written either way is a tie.
        assert_eq!(order(&["ec", "e\u{301}b"]), ["e\u{301}b", "ec"]);
        assert_eq!(order(&["e\u{301}b", "\u{e9}b"]), ["e\u{301}b", "\u{e9}b"]);
        assert_eq!(order(&["\u{e9}b", "e\u{301}b"]), ["\u{e9}b", "e\u{301}b"]);
        // Shalom with and without its points is a tie, and sorts as the letters alone do.
        let plain = "\u{5e9}\u{5dc}\u{5d5}\u{5dd}";
        let pointed = "\u{5e9}\u{5b8}\u{5c1}\u{5dc}\u{5d5}\u{5b9}\u{5dd}";
        let later = "\u{5e9}\u{5dc}\u{5d5}\u{5dc}";
        assert_eq!(order(&[pointed, plain]), [pointed, plain]);
        assert_eq!(order(&[plain, pointed]), [plain, pointed]);
        assert_eq!(order(&[pointed, later]), [later, pointed]);
        assert_eq!(order(&[later, pointed]), [later, pointed]);
        // Arabic with a vowel sign (a fatha) is a tie with the bare letters.
        let (bare, fatha) = ("\u{643}\u{62a}\u{628}", "\u{643}\u{64e}\u{62a}\u{628}");
        assert_eq!(order(&[fatha, bare]), [fatha, bare]);
        assert_eq!(order(&[bare, fatha]), [bare, fatha]);
    }
}
