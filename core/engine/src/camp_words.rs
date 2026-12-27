//! The camp's own words for Shoresh's terms, as the server holds and saves them (decision 0006;
//! CORE-1.34 to 1.37, CORE-6.26 to 6.28): what each term reads as, the English plural and
//! article, and what a save of the camp's words writes or refuses. Pure rules: the part reads the
//! camp's words and saves what this answers (`docs/conversion/core-shape.md`).
//!
//! Ported from Apex (`CampWordRules`, `CampLabels`, `CampWordsSeen`, `CampWordRecords.changesOf`,
//! `CampLabels.TermLabel.toRecord`), with Apex's own text rules kept exactly: `==` on text ignores
//! case, `trim` takes off what is at or below a space, `isBlank` is Java's white space, and a
//! pattern's `.` never matches a line break. The screens' copy of these words (`c/terms`, step 9's
//! [`crate::terms`]) differs from Apex only in such edge cases (`docs/conversion/register.md`, 21).

use serde_json::{Map, Value, json};

use crate::failure::{Failure, Problem};

/// Every term a camp may give its own word, in glossary order, with Shoresh's own singular (the
/// camp-word picklist's values and labels, `CampLabel__c.ModelTerm__c`).
pub const TERMS: [(&str, &str); 42] = [
    ("Scheduler", "Scheduler"),
    ("Camper", "Camper"),
    ("Season", "Season"),
    ("Week", "Week"),
    ("WeekException", "Week exception"),
    ("RainyDay", "Rainy day"),
    ("RainPlan", "Rain plan"),
    ("Program", "Program"),
    ("Division", "Division"),
    ("Group", "Group"),
    ("Availability", "Availability"),
    ("TimeBlock", "Time block"),
    ("DraftSchedule", "Draft schedule"),
    ("Version", "Version"),
    ("PublishedSchedule", "Published schedule"),
    ("Activity", "Activity"),
    ("Location", "Location"),
    ("LocationType", "Location type"),
    ("StaffMember", "Staff member"),
    ("Placement", "Placement"),
    ("Length", "Length"),
    ("TimesPerWeek", "Times per week"),
    ("Lock", "Lock"),
    ("Elective", "Elective"),
    ("ElectiveSet", "Elective set"),
    ("Offering", "Offering"),
    ("Preference", "Preference"),
    ("LinkedChoice", "Linked choice"),
    ("Assignment", "Assignment"),
    ("FixedActivity", "Fixed activity"),
    ("RecurringActivity", "Recurring activity"),
    ("SpecialEvent", "Special event"),
    ("Station", "Station"),
    ("Team", "Team"),
    ("SpecialDay", "Special day"),
    ("Trip", "Trip"),
    ("GroupsThatFit", "Groups that fit"),
    ("GroupsAtOnce", "Groups at once"),
    ("Seats", "Seat"),
    ("MinimumToRun", "Minimum to run"),
    ("Conflict", "Conflict"),
    ("Shortfall", "Shortfall"),
];

/// Shoresh's own words the same in the plural (`CampLabels.SAME_IN_PLURAL`).
const SAME_IN_PLURAL: [&str; 5] = [
    "Availability",
    "Groups at once",
    "Groups that fit",
    "Minimum to run",
    "Times per week",
];

/// Where a pattern's `.` stops in Java (and so Apex): a line break of any kind.
fn line_break(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{85}' | '\u{2028}' | '\u{2029}')
}

/// Apex `toLowerCase`, for the context user's English locale.
fn lower(word: &str) -> String {
    word.to_lowercase()
}

/// Java's `Character.isWhitespace`, which Apex `isBlank` asks of every character.
pub(crate) fn java_space(c: char) -> bool {
    matches!(
        c,
        '\t' | '\n'
            | '\u{0B}'
            | '\u{0C}'
            | '\r'
            | '\u{1C}'..='\u{1F}'
                | ' '
                | '\u{1680}'
                | '\u{2000}'..='\u{2006}'
                | '\u{2008}'..='\u{200A}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{205F}'
                | '\u{3000}'
    )
}

/// Apex `String.isBlank(word) ? '' : word.trim()`: blank is empty or all white space, and trim
/// takes off every character at or below a space from both ends.
fn cleaned(word: Option<&str>) -> String {
    match word {
        Some(w) if !w.chars().all(java_space) => w.trim_matches(|c| c <= ' ').to_string(),
        _ => String::new(),
    }
}

