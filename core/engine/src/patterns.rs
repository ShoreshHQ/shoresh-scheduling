//! Patterns in a camp's remembered answers (MEMO-3.1 to 3.4, MEMO-4.1, MEMO-4.5), ported from
//! the screens' `c/patterns` (`patterns.js` templatesOf, patternGroups, evaluate, patternsOf)
//! with the name rules they stand on (`c/importEngine` `names.js` similarity, foldName). Nothing
//! is stored but the answers: every pattern is worked out from them each time.
//!
//! JavaScript's own rules are kept: text is UTF-16 code units where `patterns.js` indexes it,
//! `\s` and `trim` are JavaScript's white space, `\d` is an ASCII digit, `\p{L}` and `\p{N}` are
//! the tables in [`crate::letters`], and lists sort by code unit.

use serde_json::{Map, Value, json};

use crate::failure::{Failure, Problem};
use crate::js::{compare_text, js_space, text, truthy};
use crate::letters;

/// The bar (`LEARNING_BAR`): three answers, from two imports, one picked without a suggestion.
const BAR_INSTANCES: usize = 3;
const BAR_IMPORTS: usize = 2;
const BAR_EXPLICIT: usize = 1;

/// A forgotten pattern's key starts so (`PATTERN_PREFIX`).
const PATTERN_PREFIX: &str = "pattern|";

/// The meals a meal pattern knows (`MEAL`).
const MEALS: [&str; 5] = ["lunch", "menucha", "breakfast", "dinner", "snack"];

/// A numbered name's shortest stem (`MIN_STEM` in `patterns.js`).
const MIN_STEM: usize = 3;

/// The shortest folded name the endings and one-letter rules read (`MIN_STEM` in `names.js`).
const MIN_NAME: usize = 4;

/// `keyPart`: "\" and "|" each after a "\".
pub fn key_part(value: &str) -> String {
    value.replace('\\', "\\\\").replace('|', "\\|")
}

/// `keyParts`: a key's parts, a "\" taking the character after it as itself.
pub fn key_parts(key: &str) -> Vec<String> {
    let units: Vec<u16> = key.encode_utf16().collect();
    let mut parts = Vec::new();
    let mut part: Vec<u16> = Vec::new();
    let mut i = 0;
    while let Some(&u) = units.get(i) {
        if u == u16::from(b'\\') && i + 1 < units.len() {
            i += 1;
            part.extend(units.get(i));
        } else if u == u16::from(b'|') {
            parts.push(String::from_utf16_lossy(&part));
            part.clear();
        } else {
            part.push(u);
        }
        i += 1;
    }
    parts.push(String::from_utf16_lossy(&part));
    parts
}

/// JavaScript's `trim()`.
fn trim(value: &str) -> &str {
    value.trim_matches(js_space)
}

/// `loose`: trimmed, each run of white space one space, lower case.
fn loose(value: &str) -> String {
    let mut out = String::new();
    let mut space = false;
    for c in trim(value).chars() {
        if js_space(c) {
            space = true;
        } else {
            if space {
                out.push(' ');
                space = false;
            }
            out.push(c);
        }
    }
    out.to_lowercase()
}

fn utf16_len(value: &str) -> usize {
    value.encode_utf16().count()
}

/// `stem`: a numbered name's stem ("Lunch 2" gives "lunch"): the name less its trailing digits
/// and the space before them, trimmed, at least three long and with no digit; else none.
pub fn stem(name: &str) -> Option<String> {
    let name = loose(name);
    let without_digits = name.trim_end_matches(|c: char| c.is_ascii_digit());
    if without_digits.len() == name.len() {
        return None;
    }
    let base = trim(without_digits).to_string();
    (utf16_len(&base) >= MIN_STEM && !base.chars().any(|c| c.is_ascii_digit())).then_some(base)
}

