//! "What Shoresh has learned" as it was before it moved onto types (convention point 5): the old
//! `learned_screen.rs` ([`screen`]) and `learned_history.rs` ([`history`]), kept word for word
//! for tests only. The two changes are the paths between them: `history`'s import of the screen's
//! helpers and the screen's call of `history_lines` now name each other here. The differential ([`super::differential`]) runs it beside the typed screen and
//! asserts the answers are equal. Delete it once the typed screen has stood on its own.
#![allow(dead_code, clippy::pedantic)]

pub mod screen {
    //! "What Shoresh has learned" in camp words (MEMO-6.7, MEMO-6.8, MEMO-7.2; repo ADR 0021),
    //! ported from the screens' `c/learned`: what each remembered question is (`kinds.js` describe),
    //! an answer's row and a pattern's row (`view.js` learnedRow, patternRow, progressLine,
    //! patternFlag), a key part as the camp writes that name now (`speller`), what was typed in
    //! search (`matches`), and what Shoresh knew before the camp's first answer (`builtIn.js`). The
    //! running list of rows is [`crate::learned_history`].
    //!
    //! JavaScript's own rules are kept: text compares by UTF-16 code unit, `trim` and `\s` are
    //! JavaScript's white space, and a part a key leaves out reads "undefined" where JavaScript writes
    //! it into text. A key whose family, or an answer, is a name every JavaScript object already
    //! holds ("constructor", "toString", "__proto__") is read as any other here (register 130).

    use std::collections::HashMap;

    use serde_json::{Map, Value, json};

    use crate::canonical::js_number;
    use crate::headings::HEADINGS;
    use crate::js::{compare_text, js_space, string_to_number, text, truthy};
    use crate::patterns::key_parts;
    use crate::patterns::reference::patterns::patterns_of;
    use crate::patterns::{CAMP_WORDS, in_order, join_names, short_date};
    use crate::terms::{Terms, area_word, article};

    /// A forgotten pattern's key starts so (`PATTERN_PREFIX`).
    pub const PATTERN_PREFIX: &str = "pattern|";

    /// After Forget, what happens next time.
    const ASKS_AGAIN: &str = "Shoresh will ask this question again.";
    const COMES_BACK: &str = "It can come back next import.";
    const NO_LONGER_GUESSED: &str = "It's no longer marked Guessed.";
    const PATTERN_FORGOTTEN: &str = "It won't be suggested again. Its answers stay.";

    /// Words for answers no family gives its own (`PLAIN`).
    const PLAIN: [(&str, &str); 4] = [
        ("add", "Added"),
        ("new", "Added as new"),
        ("keep", "Kept as it is"),
        ("leave", "Left out"),
    ];

    /// A list screen's column that is not used (`c/lists` UNUSED).
    const UNUSED: &str = "unused";

    /// Import last year's week question for a file that names no week, and what the screen says.
    const FILE_WEEK: &str = "the file's week";
    const LAST_YEAR: &str = "Last year's schedule";

    /// The bar's answers (`LEARNING_BAR.instances`).
    const BAR_INSTANCES: u64 = 3;

    /// More answers to suggest again after a disagreement (`SUGGEST_AGAIN_ANSWERS`).
    const SUGGEST_AGAIN_ANSWERS: u64 = 2;

    /// The only answer Shoresh fills in on its own (`AUTO_ANSWER`).
    const AUTO_ANSWER: &str = "fixed";

    /// JavaScript's `trim()`.
    fn trim(s: &str) -> &str {
        s.trim_matches(js_space)
    }

    /// `capital`: the first letter a capital.
    fn capital(s: &str) -> String {
        let mut it = s.chars();
        match it.next() {
            // `charAt(0)` is half of a character above U+FFFF, which no case changes.
            Some(first) if u32::from(first) > 0xFFFF => s.to_string(),
            Some(first) => format!("{}{}", first.to_uppercase(), it.as_str()),
            None => String::new(),
        }
    }

    /// `String(value || "")`.
    fn or_empty_text(value: Option<&Value>) -> String {
        if truthy(value) {
            text(value)
        } else {
            String::new()
        }
    }

    /// A part of a key, or "undefined" where JavaScript writes a missing one into text.
    fn said(part: Option<&str>) -> String {
        part.map_or_else(|| "undefined".into(), str::to_string)
    }

