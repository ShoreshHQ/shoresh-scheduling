//! Convention point 3: when a request has several wrong fields, the same one is named first as
//! before. The fields in the order today's JavaScript reads them; for each pair of neighbours, a
//! request wrong at both answers as the earlier alone does (and each alone is refused).
#![allow(clippy::unwrap_used, clippy::indexing_slicing)]

use serde_json::{Value, json};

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
    }
    for pair in order.windows(2) {
        let (a, b) = (&pair[0], &pair[1]);
        let both = broken(&[a, b]);
        assert_eq!(new(&both), new(&broken(&[a])), "{} before {}", a.0, b.0);
    }
}

#[test]
fn a_request_that_is_no_record_is_refused() {
    for input in [json!([]), json!("x"), json!(1), json!(true)] {
        assert!(new(&input).contains(r#""field":"input""#), "{input}");
    }
    assert!(new(&Value::Null).contains("answer"));
}

/// A run's choices as they were saved, asked about: refused when a field is of the wrong kind or an id
/// is missing, and never for what a camper's choices say, which is read or said not to be.
#[test]
fn saved_choices_are_refused_for_their_fields_and_never_for_what_they_say() {
    let mut camp = camp();
    camp["saved"] = json!({
        "times": [{ "id": "t", "day": "2027-07-05", "dayNumber": "Day 1", "blockId": "b",
            "blockName": "Period 1", "startTime": "09:00", "divisionId": "d" }],
        "campers": [{ "id": "c", "choices": "[]", "times": ["t"] }],
        "offerings": [{ "id": "o", "activityId": "a" }],
        "linkedChoices": [{ "id": "l", "name": "n", "offeringId": "o", "appliesTo": "All",
            "divisionIds": [], "periods": [{ "weekday": "Monday", "blockId": "b" }] }],
    });
    let answered = |at: &str, to: Value| {
        let mut input = camp.clone();
        *input.pointer_mut(&format!("/saved{at}")).unwrap() = to;
        super::linked_given(&input)
    };
    for at in [
        "",
        "/times",
        "/times/0",
        "/times/0/id",
        "/times/0/day",
        "/times/0/dayNumber",
        "/times/0/blockId",
        "/times/0/blockName",
        "/times/0/startTime",
        "/times/0/divisionId",
        "/campers",
        "/campers/0/id",
        "/campers/0/choices",
        "/campers/0/times",
        "/campers/0/times/0",
        "/offerings/0/id",
        "/offerings/0/activityId",
        "/linkedChoices/0/id",
        "/linkedChoices/0/name",
        "/linkedChoices/0/offeringId",
        "/linkedChoices/0/appliesTo",
        "/linkedChoices/0/periods",
        "/linkedChoices/0/periods/0/weekday",
        "/linkedChoices/0/periods/0/blockId",
    ] {
        assert!(answered(at, json!(7)).is_err(), "{at}");
    }
    // A time a camper takes that the run doesn't have.
    assert!(answered("/campers/0/times/0", json!("t9")).is_err());
    for said in [
        "",
        "[",
        "7",
        "[7]",
        r#"[{"a":7,"l":7,"k":7,"r":"x","d":7,"p":7}]"#,
    ] {
        assert!(
            answered("/campers/0/choices", json!(said)).is_ok(),
            "{said}"
        );
    }
}
