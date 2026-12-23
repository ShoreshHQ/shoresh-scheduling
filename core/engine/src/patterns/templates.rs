//! The patterns a question belongs to (`templatesOf`, MEMO-3.1, MEMO-3.4): a numbered name, a
//! meal, two names that may be one, a list, a group kept together.

use super::keys::{key_part, key_parts};
use super::names::{is_meal, list_mark, loose, similarity, stem};

/// A template: the kind of pattern a question can belong to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Family {
    /// Numbered names alike ("Lunch 1", "Lunch 2").
    Numbered,
    /// Meals.
    Meal,
    /// Two names that may be one place or activity.
    Spelling,
    /// A cell holding a list of names.
    List,
    /// A group that may be split.
    Together,
}

impl Family {
    /// The template's name as the screens write it.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Numbered => "numbered",
            Self::Meal => "meal",
            Self::Spelling => "spelling",
            Self::List => "list",
            Self::Together => "together",
        }
    }
}

/// One pattern a question belongs to: `{ template, antecedent, verdict, name }`.
#[derive(Debug, Clone)]
pub struct Template {
    /// The template.
    pub family: Family,
    /// Which pattern of the template the question belongs to.
    pub antecedent: String,
    /// What the answer says, when it is one the template reads.
    pub verdict: Option<&'static str>,
    /// The question in camp words, for the examples.
    pub name: String,
}

impl Template {
    /// The pattern's key, as `groupKey` writes it.
    pub fn key(&self) -> String {
        group_key(self.family.as_str(), &self.antecedent)
    }
}

/// A pattern's key, as `groupKey` writes it: the template, a NUL, the antecedent.
pub fn group_key(template: &str, antecedent: &str) -> String {
    format!("{template}\u{0}{antecedent}")
}

/// The answer, when it is one of these words (`[...].includes(answer)`).
fn one_of(answer: Option<&str>, words: &[&'static str]) -> Option<&'static str> {
    answer.and_then(|a| words.iter().copied().find(|w| *w == a))
}

/// `templatesOf`: the patterns a question belongs to, with what its answer (when it is text)
/// says.
pub fn templates_of(question: &str, answer: Option<&str>) -> Vec<Template> {
    // A kind key is written unescaped: the name to the first "|", then the program.
    if let Some(rest) = question.strip_prefix("kind|") {
        let (name, program) = rest.split_once('|').unwrap_or((rest, ""));
        return kind_templates(name, program, answer);
    }
    let parts = key_parts(question);
    let part = |i: usize| parts.get(i).filter(|s| !s.is_empty());
    let mut out = Vec::new();
    match parts.first().map(String::as_str) {
        // A family written with escapes ("kin\d") still reads as a kind question, its parts
        // unescaped.
        Some("kind") => {
            let at = |i: usize| parts.get(i).map_or("", String::as_str);
            return kind_templates(at(1), at(2), answer);
        }
        Some("similar") => {
            if let (Some(a), Some(b)) = (part(4), part(5))
                && let Some(reason) = similarity(a, b)
            {
                let verdict = match answer {
                    Some("a" | "b") => Some("same"),
                    Some("different") => Some("different"),
                    _ => None,
                };
                // Parts 4 and 5 are there, so part 1 is too.
                let family = parts.get(1).map_or("", String::as_str);
                out.push(Template {
                    family: Family::Spelling,
                    antecedent: format!("{family}|{}", reason.as_str()),
                    verdict,
                    name: format!("\u{201c}{a}\u{201d} / \u{201c}{b}\u{201d}"),
                });
            }
        }
        Some("list") => {
            if let Some(cell) = part(1)
                && let Some(mark) = list_mark(cell)
            {
                out.push(Template {
                    family: Family::List,
                    antecedent: mark.to_string(),
                    verdict: one_of(answer, &["one", "several"]),
                    name: cell.clone(),
                });
            }
        }
        Some("split") => {
            if let Some(group) = part(1) {
                out.push(Template {
                    family: Family::Together,
                    antecedent: "group".to_string(),
                    verdict: one_of(answer, &["split", "keep"]),
                    name: group.clone(),
                });
            }
        }
        _ => {}
    }
    out
}

/// A kind question's patterns: a numbered name and a meal, each within its program.
fn kind_templates(name: &str, program: &str, answer: Option<&str>) -> Vec<Template> {
    let mut out = Vec::new();
    if name.is_empty() {
        return out;
    }
    let verdict = one_of(answer, &["fixed", "recurring", "activity"]);
    let (within, shown) = if program.is_empty() {
        (String::new(), name.to_string())
    } else {
        (
            format!("|{}", key_part(&loose(program))),
            format!("{name} ({program})"),
        )
    };
    if let Some(s) = stem(name) {
        out.push(Template {
            family: Family::Numbered,
            antecedent: format!("{}{within}", key_part(&s)),
            verdict,
            name: shown.clone(),
        });
    }
    if is_meal(name) {
        out.push(Template {
            family: Family::Meal,
            antecedent: format!("meal{within}"),
            verdict,
            name: shown,
        });
    }
    out
}