    /// `loose`: a name with capitals and spacing aside.
    fn loose(name: &str) -> String {
        let mut out = String::new();
        let mut space = false;
        for c in trim(name).chars() {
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

    /// A time block's time in minutes after midnight, as the part sends it (a number, or null when
    /// it has none), rounded as `minutesOf` rounds the screens' milliseconds: halves up.
    fn minutes_of(time: Option<&Value>) -> Option<f64> {
        let x = time.and_then(Value::as_f64)?;
        Some((x + 0.5).floor())
    }

    /// A number or null as a template string writes it.
    fn number_text(x: Option<f64>) -> String {
        x.map_or_else(|| "null".into(), js_number)
    }

    /// `speller`: a key part as the camp writes that name now, from the open season's setup. The
    /// setup comes in Shoresh's terms (`rulebook/js/learnedScreenCalls.js` maps the screens'
    /// records): each record `{ id, name }`, a time block also `startTime` and `endTime` in minutes
    /// after midnight, a division also `noDivision`.
    #[derive(Default)]
    pub struct Spell {
        by_loose: HashMap<String, String>,
        by_id: HashMap<String, String>,
        by_time: HashMap<String, String>,
    }

    fn list(value: Option<&Value>) -> &[Value] {
        value
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice)
    }

    /// `setupRecords`: the names the camp has set up now, in setup order.
    fn setup_records(setup: &Value) -> Vec<&Value> {
        let programs = list(setup.get("programs"));
        let mut records: Vec<&Value> = programs.iter().filter_map(|p| p.get("program")).collect();
        for p in programs {
            for field in ["timeBlocks", "fixedActivities", "recurringActivities"] {
                records.extend(list(p.get(field)));
            }
        }
        for p in programs {
            for d in list(p.get("divisions")) {
                let division = d.get("division");
                // DIV-1.1: a holding record is no division of its own.
                let holds = truthy(division) && truthy(division.and_then(|x| x.get("noDivision")));
                if !holds && let Some(division) = division {
                    records.push(division);
                }
                records.extend(list(d.get("groups")));
            }
        }
        for field in ["locationTypes", "locations", "activities", "weeks"] {
            records.extend(list(setup.get(field)));
        }
        records
            .into_iter()
            .filter(|r| truthy(Some(r)) && truthy(r.get("name")))
            .collect()
    }

    impl Spell {
        /// The speller of a setup (none: every part as stored).
        pub fn new(setup: Option<&Value>) -> Self {
            let mut spell = Self::default();
            let Some(setup) = setup.filter(|s| truthy(Some(s))) else {
                return spell;
            };
            for r in setup_records(setup) {
                let name = text(r.get("name"));
                // Ties: the first in setup order; an Id: the last.
                spell
                    .by_loose
                    .entry(loose(&name))
                    .or_insert_with(|| name.clone());
                if let Some(Value::String(id)) = r.get("id").filter(|v| truthy(Some(v))) {
                    spell.by_id.insert(id.clone(), name);
                }
            }
            for p in list(setup.get("programs")) {
                for b in list(p.get("timeBlocks")) {
                    let key = format!(
                        "{}-{}",
                        number_text(minutes_of(b.get("startTime"))),
                        number_text(minutes_of(b.get("endTime")))
                    );
                    if truthy(b.get("name")) {
                        spell
                            .by_time
                            .entry(key)
                            .or_insert_with(|| text(b.get("name")));
                    }
                }
            }
            spell
        }

        fn loose_name(&self, part: &str) -> Option<&str> {
            self.by_loose.get(&loose(part)).map(String::as_str)
        }

        /// The part as the camp writes it now: by Id, else by name, else as stored.
        pub fn spell(&self, part: &str) -> String {
            self.name_of(part)
                .or_else(|| self.loose_name(part))
                .unwrap_or(part)
                .to_string()
        }

        /// A record by its Id, or nothing: never shown as an Id.
        pub fn name_of(&self, id: &str) -> Option<&str> {
            self.by_id.get(id).map(String::as_str)
        }

        /// Whether a name is one the camp has set up (a missing name reads as "").
        fn is_camp(&self, name: Option<&str>) -> bool {
            self.loose_name(name.unwrap_or("")).is_some()
        }

        /// The time block at these times (minutes after midnight).
        fn block_at(&self, start: f64, end: Option<f64>) -> Option<&str> {
            let key = format!("{}-{}", js_number(start), number_text(end));
            self.by_time.get(&key).map(String::as_str)
        }
    }

    /// A heading's template (`crate::headings`) in the camp's words.
    fn heading_of(template: &str, t: &Terms) -> String {
        if template == "{area}" {
            return capital(area_word(t));
        }
        let mut out = String::new();
        let mut rest = template;
        while let Some(open) = rest.find('{') {
            out.push_str(rest.get(..open).unwrap_or_default());
            let after = rest.get(open + 1..).unwrap_or_default();
            let close = after.find('}').unwrap_or(after.len());
            let token = after.get(..close).unwrap_or_default();
            let (kind, term) = token.split_once(':').unwrap_or((token, ""));
            out.push_str(&match kind {
                "s" => t.s(term),
                "p" => t.p(term),
                "sIn" => t.s_in(term),
                _ => t.p_in(term),
            });
            rest = after.get(close + 1..).unwrap_or_default();
        }
        out.push_str(rest);
        out
    }

    // ---------- kinds.js ----------

    /// What one remembered question is, before its answer's words.
    struct Kind {
        group: &'static str,
        name: Option<String>,
        words: Vec<(String, String)>,
        choices: Vec<String>,
        forgotten: &'static str,
    }

    fn kind(group: &'static str, name: Option<String>, words: Vec<(String, String)>) -> Kind {
        Kind {
            group,
            name,
            words,
            choices: Vec::new(),
            forgotten: ASKS_AGAIN,
        }
    }

    fn words(pairs: &[(&str, String)]) -> Vec<(String, String)> {
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_string(), v.clone()))
            .collect()
    }

    fn set_word(list: &mut Vec<(String, String)>, key: &str, value: String) {
        match list.iter_mut().find(|(k, _)| k == key) {
            Some(e) => e.1 = value,
            None => list.push((key.to_string(), value)),
        }
    }

    fn quoted(name: Option<&str>) -> String {
        format!("\u{201c}{}\u{201d}", said(name))
    }

    /// `withProgram`: "Swim (Juniors)", or the name alone.
    fn with_program(name: Option<&str>, program: Option<&str>) -> Option<String> {
        match program {
            Some(p) if !p.is_empty() => Some(format!("{} ({p})", said(name))),
            _ => name.map(str::to_string),
        }
    }

    /// `clockText`: minutes after midnight as "9:00 AM".
    fn clock_text(minutes: f64) -> String {
        let hours = (minutes / 60.0).floor();
        let twelve = hours % 12.0;
        let shown = if twelve == 0.0 { 12.0 } else { twelve };
        let m = js_number(minutes % 60.0);
        let pad = if m.encode_utf16().count() < 2 {
            format!("0{m}")
        } else {
            m
        };
        format!(
            "{}:{pad} {}",
            js_number(shown),
            if hours < 12.0 { "AM" } else { "PM" }
        )
    }

    /// `blockWords`: a time block in a cell key as the camp's time block, else as the times.
    fn block_words(key: &str, spell: &Spell) -> String {
        if let Some(name) = key.strip_prefix("name:") {
            return spell.spell(name);
        }
        let rest = key.strip_suffix('?').unwrap_or(key);
        let times = rest.split_once('-').filter(|(a, b)| {
            !a.is_empty()
                && a.bytes().all(|c| c.is_ascii_digit())
                && b.bytes().all(|c| c.is_ascii_digit())
        });
        let Some((a, b)) = times else {
            return spell.name_of(key).unwrap_or(key).to_string();
        };
        let start = string_to_number(a);
        let end = (!b.is_empty()).then(|| string_to_number(b));
        if let Some(block) = spell.block_at(start, end) {
            return block.to_string();
        }
        match end {
            None => clock_text(start),
            Some(end) => format!("{}\u{2013}{}", clock_text(start), clock_text(end)),
        }
    }

    /// `compareNames`: capitals aside first, then by character code.
    fn compare_names(a: &str, b: &str) -> std::cmp::Ordering {
        compare_text(&a.to_lowercase(), &b.to_lowercase()).then_with(|| compare_text(a, b))
    }

    fn similar(p: &[String], answer: &str, spell: &Spell) -> Kind {
        let part = |i: usize, j: usize| {
            p.get(i)
                .filter(|s| !s.is_empty())
                .or_else(|| p.get(j))
                .map(String::as_str)
        };
        let (mut first, mut second) = (part(4, 2), part(5, 3));
        // Array sort: a missing name last, the rest by compareNames.
        let swap = match (first, second) {
            (None, Some(_)) => true,
            (Some(a), Some(b)) => compare_names(a, b).is_gt(),
            _ => false,
        };
        if swap {
            std::mem::swap(&mut first, &mut second);
        }
        let name = format!("{} and {}", quoted(first), quoted(second));
        let different = "Different: keep both".to_string();
        // A missing name may match a blank camp name, but is no name to keep (`if (camp)`).
        let camp = [first, second]
            .into_iter()
            .find(|n| spell.is_camp(*n))
            .flatten()
            .filter(|c| !c.is_empty());
        let mut k = kind("split", Some(name), Vec::new());
        if let Some(camp) = camp {
            let spelled = spell.spell(camp);
            let same = format!("Same: keep {}", quoted(Some(&spelled)));
            k.words = words(&[("a", same.clone()), ("b", same), ("different", different)]);
            k.choices = vec![
                if answer == "a" { "a" } else { "b" }.into(),
                "different".into(),
            ];
            return k;
        }
        k.words = words(&[
            ("a", format!("Same: keep {}", quoted(first))),
            ("b", format!("Same: keep {}", quoted(second))),
            ("different", different),
        ]);
        k.choices = vec!["a".into(), "b".into(), "different".into()];
        k
    }

    fn spellings(p: &[String], answer: &str) -> Kind {
        let names = p.get(2..).unwrap_or_default();
        let mut w = words(&[("different", "Different: keep them all".into())]);
        if names.iter().any(|n| n == answer) {
            set_word(
                &mut w,
                answer,
                format!("Same: call them all {}", quoted(Some(answer))),
            );
        }
        let name = names
            .iter()
            .map(|n| quoted(Some(n)))
            .collect::<Vec<_>>()
            .join(", ");
        kind("split", Some(name), w)
    }

    /// `change|runsIn|<item Id, or a new item's key>|<week Ids>` (a missing part reads as none,
    /// where JavaScript stops: register 130).
    fn runs_in_name(p: &[String], spell: &Spell) -> String {
        let item_key = p.get(2).map_or("", String::as_str);
        let item = spell
            .name_of(item_key)
            .map(str::to_string)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                if item_key.contains(':') {
                    item_key.rsplit(':').next().unwrap_or_default().to_string()
                } else {
                    String::new()
                }
            });
        let weeks: Vec<&str> = p
            .get(3)
            .map_or("", String::as_str)
            .split(',')
            .filter_map(|id| spell.name_of(id))
            .filter(|n| !n.is_empty())
            .collect();
        let off = if weeks.is_empty() {
            ", weeks it runs in".to_string()
        } else {
            format!(", off in {}", weeks.join(", "))
        };
        let item = if item.is_empty() {
            "An item".to_string()
        } else {
            item
        };
        format!("{item}{off}")
    }

    fn change(p: &[String], spell: &Spell) -> Kind {
        let at = |i: usize| p.get(i).map(String::as_str);
        let name = match at(1) {
            Some("fixed" | "recurring") => at(3).map(str::to_string),
            Some("block") => Some(format!("{}, {}", said(at(2)), said(at(3)))),
            Some("runsIn") => Some(runs_in_name(p, spell)),
            _ => at(2).map(str::to_string),
        };
        let mut k = kind(
            "value",
            name,
            words(&[
                ("keep", "Kept the current value".into()),
                ("change", "Used the file\u{2019}s value".into()),
            ]),
        );
        if at(1) != Some("block") {
            k.choices = vec!["keep".into(), "change".into()];
        }
        k
    }

    fn value_of(name: Option<String>, w: Vec<(String, String)>) -> Kind {
        let mut k = kind("value", name, w);
        k.choices = k.words.iter().map(|(key, _)| key.clone()).collect();
        k
    }

    fn columns(p: &[String], answer: &str, t: &Terms) -> Kind {
        let screen = p.get(1).map(String::as_str);
        let heading = screen
            .and_then(|s| {
                HEADINGS
                    .iter()
                    .find(|(sc, key, _)| *sc == s && *key == answer)
            })
            .map(|(_, _, h)| heading_of(h, t))
            .unwrap_or_else(|| {
                if answer == UNUSED {
                    "Not used".into()
                } else {
                    answer.to_string()
                }
            });
        kind(
            if screen == Some("electives") {
                "pref_columns"
            } else {
                "other"
            },
            p.get(2).cloned(),
            vec![(answer.to_string(), heading)],
        )
    }

    /// `oftenWords`: times a week as a director says it.
    fn often_words(answer: &str) -> String {
        let mut parts = answer.split('-');
        let low = parts.next().unwrap_or_default();
        match parts.next() {
            None | Some("" | "none") => format!("{low} or more a week"),
            Some(high) if high == low => format!("{low} a week"),
            Some(high) => format!("{low}\u{2013}{high} a week"),
        }
    }

    fn is_digest(answer: &str) -> bool {
        let hex = answer.strip_prefix("sha256:").unwrap_or(answer);
        hex.len() == 64
            && hex
                .bytes()
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
    }

    /// `whoWords`: who as saved, in the camp's own spelling.
    fn who_words(answer: &str, spell: &Spell) -> String {
        if answer == "everyone" {
            return "Everyone".into();
        }
        if is_digest(answer) {
            return "a long list".into();
        }
        answer
            .split('|')
            .map(|target| {
                let mut parts = target.split('/');
                let program = parts.next().unwrap_or_default();
                match parts.next().filter(|n| !n.is_empty()) {
                    Some(name) => {
                        with_program(Some(&spell.spell(name)), Some(&spell.spell(program)))
                            .unwrap_or_default()
                    }
                    None => spell.spell(target),
                }
            })
            .collect::<Vec<_>>()
            .join(", ")
    }

    fn guessed_words(field: Option<&str>, answer: &str, t: &Terms, spell: &Spell) -> String {
        match field {
            Some("often") => often_words(answer),
            Some("who") => format!("Who: {}", who_words(answer, spell)),
            Some("fits") => format!("{}: {answer}", t.s("GroupsThatFit")),
            Some("division") => format!("{}: {answer}", t.s("Division")),
            _ => answer.to_string(),
        }
    }

    fn who_add(p: &[String], answer: &str, t: &Terms) -> Kind {
        let mut parts = answer.split('|');
        let kind_of = parts.next();
        let program = parts.next();
        let division = parts.next();
        let words_of = if kind_of == Some("group") {
            format!(
                "{} in {}",
                capital(&article(&t.s_in("Group"))),
                said(division)
            )
        } else {
            format!(
                "{} in {}",
                capital(&article(&t.s_in("Division"))),
                said(program)
            )
        };
        kind(
            "other",
            p.last().cloned(),
            vec![(answer.to_string(), words_of)],
        )
    }

    /// The family's reading of a key (`FAMILIES`); an unknown family is named by its parts.
    fn family_kind(p: &[String], answer: &str, t: &Terms, spell: &Spell) -> Kind {
        let at = |i: usize| p.get(i).map(String::as_str);
        let named = |name: Option<String>, w: Vec<(String, String)>| kind("other", name, w);
        match at(0).unwrap_or_default() {
            "kind" => {
                let w = words(&[
                    ("fixed", capital(&article(&t.s_in("FixedActivity")))),
                    ("recurring", capital(&article(&t.s_in("RecurringActivity")))),
                    ("activity", capital(&article(&t.s_in("Activity")))),
                ]);
                let mut k = kind("classify", with_program(at(1), at(2)), w);
                k.choices = vec!["fixed".into(), "recurring".into(), "activity".into()];
                k
            }
            "similar" => similar(p, answer, spell),
            "spellings" => spellings(p, answer),
            "list" => {
                let mut k = kind(
                    "split",
                    at(1).map(str::to_string),
                    words(&[
                        ("one", format!("Kept as one {}", t.s_in("Activity"))),
                        ("several", "Split into choices".into()),
                    ]),
                );
                k.choices = vec!["one".into(), "several".into()];
                k
            }
            "change" => change(p, spell),
            "ampm" => value_of(
                at(2).map(str::to_string),
                words(&[
                    ("morning", "In the morning".into()),
                    ("evening", "In the evening".into()),
                ]),
            ),
            "tueThu" => value_of(
                at(2).map(str::to_string),
                words(&[
                    ("Tuesday", "Tuesday".into()),
                    ("Thursday", "Thursday".into()),
                ]),
            ),
            "dash" => value_of(
                Some(format!("{} ({})", said(at(2)), said(at(3)))),
                words(&[
                    ("range", "Every day between".into()),
                    ("list", "Just those two days".into()),
                ]),
            ),
            "programDay" => value_of(
                Some(format!("{} on {}", said(at(1)), said(at(2)))),
                words(&[
                    ("add", format!("Added {}", said(at(2)))),
                    ("drop", format!("Without {}", said(at(2)))),
                ]),
            ),
            "cross" => {
                // "cross|<week>|<group>|<day>|<time block>": "Bunk 3, Tuesday, Period 2".
                let mut parts: Vec<String> = [at(1), at(2), at(3)]
                    .into_iter()
                    .flatten()
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
                    .collect();
                if let Some(block) = at(4).filter(|s| !s.is_empty()) {
                    let w = block_words(block, spell);
                    if !w.is_empty() {
                        parts.push(w);
                    }
                }
                kind("value", Some(parts.join(", ")), Vec::new())
            }
            "choiceName" => {
                let mut w = words(&[("leave", "Left out".into())]);
                if let Some(read) = answer.strip_prefix("same|") {
                    set_word(&mut w, answer, format!("Read as {read}"));
                }
                kind("pref_label", at(1).map(str::to_string), w)
            }
            "columns" => columns(p, answer, t),
            "deleted" => {
                let term = match at(1) {
                    Some("ProgramGroup") => "Group",
                    other => other.unwrap_or_default(),
                };
                let mut k = kind(
                    "deleted",
                    with_program(at(3), at(2)),
                    words(&[("deleted", format!("{} deleted", t.s(term)))]),
                );
                k.forgotten = COMES_BACK;
                k
            }
            "guessed" => {
                let mut k = kind(
                    "guessed",
                    with_program(at(4), at(3)),
                    vec![(answer.to_string(), guessed_words(at(5), answer, t, spell))],
                );
                k.forgotten = NO_LONGER_GUESSED;
                k
            }
            "whoAdd" => who_add(p, answer, t),
            // A missing list of programs is named by its parts, where JavaScript stops (register 130).
            "program" => named(
                at(1).map(|s| s.split(',').collect::<Vec<_>>().join(", ")),
                words(&[("new", format!("A new {}", t.s_in("Program")))]),
            ),
            "division" => named(at(1).map(str::to_string), Vec::new()),
            "whichGroup" => named(
                Some(format!("{} in {}", said(at(1)), said(at(2)))),
                Vec::new(),
            ),
            "move" => named(
                at(1).map(str::to_string),
                words(&[
                    ("move", format!("Moved to {}", said(at(3)))),
                    ("keep", format!("Kept in {}", said(at(2)))),
                    ("new", format!("A new one in {}", said(at(3)))),
                ]),
            ),
            "week" => named(
                at(1).map(|w| if w == FILE_WEEK { LAST_YEAR } else { w }.to_string()),
                Vec::new(),
            ),
            "usualPlace" => named(
                with_program(at(1), at(2)),
                words(&[("none", format!("No usual {}", t.s_in("Location")))]),
            ),
            _ => named(Some(p.get(1..).unwrap_or_default().join(", ")), Vec::new()),
        }
    }

    /// `describe`: one remembered answer in camp words: `{ group, name, answer, choices: [{ value,
    /// label }], forgotten }`.
    pub fn describe(
        key: Option<&Value>,
        answer: Option<&Value>,
        t: &Terms,
        spell: &Spell,
    ) -> Value {
        let given = |v: Option<&Value>| match v {
            None | Some(Value::Null) => String::new(),
            other => text(other),
        };
        let answer = given(answer);
        let mut parts = key_parts(&given(key)).into_iter();
        let family = parts.next().unwrap_or_default();
        let rest: Vec<String> = parts.collect();
        // The two names of a similar pair are the question itself; runs-in names by Id.
        let raw = family == "similar"
            || family == "spellings"
            || rest.first().is_some_and(|r| r == "runsIn");
        let mut p = vec![family];
        p.extend(
            rest.iter()
                .map(|r| if raw { r.clone() } else { spell.spell(r) }),
        );
        let k = family_kind(&p, &answer, t, spell);
        let word = |value: &str| -> Option<String> {
            k.words
                .iter()
                .find(|(key, _)| key == value)
                .map(|(_, w)| w.clone())
                .or_else(|| {
                    PLAIN
                        .iter()
                        .find(|(key, _)| *key == value)
                        .map(|(_, w)| (*w).to_string())
                })
        };
        let name = k
            .name
            .clone()
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| p.join(", "));
        json!({
            "group": k.group,
            "name": name,
            "answer": word(&answer).unwrap_or_else(|| answer.clone()),
            "choices": k.choices.iter().map(|value| json!({
                "value": value,
                "label": word(value).unwrap_or_else(|| value.clone()),
            })).collect::<Vec<_>>(),
            "forgotten": k.forgotten,
        })
    }

    // ---------- view.js ----------

    /// `whoOf`: "you", the person's name, or "a former user".
    pub fn who_of(row: &Value) -> String {
        if truthy(row.get("byYou")) {
            "you".into()
        } else if truthy(row.get("byName")) {
            text(row.get("byName"))
        } else {
            "a former user".into()
        }
    }

    /// `whatLearned`: "Lunch is a fixed activity", else "name: answer".
    fn what_learned(name: &str, answer: &str) -> String {
        match answer
            .strip_prefix("A ")
            .map(|r| ("a ", r))
            .or_else(|| answer.strip_prefix("An ").map(|r| ("an ", r)))
        {
            Some((a, r)) => format!("{name} is {a}{r}"),
            None => format!("{name}: {answer}"),
        }
    }

    /// `learnedRow`: one answer from the server (`{ id, question, answer, byYou, byName,
    /// answeredOn }`) as a row.
    pub fn learned_row(row: &Value, t: &Terms, spell: &Spell) -> Value {
        let kind = describe(row.get("question"), row.get("answer"), t, spell);
        let field = |k: &str| kind.get(k).cloned().unwrap_or_default();
        let group = field("group");
        let group = group.as_str().unwrap_or_default();
        let name = text(kind.get("name"));
        let shown = or_empty_text(kind.get("answer"));
        let who = who_of(row);
        let on = short_date(row.get("answeredOn"));
        let who_line = match group {
            "deleted" => format!("Deleted by {who} on {on}"),
            "guessed" => format!("Guessed in an import on {on}"),
            _ => format!("Answered by {who} on {on}"),
        };
        let mut out = Map::new();
        for k in ["id", "question", "answer"] {
            if let Some(v) = row.get(k) {
                out.insert(k.into(), v.clone());
            }
        }
        out.insert("group".into(), json!(group));
        out.insert("name".into(), json!(name));
        out.insert("title".into(), json!(what_learned(&name, &shown)));
        out.insert("who".into(), json!(who_line));
        out.insert("choices".into(), field("choices"));
        out.insert("forgotten".into(), field("forgotten"));
        let on = row.get("answeredOn");
        out.insert(
            "answeredOn".into(),
            if truthy(on) {
                on.cloned().unwrap_or_default()
            } else {
                json!("")
            },
        );
        Value::Object(out)
    }

    /// `isAnswer`: a forgotten pattern's marker is no answer.
    pub fn is_answer(row: &Value) -> bool {
        !or_empty_text(row.get("question")).starts_with(PATTERN_PREFIX)
    }

    fn kind_term(verdict: &str) -> Option<&'static str> {
        match verdict {
            "fixed" => Some("FixedActivity"),
            "recurring" => Some("RecurringActivity"),
            "activity" => Some("Activity"),
            _ => None,
        }
    }

    /// `verdictWords`: what a pattern's answers say.
    fn verdict_words(template: &str, verdict: &str, t: &Terms) -> String {
        match template {
            "numbered" | "meal" => {
                capital(&article(&t.s_in(kind_term(verdict).unwrap_or_default())))
            }
            "spelling" if verdict == "same" => "The same name".into(),
            "spelling" => "Different names".into(),
            "list" if verdict == "one" => format!("Kept as one {}", t.s_in("Activity")),
            "list" => "Split into choices".into(),
            _ if verdict == "split" => format!("Split into its {}", t.p_in("Group")),
            _ => format!("Kept as one {}", t.s_in("Group")),
        }
    }

    fn get_u64(v: Option<&Value>) -> u64 {
        v.and_then(Value::as_u64).unwrap_or_default()
    }

    /// `fillsIn`: a steady fixed-activity pattern of one shape fills in on its own (MEMO-5.1).
    fn fills_in(p: &Value) -> bool {
        let template = text(p.get("template"));
        (template == "numbered" || template == "meal")
            && p.get("verdict").and_then(Value::as_str) == Some(AUTO_ANSWER)
            && truthy(p.get("shape"))
    }

    /// `progressLine`: how close a pattern is to pre-selecting, in words (MEMO-6.7).
    pub fn progress_line(p: &Value) -> String {
        let progress = p.get("progress");
        let agreeing = get_u64(progress.and_then(|x| x.get("agreeing")));
        let needed = get_u64(progress.and_then(|x| x.get("needed")));
        let band = text(progress.and_then(|x| x.get("band")));
        let count = if agreeing > needed {
            format!("{agreeing} answers ({needed} needed)")
        } else {
            format!("{agreeing} of {needed} answers")
        };
        if band == "ask" && get_u64(p.get("disagree")) > 0 {
            return format!(
                "Your latest answer disagrees - {SUGGEST_AGAIN_ANSWERS} more agreeing answers to suggest again"
            );
        }
        let still: Vec<&str> = list(progress.and_then(|x| x.get("missing")))
            .iter()
            .filter_map(|m| match m.as_str() {
                Some("another_import") => Some("needs one more import"),
                Some("explicit") => Some("needs one answer you picked yourself"),
                _ => None,
            })
            .collect();
        if band == "established" && still.is_empty() {
            let how = if fills_in(p) {
                "auto-applied where the name sits the same way"
            } else {
                "suggested every time"
            };
            return format!("{count} - {how}");
        }
        if still.is_empty() {
            count
        } else {
            format!("{count} - {}", still.join(", "))
        }
    }

    /// `patternFlag`: the pattern's band as what it does at the next import.
    pub fn pattern_flag(band: &str, p: &Value) -> &'static str {
        match band {
            "established" if fills_in(p) => {
                "Steady: auto-applied where the name sits the same way; Undo in the import"
            }
            "established" => "Steady: suggested every time",
            "suggest" => "Suggested",
            _ => "Still asks",
        }
    }

    /// `patternRow`: one pattern (`patternsOf`) as a row of its group.
    pub fn pattern_row(p: &Value, t: &Terms) -> Value {
        let supporters = list(p.get("supporters"));
        // A pattern whose latest import disagrees has no supporters: it names what was answered.
        let shown = if supporters.is_empty() {
            list(p.get("instances"))
        } else {
            supporters
        };
        let mut names: Vec<Option<String>> =
            shown.iter().map(|r| Some(text(r.get("name")))).collect();
        in_order(&mut names);
        let names: Vec<String> = names.into_iter().map(Option::unwrap_or_default).collect();
        let mut authors: Vec<String> = Vec::new();
        for r in shown {
            let who = who_of(r);
            if !authors.contains(&who) {
                authors.push(who);
            }
        }
        let mut latest = String::new();
        for r in shown {
            let on = or_empty_text(r.get("answeredOn"));
            if compare_text(&on, &latest).is_gt() {
                latest = on;
            }
        }
        let template = text(p.get("template"));
        let antecedent = text(p.get("antecedent"));
        let verdict = p.get("verdict").and_then(Value::as_str).unwrap_or_default();
        let disagree = get_u64(p.get("disagree"));
        let progress = p.get("progress");
        let agreeing = get_u64(progress.and_then(|x| x.get("agreeing")));
        let band = text(progress.and_then(|x| x.get("band")));
        let joined = join_names(&names, names.len());
        let title = match kind_term(verdict) {
            Some(term) if template == "numbered" || template == "meal" => {
                if names.len() > 1 {
                    format!("{joined} are {}", t.p_in(term))
                } else {
                    format!("{joined} is {}", article(&t.s_in(term)))
                }
            }
            _ => format!("{}: {joined}", verdict_words(&template, verdict, t)),
        };
        let group = match template.as_str() {
            "numbered" | "meal" => Value::from("classify"),
            "spelling" | "list" | "together" => Value::from("split"),
            _ => Value::Null,
        };
        let mut out = Map::new();
        out.insert(
            "id".into(),
            json!(format!("pattern:{template}:{antecedent}")),
        );
        out.insert("pattern".into(), json!(true));
        out.insert("template".into(), json!(template));
        out.insert("antecedent".into(), json!(antecedent));
        if !group.is_null() {
            out.insert("group".into(), group);
        }
        out.insert("title".into(), json!(title));
        out.insert(
            "who".into(),
            json!(format!(
                "Answered by {}, latest {}",
                join_names(&authors, authors.len()),
                short_date(Some(&json!(latest)))
            )),
        );
        out.insert("progress".into(), json!(progress_line(p)));
        let earlier = if disagree > 0 {
            format!(", {disagree} earlier disagreed")
        } else {
            String::new()
        };
        out.insert(
            "confidence".into(),
            json!(format!("{} agree{earlier}", get_u64(p.get("agree")))),
        );
        out.insert("meter".into(), json!(agreeing.min(BAR_INSTANCES)));
        out.insert("band".into(), json!(band));
        out.insert("flag".into(), json!(pattern_flag(&band, p)));
        out.insert("forgotten".into(), json!(PATTERN_FORGOTTEN));
        out.insert("answeredOn".into(), json!(latest));
        Value::Object(out)
    }

    /// `matches`: whether a line matches what was typed in search: what, how, when, or its mark.
    pub fn matches(row: Option<&Value>, query: Option<&Value>) -> bool {
        let q = trim(&or_empty_text(query)).to_lowercase();
        q.is_empty()
            || ["title", "how", "when", "flag"].iter().any(|k| {
                or_empty_text(row.and_then(|r| r.get(*k)))
                    .to_lowercase()
                    .contains(&q)
            })
    }

    // ---------- builtIn.js ----------

    /// `builtInRows`: the import's own reading rules in camp words, in the order it applies them
    /// (MEMO-6.8; INGEST-3.n, INGEST-2.n), then the common camp names by kind (INGEST-3.10).
    pub fn built_in_rows(t: &Terms) -> Vec<Value> {
        let group = t.s_in("Group");
        let groups = t.p_in("Group");
        let division = t.s_in("Division");
        let fixed = article(&t.s_in("FixedActivity"));
        let recurring = article(&t.s_in("RecurringActivity"));
        let activity = article(&t.s_in("Activity"));
        let mut rules: Vec<(String, &str, String)> = vec![
            (
                "INGEST-3.1".into(),
                "classify",
                format!(
                    "Every {group}, the same {}, every day: {fixed}",
                    t.s_in("TimeBlock")
                ),
            ),
            (
                "INGEST-3.2".into(),
                "classify",
                format!("One {group} has it at three or more times: {activity}"),
            ),
            (
                "INGEST-3.3".into(),
                "classify",
                format!("At a set time that repeats: {recurring}"),
            ),
            (
                "INGEST-3.7".into(),
                "classify",
                format!("A whole {division} together at once: {recurring}"),
            ),
            (
                "INGEST-3.6".into(),
                "classify",
                format!("Anything else: {activity}"),
            ),
            (
                "INGEST-2.2".into(),
                "split",
                "Spelled with other spacing, capitals or punctuation: one name".into(),
            ),
            (
                "INGEST-2.3".into(),
                "split",
                "Another ending, a few times, in the same place: one name".into(),
            ),
            (
                "INGEST-3.8".into(),
                "split",
                format!(
                    "{} whose {groups} always move together: one {group}",
                    capital(&article(&division))
                ),
            ),
            (
                "INGEST-2.1".into(),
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
            names.sort_by_key(|n| n.to_ascii_lowercase());
            rules.push((
                format!("INGEST-3.10|{kind}"),
                "classify",
                format!("Usually {one}, suggested when asked: {}", names.join(", ")),
            ));
        }
        rules
            .into_iter()
            .map(|(id, key, title)| {
                let rule = id.split('|').next().unwrap_or_default().to_string();
                json!({ "id": format!("rule:{id}"), "rule": rule, "group": key, "title": title, "who": "" })
            })
            .collect()
    }

    // ---------- the door ----------

    fn terms_of(request: &Value) -> Terms {
        Terms::new(request.get("terms"))
    }

    fn spell_of(request: &Value) -> Spell {
        Spell::new(request.get("setup"))
    }

    /// The door's `learnedDescribe`: `{ question, answer, terms, setup }`.
    pub fn ask_describe(request: &Value) -> Value {
        describe(
            request.get("question"),
            request.get("answer"),
            &terms_of(request),
            &spell_of(request),
        )
    }

    /// The door's `learnedRow`: `{ row, terms, setup }`.
    pub fn ask_row(request: &Value) -> Value {
        let row = request.get("row").cloned().unwrap_or_default();
        learned_row(&row, &terms_of(request), &spell_of(request))
    }

    /// The door's `learnedPatternRows`: `{ rows, terms }`, every pattern of the rows as its row.
    pub fn ask_pattern_rows(request: &Value) -> Value {
        let t = terms_of(request);
        Value::Array(
            patterns_of(list(request.get("rows")))
                .iter()
                .map(|p| pattern_row(p, &t))
                .collect(),
        )
    }

    /// The door's `learnedBuiltIn`: `{ terms }`.
    pub fn ask_built_in(request: &Value) -> Value {
        Value::Array(built_in_rows(&terms_of(request)))
    }

    /// The door's `learnedMatches`: `{ row, query }`.
    pub fn ask_matches(request: &Value) -> Value {
        Value::Bool(matches(request.get("row"), request.get("query")))
    }

    /// The door's `learnedIsAnswer`: `{ row }`.
    pub fn ask_is_answer(request: &Value) -> Value {
        Value::Bool(is_answer(request.get("row").unwrap_or(&Value::Null)))
    }

    /// The door's `learnedHistory`: `{ events, answers, terms, setup }`.
    pub fn ask_history(request: &Value) -> Value {
        Value::Array(super::history::history_lines(
            list(request.get("events")),
            list(request.get("answers")),
            &terms_of(request),
            &spell_of(request),
        ))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn clock_and_often() {
            assert_eq!(clock_text(540.0), "9:00 AM");
            assert_eq!(clock_text(765.0), "12:45 PM");
            assert_eq!(often_words("2-3"), "2\u{2013}3 a week");
            assert_eq!(often_words("2-none"), "2 or more a week");
            assert_eq!(often_words("1-1"), "1 a week");
        }

        #[test]
        fn minutes_from_setup() {
            assert_eq!(minutes_of(Some(&json!(570))), Some(570.0));
            assert_eq!(minutes_of(Some(&json!(540.5))), Some(541.0));
            assert_eq!(minutes_of(Some(&json!(null))), None);
        }
    }
}

