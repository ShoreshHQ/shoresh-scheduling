//! What a camp's remembered answers suggest on an import's questions (MEMO-3.3, MEMO-5.1,
//! MEMO-6.5, MEMO-6.9 to 6.11, INGEST-3.10), ported from the screens' `c/patterns`
//! (`patterns.js` suggestionsFor, builtInSuggestion, autoAnswersFor, withLearning, whose,
//! fromAnswers; `campWords.js` `CAMP_WORDS`), with the words a suggestion's card says
//! (`c/terms` listed and shortDate). It stands on the patterns in [`crate::patterns`].
//!
//! JavaScript's own rules are kept: an object's key is the id as text, `===` never matches a
//! list or an object, and names are put in reading order as `localeCompare` (numeric, base)
//! orders them, for the names a camp writes (see [`in_order`]).

use std::cmp::Ordering;

use serde_json::{Map, Value, json};

use crate::failure::Failure;
use crate::js::{compare_text, js_space, text, truthy};
use crate::letters;
use crate::patterns::{
    Group, date_parse, evaluate, group_key, missing, pattern_groups, templates_of, time,
};

/// The bar's answers (`LEARNING_BAR.instances`): how many answers a card names.
const SHOWN: usize = 3;

/// The only answer Shoresh fills in on its own (`AUTO_ANSWER`, MEMO-5.1).
const AUTO_ANSWER: &str = "fixed";

/// The templates whose answer Shoresh may fill in on its own (`AUTO_TEMPLATES`).
const AUTO_TEMPLATES: [&str; 2] = ["numbered", "meal"];

/// What a built-in suggestion says on its card (`KNEW_TEXT`, MEMO-6.9).
pub const KNEW_TEXT: &str = "Suggested from what Shoresh already knew";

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

/// JavaScript's `a === b` for two JSON values: a list or an object is never the same.
fn same(a: Option<&Value>, b: Option<&Value>) -> bool {
    match (a, b) {
        (None, None) | (Some(Value::Null), Some(Value::Null)) => true,
        (Some(Value::Bool(x)), Some(Value::Bool(y))) => x == y,
        (Some(Value::String(x)), Some(Value::String(y))) => x == y,
        (Some(Value::Number(x)), Some(Value::Number(y))) => x.as_f64() == y.as_f64(),
        _ => false,
    }
}

/// An object's key as JavaScript writes it: `String(id)`.
fn key_of(id: Option<&Value>) -> String {
    text(id)
}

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

/// `campWordOf`: the built-in camp word a name is, `(name, kind)`, or none. A later spelling
/// with the same key wins, as the screens' map keeps the last.
pub fn camp_word_of(name: &str) -> Option<(&'static str, &'static str)> {
    let key = word_key(name);
    if key.is_empty() {
        return None;
    }
    let mut found = None;
    for (word, kind, also) in CAMP_WORDS {
        for spelling in std::iter::once(&word).chain(also.iter()) {
            if word_key(spelling) == key {
                found = Some((word, kind));
            }
        }
    }
    found
}

/// The values a card's options offer (`card.options.map((o) => o.value)`).
fn option_values(card: &Value) -> Vec<Option<&Value>> {
    card.get("options")
        .and_then(Value::as_array)
        .map(|options| options.iter().map(|o| o.get("value")).collect())
        .unwrap_or_default()
}

fn offers(card: &Value, value: &Value) -> bool {
    option_values(card)
        .into_iter()
        .any(|v| same(v, Some(value)))
}

/// `builtInSuggestion`: what Shoresh already knew suggests for a card, or null (INGEST-3.10,
/// MEMO-6.9): only on a kind question, only a kind the card offers.
pub fn built_in_suggestion(card: &Value) -> Value {
    let id = card.get("id");
    let id = if truthy(id) { text(id) } else { String::new() };
    let Some(rest) = id.strip_prefix("kind|") else {
        return Value::Null;
    };
    let name = rest.split_once('|').map_or(rest, |(name, _)| name);
    match camp_word_of(name) {
        Some((word, kind)) if offers(card, &Value::from(kind)) => json!({
            "value": kind,
            "band": "knew",
            "template": "knew",
            "antecedent": word,
            "from": "what Shoresh already knew",
            "text": KNEW_TEXT,
        }),
        _ => Value::Null,
    }
}

