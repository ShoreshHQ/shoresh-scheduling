//! What a camp's remembered answers suggest on an import's questions (MEMO-3.3, MEMO-6.5,
//! MEMO-6.10), and the answers Shoresh fills in on its own (MEMO-5.1) (`patterns.js`
//! suggestionsFor, autoAnswersFor).

use std::collections::BTreeMap;

use serde_json::Value;

use crate::js::truthy;
use crate::order::sort_by;

use super::answers::Answer;
use super::camp_words::knew;
use super::cards::{ById, Card, same};
use super::evaluate::{Band, Evaluation, evaluate};
use super::groups::{Groups, pattern_groups};
use super::templates::{Family, templates_of};
use super::wording::{Named, SHOWN, from_answers};

/// The only answer Shoresh fills in on its own (`AUTO_ANSWER`, MEMO-5.1).
const AUTO_ANSWER: &str = "fixed";

/// Where a suggestion comes from.
pub enum Source {
    /// A pattern in the camp's own answers, at "suggest" or "established".
    Pattern {
        /// Its band on this card.
        band: Band,
        /// Its template.
        family: Family,
        /// Which pattern of the template.
        antecedent: String,
        /// Whose answers and when, as the card words them.
        from: String,
    },
    /// What Shoresh already knew: this camp word.
    Knew(&'static str),
}

/// A suggestion for one card.
pub struct Suggestion {
    /// The answer it suggests.
    pub value: Value,
    /// Where it comes from.
    pub source: Source,
}

impl Suggestion {
    /// `appliesOnItsOwn` (MEMO-5.1): a steady pattern that a name is a fixed activity, on a
    /// kind question.
    fn applies_on_its_own(&self, card: &Card<'_>) -> bool {
        matches!(
            &self.source,
            Source::Pattern {
                band: Band::Established,
                family: Family::Numbered | Family::Meal,
                ..
            }
        ) && card.asks_kind()
            && self.value.as_str() == Some(AUTO_ANSWER)
    }
}

/// The best suggestion so far for a card.
struct Pick<'e, 'g, 'b, 'a> {
    /// Steady on this card ("established").
    steady: bool,
    /// When its newest supporting answer was saved.
    newest: i64,
    value: Value,
    family: Family,
    antecedent: String,
    ev: &'e Evaluation<'g, 'b, 'a>,
}

/// The camp's patterns, each evaluated once.
struct Learned<'g, 'b, 'a> {
    groups: &'g Groups<'b, 'a>,
    evaluations: Vec<Evaluation<'g, 'b, 'a>>,
}

impl<'g, 'b, 'a> Learned<'g, 'b, 'a> {
    fn new(groups: &'g Groups<'b, 'a>) -> Self {
        Self {
            groups,
            evaluations: groups.list.iter().map(evaluate).collect(),
        }
    }

    /// The evaluation of each pattern a card's question belongs to, with its template.
    fn of<'c>(
        &'c self,
        card: &Card<'_>,
    ) -> impl Iterator<Item = (Family, String, &'c Evaluation<'g, 'b, 'a>)> + 'c {
        templates_of(&card.question, None)
            .into_iter()
            .filter_map(|t| {
                let at = self.groups.position(&t.key())?;
                Some((t.family, t.antecedent, self.evaluations.get(at)?))
            })
    }

    /// `ownAnswersFor`: whether the camp has answered a question of the same pattern
    /// (MEMO-6.10).
    fn answered_alike(&self, card: &Card<'_>) -> bool {
        templates_of(&card.question, None)
            .iter()
            .any(|t| self.groups.position(&t.key()).is_some())
    }

    /// `suggest`: the answer a pattern at "suggest" or better suggests for a card, or none
    /// (MEMO-3.3, MEMO-6.5). The steadier pattern wins, then the one answered most recently.
    fn suggest(&self, card: &Card<'_>) -> Option<Suggestion> {
        let mut best: Option<Pick<'_, 'g, 'b, 'a>> = None;
        for (family, antecedent, ev) in self.of(card) {
            if ev.band == Band::Ask {
                continue;
            }
            let value = if family == Family::Spelling && ev.verdict == "same" {
                card.learn_same.cloned()
            } else {
                Some(Value::from(ev.verdict))
            };
            let Some(value) = value.filter(|v| truthy(Some(v))) else {
                continue;
            };
            if !card.offers(&value) {
                continue;
            }
            // Steady only where the card's question has the shape the pattern's answers share.
            let same_shape = matches!(
                (ev.shape, card.learn_shape),
                (Some(a), Some(b)) if same(Some(a), Some(b))
            );
            let steady = ev.band == Band::Established && same_shape;
            let newest = ev.supporters.first().map_or(0, |i| i.answer.at);
            if best
                .as_ref()
                // The steadier wins, then the newer; a tie keeps the first.
                .is_none_or(|b| (steady, newest) > (b.steady, b.newest))
            {
                best = Some(Pick {
                    steady,
                    newest,
                    value,
                    family,
                    antecedent,
                    ev,
                });
            }
        }
        let pick = best?;
        let shown: Vec<Named> = pick
            .ev
            .supporters
            .iter()
            .take(SHOWN)
            .map(|i| Named {
                name: Some(&i.name),
                who: &i.answer.who,
                on: &i.answer.on,
            })
            .collect();
        Some(Suggestion {
            value: pick.value,
            source: Source::Pattern {
                band: if pick.steady {
                    Band::Established
                } else {
                    Band::Suggest
                },
                family: pick.family,
                antecedent: pick.antecedent,
                from: from_answers(&shown, pick.ev.supporters.len()),
            },
        })
    }
}

