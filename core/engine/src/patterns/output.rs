//! The one place the patterns' typed results become JSON, as the screens read them.

use serde_json::{Map, Value, json};

use super::evaluate::{BAR_INSTANCES, Evaluation};
use super::groups::{Group, Instance};
use super::suggest::{Source, Suggestion};
use super::templates::Template;

/// What a built-in suggestion says on its card (`KNEW_TEXT`, MEMO-6.9).
pub const KNEW_TEXT: &str = "Suggested from what Shoresh already knew";

/// Where a built-in suggestion comes from, as its card says.
const KNEW_FROM: &str = "what Shoresh already knew";

/// A question's template: `{ template, antecedent, verdict, name }`.
pub fn template(t: &Template) -> Value {
    json!({
        "template": t.family.as_str(),
        "antecedent": t.antecedent,
        "verdict": t.verdict,
        "name": t.name,
    })
}

/// An answer as a pattern shows it: the row, with what this pattern read of it
/// (`{ ...row, verdict, name }`).
fn instance(i: &Instance<'_, '_>) -> Value {
    let mut out = i
        .answer
        .raw
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    out.insert("verdict".into(), json!(i.verdict));
    out.insert("name".into(), json!(i.name));
    Value::Object(out)
}

/// A pattern with its band: `evaluate`'s answer with `{ template, antecedent, instances }`.
pub fn pattern(g: &Group<'_, '_>, ev: &Evaluation<'_, '_, '_>) -> Value {
    let instances: Vec<Value> = g.instances.iter().map(instance).collect();
    let supporters = instances
        .get(..ev.supporters.len())
        .unwrap_or_default()
        .to_vec();
    let band = ev.band.as_str();
    let missing: Vec<&str> = ev.missing.iter().map(|m| m.as_str()).collect();
    let mut out = Map::new();
    out.insert("band".into(), json!(band));
    out.insert("verdict".into(), json!(ev.verdict));
    out.insert("agree".into(), json!(ev.agree));
    out.insert("disagree".into(), json!(ev.disagree));
    out.insert("supporters".into(), Value::Array(supporters));
    out.insert(
        "progress".into(),
        json!({
            "agreeing": ev.supporters.len(),
            "needed": BAR_INSTANCES,
            "imports": ev.imports,
            "explicit": ev.explicit,
            "missing": missing,
            "band": band,
        }),
    );
    out.insert("shape".into(), ev.shape.cloned().unwrap_or(Value::Null));
    out.insert("template".into(), json!(g.family.as_str()));
    out.insert("antecedent".into(), json!(g.antecedent));
    out.insert("instances".into(), Value::Array(instances));
    Value::Object(out)
}

/// How a suggestion's card opens its sentence.
#[derive(Clone, Copy)]
pub enum Said {
    /// "Suggested from ...".
    Suggested,
    /// "Auto-applied from ...": an answer Shoresh filled in on its own.
    AutoApplied,
}

/// A suggestion: `{ value, band, template, antecedent, from, text }`.
pub fn suggestion(s: &Suggestion, said: Said) -> Value {
    let (band, template, antecedent, from) = match &s.source {
        Source::Pattern {
            band,
            family,
            antecedent,
            from,
        } => (
            band.as_str(),
            family.as_str(),
            antecedent.as_str(),
            from.as_str(),
        ),
        Source::Knew(word) => ("knew", "knew", *word, KNEW_FROM),
    };
    let text = match (&s.source, said) {
        (Source::Knew(_), Said::Suggested) => KNEW_TEXT.to_string(),
        (_, Said::Suggested) => format!("Suggested from {from}"),
        (_, Said::AutoApplied) => format!("Auto-applied from {from}"),
    };
    json!({
        "value": s.value,
        "band": band,
        "template": template,
        "antecedent": antecedent,
        "from": from,
        "text": text,
    })
}

/// Suggestions by card id.
pub fn by_card<'s>(
    suggestions: impl Iterator<Item = (&'s String, &'s Suggestion)>,
    said: Said,
) -> Value {
    Value::Object(
        suggestions
            .map(|(k, s)| (k.clone(), suggestion(s, said)))
            .collect(),
    )
}
