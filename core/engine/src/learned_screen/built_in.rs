//! `builtInRows` (`builtIn.js`): what Shoresh knew before the camp's first answer. The import's
//! own reading rules in camp words, in the order it applies them (MEMO-6.8; INGEST-3.n,
//! INGEST-2.n), then the common camp names by kind (INGEST-3.10).

use serde_json::{Value, json};

use crate::order::sort_by_key;
use crate::patterns::CAMP_WORDS;
use crate::terms::{Terms, article};

use super::text::capital;

/// One built-in rule: its id (the protocol rule, with a kind after "|" for the camp names), its
/// group and its words.
struct Rule {
    id: String,
    group: &'static str,
    title: String,
}

impl Rule {
    fn new(id: &str, group: &'static str, title: String) -> Self {
        Self {
            id: id.to_string(),
            group,
            title,
        }
    }

    fn to_json(&self) -> Value {
        let rule = self.id.split('|').next().unwrap_or_default();
        json!({
            "id": format!("rule:{}", self.id),
            "rule": rule,
            "group": self.group,
            "title": self.title,
            "who": "",
        })
    }
}

/// The rows, as the screen reads them.
pub(crate) fn built_in_rows(t: &Terms) -> Vec<Value> {
    let group = t.s_in("Group");
    let groups = t.p_in("Group");
    let division = t.s_in("Division");
    let fixed = article(&t.s_in("FixedActivity"));
    let recurring = article(&t.s_in("RecurringActivity"));
    let activity = article(&t.s_in("Activity"));
    let mut rules = vec![
        Rule::new(
            "INGEST-3.1",
            "classify",
            format!(
                "Every {group}, the same {}, every day: {fixed}",
                t.s_in("TimeBlock")
            ),
        ),
        Rule::new(
            "INGEST-3.2",
            "classify",
            format!("One {group} has it at three or more times: {activity}"),
        ),
        Rule::new(
            "INGEST-3.3",
            "classify",
            format!("At a set time that repeats: {recurring}"),
        ),
        Rule::new(
            "INGEST-3.7",
            "classify",
            format!("A whole {division} together at once: {recurring}"),
        ),
        Rule::new(
            "INGEST-3.6",
            "classify",
            format!("Anything else: {activity}"),
        ),
        Rule::new(
            "INGEST-2.2",
            "split",
            "Spelled with other spacing, capitals or punctuation: one name".into(),
        ),
        Rule::new(
            "INGEST-2.3",
            "split",
            "Another ending, a few times, in the same place: one name".into(),
        ),
        Rule::new(
            "INGEST-3.8",
            "split",
            format!(
                "{} whose {groups} always move together: one {group}",
                capital(&article(&division))
            ),
        ),
        Rule::new(
            "INGEST-2.1",
            "split",
            format!(
                "{} with no {division} beside ones with: its own {division}",
                capital(&article(&group))
            ),
        ),
    ];
    for (kind, one) in [
        ("fixed", &fixed),
        ("recurring", &recurring),
        ("activity", &activity),
    ] {
        let mut names: Vec<&str> = CAMP_WORDS
            .iter()
            .filter(|w| w.1 == kind)
            .map(|w| w.0)
            .collect();
        // localeCompare in English: the camp words are ASCII letters and spaces, so capitals
        // aside (pinned by the builtIn cases).
        sort_by_key(&mut names, |n| n.to_ascii_lowercase());
        rules.push(Rule::new(
            &format!("INGEST-3.10|{kind}"),
            "classify",
            format!("Usually {one}, suggested when asked: {}", names.join(", ")),
        ));
    }
    rules.iter().map(Rule::to_json).collect()
}