/// Apex `==` on text: the same letters, capitals aside (Java `equalsIgnoreCase`, letter by
/// letter).
pub(crate) fn same_text(a: &str, b: &str) -> bool {
    let one_case = |c: char, upper: bool| {
        let mut m: Vec<char> = if upper {
            c.to_uppercase().collect()
        } else {
            c.to_lowercase().collect()
        };
        if m.len() == 1 {
            m.pop().unwrap_or(c)
        } else {
            c
        }
    };
    let (a, b): (Vec<u16>, Vec<u16>) = (a.encode_utf16().collect(), b.encode_utf16().collect());
    a.len() == b.len()
        && char::decode_utf16(a.iter().copied())
            .zip(char::decode_utf16(b.iter().copied()))
            .all(|(x, y)| match (x, y) {
                (Ok(x), Ok(y)) => {
                    x == y
                        || one_case(x, true) == one_case(y, true)
                        || one_case(x, false) == one_case(y, false)
                }
                (x, y) => x == y,
            })
}

/// CORE-1.35, `CampWordRules.pluralOf`: "ies" after a consonant and y, "es" after s, x, z, ch and
/// sh, else "s". Read on the word in lower case; only a small final y gives way to "ies": a word
/// ending in a capital Y ("SKY", "CY") takes a plain "s", as capitals stay as typed.
pub fn plural_of(singular: &str) -> String {
    let low = lower(singular);
    let one_line = !low.chars().any(line_break);
    let mut back = low.chars().rev();
    let last = back.next();
    let vowel_y = one_line && last == Some('y') && back.next().is_some_and(|c| "aeiou".contains(c));
    if singular.ends_with('y') && !vowel_y {
        return format!("{}ies", singular.strip_suffix('y').unwrap_or(singular));
    }
    if one_line && ["s", "x", "z", "ch", "sh"].iter().any(|e| low.ends_with(e)) {
        return format!("{singular}es");
    }
    format!("{singular}s")
}

/// `CampLabels.pluralOf`: Shoresh's own plural of one of its words.
pub(crate) fn standard_plural(singular: &str) -> String {
    if SAME_IN_PLURAL.contains(&singular) {
        singular.to_string()
    } else {
        plural_of(singular)
    }
}

/// `CampWordRules.withArticle`: "a time block", "an Edah", "an hour", "a Unit", by the word's
/// sound.
pub fn with_article(word: &str) -> String {
    let low = lower(word);
    let one_line = !low.chars().any(line_break);
    let starts = |list: &[&str]| list.iter().any(|p| low.starts_with(p));
    let vowel_sound = one_line
        && (starts(&["hour", "honest", "hono", "heir"])
            || (low.chars().next().is_some_and(|c| "aeiou".contains(c))
                && !starts(&[
                    "uni", "use", "usu", "uti", "ure", "one", "once", "eu", "ewe",
                ])));
    format!("{} {word}", if vowel_sound { "an" } else { "a" })
}

/// CORE-1.36, `CampWordRules.said`: an offering is said in the camp's Elective words. Apex
/// names a term capitals aside here (`==`), and exactly where it looks a term up in a map.
fn said(term: &str) -> &str {
    if same_text(term, "Offering") {
        "Elective"
    } else {
        term
    }
}

fn standard(term: &str) -> Option<&'static str> {
    TERMS.iter().find(|(t, _)| *t == term).map(|(_, s)| *s)
}

/// One word the camp set.
#[derive(Debug, Clone)]
struct Word {
    term: String,
    singular: String,
    plural: String,
}

/// A camp's words, as the camp set them (`CampLabels`): by term, a later one for the same term
/// replacing an earlier.
#[derive(Debug, Clone, Default)]
pub struct CampWords {
    custom: Vec<Word>,
}

/// The request's field `name`, a list of objects whose `keys` are each text.
fn rows<'a>(request: &'a Value, name: &'static str) -> Result<&'a Vec<Value>, Failure> {
    request
        .get(name)
        .and_then(Value::as_array)
        .ok_or_else(|| missing(name))
}

fn missing(field: &'static str) -> Failure {
    Failure::Refused {
        problem: Problem {
            field: Some(field),
            ..Problem::of("requestMissing")
        },
    }
}

fn refused(problem: Problem) -> Failure {
    Failure::Refused { problem }
}