pub mod history {
    //! "What Shoresh has learned" as one row per answer, newest first (MEMO-7.2, MEMO-7.5, MEMO-7.6;
    //! repo ADR 0023), ported from the screens' `c/learned` `history.js` historyLines. The rows come
    //! from the camp's stored events (answered, changed, forgotten, undone, auto); a remembered answer
    //! older than the events is read as answered when it was saved. The patterns' steps (became
    //! Suggested, became Steady, demoted) are worked out by replaying the events in order and reading
    //! the patterns ([`crate::patterns`]) after each save. Pure: the same history and answers always
    //! give the same rows.
    //!
    //! JavaScript's `Map` and `Set` are kept where their order or keys count: a key is the value as
    //! written, a missing one apart from null.

    use std::collections::HashSet;

    use serde_json::{Map, Value, json};

    use super::screen::{PATTERN_PREFIX, Spell, learned_row, pattern_row, who_of};
    use crate::canonical::js_number;
    use crate::js::{JsMap, MapKey, compare_text, num, text, truthy};
    use crate::patterns::reference::patterns::patterns_of;
    use crate::patterns::short_date;
    use crate::patterns::{key_parts, time};
    use crate::terms::Terms;

    /// A map or set key as JavaScript tells keys apart: a missing value is not null.
    fn key(value: Option<&Value>) -> String {
        value.map_or_else(|| "\u{0}undefined".into(), MapKey::lookup)
    }