/// `isMeal`: a meal's name, the whole name only ("Lunch", "Lunch 3"; not "Snack Shack"),
/// capitals aside.
pub fn is_meal(name: &str) -> bool {
    let name = trim(name);
    MEALS.iter().any(|meal| {
        name.get(..meal.len())
            .is_some_and(|head| head.eq_ignore_ascii_case(meal))
            && name.get(meal.len()..).is_some_and(|rest| {
                let digits = rest.trim_start_matches(js_space);
                rest.is_empty()
                    || (!digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit()))
            })
    })
}

/// `listMark`: the mark a list's names are split by.
fn list_mark(value: &str) -> Option<&'static str> {
    if let Some(mark) = [";", ",", " / "].into_iter().find(|m| value.contains(m)) {
        return Some(mark.trim());
    }
    let chars: Vec<char> = value.chars().collect();
    chars
        .windows(3)
        .any(|w| matches!(w, [a, '/', b] if !js_space(*a) && !js_space(*b)))
        .then_some("/")
}

/// `foldName`: letters and digits only, lower case, with "&" and "+" read as "and".
pub fn fold_name(name: &str) -> String {
    name.to_lowercase()
        .replace(['&', '+'], " and ")
        .chars()
        .filter(|c| letters::letter(*c) || letters::number(*c))
        .collect()
}

/// `digitsOf`: each run of digits, joined by ",".
fn digits_of(value: &str) -> String {
    value
        .split(|c: char| !c.is_ascii_digit())
        .filter(|run| !run.is_empty())
        .collect::<Vec<_>>()
        .join(",")
}

fn is_digit_unit(u: Option<&u16>) -> bool {
    u.is_some_and(|u| (u16::from(b'0')..=u16::from(b'9')).contains(u))
}

/// `differentEnding`: "Swim" / "Swimming", "Art" / "Arts".
fn different_ending(a: &[u16], b: &[u16]) -> bool {
    let (short, long) = if a.len() <= b.len() { (a, b) } else { (b, a) };
    let Some(tail) = long.strip_prefix(short) else {
        return false;
    };
    let tail = String::from_utf16_lossy(tail);
    if short.len() < MIN_NAME {
        return short.len() >= 3 && matches!(tail.as_str(), "s" | "es");
    }
    let ending = |t: &str| matches!(t, "s" | "es" | "ed" | "d" | "ing" | "er" | "ers");
    let tail_units: Vec<u16> = tail.encode_utf16().collect();
    let doubled = match (tail_units.first(), short.last()) {
        (Some(first), Some(last)) if first == last => tail_units.get(1..),
        _ => None,
    };
    ending(&tail)
        || doubled.is_some_and(|d| {
            matches!(
                String::from_utf16_lossy(d).as_str(),
                "ing" | "ed" | "er" | "ers"
            )
        })
}

/// `oneLetterApart`: one edit apart (a letter changed, added, dropped, or two neighbours
/// swapped), the edit a letter and not part of a code like "3A". By UTF-16 code unit.
fn one_letter_apart(a: &[u16], b: &[u16]) -> bool {
    if a.len().min(b.len()) < MIN_NAME || a.len().abs_diff(b.len()) > 1 {
        return false;
    }
    let i = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    if i == a.len() && i == b.len() {
        return false;
    }
    let changed = a.get(i).or_else(|| b.get(i));
    if is_digit_unit(changed) || (i > 0 && is_digit_unit(a.get(i - 1))) {
        return false;
    }
    let from = |s: &[u16], k: usize| s.get(k..).unwrap_or_default().to_vec();
    if a.len() == b.len() {
        let swapped = a.get(i) == b.get(i + 1)
            && a.get(i + 1) == b.get(i)
            && from(a, i + 2) == from(b, i + 2);
        return swapped || from(a, i + 1) == from(b, i + 1);
    }
    if a.len() > b.len() {
        from(a, i + 1) == from(b, i)
    } else {
        from(a, i) == from(b, i + 1)
    }
}