/// A card's question as `templatesOf` reads it: `String(card.id || "")`.
fn question(card: &Value) -> String {
    let id = card.get("id");
    if truthy(id) { text(id) } else { String::new() }
}

/// `groupsByKey`: every pattern the answers show, by its key.
fn groups_by_key(rows: &[Value]) -> Vec<(String, Group)> {
    pattern_groups(rows)
        .into_iter()
        .map(|g| (group_key(&g.template, &g.antecedent), g))
        .collect()
}

fn group_of<'a>(groups: &'a [(String, Group)], key: &str) -> Option<&'a Group> {
    groups.iter().find(|(k, _)| k == key).map(|(_, g)| g)
}

/// The best suggestion so far: its rank (2 established, 1 suggest), its newest answer's time.
struct Best {
    rank: u8,
    newest: f64,
    value: Value,
    band: &'static str,
    template: &'static str,
    antecedent: String,
    supporters: Vec<Value>,
}

/// `suggest`: the answer a pattern at "suggest" or better suggests for a card, or none
/// (MEMO-3.3, MEMO-6.5).
fn suggest(card: &Value, groups: &[(String, Group)]) -> Option<Value> {
    let learn = card.get("learn").filter(|l| truthy(Some(l)));
    let learn_shape = learn
        .and_then(|l| l.get("shape"))
        .filter(|s| truthy(Some(s)));
    let mut best: Option<Best> = None;
    for t in templates_of(&question(card), None) {
        let Some(group) = group_of(groups, &group_key(t.template, &t.antecedent)) else {
            continue;
        };
        let ev = evaluate(group);
        let ev_band = ev.get("band").and_then(Value::as_str).unwrap_or("ask");
        if ev_band == "ask" {
            continue;
        }
        let verdict = ev.get("verdict").cloned().unwrap_or_default();
        let value = if t.template == "spelling" && verdict.as_str() == Some("same") {
            learn.and_then(|l| l.get("same")).cloned()
        } else {
            Some(verdict)
        };
        let Some(value) = value.filter(|v| truthy(Some(v))) else {
            continue;
        };
        if !offers(card, &value) {
            continue;
        }
        let shape = ev.get("shape").filter(|s| !s.is_null());
        let same_shape = shape.is_some() && same(shape, learn_shape.or(Some(&Value::Null)));
        let band = if ev_band == "established" && !same_shape {
            "suggest"
        } else if ev_band == "established" {
            "established"
        } else {
            "suggest"
        };
        let rank = if band == "established" { 2 } else { 1 };
        let supporters: Vec<Value> = ev
            .get("supporters")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let newest = supporters.first().map_or(0.0, time);
        if best
            .as_ref()
            .is_none_or(|b| rank > b.rank || (rank == b.rank && newest > b.newest))
        {
            best = Some(Best {
                rank,
                newest,
                value,
                band,
                template: t.template,
                antecedent: t.antecedent.clone(),
                supporters,
            });
        }
    }
    let Best {
        value,
        band,
        template,
        antecedent,
        supporters,
        ..
    } = best?;
    let from = from_answers(&supporters);
    Some(json!({
        "value": value,
        "band": band,
        "template": template,
        "antecedent": antecedent,
        "from": from,
        "text": format!("Suggested from {from}"),
    }))
}

/// `ownAnswersFor`: whether the camp has answered a question of the same pattern (MEMO-6.10).
fn own_answers_for(card: &Value, groups: &[(String, Group)]) -> bool {
    templates_of(&question(card), None)
        .iter()
        .any(|t| group_of(groups, &group_key(t.template, &t.antecedent)).is_some())
}