impl CampWords {
    /// The camp's words from the request's `words`: `[{ term, singular, plural }]`, each text.
    pub fn read(request: &Value) -> Result<Self, Failure> {
        let mut custom: Vec<Word> = Vec::new();
        for row in rows(request, "words")? {
            let field = |k: &str| row.get(k).and_then(Value::as_str).map(str::to_string);
            let (Some(term), Some(singular), Some(plural)) =
                (field("term"), field("singular"), field("plural"))
            else {
                return Err(missing("words"));
            };
            let word = Word {
                term,
                singular,
                plural,
            };
            match custom.iter_mut().find(|w| w.term == word.term) {
                Some(old) => *old = word,
                None => custom.push(word),
            }
        }
        Ok(Self { custom })
    }

    fn own(&self, term: &str) -> Option<&Word> {
        self.custom.iter().find(|w| w.term == term)
    }

    /// CORE-1.34, `CampWordRules.followed`: a word the camp left standard that follows the
    /// camp's word it belongs to, or None.
    fn followed(&self, term: &str) -> Option<(String, String)> {
        if self.own(term).is_some() {
            return None;
        }
        if same_text(term, "ElectiveSet")
            && let Some(e) = self.own("Elective")
        {
            return Some((e.singular.clone(), e.plural.clone()));
        }
        if (same_text(term, "GroupsThatFit") || same_text(term, "GroupsAtOnce"))
            && let Some(g) = self.own("Group")
        {
            let tail = if same_text(term, "GroupsThatFit") {
                " that fit"
            } else {
                " at once"
            };
            let word = format!("{}{tail}", g.plural);
            return Some((word.clone(), word));
        }
        None
    }

    /// `CampLabels.words`: the camp's own, else the ones it follows, else Shoresh's; None for a
    /// term Shoresh doesn't have.
    fn words(&self, term: &str) -> Option<(String, String)> {
        if let Some(w) = self.own(term) {
            return Some((w.singular.clone(), w.plural.clone()));
        }
        self.followed(term)
            .or_else(|| standard(term).map(|s| (s.to_string(), standard_plural(s))))
    }

    /// The camp typed this word, or it follows one the camp typed.
    fn is_camp_word(&self, asked: &str) -> bool {
        let term = said(asked);
        self.own(term).is_some() || self.followed(term).is_some()
    }

    /// The term's singular and plural as said (an offering in the Elective words).
    fn said_words(&self, asked: &str) -> Result<(String, String), Failure> {
        self.words(said(asked)).ok_or_else(|| missing("terms"))
    }

    /// What one term reads as everywhere (`CampLabels` singular, plural, in a sentence, with
    /// its article, and whether it follows another word).
    fn said_row(&self, term: &str) -> Result<Value, Failure> {
        let (one, many) = self.said_words(term)?;
        let camp = self.is_camp_word(term);
        let in_sentence = |w: &str| if camp { w.to_string() } else { lower(w) };
        Ok(json!({
            "term": term,
            "singular": one,
            "plural": many,
            "singularInSentence": in_sentence(&one),
            "pluralInSentence": in_sentence(&many),
            "withArticle": with_article(&in_sentence(&one)),
            "follows": self.followed(term).is_some(),
        }))
    }

    /// `CampLabels.all`: every term with its words, as the Camp words screen lists them.
    fn all(&self) -> Vec<Listed> {
        TERMS
            .iter()
            .map(|(term, model)| {
                let (singular, plural) = self
                    .words(term)
                    .unwrap_or_else(|| ((*model).into(), standard_plural(model)));
                Listed {
                    term,
                    model_singular: model,
                    model_plural: standard_plural(model),
                    singular,
                    plural,
                    custom: self.own(term).is_some(),
                }
            })
            .collect()
    }
}

/// One row of the Camp words list (`CampLabels.TermLabel` as read).
struct Listed {
    term: &'static str,
    model_singular: &'static str,
    model_plural: String,
    singular: String,
    plural: String,
    custom: bool,
}

impl Listed {
    /// "Bunk / Bunks", as the screens show a word (`CampLabelSaves.shown`).
    fn shown(&self) -> String {
        format!("{} / {}", self.singular, self.plural)
    }

    fn to_json(&self) -> Value {
        json!({
            "term": self.term,
            "modelSingular": self.model_singular,
            "modelPlural": self.model_plural,
            "singular": self.singular,
            "plural": self.plural,
            "isCustom": self.custom,
        })
    }
}

