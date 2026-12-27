//! The camp's own words for Shoresh's terms (`c/terms` buildTerms, decision 0006), and the small
//! rules every sentence shares: a word's article, a list said in English, the plural rule
//! (CORE-1.35). Only what step 9's sentences use.

use serde_json::Value;

use crate::js::{text, truthy};

/// One of the camp's words, as the camp set it.
#[derive(Debug, Clone)]
struct Label {
    term: String,
    singular: String,
    plural: String,
    custom: bool,
}

/// The camp's words. With none, every term reads in Shoresh's standard words.
#[derive(Debug, Clone, Default)]
pub struct Terms {
    labels: Vec<Label>,
}

/// Terms the same in the plural, as the server's picklist has them.
const SAME_IN_PLURAL: [&str; 5] = [
    "Availability",
    "GroupsAtOnce",
    "GroupsThatFit",
    "MinimumToRun",
    "TimesPerWeek",
];

/// "TimeBlock" -> "Time block"; "Seats" -> "Seat".
fn standard_word(term: &str) -> String {
    if term == "Seats" {
        return "Seat".into();
    }
    let chars: Vec<char> = term.chars().collect();
    let mut words = String::new();
    for (i, c) in chars.iter().enumerate() {
        words.push(*c);
        if c.is_ascii_lowercase() && chars.get(i + 1).is_some_and(char::is_ascii_uppercase) {
            words.push(' ');
        }
    }
    let mut it = words.chars();
    match it.next() {
        Some(first) => format!("{first}{}", it.as_str().to_lowercase()),
        None => String::new(),
    }
}

fn vowel(c: char) -> bool {
    matches!(c.to_ascii_lowercase(), 'a' | 'e' | 'i' | 'o' | 'u')
}

impl Terms {
    /// The camp's words from its list (`{ term, singular, plural, isCustom }` rows); a later
    /// row for a term replaces an earlier one.
    pub fn new(labels: Option<&Value>) -> Self {
        let mut out: Vec<Label> = Vec::new();
        for row in labels
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice)
        {
            let label = Label {
                term: text(row.get("term")),
                singular: text(row.get("singular")),
                plural: text(row.get("plural")),
                custom: truthy(row.get("isCustom")),
            };
            match out.iter_mut().find(|l| l.term == label.term) {
                Some(old) => *old = label,
                None => out.push(label),
            }
        }
        Self { labels: out }
    }

    fn row(&self, term: &str) -> Option<&Label> {
        self.labels.iter().find(|l| l.term == term)
    }

    fn own(&self, term: &str) -> Option<&Label> {
        self.row(term).filter(|l| l.custom)
    }

    /// CORE-1.34: a word the camp left standard that follows the camp's word it belongs to.
    fn followed(&self, term: &str) -> Option<(String, String)> {
        if self.own(term).is_some() {
            return None;
        }
        if term == "ElectiveSet"
            && let Some(e) = self.own("Elective")
        {
            return Some((e.singular.clone(), e.plural.clone()));
        }
        if (term == "GroupsThatFit" || term == "GroupsAtOnce")
            && let Some(g) = self.own("Group")
        {
            let tail = if term == "GroupsThatFit" {
                "that fit"
            } else {
                "at once"
            };
            let words = format!("{} {tail}", g.plural);
            return Some((words.clone(), words));
        }
        None
    }

    fn word(&self, asked: &str, plural: bool) -> (String, bool) {
        // CORE-1.36: an offering is said in the camp's Elective words.
        let term = if asked == "Offering" {
            "Elective"
        } else {
            asked
        };
        if let Some((one, many)) = self.followed(term) {
            return (if plural { many } else { one }, true);
        }
        let own = self.own(term).is_some();
        let said = match self.row(term) {
            Some(row) => {
                if plural {
                    row.plural.clone()
                } else {
                    row.singular.clone()
                }
            }
            None => {
                let readable = standard_word(term);
                if !plural || SAME_IN_PLURAL.contains(&term) {
                    readable
                } else {
                    crate::camp_words::plural_of(&readable)
                }
            }
        };
        (said, own)
    }

    /// The word on its own: "Group" or the camp's "Bunk".
    pub fn s(&self, term: &str) -> String {
        self.word(term, false).0
    }

    /// Inside a sentence: a standard word in lower case, the camp's own exactly as typed.
    pub fn s_in(&self, term: &str) -> String {
        let (w, own) = self.word(term, false);
        if own { w } else { w.to_lowercase() }
    }

    /// The plural on its own: "Groups" or the camp's "Bunks".
    pub fn p(&self, term: &str) -> String {
        self.word(term, true).0
    }

    /// The plural inside a sentence.
    pub fn p_in(&self, term: &str) -> String {
        let (w, own) = self.word(term, true);
        if own { w } else { w.to_lowercase() }
    }
}

