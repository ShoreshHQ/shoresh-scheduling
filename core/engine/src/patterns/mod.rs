//! Patterns in a camp's remembered answers (MEMO-3.1 to 3.4, MEMO-4.1, MEMO-4.5), and what they
//! suggest on an import's questions (MEMO-3.3, MEMO-5.1, MEMO-6.5, MEMO-6.9 to 6.11,
//! INGEST-3.10), ported from the screens' `c/patterns` (`patterns.js`, `campWords.js`) with the
//! name rules they stand on (`c/importEngine` `names.js`) and the words a card says (`c/terms`).
//! Nothing is stored but the answers: every pattern is worked out from them each time.
//!
//! Requests and rows are read once at the edge ([`requests`], [`answers`], [`cards`],
//! [`remember`]'s entries) into typed values, which [`patterns_of`] and the learned screen's
//! replay work on without JSON; JSON is written only in [`output`].
//!
//! | File | What it does |
//! |---|---|
//! | `requests.rs` | The door's asks: each request read once, answered as JSON; request errors in the old order |
//! | `answers.rs` | The edge for remembered answers: each row read once into an `Answer` |
//! | `cards.rs` | The edge for an import's questions: each card read once; JavaScript's `===` |
//! | `keys.rs` | A question key's parts |
//! | `names.rs` | Name rules: a numbered name's stem, a meal, a list's mark, names alike |
//! | `templates.rs` | The patterns a question belongs to |
//! | `groups.rs` | Every pattern the answers show, forgotten ones aside |
//! | `evaluate.rs` | A pattern's band, what it still lacks, its shape |
//! | `suggest.rs` | Suggestions on an import's questions, and the answers filled in on their own |
//! | `camp_words.rs` | What Shoresh already knew: common camp names and their kind |
//! | `remember.rs` | What an import saves with its answers |
//! | `wording.rs` | Whose answers, which and when, as a card words them, from typed answers |
//! | `dates.rs` | `Date.parse` and the short date |
//! | `output.rs` | The one place typed results become JSON |
//! | `reference/`, `differential.rs` | Tests only: the old code, run beside this on seeded random asks |

mod answers;
mod camp_words;
mod cards;
mod dates;
mod evaluate;
mod groups;
mod keys;
mod names;
mod output;
mod remember;
mod requests;
mod suggest;
mod templates;
mod wording;

#[cfg(test)]
mod differential;
#[cfg(test)]
mod random;
#[cfg(test)]
pub(crate) mod reference;

pub use answers::{Answer, Who, read_answers, text_or_empty, time};
pub use camp_words::CAMP_WORDS;
pub use dates::{saved_at, short_date};
pub use evaluate::{BAR_INSTANCES, Band, Evaluation, Missing, evaluate};
pub use groups::{Group, Instance};
#[cfg(test)]
pub use keys::key_part;
pub use keys::key_parts;
pub use requests::{
    ask_auto_answers, ask_auto_applied_in, ask_built_in, ask_from_answers, ask_patterns,
    ask_stale_auto, ask_suggestions, ask_templates, ask_whose, ask_with_learning,
};
pub use wording::{in_order, join_names};

/// `patternsOf`: every pattern of two questions or more, newest answer first, in key order. Its
/// band and the rest of what it shows are [`evaluate`]'s.
pub fn patterns_of<'b, 'a>(answers: &'b [Answer<'a>]) -> Vec<Group<'b, 'a>> {
    groups::pattern_groups(answers)
        .list
        .into_iter()
        .filter(|g| g.instances.len() >= 2)
        .collect()
}