/// The door's `campWords`: `{ words, terms, all }` answers what each term in `terms` reads as,
/// the Elective seats screen's name, and with `all: true` the whole Camp words list.
pub fn read(request: &Value) -> Result<Value, Failure> {
    let camp = CampWords::read(request)?;
    let said = rows(request, "terms")?
        .iter()
        .map(|t| t.as_str().ok_or_else(|| missing("terms")))
        .map(|t| t.and_then(|t| camp.said_row(t)))
        .collect::<Result<Vec<_>, _>>()?;
    let (elective, _) = camp.said_words("Elective")?;
    let (_, seats) = camp.said_words("Seats")?;
    let mut out = Map::new();
    out.insert("said".into(), Value::Array(said));
    out.insert(
        "electiveSeatsTitle".into(),
        Value::from(format!("{elective} {}", lower(&seats))),
    );
    if request.get("all") == Some(&Value::Bool(true)) {
        out.insert(
            "all".into(),
            Value::Array(camp.all().iter().map(Listed::to_json).collect()),
        );
    }
    Ok(Value::Object(out))
}

/// The door's `englishWords`: `{ english: [word] }` answers each word's plural and article
/// (`CampWordRules.pluralOf`, `withArticle`).
pub fn english(request: &Value) -> Result<Value, Failure> {
    rows(request, "english")?
        .iter()
        .map(|w| {
            let w = w.as_str().ok_or_else(|| missing("english"))?;
            Ok(json!({ "word": w, "plural": plural_of(w), "withArticle": with_article(w) }))
        })
        .collect::<Result<Vec<_>, _>>()
        .map(Value::Array)
}

/// One word sent to be saved: its term, the words typed, and what it showed when seen.
struct Sent<'a> {
    term: &'a str,
    singular: Option<&'a str>,
    plural: Option<&'a str>,
}

/// The door's `campWordsSave`: `{ words, sent }`, the camp's words as they are now and the
/// words sent (`[{ term, singular, plural, seen }]`), answers what saving them writes,
/// `{ added, changed, removed }` (each `[{ term, singular, plural }]`), or why nothing is saved
/// (`CampWordsSeen.refuseChanged`, then `CampWordRecords.changesOf`; CORE-1.37, CORE-6.26,
/// CORE-6.27, CORE-6.28).
pub fn save(request: &Value) -> Result<Value, Failure> {
    let camp = CampWords::read(request)?;
    let now = camp.all();
    let mut taken: Vec<&str> = Vec::new();
    let mut checked: Vec<(Sent, &Listed)> = Vec::new();
    let mut changed: Vec<Value> = Vec::new();
    for row in rows(request, "sent")? {
        let text = |k: &str| row.get(k).and_then(Value::as_str);
        // Refused when the row names no term Shoresh has, names one twice, or says nothing of
        // what was seen.
        let listed = text("term").and_then(|t| now.iter().find(|l| l.term == t));
        let seen = text("seen");
        let (Some(listed), Some(seen)) = (listed, seen) else {
            return Err(refused(Problem::of("cantSaveThat")));
        };
        if taken.contains(&listed.term) {
            return Err(refused(Problem::of("cantSaveThat")));
        }
        taken.push(listed.term);
        let sent = Sent {
            term: listed.term,
            singular: text("singular"),
            plural: text("plural"),
        };
        if !as_seen(&sent, listed, seen) {
            let follows = camp.followed(listed.term).is_some();
            changed.push(json!({
                "term": listed.term,
                "now": listed.shown(),
                "standardWords": !(listed.custom || follows),
            }));
        }
        checked.push((sent, listed));
    }
    if !changed.is_empty() {
        return Err(Failure::ChangedSince {
            problem: Problem::of("changedSince").with("words", Value::Array(changed)),
        });
    }
    let (mut added, mut kept, mut removed) = (Vec::new(), Vec::new(), Vec::new());
    for (sent, listed) in checked {
        match record_of(&camp, &sent, listed)? {
            Some(word) if listed.custom => kept.push(word),
            Some(word) => added.push(word),
            None if listed.custom => {
                if let Some(w) = camp.own(listed.term) {
                    removed.push(json!({
                        "term": w.term, "singular": w.singular, "plural": w.plural
                    }));
                }
            }
            None => {}
        }
    }
    Ok(json!({ "added": added, "changed": kept, "removed": removed }))
}

