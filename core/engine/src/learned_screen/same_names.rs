//! The families that ask whether names are one: `similar` (a pair) and `spellings` (several).

use super::describe::{Group, Kind, set_word, words};
use super::spell::Spell;
use super::text::{compare_names, quoted};

/// `similar|<a>|<b>|<a as written>|<b as written>`: the pair, a missing name last; the camp's
/// own name, when one is, is the one to keep.
pub(super) fn similar(p: &[String], answer: &str, spell: &Spell) -> Kind {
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
    let name = Some(format!("{} and {}", quoted(first), quoted(second)));
    let different = "Different: keep both".to_string();
    // A missing name may match a blank camp name, but is no name to keep (`if (camp)`).
    let camp = [first, second]
        .into_iter()
        .find(|n| spell.is_camp(*n))
        .flatten()
        .filter(|c| !c.is_empty());
    if let Some(camp) = camp {
        let same = format!("Same: keep {}", quoted(Some(&spell.spell(camp))));
        let w = words(&[("a", same.clone()), ("b", same), ("different", different)]);
        let kept = if answer == "a" { "a" } else { "b" };
        return Kind::new(Group::Split, name, w).offering(&[kept, "different"]);
    }
    let w = words(&[
        ("a", format!("Same: keep {}", quoted(first))),
        ("b", format!("Same: keep {}", quoted(second))),
        ("different", different),
    ]);
    Kind::new(Group::Split, name, w).offering(&["a", "b", "different"])
}

/// `spellings|<name>|<name>|…`: one name for them all, or each its own.
pub(super) fn spellings(p: &[String], answer: &str) -> Kind {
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
    Kind::new(Group::Split, Some(name), w)
}