/// `letteredApart`: names that differ only in a word of one letter ("Bunk A" / "Bunk B").
fn lettered_apart(a: &str, b: &str) -> bool {
    // JavaScript's split(/\s+/) takes a run of white space as one cut.
    let split = |x: &str| -> Vec<String> {
        let lowered = x.to_lowercase();
        let t = trim(&lowered);
        let mut out = vec![String::new()];
        let mut space = false;
        for c in t.chars() {
            if js_space(c) {
                space = true;
            } else {
                if space {
                    out.push(String::new());
                    space = false;
                }
                if let Some(last) = out.last_mut() {
                    last.push(c);
                }
            }
        }
        out
    };
    let (wa, wb) = (split(a), split(b));
    if wa.len() != wb.len() {
        return false;
    }
    let one_letter = |w: &str| {
        let mut cs = w.chars();
        matches!((cs.next(), cs.next()), (Some(c), None) if letters::letter(c))
    };
    let differ = wa.iter().zip(&wb).filter(|(x, y)| x != y).count();
    differ == 1
        && wa
            .iter()
            .zip(&wb)
            .all(|(x, y)| x == y || (one_letter(x) && one_letter(y)))
}

/// `similarity`: why two names may be the same ("spelling", "ending", "letter"), or none.
pub fn similarity(a: &str, b: &str) -> Option<&'static str> {
    if a == b || lettered_apart(a, b) {
        return None;
    }
    let (fa, fb) = (fold_name(a), fold_name(b));
    if fa.is_empty() || fb.is_empty() {
        return None;
    }
    if fa == fb {
        return Some("spelling");
    }
    if digits_of(&fa) != digits_of(&fb) {
        return None;
    }
    let (ua, ub): (Vec<u16>, Vec<u16>) = (fa.encode_utf16().collect(), fb.encode_utf16().collect());
    if different_ending(&ua, &ub) {
        return Some("ending");
    }
    one_letter_apart(&ua, &ub).then_some("letter")
}

/// One pattern a question belongs to: `{ template, antecedent, verdict, name }`.
#[derive(Debug, Clone)]
pub struct Template {
    /// The template's name (`numbered`, `meal`, `spelling`, `list`, `together`).
    pub template: &'static str,
    /// Which pattern of the template the question belongs to.
    pub antecedent: String,
    /// What the answer says, when it is one the template reads.
    pub verdict: Option<String>,
    /// The question in camp words, for the examples.
    pub name: String,
}

impl Template {
    fn to_json(&self) -> Value {
        json!({
            "template": self.template,
            "antecedent": self.antecedent,
            "verdict": self.verdict,
            "name": self.name,
        })
    }
}

/// The answer, when it is one of these words (`[...].includes(answer)`).
fn one_of(answer: Option<&Value>, words: &[&str]) -> Option<String> {
    answer
        .and_then(Value::as_str)
        .filter(|a| words.contains(a))
        .map(str::to_string)
}