/// `CampWordsSeen.asSeen`: still what the person saw (capitals and spaces count), or someone
/// else already made the same change.
fn as_seen(sent: &Sent, now: &Listed, seen: &str) -> bool {
    let shown = now.shown();
    if shown == seen {
        return true;
    }
    let (one, many) = (cleaned(sent.singular), cleaned(sent.plural));
    if one.is_empty() && many.is_empty() {
        // Put back to Shoresh's own: someone else did so too.
        return !now.custom;
    }
    shown == format!("{one} / {many}")
}

/// `CampWordRecords.recordOf`: the word to save for a row, or None when the term should read
/// as Shoresh's own (or keep following). CORE-1.34: a word that follows a camp word stays
/// following while left as shown or blank; its standard word typed in is kept as its own.
fn record_of(camp: &CampWords, sent: &Sent, now: &Listed) -> Result<Option<Value>, Failure> {
    if now.custom || camp.followed(sent.term).is_none() {
        return to_record(sent, now);
    }
    let typed = cleaned(sent.singular);
    if !same_text(&typed, now.model_singular) {
        let reads = camp.said_words(sent.term)?.0;
        return if typed.is_empty() || same_text(&typed, &reads) {
            Ok(None)
        } else {
            to_record(sent, now)
        };
    }
    Ok(Some(json!({
        "term": sent.term,
        "singular": now.model_singular,
        "plural": now.model_plural,
    })))
}

/// `CampLabels.TermLabel.toRecord`: the word to save, or None when both are blank or they are
/// Shoresh's own (capitals aside: typing "group / groups" puts back Shoresh's own); refused
/// when only one is given.
fn to_record(sent: &Sent, now: &Listed) -> Result<Option<Value>, Failure> {
    let (one, many) = (cleaned(sent.singular), cleaned(sent.plural));
    let standard = same_text(
        &format!("{one}/{many}"),
        &format!("{}/{}", now.model_singular, now.model_plural),
    );
    if (one.is_empty() && many.is_empty()) || standard {
        return Ok(None);
    }
    if one.is_empty() || many.is_empty() {
        return Err(refused(
            Problem::of("bothWords").with("term", Value::from(sent.term)),
        ));
    }
    Ok(Some(
        json!({ "term": sent.term, "singular": one, "plural": many }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn core_1_35_one_plural_rule() {
        assert_eq!(plural_of("Activity"), "Activities");
        assert_eq!(plural_of("Day"), "Days");
        assert_eq!(plural_of("Lunch"), "Lunches");
        assert_eq!(plural_of("Box"), "Boxes");
        // CORE-1.35 (2026-12-27): capitals stay as typed and only a small y gives way to "ies",
        // so a capital Y takes a plain "s" (the shared cases words-006 and words-009).
        assert_eq!(plural_of("SKY"), "SKYs");
        assert_eq!(plural_of("CY"), "CYs");
        assert_eq!(plural_of("SkY"), "SkYs");
        assert_eq!(plural_of("BUNK"), "BUNKs");
        assert_eq!(plural_of("CIT"), "CITs");
        assert_eq!(plural_of("Sky"), "Skies");
        assert_eq!(plural_of("sky"), "skies");
        // A line break stops Apex's patterns.
        assert_eq!(plural_of("a\nbox"), "a\nboxs");
        assert_eq!(standard_plural("Times per week"), "Times per week");
    }

    #[test]
    fn articles_by_sound() {
        assert_eq!(with_article("hour"), "an hour");
        assert_eq!(with_article("Unit"), "a Unit");
        assert_eq!(with_article("Edah"), "an Edah");
        assert_eq!(with_article("Edah\nx"), "a Edah\nx");
    }

    #[test]
    fn apex_text_rules() {
        assert!(same_text("group / groups", "Group / Groups"));
        assert!(!same_text("Group", "Groups"));
        assert_eq!(cleaned(Some("  Bunk\t")), "Bunk");
        assert_eq!(cleaned(Some("\u{2003}")), "");
        assert_eq!(cleaned(Some("\u{a0}Bunk")), "\u{a0}Bunk");
        assert_eq!(cleaned(None), "");
    }

    #[test]
    fn a_later_word_for_a_term_wins() {
        let camp = CampWords::read(&json!({ "words": [
            { "term": "Group", "singular": "Bunk", "plural": "Bunks" },
            { "term": "Group", "singular": "Cabin", "plural": "Cabins" }
        ]}))
        .ok()
        .unwrap_or_default();
        assert_eq!(camp.words("Group").map(|w| w.0), Some("Cabin".into()));
    }
}
