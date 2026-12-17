//! The one door into the engine. Every platform (the WebAssembly export, the rulebook runner)
//! sends a request as JSON text and gets JSON text back:
//!
//! - `{"call":"cell","slot":"^A:swim"}` answers
//!   `{"answer":{"carriesOn":true,"owner":"A:swim","setTime":false,"startsActivity":false}}`
//! - `{"call":"atCamp","availability":"MorningOnly","partOfDay":"Afternoon"}` answers
//!   `{"answer":false}`
//! - `{"call":"readSetup","camp":{...}}` answers what protocol step 1 read of the camp (the
//!   rulebook's step cases, step "1")
//! - `{"call":"writeWhy","camp":{...},"week":{...},"given":{"locked":[...]}}` answers
//!   protocol step 9 on the finished week (the rulebook's step 9 cases)
//! - `{"call":"fixed","camp":{...}}`, `{"call":"options",...}`, `{"call":"place",...}`,
//!   `{"call":"repair",...}`, `{"call":"neverBlank",...}` and `{"call":"search",...}` answer the
//!   first build's ledgers after protocol step 2, step 3, steps 4-6, step 8's repairs, step 7 and
//!   step 8's search (step cases "2", "3", "4-6", "8.1-8.8", "7" and "8.10-8.18")
//! - anything it can't read answers `{"failure":{"kind":"refused","problem":{...}}}`
//!
//! The answer is written canonically (keys sorted, no spaces), as the rulebook compares it.

use serde_json::{Map, Value};

use crate::canonical::canonical;
use crate::failure::{Failure, Problem};
use crate::{at_camp, cell};

/// Answers one request. Never panics: a request it can't read is refused.
pub fn answer(request: &str) -> String {
    let mut out = Map::new();
    match call(request) {
        Ok(value) => out.insert("answer".into(), value),
        Err(failure) => out.insert("failure".into(), failure.to_json()),
    };
    canonical(&Value::Object(out))
}

fn refused(says: &'static str, field: Option<&'static str>) -> Failure {
    Failure::Refused {
        problem: Problem { says, field },
    }
}

fn call(request: &str) -> Result<Value, Failure> {
    let request: Value =
        serde_json::from_str(request).map_err(|_| refused("requestNotJson", None))?;
    let name = request
        .get("call")
        .and_then(Value::as_str)
        .ok_or_else(|| refused("requestHasNoCall", Some("call")))?;
    match name {
        "cell" => {
            let slot = request
                .get("slot")
                .and_then(Value::as_str)
                .ok_or_else(|| refused("requestMissing", Some("slot")))?;
            let mut a = Map::new();
            a.insert("owner".into(), Value::from(cell::owner(slot)));
            a.insert("carriesOn".into(), Value::from(cell::carries_on(slot)));
            a.insert("setTime".into(), Value::from(cell::set_time(slot)));
            a.insert(
                "startsActivity".into(),
                Value::from(cell::starts_activity(slot)),
            );
            Ok(Value::Object(a))
        }
        // As in JavaScript, a missing value or one that isn't text matches no availability or
        // part of day.
        "atCamp" => Ok(Value::from(at_camp::at_camp(
            request.get("availability").and_then(Value::as_str),
            request.get("partOfDay").and_then(Value::as_str),
        ))),
        // Protocol step 1: a camp read into what a build works from, as the step cases hold it.
        "readSetup" => {
            let camp = request
                .get("camp")
                .filter(|c| c.is_object())
                .ok_or_else(|| refused("requestMissing", Some("camp")))?;
            Ok(crate::read::state(&crate::read::read_setup(camp)))
        }
        // Protocol steps 2, 3, 4-6, 8.1-8.8, 7 and 8.10-8.18: the first build's ledgers after each.
        "fixed" | "options" | "place" | "repair" | "neverBlank" | "search" => {
            let camp = request
                .get("camp")
                .filter(|c| c.is_object())
                .ok_or_else(|| refused("requestMissing", Some("camp")))?;
            let through = match name {
                "fixed" => crate::steps::Through::Fixed,
                "options" => crate::steps::Through::Options,
                "place" => crate::steps::Through::Place,
                "repair" => crate::steps::Through::Repair,
                "neverBlank" => crate::steps::Through::NeverBlank,
                _ => crate::steps::Through::Search,
            };
            crate::steps::after(camp, through).ok_or_else(|| refused("cannotBuild", Some("camp")))
        }
        // Protocol step 9: a camp's finished week checked and said, as the step 9 cases hold it.
        "writeWhy" => {
            let camp = request
                .get("camp")
                .filter(|c| c.is_object())
                .ok_or_else(|| refused("requestMissing", Some("camp")))?;
            let week = request
                .get("week")
                .filter(|c| c.is_object())
                .ok_or_else(|| refused("requestMissing", Some("week")))?;
            let given = request.get("given");
            let locked = crate::setup::list(given.and_then(|g| g.get("locked")))
                .iter()
                .map(|k| crate::js::text(Some(k)))
                .collect();
            Ok(crate::why::state(
                camp,
                &crate::why::Finished {
                    week,
                    locked,
                    floor: given.and_then(|g| g.get("floor")),
                },
            ))
        }
        _ => Err(refused("unknownCall", Some("call"))),
    }
}

#[cfg(test)]
mod tests {
    use super::answer;

    #[test]
    fn answers_a_cell() {
        assert_eq!(
            answer(r#"{"call":"cell","slot":"^A:swim"}"#),
            r#"{"answer":{"carriesOn":true,"owner":"A:swim","setTime":false,"startsActivity":false}}"#
        );
    }

    #[test]
    fn a_missing_part_of_day_is_none() {
        assert_eq!(
            answer(r#"{"call":"atCamp","availability":"MorningOnly"}"#),
            r#"{"answer":false}"#
        );
    }

    #[test]
    fn refuses_what_it_cannot_read_instead_of_panicking() {
        assert_eq!(
            answer("not json"),
            r#"{"failure":{"kind":"refused","problem":{"says":"requestNotJson"}}}"#
        );
        assert_eq!(
            answer(r#"{"call":"week"}"#),
            r#"{"failure":{"kind":"refused","problem":{"field":"call","says":"unknownCall"}}}"#
        );
        assert_eq!(
            answer(r#"{"call":"cell","slot":3}"#),
            r#"{"failure":{"kind":"refused","problem":{"field":"slot","says":"requestMissing"}}}"#
        );
    }
}