/// `suggestionsFor`: the cards' suggestions by card id, only for a card not answered yet; a
/// pattern in the camp's own answers before what Shoresh already knew (MEMO-6.10).
pub fn suggestions_for(
    cards: &[Value],
    rows: &[Value],
    remembered: &Map<String, Value>,
) -> Map<String, Value> {
    let groups = groups_by_key(rows);
    let mut out = Map::new();
    for card in cards {
        let id = key_of(card.get("id"));
        if remembered.contains_key(&id) {
            continue;
        }
        let s = suggest(card, &groups).or_else(|| {
            if own_answers_for(card, &groups) {
                None
            } else {
                Some(built_in_suggestion(card)).filter(|s| !s.is_null())
            }
        });
        if let Some(s) = s {
            out.insert(id, s);
        }
    }
    out
}

/// `appliesOnItsOwn` (MEMO-5.1): a steady pattern that a name is a fixed activity, on a kind
/// question.
fn applies_on_its_own(card: &Value, s: Option<&Value>) -> bool {
    let Some(s) = s else {
        return false;
    };
    let field = |k: &str| s.get(k).and_then(Value::as_str);
    question(card).starts_with("kind|")
        && field("band") == Some("established")
        && field("value") == Some(AUTO_ANSWER)
        && field("template").is_some_and(|t| AUTO_TEMPLATES.contains(&t))
}

/// `autoAnswersFor`: the answers Shoresh fills in on its own (MEMO-5.1), by card id, only for a
/// card not answered yet and not undone in this import.
pub fn auto_answers_for(
    cards: &[Value],
    rows: &[Value],
    remembered: &Map<String, Value>,
    undone: &[Value],
) -> Map<String, Value> {
    let suggestions = suggestions_for(cards, rows, remembered);
    let mut out = Map::new();
    for card in cards {
        let id = card.get("id");
        let key = key_of(id);
        let s = suggestions.get(&key);
        let skipped = undone.iter().any(|u| same(Some(u), id));
        if !truthy(card.get("answer"))
            && !skipped
            && applies_on_its_own(card, s)
            && let Some(Value::Object(s)) = s
        {
            let mut auto = s.clone();
            let from = s.get("from").and_then(Value::as_str).unwrap_or_default();
            auto.insert("text".into(), json!(format!("Auto-applied from {from}")));
            out.insert(key, Value::Object(auto));
        }
    }
    out
}

/// `withLearning`: the answers to remember, each with the question's shape and whether it agreed
/// with its card's suggestion (MEMO-3.2); the answers Shoresh filled in on its own left out
/// (MEMO-5.1).
pub fn with_learning(
    remember: &[Value],
    cards: &[Value],
    suggestions: &Map<String, Value>,
    auto: &Map<String, Value>,
) -> Vec<Value> {
    remember
        .iter()
        .filter(|entry| {
            let a = auto.get(&key_of(entry.get("key")));
            !(truthy(a) && same(a.and_then(|a| a.get("value")), entry.get("answer")))
        })
        .map(|entry| {
            let mut out = entry.as_object().cloned().unwrap_or_default();
            // A Map by card id: the last card with the id.
            let card = cards
                .iter()
                .rev()
                .find(|c| same(c.get("id"), entry.get("key")));
            let shape = card
                .and_then(|c| c.get("learn"))
                .filter(|l| truthy(Some(l)))
                .and_then(|l| l.get("shape"));
            if truthy(shape) {
                out.insert("shape".into(), shape.cloned().unwrap_or_default());
            }
            let s = suggestions.get(&key_of(entry.get("key")));
            if truthy(s) && same(s.and_then(|s| s.get("value")), entry.get("answer")) {
                out.insert("suggested".into(), Value::Bool(true));
            }
            Value::Object(out)
        })
        .collect()
}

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

const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/// The month (0 to 11) and day of a time in milliseconds since 1970, in UTC.
#[allow(clippy::cast_possible_truncation)]
fn month_day(ms: f64) -> (usize, i64) {
    let days = (ms / 86_400_000.0).floor() as i64;
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (usize::try_from(m - 1).unwrap_or_default(), d)
}