/// `templatesOf`: the patterns a question belongs to, with what its answer says.
pub fn templates_of(question: &str, answer: Option<&Value>) -> Vec<Template> {
    let mut p: Vec<Option<String>> = key_parts(question).into_iter().map(Some).collect();
    // A kind key is written unescaped: the name to the first "|", then the program.
    if let Some(rest) = question.strip_prefix("kind|") {
        let (name, program) = rest.split_once('|').unwrap_or((rest, ""));
        p.resize(p.len().max(3), None);
        if let Some(slot) = p.get_mut(1) {
            *slot = Some(name.to_string());
        }
        if let Some(slot) = p.get_mut(2) {
            *slot = Some(program.to_string());
        }
    }
    let part = |i: usize| p.get(i).cloned().flatten().filter(|s| !s.is_empty());
    let mut out = Vec::new();
    match p.first().cloned().flatten().as_deref() {
        Some("kind") if part(1).is_some() => {
            let name1 = part(1).unwrap_or_default();
            let verdict = one_of(answer, &["fixed", "recurring", "activity"]);
            let program =
                part(2).map_or_else(String::new, |p2| format!("|{}", key_part(&loose(&p2))));
            let name = part(2).map_or_else(|| name1.clone(), |p2| format!("{name1} ({p2})"));
            if let Some(s) = stem(&name1) {
                out.push(Template {
                    template: "numbered",
                    antecedent: format!("{}{program}", key_part(&s)),
                    verdict: verdict.clone(),
                    name: name.clone(),
                });
            }
            if is_meal(&name1) {
                out.push(Template {
                    template: "meal",
                    antecedent: format!("meal{program}"),
                    verdict,
                    name,
                });
            }
        }
        Some("similar") if part(4).is_some() && part(5).is_some() => {
            let (p4, p5) = (part(4).unwrap_or_default(), part(5).unwrap_or_default());
            if let Some(reason) = similarity(&p4, &p5) {
                let verdict = match answer.and_then(Value::as_str) {
                    Some("a" | "b") => Some("same".to_string()),
                    Some("different") => Some("different".to_string()),
                    _ => None,
                };
                // p[1] as JavaScript writes it in a template: missing reads "undefined".
                let p1 = p.get(1).map_or_else(
                    || "undefined".to_string(),
                    |s| s.clone().unwrap_or_default(),
                );
                out.push(Template {
                    template: "spelling",
                    antecedent: format!("{p1}|{reason}"),
                    verdict,
                    name: format!("\u{201c}{p4}\u{201d} / \u{201c}{p5}\u{201d}"),
                });
            }
        }
        Some("list") if part(1).is_some() => {
            let p1 = part(1).unwrap_or_default();
            if let Some(mark) = list_mark(&p1) {
                out.push(Template {
                    template: "list",
                    antecedent: mark.to_string(),
                    verdict: one_of(answer, &["one", "several"]),
                    name: p1,
                });
            }
        }
        Some("split") if part(1).is_some() => {
            out.push(Template {
                template: "together",
                antecedent: "group".to_string(),
                verdict: one_of(answer, &["split", "keep"]),
                name: part(1).unwrap_or_default(),
            });
        }
        _ => {}
    }
    out
}

/// `time`: when the row was saved, as `Date.parse(row.savedAt || "") || 0`.
pub(crate) fn time(row: &Value) -> f64 {
    let saved = row.get("savedAt");
    if !truthy(saved) {
        return 0.0;
    }
    let parsed = date_parse(&text(saved));
    if parsed.is_nan() { 0.0 } else { parsed }
}

/// `questionOf`: `String(row.key ?? row.question ?? "")`.
fn question_of(row: &Value) -> String {
    let given = |k: &str| row.get(k).filter(|v| !v.is_null());
    given("key")
        .or_else(|| given("question"))
        .map_or_else(String::new, |v| text(Some(v)))
}