/// "a time block", "an Edah", "an hour": the article a word takes by its sound.
pub fn article(word: &str) -> String {
    // As the JavaScript's case-insensitive patterns read it: letters A to Z only.
    let lower = word.to_ascii_lowercase();
    let starts = |list: &[&str]| list.iter().any(|p| lower.starts_with(p));
    let vowel_sound = starts(&["hour", "honest", "hono", "heir"])
        || (lower.chars().next().is_some_and(vowel)
            && !starts(&[
                "uni", "use", "usu", "uti", "ure", "one", "once", "eu", "ewe",
            ]));
    format!("{} {word}", if vowel_sound { "an" } else { "a" })
}

/// "Swim", "Swim and Archery", "Swim, Archery and Canoe".
pub fn listed(names: &[String]) -> String {
    match names.split_last() {
        Some((last, rest)) if names.len() >= 3 => format!("{} and {last}", rest.join(", ")),
        _ => names.join(" and "),
    }
}

/// A location's area of camp as said: "area", or "area of camp" where the camp's word for a
/// location or a location type is Area.
pub fn area_word(t: &Terms) -> &'static str {
    let taken = ["Location", "LocationType"].iter().any(|term| {
        let w: String = t
            .s(term)
            .to_lowercase()
            .chars()
            .filter(char::is_ascii_lowercase)
            .collect();
        w == "area" || w == "areas"
    });
    if taken { "area of camp" } else { "area" }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn standard_and_camp_words() {
        let t = Terms::default();
        assert_eq!(t.s("TimeBlock"), "Time block");
        assert_eq!(t.p_in("TimeBlock"), "time blocks");
        assert_eq!(t.p_in("Activity"), "activities");
        assert_eq!(t.s("GroupsAtOnce"), "Groups at once");
        let camp = Terms::new(Some(&json!([
            { "term": "Group", "singular": "Bunk", "plural": "Bunks", "isCustom": true }
        ])));
        assert_eq!(camp.s_in("Group"), "Bunk");
        assert_eq!(camp.s("GroupsAtOnce"), "Bunks at once");
    }

    #[test]
    fn core_1_35_every_standard_word_has_the_one_plural_the_camp_words_give() {
        // Shoresh's own words say their plural as c/terms and CampLabels do: one rule (CORE-1.35).
        let t = Terms::default();
        for (term, singular) in crate::camp_words::TERMS {
            // An offering is said in the camp's Elective words (CORE-1.36), not by its own plural.
            if term == "Offering" {
                continue;
            }
            assert_eq!(
                t.p(term),
                crate::camp_words::standard_plural(singular),
                "{term}"
            );
        }
    }

    #[test]
    fn articles_and_lists() {
        assert_eq!(article("hour"), "an hour");
        assert_eq!(article("Unit"), "a Unit");
        assert_eq!(article("Edah"), "an Edah");
        let names = ["A".to_string(), "B".to_string(), "C".to_string()];
        assert_eq!(listed(&names), "A, B and C");
        assert_eq!(listed(&names[..2]), "A and B");
    }
}