/// `c/terms` shortDate: "2026-07-03" is "Jul 3", never shifted by a time zone; a moment in time
/// the day it was, here in UTC where a browser takes its own time zone (register 115); "" when
/// it can't be read.
pub fn short_date(value: Option<&Value>) -> String {
    let given = if truthy(value) {
        text(value)
    } else {
        String::new()
    };
    let b = given.as_bytes();
    if b.len() == 10
        && b.get(4) == Some(&b'-')
        && b.get(7) == Some(&b'-')
        && b.iter()
            .enumerate()
            .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
    {
        let month: usize = given.get(5..7).and_then(|m| m.parse().ok()).unwrap_or(0);
        let day: u32 = given.get(8..10).and_then(|d| d.parse().ok()).unwrap_or(0);
        return match month.checked_sub(1).and_then(|m| MONTHS.get(m)) {
            Some(name) if day != 0 => format!("{name} {day}"),
            _ => String::new(),
        };
    }
    let ms = match value {
        Some(v) if !truthy(Some(v)) => f64::NAN,
        Some(Value::String(s)) => date_parse(s),
        Some(Value::Number(n)) => n
            .as_f64()
            .filter(|x| x.abs() <= 8.64e15)
            .map_or(f64::NAN, f64::trunc),
        Some(Value::Bool(true)) => 1.0,
        _ => f64::NAN,
    };
    if ms.is_nan() {
        return String::new();
    }
    let (month, day) = month_day(ms);
    MONTHS
        .get(month)
        .map_or_else(String::new, |name| format!("{name} {day}"))
}

/// `c/terms` listed: "A", "A and B", "A, B and C".
fn listed(names: &[String]) -> String {
    match names.split_last() {
        Some((last, rest)) if names.len() >= 3 => format!("{} and {last}", rest.join(", ")),
        _ => names.join(" and "),
    }
}