/// `builtInSuggestion`: what Shoresh already knew suggests for a card, or none.
pub fn built_in(card: &Card<'_>) -> Option<Suggestion> {
    knew(card).map(|(word, kind)| Suggestion {
        value: Value::from(kind),
        source: Source::Knew(word),
    })
}

/// `suggestionsFor`: the cards' suggestions by card id, only for a card not answered yet; a
/// pattern in the camp's own answers before what Shoresh already knew (MEMO-6.10). A later card
/// with the same id replaces an earlier one's suggestion, as an object's key does.
pub fn suggestions_for(
    cards: &[Card<'_>],
    answers: &[Answer<'_>],
    remembered: &ById<'_>,
) -> BTreeMap<String, Suggestion> {
    let groups = pattern_groups(answers);
    let learned = Learned::new(&groups);
    let mut out = BTreeMap::new();
    for card in cards {
        if remembered.contains(&card.key) {
            continue;
        }
        let s = learned.suggest(card).or_else(|| {
            if learned.answered_alike(card) {
                None
            } else {
                built_in(card)
            }
        });
        if let Some(s) = s {
            out.insert(card.key.clone(), s);
        }
    }
    out
}

/// `autoAnswersFor`: the answers Shoresh fills in on its own (MEMO-5.1), by card id, only for a
/// card not answered yet and not undone in this import. A key qualifies when any card with it
/// does, as each such card writes the same suggestion under it.
pub fn auto_answers_for<'s>(
    cards: &[Card<'_>],
    suggestions: &'s BTreeMap<String, Suggestion>,
    undone: &[Value],
) -> impl Iterator<Item = (&'s String, &'s Suggestion)> {
    let mut qualifying: Vec<&str> = cards
        .iter()
        .filter(|card| {
            !card.answered
                && !undone.iter().any(|u| same(Some(u), card.id))
                && suggestions
                    .get(&card.key)
                    .is_some_and(|s| s.applies_on_its_own(card))
        })
        .map(|card| card.key.as_str())
        .collect();
    sort_by(&mut qualifying, Ord::cmp);
    suggestions
        .iter()
        .filter(move |(k, _)| qualifying.binary_search(&k.as_str()).is_ok())
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    /// MEMO-5.1: every card that qualifies is filled in, however many there are and whatever order
    /// they come in.
    #[test]
    fn memo_5_1_every_card_that_qualifies_is_filled_in() {
        let meals = [("Lunch", 1), ("Snack", 8), ("Breakfast", 15)];
        let rows = meals.map(|(meal, day)| {
            json!({ "key": format!("kind|{meal}"), "answer": "fixed", "shape": "name",
                "savedAt": format!("2026-06-{day:02}T10:00:00.000Z") })
        });
        let ids = ["kind|Menucha", "kind|Dinner", "kind|Dinner 2"];
        let cards = ids.map(|id| {
            json!({ "id": id, "learn": { "shape": "name" },
                "options": [{ "value": "fixed" }, { "value": "recurring" }, { "value": "activity" }] })
        });
        let request = json!({ "call": "autoAnswers", "cards": cards, "rows": rows });
        let reply: Value = serde_json::from_str(&crate::answer(&request.to_string())).unwrap();
        for id in ids {
            assert_eq!(reply["answer"][id]["value"], "fixed", "{id}: {reply}");
        }
    }
}