    fn is_marker(question: Option<&Value>) -> bool {
        truthy(question) && text(question).starts_with(PATTERN_PREFIX)
    }

    fn what(e: &Value) -> String {
        e.get("what").map(|w| text(Some(w))).unwrap_or_default()
    }

    fn rank(band: &str) -> u8 {
        match band {
            "suggest" => 1,
            "established" => 2,
            _ => 0,
        }
    }

    /// `heldBy`: what holds now, in words.
    fn held_by(row: &Value, group: &str) -> String {
        match group {
            "deleted" => format!("Deleted by {}", who_of(row)),
            "guessed" => "Guessed in an import".into(),
            _ if truthy(row.get("byYou")) => "Answered as before".into(),
            _ => format!("Answered as before \u{b7} {}", who_of(row)),
        }
    }

    /// `howOf`: a line's state, in words; `group` none for a pattern's line.
    fn how_of(kind: &str, row: &Value, group: Option<&str>, count: u64) -> String {
        match kind {
            "changed" => match group {
                None | Some("deleted" | "guessed") => how_of("answered", row, group, count),
                Some(_) => format!("Set by {}", who_of(row)),
            },
            "answered" | "undone" => match group {
                None => format!("Undone by {}", who_of(row)),
                Some(g) => held_by(row, g),
            },
            "forgotten" => match group {
                Some("deleted") => "Can come back".into(),
                Some("guessed") => "No longer guessed".into(),
                _ => "Asks first".into(),
            },
            "auto" => format!(
                "Auto-applied in the {} import",
                short_date(row.get("answeredOn"))
            ),
            "suggested" => format!("Became Suggested (after {count} answers)"),
            "steady" => format!("Became Steady (after {count} answers)"),
            "demoted" => "Demoted (an answer disagreed)".into(),
            _ => String::new(),
        }
    }

