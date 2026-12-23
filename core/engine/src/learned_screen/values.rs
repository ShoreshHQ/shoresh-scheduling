//! The families whose answers are values: a change the file makes (`change`), a cell's time
//! block (`cross`), a list screen's column (`columns`), what an import guessed (`guessed`) and
//! who a new record is for (`whoAdd`).

use crate::headings::HEADINGS;
use crate::js::string_to_number;
use crate::terms::{Terms, area_word, article};

use super::describe::{Group, Kind, words};
use super::spell::Spell;
use super::text::{capital, clock_text, said, with_program};

/// A list screen's column that is not used (`c/lists` UNUSED).
const UNUSED: &str = "unused";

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

/// `change|<what>|…`: keep the current value or use the file's.
pub(super) fn change(p: &[String], spell: &Spell) -> Kind {
    let at = |i: usize| p.get(i).map(String::as_str);
    let name = match at(1) {
        Some("fixed" | "recurring") => at(3).map(str::to_string),
        Some("block") => Some(format!("{}, {}", said(at(2)), said(at(3)))),
        Some("runsIn") => Some(runs_in_name(p, spell)),
        _ => at(2).map(str::to_string),
    };
    let w = words(&[
        ("keep", "Kept the current value".into()),
        ("change", "Used the file\u{2019}s value".into()),
    ]);
    let k = Kind::new(Group::Value, name, w);
    if at(1) == Some("block") {
        k
    } else {
        k.offering(&["keep", "change"])
    }
}

/// `blockWords`: a time block in a cell key as the camp's time block, else as the times.
pub(super) fn block_words(key: &str, spell: &Spell) -> String {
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

/// `columns|<screen>|<column>`: the heading a file's column was read as.
pub(super) fn columns(p: &[String], answer: &str, t: &Terms) -> Kind {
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
    let group = if screen == Some("electives") {
        Group::PrefColumns
    } else {
        Group::Other
    };
    Kind::new(
        group,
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
                Some(name) => with_program(Some(&spell.spell(name)), Some(&spell.spell(program)))
                    .unwrap_or_default(),
                None => spell.spell(target),
            }
        })
        .collect::<Vec<_>>()
        .join(", ")
}

/// `guessed|…|<field>`: what an import guessed, by its field.
pub(super) fn guessed_words(field: Option<&str>, answer: &str, t: &Terms, spell: &Spell) -> String {
    match field {
        Some("often") => often_words(answer),
        Some("who") => format!("Who: {}", who_words(answer, spell)),
        Some("fits") => format!("{}: {answer}", t.s("GroupsThatFit")),
        Some("division") => format!("{}: {answer}", t.s("Division")),
        _ => answer.to_string(),
    }
}

/// `whoAdd|…`: a new group or division, and where.
pub(super) fn who_add(p: &[String], answer: &str, t: &Terms) -> Kind {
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
    Kind::new(
        Group::Other,
        p.last().cloned(),
        vec![(answer.to_string(), words_of)],
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn often() {
        assert_eq!(often_words("2-3"), "2\u{2013}3 a week");
        assert_eq!(often_words("2-none"), "2 or more a week");
        assert_eq!(often_words("1-1"), "1 a week");
    }
}