fn digits_value(s: &str) -> Option<i64> {
    (!s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
        .then(|| s.parse().ok())
        .flatten()
}

/// Days from 1970-01-01 to the date (proleptic Gregorian).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// `Date.parse` for ECMAScript's date-time string format (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`,
/// then `THH:mm`, `:ss`, `.sss`, `Z` or `±HH:mm`; a six-digit year with a sign; as V8 reads it,
/// a day up to 31 in any month, running on into the next, and `t`, `z` in small letters), the format
/// the part sends (an Apex Datetime written as JSON). A date-time with no offset is read as
/// UTC here, where JavaScript reads it in the machine's time zone, and the other text
/// JavaScript's engines also try to read is NaN here (register 113).
pub fn date_parse(s: &str) -> f64 {
    parse_iso(s).unwrap_or(f64::NAN)
}

/// Two digits at the start of the text, and the rest.
fn two(t: &str) -> Option<(i64, &str)> {
    Some((digits_value(t.get(..2)?)?, t.get(2..)?))
}

#[allow(clippy::cast_precision_loss)]
fn parse_iso(s: &str) -> Option<f64> {
    let (year, rest) = if let Some(r) = s.strip_prefix('+').or_else(|| s.strip_prefix('-')) {
        let y = digits_value(r.get(..6)?)?;
        if s.starts_with('-') && y == 0 {
            return None;
        }
        (if s.starts_with('-') { -y } else { y }, r.get(6..)?)
    } else {
        (digits_value(s.get(..4)?)?, s.get(4..)?)
    };
    let (mut month, mut day, mut rest) = (1, 1, rest);
    if let Some(r) = rest.strip_prefix('-') {
        let (m, r) = two(r)?;
        month = m;
        rest = r;
        if let Some(r) = rest.strip_prefix('-') {
            let (d, r) = two(r)?;
            day = d;
            rest = r;
        }
    }
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let (mut ms, mut offset) = (0i64, 0i64);
    if let Some(r) = rest.strip_prefix(['T', 't']) {
        let (h, r) = two(r)?;
        let (mi, mut r) = two(r.strip_prefix(':')?)?;
        let mut sec = 0;
        if let Some(t) = r.strip_prefix(':') {
            let (sv, t) = two(t)?;
            sec = sv;
            r = t;
            if let Some(t) = r.strip_prefix('.') {
                let n = t.bytes().take_while(u8::is_ascii_digit).count();
                if n == 0 {
                    return None;
                }
                let frac = t.get(..n)?;
                let three: String = frac.chars().chain("000".chars()).take(3).collect();
                ms = digits_value(&three)?;
                r = t.get(n..)?;
            }
        }
        if h > 24 || mi > 59 || sec > 59 || (h == 24 && (mi > 0 || sec > 0 || ms > 0)) {
            return None;
        }
        if r == "Z" || r == "z" {
            r = "";
        } else if let Some(sign) = r.chars().next().filter(|c| *c == '+' || *c == '-') {
            let (oh, t) = two(r.get(1..)?)?;
            let (om, t) = two(t.strip_prefix(':')?)?;
            if oh > 23 || om > 59 {
                return None;
            }
            offset = (oh * 60 + om) * if sign == '+' { 1 } else { -1 };
            r = t;
        }
        if !r.is_empty() {
            return None;
        }
        ms += ((h * 60 + mi - offset) * 60 + sec) * 1000;
    } else if !rest.is_empty() {
        return None;
    }
    let t = days_from_civil(year, month, day) * 86_400_000 + ms;
    (t.abs() <= 8_640_000_000_000_000).then_some(t as f64)
}

/// The row, with what this pattern read of it (`{ ...row, verdict, name }`).
fn instance(row: &Value, t: &Template) -> Value {
    let mut out = row.as_object().cloned().unwrap_or_default();
    out.insert("verdict".into(), json!(t.verdict));
    out.insert("name".into(), json!(t.name));
    Value::Object(out)
}

/// A group's key, as `groupKey` writes it.
pub(crate) fn group_key(template: &str, antecedent: &str) -> String {
    format!("{template}\u{0}{antecedent}")
}

/// One pattern the answers show: `{ template, antecedent, instances }`.
pub(crate) struct Group {
    pub template: String,
    pub antecedent: String,
    pub instances: Vec<Value>,
}

/// `patternGroups`: every pattern the answers show, newest answer first, in key order. Answers
/// saved at or before the pattern was last forgotten don't count (MEMO-4.5).
pub(crate) fn pattern_groups(rows: &[Value]) -> Vec<Group> {
    let list: Vec<&Value> = rows.iter().filter(|r| truthy(Some(r))).collect();
    // When each pattern was last forgotten: a later marker for the same pattern wins.
    let mut vetoed: Vec<(String, f64)> = Vec::new();
    for row in &list {
        let q = question_of(row);
        if q.starts_with(PATTERN_PREFIX) {
            let parts = key_parts(&q);
            let part = |i: usize| parts.get(i).cloned().unwrap_or_else(|| "undefined".into());
            let key = group_key(&part(1), &part(2));
            let at = time(row);
            match vetoed.iter_mut().find(|v| v.0 == key) {
                Some(v) => v.1 = at,
                None => vetoed.push((key, at)),
            }
        }
    }
    let mut sorted = list.clone();
    sorted.sort_by(|a, b| {
        time(b)
            .partial_cmp(&time(a))
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| compare_text(&question_of(a), &question_of(b)))
    });
    let mut groups: Vec<(String, Group)> = Vec::new();
    for row in sorted {
        for t in templates_of(&question_of(row), row.get("answer")) {
            if t.verdict.is_none() {
                continue;
            }
            let key = group_key(t.template, &t.antecedent);
            if vetoed.iter().any(|(k, at)| *k == key && time(row) <= *at) {
                continue;
            }
            let at = match groups.iter().position(|(k, _)| *k == key) {
                Some(i) => i,
                None => {
                    groups.push((
                        key,
                        Group {
                            template: t.template.to_string(),
                            antecedent: t.antecedent.clone(),
                            instances: Vec::new(),
                        },
                    ));
                    groups.len() - 1
                }
            };
            if let Some((_, g)) = groups.get_mut(at) {
                g.instances.push(instance(row, &t));
            }
        }
    }
    groups.sort_by(|a, b| compare_text(&a.0, &b.0));
    groups.into_iter().map(|(_, g)| g).collect()
}