    /// `allEvents`: the events, with a remembered answer that has none read as answered when it was
    /// saved, in time order.
    fn all_events(events: &[Value], answers: &[Value]) -> Vec<Value> {
        let mut known: HashSet<String> = HashSet::new();
        for e in events {
            let w = what(e);
            if (w == "answered"
                || w == "changed"
                || (w == "forgotten" && is_marker(e.get("question"))))
                && truthy(e.get("answerId"))
            {
                known.insert(key(e.get("answerId")));
            }
        }
        let mut all: Vec<Value> = events.to_vec();
        for a in answers {
            if known.contains(&key(a.get("id"))) {
                continue;
            }
            let mut o = a.as_object().cloned().unwrap_or_default();
            let w = if is_marker(a.get("question")) {
                "forgotten"
            } else if truthy(a.get("fromLearned")) {
                "changed"
            } else {
                "answered"
            };
            o.insert("what".into(), json!(w));
            match a.get("id") {
                Some(id) => o.insert("answerId".into(), id.clone()),
                None => o.remove("answerId"),
            };
            o.insert("older".into(), json!(true));
            all.push(Value::Object(o));
        }
        let older = |e: &Value| u8::from(!truthy(e.get("older")));
        all.sort_by(|a, b| {
            time(a)
                .partial_cmp(&time(b))
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| older(a).cmp(&older(b)))
                .then_with(|| compare_text(&text(a.get("id")), &text(b.get("id"))))
        });
        all
    }

    /// `rowOf`: the answer an event leaves remembered, as the patterns read it.
    fn row_of(e: &Value) -> Value {
        let mut o = Map::new();
        let mut copy = |to: &str, from: &str| {
            if let Some(v) = e.get(from) {
                o.insert(to.into(), v.clone());
            }
        };
        copy("id", "answerId");
        copy("question", "question");
        copy("answer", "answer");
        copy("savedAt", "savedAt");
        copy("byName", "byName");
        copy("answeredOn", "answeredOn");
        let shape = e.get("shape").filter(|s| truthy(Some(s))).cloned();
        o.insert("shape".into(), shape.unwrap_or(Value::Null));
        o.insert(
            "fromSuggestion".into(),
            json!(truthy(e.get("fromSuggestion"))),
        );
        o.insert("fromLearned".into(), json!(what(e) == "changed"));
        o.insert("byYou".into(), json!(truthy(e.get("byYou"))));
        Value::Object(o)
    }

    fn pattern_id(p: &Value) -> String {
        format!(
            "pattern:{}:{}",
            text(p.get("template")),
            text(p.get("antecedent"))
        )
    }

    fn marker_id(question: Option<&Value>) -> String {
        let parts = key_parts(&text(question));
        let part = |i: usize| parts.get(i).cloned().unwrap_or_else(|| "undefined".into());
        format!("pattern:{}:{}", part(1), part(2))
    }

    /// `e.answerId || null`.
    fn answer_id_or_null(e: &Value) -> Value {
        e.get("answerId")
            .filter(|v| truthy(Some(v)))
            .cloned()
            .unwrap_or(Value::Null)
    }

    /// One line, with its time kept for ordering.
    struct Line {
        fields: Map<String, Value>,
        time: f64,
        derived: bool,
    }

    impl Line {
        fn get(&self, k: &str) -> Option<&Value> {
            self.fields.get(k)
        }
    }

    /// `historyLines`: the rows, newest first, one per question and pattern.
    pub fn history_lines(
        events: &[Value],
        answers: &[Value],
        t: &Terms,
        spell: &Spell,
    ) -> Vec<Value> {
        let mut state: JsMap<Value, String> = JsMap::new();
        let mut by_answer: JsMap<Value, String> = JsMap::new();
        let mut titles: JsMap<String, String> = JsMap::new();
        let mut bands: JsMap<(String, u64), String> = JsMap::new();
        let mut live: JsMap<Value, String> = JsMap::new();
        for a in answers {
            live.set(key(a.get("id")), a.clone());
        }
        let mut lines: Vec<Line> = Vec::new();
        let ordered = all_events(events, answers);
        let mut at = 0;
        while at < ordered.len() {
            let step = ordered.get(at).map_or(0.0, time);
            let mut end = at;
            while ordered.get(end).is_some_and(|e| time(e) == step) {
                end += 1;
            }
            let group = ordered.get(at..end).unwrap_or_default();
            at = end;
            let mut markers: HashSet<String> = HashSet::new();
            for e in group {
                let row = row_of(e);
                let question = e.get("question");
                let marker = is_marker(question);
                let w = what(e);
                let mut source = e.clone();
                let id_key = key(e.get("answerId"));
                match w.as_str() {
                    "answered" | "changed" => {
                        state.set(key(question), row.clone());
                        by_answer.set(id_key, row.clone());
                    }
                    "forgotten" if marker => {
                        state.set(key(question), row.clone());
                        by_answer.set(id_key, row.clone());
                        markers.insert(marker_id(question));
                    }
                    "forgotten" => state.delete(&key(question)),
                    "undone" => {
                        let back = if truthy(e.get("answerId")) {
                            by_answer
                                .get(&id_key)
                                .cloned()
                                .or_else(|| {
                                    live.get(&id_key).map(|a| {
                                        let mut o = a.as_object().cloned().unwrap_or_default();
                                        if let Some(id) = e.get("answerId") {
                                            o.insert("answerId".into(), id.clone());
                                        }
                                        o.remove("what");
                                        row_of(&Value::Object(o))
                                    })
                                })
                                .or_else(|| (!marker).then(|| row.clone()))
                        } else {
                            None
                        };
                        if let Some(back) = back {
                            source = back.clone();
                            state.set(key(question), back.clone());
                            by_answer.set(id_key, back);
                        } else {
                            state.delete(&key(question));
                        }
                        if marker {
                            markers.insert(marker_id(question));
                        }
                    }
                    _ => {}
                }
                if !matches!(
                    w.as_str(),
                    "answered" | "changed" | "undone" | "forgotten" | "auto"
                ) {
                    continue;
                }
                let mut f = Map::new();
                f.insert("key".into(), json!(format!("e:{}", text(e.get("id")))));
                f.insert("kind".into(), json!(w));
                f.insert("when".into(), json!(short_date(e.get("answeredOn"))));
                f.insert("time".into(), num(step));
                if let Some(q) = question {
                    f.insert("question".into(), q.clone());
                }
                if marker {
                    let id = marker_id(question);
                    let title = titles
                        .get(&id)
                        .filter(|s| !s.is_empty())
                        .cloned()
                        .unwrap_or_else(|| {
                            key_parts(&text(question))
                                .get(2)
                                .cloned()
                                .unwrap_or_default()
                        });
                    f.insert("title".into(), json!(title));
                    f.insert("how".into(), json!(how_of(&w, e, None, 0)));
                    f.insert("answerId".into(), answer_id_or_null(e));
                    f.insert("pattern".into(), json!(id));
                } else {
                    let shown = learned_row(&row, t, spell);
                    let g = shown
                        .get("group")
                        .and_then(Value::as_str)
                        .unwrap_or_default();
                    f.insert(
                        "title".into(),
                        shown.get("title").cloned().unwrap_or_default(),
                    );
                    f.insert("how".into(), json!(how_of(&w, &source, Some(g), 0)));
                    f.insert(
                        "answerId".into(),
                        if w == "auto" {
                            Value::Null
                        } else {
                            answer_id_or_null(e)
                        },
                    );
                    f.insert("group".into(), json!(g));
                }
                lines.push(Line {
                    fields: f,
                    time: step,
                    derived: false,
                });
            }
            if group.iter().all(|e| what(e) == "auto") {
                continue;
            }
            // The patterns after this save, as the next import would read them.
            let mut now: JsMap<(String, u64), String> = JsMap::new();
            let first = group.first().cloned().unwrap_or_default();
            let rows: Vec<Value> = state.values().cloned().collect();
            for p in patterns_of(&rows) {
                let id = pattern_id(&p);
                let shown = pattern_row(&p, t);
                let title = text(shown.get("title"));
                titles.set(id.clone(), title.clone());
                let progress = p.get("progress");
                let band = text(progress.and_then(|x| x.get("band")));
                let disagree = p
                    .get("disagree")
                    .and_then(Value::as_u64)
                    .unwrap_or_default();
                now.set(id.clone(), (band.clone(), disagree));
                let (was_band, was_disagree) = bands
                    .get(&id)
                    .cloned()
                    .unwrap_or_else(|| ("none".into(), 0));
                let (before, after) = (rank(&was_band), rank(&band));
                let kind = if after > before {
                    Some(if band == "established" {
                        "steady"
                    } else {
                        "suggested"
                    })
                } else if after < before && !markers.contains(&id) && disagree > was_disagree {
                    // Only an answer this save added that disagrees demotes (MEMO-4.1).
                    Some("demoted")
                } else {
                    None
                };
                if let Some(kind) = kind {
                    let count = progress
                        .and_then(|x| x.get("agreeing"))
                        .and_then(Value::as_u64)
                        .unwrap_or_default();
                    let mut f = Map::new();
                    f.insert("key".into(), json!(format!("p:{id}:{}", js_number(step))));
                    f.insert("kind".into(), json!(kind));
                    f.insert("title".into(), json!(title));
                    f.insert("how".into(), json!(how_of(kind, &first, None, count)));
                    f.insert("when".into(), json!(short_date(first.get("answeredOn"))));
                    f.insert("time".into(), num(step));
                    f.insert("pattern".into(), json!(id));
                    f.insert(
                        "template".into(),
                        p.get("template").cloned().unwrap_or_default(),
                    );
                    f.insert(
                        "antecedent".into(),
                        p.get("antecedent").cloned().unwrap_or_default(),
                    );
                    f.insert("derived".into(), json!(true));
                    lines.push(Line {
                        fields: f,
                        time: step,
                        derived: true,
                    });
                }
            }
            bands = now;
        }
        finish(lines, answers, t, spell)
    }

    /// `finish`: newest first, each question's and pattern's newest line, and the rows that act on
    /// what is now.
    fn finish(lines: Vec<Line>, answers: &[Value], t: &Terms, spell: &Spell) -> Vec<Value> {
        let mut indexed: Vec<(usize, Line)> = lines.into_iter().enumerate().collect();
        indexed.sort_by(|(i, a), (j, b)| {
            b.time
                .partial_cmp(&a.time)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| u8::from(!a.derived).cmp(&u8::from(!b.derived)))
                .then_with(|| {
                    compare_text(
                        a.get("title").and_then(Value::as_str).unwrap_or_default(),
                        b.get("title").and_then(Value::as_str).unwrap_or_default(),
                    )
                })
                .then_with(|| i.cmp(j))
        });
        let mut kept: HashSet<String> = HashSet::new();
        let mut sorted: Vec<Line> = Vec::new();
        for (_, line) in indexed {
            // One row per question and per pattern: its newest line.
            let id = line
                .get("pattern")
                .filter(|v| truthy(Some(v)))
                .or_else(|| line.get("question"));
            if !truthy(id) {
                sorted.push(line);
                continue;
            }
            let k = key(id);
            if kept.contains(&k) {
                continue;
            }
            kept.insert(k);
            sorted.push(line);
        }
        let mut live: JsMap<Value, String> = JsMap::new();
        for a in answers {
            if !is_marker(a.get("question")) {
                live.set(key(a.get("id")), learned_row(a, t, spell));
            }
        }
        let mut patterns: JsMap<Value, String> = JsMap::new();
        for p in patterns_of(answers) {
            patterns.set(key(Some(&json!(pattern_id(&p)))), pattern_row(&p, t));
        }
        let mut seen: HashSet<String> = HashSet::new();
        for line in &mut sorted {
            let kind = text(line.get("kind"));
            let answer_key = key(line.get("answerId"));
            let pattern_key = key(line.get("pattern"));
            if matches!(kind.as_str(), "answered" | "changed" | "undone") && live.has(&answer_key) {
                if !seen.contains(&answer_key) {
                    let row = live.get(&answer_key).cloned().unwrap_or_default();
                    line.fields.insert("current".into(), json!(true));
                    line.fields.insert("answer".into(), row);
                }
                seen.insert(answer_key);
            } else if line.derived && patterns.has(&pattern_key) {
                if !seen.contains(&pattern_key) {
                    let row = patterns.get(&pattern_key).cloned().unwrap_or_default();
                    line.fields.insert("current".into(), json!(true));
                    line.fields.insert("patternNow".into(), row);
                }
                seen.insert(pattern_key);
            }
        }
        sorted
            .into_iter()
            .map(|l| Value::Object(l.fields))
            .collect()
    }
}
