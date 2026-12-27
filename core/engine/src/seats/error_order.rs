//! Convention point 3: when a request has several wrong fields, the same one is named first as
//! before. The fields in the order the old code read them; for each pair of neighbours, a request
//! wrong at both answers as the earlier alone does, and as the old code.
#![allow(clippy::unwrap_used, clippy::indexing_slicing)]

use serde_json::{Value, json};

use super::differential::old;
use super::random::new;

/// The sources of refusal, in order: where, and how it is made wrong.
fn order() -> Vec<(&'static str, Value)> {
    let bad = |at| (at, json!(7));
    let text = |at| (at, json!("7"));
    vec![
        bad("/campers"),
        bad("/campers/0/id"),
        ("/campers/1/id", Value::Null),
        bad("/times"),
        bad("/times/0/id"),
        bad("/times/0/date"),
        text("/times/0/blockOrder"),
        text("/times/0/divisionOrder"),
        bad("/times/1/id"),
        bad("/offerings"),
        bad("/offerings/0/key"),
        bad("/offerings/0/timeId"),
        bad("/offerings/0/activityId"),
        bad("/offerings/0/offeringId"),
        text("/offerings/0/seats"),
        text("/offerings/0/minimum"),
        bad("/offerings/1/key"),
        bad("/choices"),
        bad("/choices/0/camperId"),
        bad("/choices/0/key"),
        bad("/choices/0/linkedChoiceId"),
        bad("/choices/0/timeId"),
        text("/choices/0/rank"),
        bad("/choices/0/rankKind"),
        bad("/choices/1/camperId"),
        bad("/attendance"),
        bad("/attendance/a"),
        bad("/attendance/b/0"),
        bad("/attendance/c"),
        bad("/locks"),
        bad("/locks/0/camperId"),
        bad("/locks/0/timeId"),
        bad("/locks/0/activityId"),
        bad("/locks/1/camperId"),
        bad("/linkedChoices"),
        bad("/linkedChoices/0/id"),
        bad("/linkedChoices/0/key"),
        bad("/linkedChoices/0/name"),
        bad("/linkedChoices/1/id"),
        bad("/linkedChoiceTimes"),
        bad("/linkedChoiceTimes/0/linkedChoiceId"),
        bad("/linkedChoiceTimes/0/timeId"),
        bad("/linkedChoiceTimes/0/activityId"),
        bad("/linkedChoiceTimes/0/offeringId"),
        bad("/linkedChoiceTimes/1/linkedChoiceId"),
    ]
}

fn camp() -> Value {
    let twice = |row: Value| json!([row, row]);
    json!({
        "campers": twice(json!({ "id": "c" })),
        "times": twice(json!({ "id": "t", "date": "d", "blockOrder": 1, "divisionOrder": 1 })),
        "offerings": twice(json!({
            "key": "k", "timeId": "t", "activityId": "a", "offeringId": "o", "seats": 1, "minimum": 1
        })),
        "choices": twice(json!({
            "camperId": "c", "key": "k", "linkedChoiceId": "l", "timeId": "t", "rank": 1,
            "rankKind": "cell-choice"
        })),
        "attendance": { "a": ["t"], "b": ["t"], "c": ["t"] },
        "locks": twice(json!({ "camperId": "c", "timeId": "t", "activityId": "a" })),
        "linkedChoices": twice(json!({ "id": "l", "key": "k", "name": "n" })),
        "linkedChoiceTimes": twice(json!({
            "linkedChoiceId": "l", "timeId": "t", "activityId": "a", "offeringId": "o"
        })),
    })
}

/// The camp made wrong at these places, the deepest first so a list made wrong whole stays so.
fn broken(places: &[&(&str, Value)]) -> Value {
    let mut input = camp();
    for (at, to) in places.iter().rev() {
        *input.pointer_mut(at).unwrap() = to.clone();
    }
    input
}

#[test]
fn the_first_wrong_field_is_the_one_named() {
    assert!(new(&camp()).contains("answer"));
    let order = order();
    for place in &order {
        let alone = broken(&[place]);
        assert!(new(&alone).contains("failure"), "{}", place.0);
        assert_eq!(new(&alone), old(&alone), "{}", place.0);
    }
    for pair in order.windows(2) {
        let (a, b) = (&pair[0], &pair[1]);
        let both = broken(&[a, b]);
        assert_eq!(new(&both), new(&broken(&[a])), "{} before {}", a.0, b.0);
        assert_eq!(new(&both), old(&both), "{} and {}", a.0, b.0);
    }
}

#[test]
fn a_request_that_is_no_record_is_refused() {
    for input in [json!([]), json!("x"), json!(1), json!(true)] {
        assert!(new(&input).contains(r#""field":"input""#), "{input}");
        assert_eq!(new(&input), old(&input), "{input}");
    }
    assert_eq!(new(&Value::Null), old(&Value::Null));
}
