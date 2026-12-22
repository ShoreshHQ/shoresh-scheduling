//! What Shoresh already knows: common camp names and their usual kind (`campWords.js`
//! `CAMP_WORDS`, INGEST-3.10), and the suggestion it makes from them (MEMO-6.9).

use std::sync::OnceLock;

use crate::letters;

use super::cards::Card;

/// Common camp names and their usual kind (`campWords.js` `CAMP_WORDS`): `(name, kind, also)`.
pub const CAMP_WORDS: [(&str, &str, &[&str]); 32] = [
    ("Arrival", "fixed", &[]),
    ("Carpool", "fixed", &["Car Pool"]),
    ("Buses", "fixed", &["Busses", "Bus"]),
    ("Dismissal", "fixed", &[]),
    ("Departure", "fixed", &[]),
    ("Pickup", "fixed", &["Pick Up"]),
    ("Drop Off", "fixed", &["Dropoff"]),
    ("Flagpole", "fixed", &["Flag Pole", "Flag"]),
    ("Line Up", "fixed", &["Lineup"]),
    ("Morning Circle", "fixed", &[]),
    ("Boker Tov", "fixed", &[]),
    ("Mifkad", "fixed", &[]),
    ("Opening Circle", "fixed", &[]),
    ("Closing Circle", "fixed", &[]),
    (
        "Shabbat",
        "recurring",
        &["Kabbalat Shabbat", "Oneg Shabbat", "Oneg"],
    ),
    (
        "All Camp",
        "recurring",
        &["All Camp Activity", "All Camp Program"],
    ),
    ("Assembly", "recurring", &[]),
    ("Song Session", "recurring", &["Shira"]),
    ("Ruach", "recurring", &[]),
    ("Archery", "activity", &[]),
    (
        "Arts and Crafts",
        "activity",
        &["Arts & Crafts", "Arts n Crafts"],
    ),
    ("Basketball", "activity", &[]),
    ("Soccer", "activity", &[]),
    ("Gaga", "activity", &[]),
    ("Tennis", "activity", &[]),
    ("Drama", "activity", &[]),
    ("Nature", "activity", &[]),
    ("Woodshop", "activity", &[]),
    ("Ceramics", "activity", &[]),
    ("Climbing", "activity", &["Climbing Wall"]),
    ("Ropes Course", "activity", &["Ropes"]),
    ("Canoeing", "activity", &[]),
];

/// `wordKey`: a camp word's key (INGEST-3.10): capitals, accents, spacing and punctuation
/// ignored, "&" read as "and", a trailing number dropped.
pub fn word_key(name: &str) -> String {
    let mut folded = String::new();
    for c in name.chars() {
        if c.is_ascii() {
            folded.push(c.to_ascii_lowercase());
        } else {
            folded.push_str(letters::word_fold(c).unwrap_or(" "));
        }
    }
    let folded = folded.replace('&', " and ");
    let mut spaced = String::new();
    let mut gap = false;
    for c in folded.chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            if gap {
                spaced.push(' ');
                gap = false;
            }
            spaced.push(c);
        } else {
            gap = true;
        }
    }
    if gap {
        spaced.push(' ');
    }
    let trimmed = spaced.trim_matches(' ');
    let without_number = trimmed.trim_end_matches(|c: char| c.is_ascii_digit());
    if without_number.len() == trimmed.len() {
        return trimmed.to_string();
    }
    without_number.trim_matches(' ').to_string()
}

/// Every spelling's key with its word and kind, worked out once, last spelling first: the
/// screens' map keeps the last spelling with a key.
fn spellings() -> &'static [(String, &'static str, &'static str)] {
    static TABLE: OnceLock<Vec<(String, &'static str, &'static str)>> = OnceLock::new();
    TABLE.get_or_init(|| {
        let mut out: Vec<_> = CAMP_WORDS
            .iter()
            .flat_map(|&(word, kind, also)| {
                std::iter::once(word)
                    .chain(also.iter().copied())
                    .map(move |s| (word_key(s), word, kind))
            })
            .collect();
        out.reverse();
        out
    })
}

/// `campWordOf`: the built-in camp word a name is, `(name, kind)`, or none.
pub fn camp_word_of(name: &str) -> Option<(&'static str, &'static str)> {
    let key = word_key(name);
    if key.is_empty() {
        return None;
    }
    spellings()
        .iter()
        .find(|(k, _, _)| *k == key)
        .map(|&(_, word, kind)| (word, kind))
}

/// What Shoresh already knew suggests for a card (`builtInSuggestion`, INGEST-3.10, MEMO-6.9):
/// the camp word and its kind, only on a kind question, only a kind the card offers.
pub fn knew(card: &Card<'_>) -> Option<(&'static str, &'static str)> {
    let rest = card.question.strip_prefix("kind|")?;
    let name = rest.split_once('|').map_or(rest, |(name, _)| name);
    camp_word_of(name).filter(|(_, kind)| card.offers(&serde_json::Value::from(*kind)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ingest_3_10_a_camp_words_key() {
        assert_eq!(word_key("Line-Up"), "line up");
        assert_eq!(word_key("  Arts & Crafts 2 "), "arts and crafts");
        assert_eq!(word_key("Lunch2"), "lunch");
        assert_eq!(word_key("Caf\u{e9}"), "cafe");
        assert_eq!(camp_word_of("car pool"), Some(("Carpool", "fixed")));
        assert_eq!(camp_word_of("Snack Shack"), None);
    }
}
