//! `FAMILIES`: what a question is, by the first part of its key (its family). `p` is the key's
//! parts, the family first, the rest spelled as the camp writes them now. An unknown family is
//! named by its parts.

use crate::terms::{Terms, article};

use super::describe::{COMES_BACK, Group, Kind, NO_LONGER_GUESSED, set_word, words};
use super::same_names::{similar, spellings};
use super::spell::Spell;
use super::text::{capital, said, with_program};
use super::values::{block_words, change, columns, guessed_words, who_add};

/// Import last year's week question for a file that names no week, and what the screen says.
const FILE_WEEK: &str = "the file's week";
const LAST_YEAR: &str = "Last year's schedule";

/// A family whose answer is one of these values, each with its words.
fn value_of(name: Option<String>, w: Vec<(String, String)>) -> Kind {
    Kind::new(Group::Value, name, w).offering_all()
}

/// A family the screen lists under Other.
fn other(name: Option<String>, w: Vec<(String, String)>) -> Kind {
    Kind::new(Group::Other, name, w)
}

/// The family's reading of a key.
pub(super) fn family_kind(p: &[String], answer: &str, t: &Terms, spell: &Spell) -> Kind {
    let at = |i: usize| p.get(i).map(String::as_str);
    let owned = |i: usize| at(i).map(str::to_string);
    match at(0).unwrap_or_default() {
        "kind" => {
            let w = words(&[
                ("fixed", capital(&article(&t.s_in("FixedActivity")))),
                ("recurring", capital(&article(&t.s_in("RecurringActivity")))),
                ("activity", capital(&article(&t.s_in("Activity")))),
            ]);
            Kind::new(Group::Classify, with_program(at(1), at(2)), w).offering(&[
                "fixed",
                "recurring",
                "activity",
            ])
        }
        "similar" => similar(p, answer, spell),
        "spellings" => spellings(p, answer),
        "list" => {
            let w = words(&[
                ("one", format!("Kept as one {}", t.s_in("Activity"))),
                ("several", "Split into choices".into()),
            ]);
            Kind::new(Group::Split, owned(1), w).offering(&["one", "several"])
        }
        "change" => change(p, spell),
        "ampm" => value_of(
            owned(2),
            words(&[
                ("morning", "In the morning".into()),
                ("evening", "In the evening".into()),
            ]),
        ),
        "tueThu" => value_of(
            owned(2),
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
            Kind::new(Group::Value, Some(parts.join(", ")), Vec::new())
        }
        "choiceName" => {
            let mut w = words(&[("leave", "Left out".into())]);
            if let Some(read) = answer.strip_prefix("same|") {
                set_word(&mut w, answer, format!("Read as {read}"));
            }
            Kind::new(Group::PrefLabel, owned(1), w)
        }
        "columns" => columns(p, answer, t),
        "deleted" => {
            let term = match at(1) {
                Some("ProgramGroup") => "Group",
                other => other.unwrap_or_default(),
            };
            let w = words(&[("deleted", format!("{} deleted", t.s(term)))]);
            let mut k = Kind::new(Group::Deleted, with_program(at(3), at(2)), w);
            k.forgotten = COMES_BACK;
            k
        }
        "guessed" => {
            let w = vec![(answer.to_string(), guessed_words(at(5), answer, t, spell))];
            let mut k = Kind::new(Group::Guessed, with_program(at(4), at(3)), w);
            k.forgotten = NO_LONGER_GUESSED;
            k
        }
        "whoAdd" => who_add(p, answer, t),
        // A missing list of programs is named by its parts, where JavaScript stops (register 130).
        "program" => other(
            at(1).map(|s| s.split(',').collect::<Vec<_>>().join(", ")),
            words(&[("new", format!("A new {}", t.s_in("Program")))]),
        ),
        "division" => other(owned(1), Vec::new()),
        "whichGroup" => other(
            Some(format!("{} in {}", said(at(1)), said(at(2)))),
            Vec::new(),
        ),
        "move" => other(
            owned(1),
            words(&[
                ("move", format!("Moved to {}", said(at(3)))),
                ("keep", format!("Kept in {}", said(at(2)))),
                ("new", format!("A new one in {}", said(at(3)))),
            ]),
        ),
        "week" => other(
            at(1).map(|w| if w == FILE_WEEK { LAST_YEAR } else { w }.to_string()),
            Vec::new(),
        ),
        "usualPlace" => other(
            with_program(at(1), at(2)),
            words(&[("none", format!("No usual {}", t.s_in("Location")))]),
        ),
        _ => other(Some(p.get(1..).unwrap_or_default().join(", ")), Vec::new()),
    }
}
