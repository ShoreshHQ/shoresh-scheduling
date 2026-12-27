//! The name rules the patterns stand on (MEMO-3.1, MEMO-3.4): a numbered name's stem, a meal, a
//! list's mark, and why two names may be the same (`patterns.js` stem, isMeal, listMark;
//! `c/importEngine` `names.js` similarity, foldName).
//!
//! JavaScript's own rules are kept: text is UTF-16 code units where the screens index it, `\s`
//! and `trim` are JavaScript's white space, `\d` is an ASCII digit, and `\p{L}` and `\p{N}` are
//! the tables in [`crate::letters`].

use crate::js::js_space;
use crate::letters;

/// The meals a meal pattern knows (`MEAL`).
const MEALS: [&str; 5] = ["lunch", "menucha", "breakfast", "dinner", "snack"];

/// A numbered name's shortest stem (`MIN_STEM` in `patterns.js`).
const MIN_STEM: usize = 3;

/// The shortest folded name the endings and one-letter rules read (`MIN_STEM` in `names.js`).
const MIN_NAME: usize = 4;

/// JavaScript's `trim()`.
pub(super) fn trim(value: &str) -> &str {
    value.trim_matches(js_space)
}

/// `loose`: trimmed, each run of white space one space, lower case.
pub(super) fn loose(value: &str) -> String {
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
pub(super) fn list_mark(value: &str) -> Option<&'static str> {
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

/// `letteredApart`: names that differ only in a word of one letter ("Bunk A" / "Bunk B"). The
/// words are JavaScript's `toLowerCase().trim().split(/\s+/)`, which is [`loose`] cut at its
/// spaces: lower case never makes or unmakes white space.
fn lettered_apart(a: &str, b: &str) -> bool {
    let (la, lb) = (loose(a), loose(b));
    let (wa, wb): (Vec<&str>, Vec<&str>) = (la.split(' ').collect(), lb.split(' ').collect());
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

/// Why two names may be the same.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Alike {
    /// The same once capitals, spacing and punctuation are set aside ("Arts & Crafts").
    Spelling,
    /// One has an ending the other lacks ("Swim" / "Swimming").
    Ending,
    /// One letter apart ("Music" / "Musik").
    Letter,
}

impl Alike {
    /// The reason as the screens write it.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Spelling => "spelling",
            Self::Ending => "ending",
            Self::Letter => "letter",
        }
    }
}

/// `similarity`: why two names may be the same, or none.
pub fn similarity(a: &str, b: &str) -> Option<Alike> {
    if a == b || lettered_apart(a, b) {
        return None;
    }
    let (fa, fb) = (fold_name(a), fold_name(b));
    if fa.is_empty() || fb.is_empty() {
        return None;
    }
    if fa == fb {
        return Some(Alike::Spelling);
    }
    if digits_of(&fa) != digits_of(&fb) {
        return None;
    }
    let (ua, ub): (Vec<u16>, Vec<u16>) = (fa.encode_utf16().collect(), fb.encode_utf16().collect());
    if different_ending(&ua, &ub) {
        return Some(Alike::Ending);
    }
    one_letter_apart(&ua, &ub).then_some(Alike::Letter)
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
        // Three letters is long enough, two is not (templatesOf gives "numbered" for "Art 1" and
        // nothing for "Ar 1").
        assert_eq!(stem("Art 1"), Some("art".into()));
        assert_eq!(stem("Ar 1"), None);
    }

    #[test]
    fn names_alike() {
        assert_eq!(
            similarity("Arts & Crafts", "arts and crafts"),
            Some(Alike::Spelling)
        );
        assert_eq!(similarity("Swim", "Swimming"), Some(Alike::Ending));
        assert_eq!(similarity("Music", "Musik"), Some(Alike::Letter));
        assert_eq!(similarity("Bunk A", "Bunk B"), None);
        assert_eq!(similarity("Lunch 1", "Lunch 2"), None);
    }

    /// Answers of `similarity` in `importEngine/names.js` for the same pairs: one letter changed,
    /// added, dropped or swapped, from either side, and where the pair is too far apart.
    #[test]
    fn one_letter_apart_either_way() {
        for (a, b, want) in [
            ("Swim", "Swam", Some(Alike::Letter)),
            ("Swim", "Siwm", Some(Alike::Letter)),
            ("Swimming", "Swiming", Some(Alike::Letter)),
            ("Swiming", "Swimming", Some(Alike::Letter)),
            ("Musik", "Music", Some(Alike::Letter)),
            ("Hockey", "Hocky", Some(Alike::Letter)),
            ("Hocky", "Hockey", Some(Alike::Letter)),
            ("Basketball", "Baskeball", Some(Alike::Letter)),
            ("Baskeball", "Basketball", Some(Alike::Letter)),
            ("Archery", "Archerx", Some(Alike::Letter)),
            ("Archery", "Arhcery", Some(Alike::Letter)),
            ("Archery", "Archry", Some(Alike::Letter)),
            ("Archery", "Archeery", Some(Alike::Letter)),
            ("Swim", "Swims", Some(Alike::Ending)),
            ("Swims", "Swim", Some(Alike::Ending)),
            ("Swim", "Swimss", None),
        ] {
            assert_eq!(similarity(a, b), want, "{a} / {b}");
        }
    }

    /// Answers of `similarity` in `importEngine/names.js` (docs/import/names-and-divisions.md,
    /// rules 3, 4 and 14) for pairs the rules above leave open: very short names, an ending that
    /// is not one, a letter added at the very end, two letters that are not a swap, and a
    /// one-letter word beside a longer one.
    #[test]
    fn names_the_rules_keep_apart_and_together() {
        for (a, b, want) in [
            ("Art", "Arts", Some(Alike::Ending)),
            ("Paint", "Painting", Some(Alike::Ending)),
            ("Paint", "Paints", Some(Alike::Ending)),
            ("Art", "Arting", None),
            ("Ab", "Abs", None),
            ("Art", "Artx", None),
            ("Swim", "Swimxing", None),
            ("Paint", "Paintxing", None),
            ("Chess", "Chesst", Some(Alike::Letter)),
            ("Chesst", "Chess", Some(Alike::Letter)),
            ("abcdef", "bxcdef", None),
            ("abcdef", "xacdef", None),
            ("Bunk A", "Bunk Ab", Some(Alike::Letter)),
            ("Bunk Ab", "Bunk A", Some(Alike::Letter)),
            ("Bunk A", "Bunk B", None),
            ("Climb", "Climbers", Some(Alike::Ending)),
            ("Bunk A", "Bunk Bc", None),
            ("Bunk Ab", "Bunk Bc", None),
            ("Bunk A", "Bunk 1", None),
            ("Bunk A 1", "Bunk B 1", None),
            ("Bunk A 1", "Bunk B 2", None),
            ("A B", "A C", None),
            ("Group A B", "Group A C", None),
            ("Group Ab", "Group Ac", Some(Alike::Letter)),
            ("x A y", "x B y", None),
            ("Cabin 3 A", "Cabin 3 B", None),
            ("A", "B", None),
            ("A", "Ab", None),
        ] {
            assert_eq!(similarity(a, b), want, "{a} / {b}");
            assert_eq!(similarity(b, a), want, "{b} / {a}");
        }
    }
}