/// `r.shape || ""`, as the value it is.
fn shape_of(row: &Value) -> Value {
    let shape = row.get("shape");
    if truthy(shape) {
        shape.cloned().unwrap_or_default()
    } else {
        Value::from("")
    }
}

/// `evaluate`: a pattern's band ("established", "suggest" or "ask": MEMO-3.2, MEMO-4.1), with
/// what is still missing, and the one shape its answers share (MEMO-3.3).
pub(crate) fn evaluate(group: &Group) -> Map<String, Value> {
    let instances = &group.instances;
    let verdict_of = |r: &Value| r.get("verdict").cloned().unwrap_or_default();
    let verdict = instances.first().map(verdict_of).unwrap_or_default();
    let mut run = 0;
    while run < instances.len() {
        let at = instances.get(run).map_or(0.0, time);
        let mut end = run;
        while instances.get(end).is_some_and(|r| time(r) == at) {
            end += 1;
        }
        if instances
            .get(run..end)
            .unwrap_or_default()
            .iter()
            .any(|r| verdict_of(r) != verdict)
        {
            break;
        }
        run = end;
    }
    let supporters: Vec<Value> = instances.iter().take(run).cloned().collect();
    let window: Vec<&Value> = supporters.iter().take(BAR_INSTANCES).collect();
    let imported: Vec<&&Value> = window
        .iter()
        .filter(|r| !truthy(r.get("fromLearned")))
        .collect();
    let mut times: Vec<f64> = Vec::new();
    for r in &imported {
        let t = time(r);
        if !times.contains(&t) {
            times.push(t);
        }
    }
    let imports = times.len();
    let explicit = imported
        .iter()
        .filter(|r| !truthy(r.get("fromSuggestion")))
        .count();
    let band = if instances.len() >= 2 && run >= 2 {
        if run >= BAR_INSTANCES && imports >= BAR_IMPORTS && explicit >= BAR_EXPLICIT {
            "established"
        } else {
            "suggest"
        }
    } else {
        "ask"
    };
    let mut missing = Vec::new();
    if run < BAR_INSTANCES {
        missing.push("more_answers");
    }
    if imports < BAR_IMPORTS {
        missing.push("another_import");
    }
    if explicit < BAR_EXPLICIT {
        missing.push("explicit");
    }
    let mut shapes: Vec<Value> = Vec::new();
    for r in &window {
        let s = shape_of(r);
        if !shapes.contains(&s) {
            shapes.push(s);
        }
    }
    let shape = match shapes.as_slice() {
        [one] if one.as_str() != Some("") => one.clone(),
        _ => Value::Null,
    };
    let agree = instances
        .iter()
        .filter(|r| verdict_of(r) == verdict)
        .count();
    let mut out = Map::new();
    out.insert("band".into(), json!(band));
    out.insert("verdict".into(), verdict);
    out.insert("agree".into(), json!(agree));
    out.insert("disagree".into(), json!(instances.len() - agree));
    out.insert("supporters".into(), Value::Array(supporters));
    out.insert(
        "progress".into(),
        json!({
            "agreeing": run,
            "needed": BAR_INSTANCES,
            "imports": imports,
            "explicit": explicit,
            "missing": missing,
            "band": band,
        }),
    );
    out.insert("shape".into(), shape);
    out
}