/// `joinNames`: "A, B and C", or "A, B, C and 2 more".
pub(crate) fn join_names(names: &[String], total: usize) -> String {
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
pub fn from_answers(supporters: &[Value]) -> String {
    let shown = supporters
        .get(..supporters.len().min(SHOWN))
        .unwrap_or_default();
    let mut names: Vec<Option<String>> = shown
        .iter()
        .map(|r| r.get("name").map(|n| text(Some(n))))
        .collect();
    in_order(&mut names);
    let names: Vec<String> = names.into_iter().map(Option::unwrap_or_default).collect();
    let names = join_names(&names, supporters.len());
    let mut people: Vec<String> = Vec::new();
    for r in shown {
        let who = whose(r);
        if !people.contains(&who) {
            people.push(who);
        }
    }
    if let [one] = people.as_slice() {
        let mut dates: Vec<String> = Vec::new();
        for r in shown {
            let d = short_date(r.get("answeredOn"));
            if !d.is_empty() && !dates.contains(&d) {
                dates.push(d);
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
        let who = whose(r);
        let who = if who == "your" { "yours".into() } else { who };
        let stamp = format!("{who} {}", short_date(r.get("answeredOn")))
            .trim_matches(js_space)
            .to_string();
        if !stamps.contains(&stamp) {
            stamps.push(stamp);
        }
    }
    format!("answers for {names} ({})", stamps.join(", "))
}

/// A request's list: missing or null is none; anything else but a list is a request error.
fn list<'a>(request: &'a Value, field: &'static str) -> Result<&'a [Value], Failure> {
    match request.get(field) {
        Some(Value::Array(items)) => Ok(items.as_slice()),
        Some(Value::Null) | None => Ok(&[]),
        Some(_) => Err(missing(field)),
    }
}

/// A request's object by id: missing or null is none; anything else but an object is a request
/// error.
fn by_id(request: &Value, field: &'static str) -> Result<Map<String, Value>, Failure> {
    match request.get(field) {
        Some(Value::Object(map)) => Ok(map.clone()),
        Some(Value::Null) | None => Ok(Map::new()),
        Some(_) => Err(missing(field)),
    }
}

/// The door's `patternSuggestions`: `{ cards, rows, remembered }` answers `suggestionsFor`.
pub fn ask_suggestions(request: &Value) -> Result<Value, Failure> {
    Ok(Value::Object(suggestions_for(
        list(request, "cards")?,
        list(request, "rows")?,
        &by_id(request, "remembered")?,
    )))
}

/// The door's `builtInSuggestion`: `{ card }` answers `builtInSuggestion`.
pub fn ask_built_in(request: &Value) -> Value {
    request
        .get("card")
        .filter(|c| c.is_object())
        .map_or(Value::Null, built_in_suggestion)
}

/// The door's `autoAnswers`: `{ cards, rows, remembered, undone }` answers `autoAnswersFor`.
pub fn ask_auto_answers(request: &Value) -> Result<Value, Failure> {
    Ok(Value::Object(auto_answers_for(
        list(request, "cards")?,
        list(request, "rows")?,
        &by_id(request, "remembered")?,
        list(request, "undone")?,
    )))
}

/// The door's `withLearning`: `{ remember, cards, suggestions, auto }` answers `withLearning`.
pub fn ask_with_learning(request: &Value) -> Result<Value, Failure> {
    Ok(Value::Array(with_learning(
        list(request, "remember")?,
        list(request, "cards")?,
        &by_id(request, "suggestions")?,
        &by_id(request, "auto")?,
    )))
}

/// `staleAuto`: the answers Shoresh filled in on its own whose question this import no longer
/// asks, by question key in code-unit order.
pub fn stale_auto(auto: &Map<String, Value>, cards: &[Value]) -> Vec<String> {
    let mut out: Vec<String> = auto
        .keys()
        .filter(|id| {
            !cards
                .iter()
                .any(|c| c.get("id").and_then(Value::as_str) == Some(id.as_str()))
        })
        .cloned()
        .collect();
    out.sort_by(|a, b| compare_text(a, b));
    out
}

/// `autoAppliedIn`: the answers Shoresh filled in on its own that this import saves (MEMO-5.1,
/// MEMO-7.5), each `{ key, answer }`, in key order.
pub fn auto_applied_in(remember: &[Value], auto: &Map<String, Value>) -> Vec<Value> {
    let mut out: Vec<Value> = remember
        .iter()
        .filter(|e| {
            let a = auto.get(&key_of(e.get("key")));
            truthy(a) && same(a.and_then(|a| a.get("value")), e.get("answer"))
        })
        .map(|e| {
            let mut o = Map::new();
            for k in ["key", "answer"] {
                if let Some(v) = e.get(k) {
                    o.insert(k.into(), v.clone());
                }
            }
            Value::Object(o)
        })
        .collect();
    out.sort_by(|a, b| compare_text(&text(a.get("key")), &text(b.get("key"))));
    out
}

/// The door's `staleAuto`: `{ auto, cards }` answers `staleAuto`.
pub fn ask_stale_auto(request: &Value) -> Result<Value, Failure> {
    Ok(Value::from(stale_auto(
        &by_id(request, "auto")?,
        list(request, "cards")?,
    )))
}

/// The door's `autoAppliedIn`: `{ remember, auto }` answers `autoAppliedIn`.
pub fn ask_auto_applied_in(request: &Value) -> Result<Value, Failure> {
    Ok(Value::Array(auto_applied_in(
        list(request, "remember")?,
        &by_id(request, "auto")?,
    )))
}

/// The door's `whose`: `{ row }` answers `whose`.
pub fn ask_whose(request: &Value) -> Value {
    Value::from(whose(request.get("row").unwrap_or(&Value::Null)))
}

/// The door's `fromAnswers`: `{ supporters }` answers `fromAnswers`.
pub fn ask_from_answers(request: &Value) -> Result<Value, Failure> {
    Ok(Value::from(from_answers(list(request, "supporters")?)))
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

    #[test]
    fn short_dates() {
        assert_eq!(short_date(Some(&json!("2026-07-03"))), "Jul 3");
        assert_eq!(short_date(Some(&json!("2026-13-03"))), "");
        assert_eq!(short_date(Some(&json!("2026-07-00"))), "");
        assert_eq!(short_date(Some(&json!("2026-07-03T12:00:00Z"))), "Jul 3");
        assert_eq!(short_date(None), "");
    }
}