/// `patternsOf`: every pattern of two questions or more, with its band.
pub fn patterns_of(rows: &[Value]) -> Vec<Value> {
    pattern_groups(rows)
        .into_iter()
        .filter(|g| g.instances.len() >= 2)
        .map(|g| {
            let mut out = evaluate(&g);
            out.insert("template".into(), json!(g.template));
            out.insert("antecedent".into(), json!(g.antecedent));
            out.insert("instances".into(), Value::Array(g.instances));
            Value::Object(out)
        })
        .collect()
}

pub(crate) fn missing(field: &'static str) -> Failure {
    Failure::Refused {
        problem: Problem {
            field: Some(field),
            ..Problem::of("requestMissing")
        },
    }
}

/// The door's `patternTemplates`: `{ question, answer }` answers the templates the question
/// belongs to (`String(question || "")`).
pub fn ask_templates(request: &Value) -> Value {
    let q = request.get("question");
    let question = if truthy(q) { text(q) } else { String::new() };
    Value::Array(
        templates_of(&question, request.get("answer"))
            .iter()
            .map(Template::to_json)
            .collect(),
    )
}

/// The door's `patterns`: `{ rows }`, the camp's remembered answers, answers every pattern of
/// two questions or more (`patternsOf`). Rows with no list is a request error.
pub fn ask_patterns(request: &Value) -> Result<Value, Failure> {
    let rows = match request.get("rows") {
        Some(Value::Array(rows)) => rows.as_slice(),
        Some(Value::Null) | None => &[],
        Some(_) => return Err(missing("rows")),
    };
    Ok(Value::Array(patterns_of(rows)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memo_3_1_a_numbered_names_stem() {
        assert_eq!(stem("Lunch 2"), Some("lunch".into()));
        assert_eq!(stem("Group 2A"), None);
        assert_eq!(stem("Ab 2"), None);
        assert_eq!(stem("A1b 2"), None);
    }

    #[test]
    fn iso_dates_as_javascript_reads_them() {
        assert!((date_parse("1970-01-01T00:00:00.000Z") - 0.0).abs() < f64::EPSILON);
        assert!((date_parse("2026-07-01") - 1_782_864_000_000.0).abs() < f64::EPSILON);
        // V8 takes a day past the month's end on into the next month.
        assert!((date_parse("2026-02-30") - 1_772_409_600_000.0).abs() < f64::EPSILON);
        assert!(date_parse("2026-02-32").is_nan());
        assert!(
            (date_parse("2026-07-01T12:00:00+02:00") - 1_782_900_000_000.0).abs() < f64::EPSILON
        );
    }

    #[test]
    fn names_alike() {
        assert_eq!(
            similarity("Arts & Crafts", "arts and crafts"),
            Some("spelling")
        );
        assert_eq!(similarity("Swim", "Swimming"), Some("ending"));
        assert_eq!(similarity("Music", "Musik"), Some("letter"));
        assert_eq!(similarity("Bunk A", "Bunk B"), None);
        assert_eq!(similarity("Lunch 1", "Lunch 2"), None);
    }
}
