//! Tests drawn from the protocol's own words, through the door. What the recorded cases
//! (`rulebook/cases/setTimes/`) already hold is not repeated here.

use serde_json::{Value, json};

/// A camp with one program, two groups in one division, three blocks and one week of one Monday.
fn setup() -> Value {
    json!({
        "programs": [{ "id": "main", "name": "Main", "days": ["Monday"], "sortOrder": 1 }],
        "weeks": [{ "id": "w1", "name": "Week 1", "startDate": "2026-07-06", "endDate": "2026-07-10" }],
        "divisions": [{ "id": "d1", "name": "Juniors", "program": "main" }],
        "groups": [
            { "id": "g1", "name": "Cedar", "division": "d1", "availability": "AllDay" },
            { "id": "g2", "name": "Oak", "division": "d1", "availability": "AllDay" }
        ],
        "timeBlocks": [
            { "id": "p1", "name": "Period 1", "program": "main", "startTime": "09:00", "endTime": "10:00", "partOfDay": "Morning" },
            { "id": "p2", "name": "Period 2", "program": "main", "startTime": "10:00", "endTime": "11:00", "partOfDay": "Morning" },
            { "id": "p3", "name": "Period 3", "program": "main", "startTime": "13:00", "endTime": "14:00", "partOfDay": "Afternoon" }
        ],
        "locations": [],
        "activities": [{ "id": "a1" }],
        "fixedActivities": [],
        "recurringActivities": [],
        "electiveSets": [],
        "coverages": [],
        "weekExceptions": [],
        "specialDates": []
    })
}

fn with(changes: &[(&str, Value)]) -> Value {
    let mut setup = setup();
    for (list, rows) in changes {
        setup[*list] = rows.clone();
    }
    setup
}

fn item(id: &str, block: &str) -> Value {
    json!({ "id": id, "name": id, "program": "main", "timeBlock": block, "days": ["Monday"] })
}

/// The item with more fields.
fn more(mut item: Value, fields: &[(&str, Value)]) -> Value {
    for (field, value) in fields {
        item[*field] = value.clone();
    }
    item
}

fn ask(call: &str, setup: &Value) -> Value {
    let request = json!({ "call": call, "setup": setup, "program": "main", "week": "w1" });
    serde_json::from_str(&crate::answer(&request.to_string())).unwrap()
}

/// Monday's items, by id, and its rows.
fn monday(setup: &Value) -> (Vec<String>, Value) {
    let reply = ask("startWeek", setup);
    let day = &reply["answer"]["days"][0];
    let items = day["items"].as_array().unwrap().iter();
    let ids = items.map(|i| i["id"].as_str().unwrap().to_owned());
    (ids.collect(), day["rows"].clone())
}

fn refused(says: &str, field: Option<&str>) -> Value {
    let mut problem = json!({ "says": says });
    if let Some(field) = field {
        problem["field"] = json!(field);
    }
    json!({ "failure": { "kind": "refused", "problem": problem } })
}

/// CORE-3.7: "that day it holds those blocks for every group (nothing else placed there)", and only
/// that day; so an elective set over the early block gives way that day.
#[test]
fn core_3_7_the_early_blocks_are_held_from_everything_else() {
    let setup = with(&[
        (
            "fixedActivities",
            json!([more(
                item("dismissal", "p3"),
                &[("earlyDay", json!("Monday")), ("earlyBlocks", json!(1))]
            )]),
        ),
        (
            "electiveSets",
            json!([{ "id": "chugim", "name": "Chugim", "timeBlock": "p2", "days": ["Monday"] }]),
        ),
    ]);
    assert_eq!(
        monday(&setup),
        (vec!["dismissal".to_owned()], json!([",1,^", ",1,^"]))
    );
    let not_placed = &ask("startWeek", &setup)["answer"]["notPlaced"];
    assert_eq!(not_placed.as_array().unwrap().len(), 2);
}

/// ELECT-7.1: "a fixed or recurring activity already in that slot keeps it", whatever their
/// orders: fixed activities go first, then recurring ones, then elective sets.
#[test]
fn elect_7_1_fixed_then_recurring_then_elective_sets() {
    let setup = with(&[
        (
            "electiveSets",
            json!([{ "id": "set", "name": "A", "timeBlock": "p1", "days": ["Monday"], "sortOrder": 0 }]),
        ),
        (
            "recurringActivities",
            json!([more(item("recurring", "p1"), &[("sortOrder", json!(0))])]),
        ),
        (
            "fixedActivities",
            json!([more(item("fixed", "p1"), &[("sortOrder", json!(9))])]),
        ),
    ]);
    assert_eq!(
        monday(&setup),
        (vec!["fixed".to_owned()], json!(["1,,", "1,,"]))
    );
    let lines = ask("startWeek", &setup)["answer"]["notPlaced"].clone();
    let kinds: Vec<_> = lines
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["kind"].clone())
        .collect();
    assert_eq!(kinds, ["R", "R", "E", "E"]);
}

/// The same setup always gives the same week, so which of two set times takes a cell is setup's
/// order (its order, none last; its name whatever the capitals; its id), never the order sent.
#[test]
fn one_kinds_order_is_setups_not_the_requests() {
    let named = |id: &str, name: &str, order: Value| {
        more(
            item(id, "p1"),
            &[("name", json!(name)), ("sortOrder", order)],
        )
    };
    let first_of = |mut rows: Vec<Value>, first: &str| {
        for _ in 0..2 {
            let setup = with(&[("recurringActivities", json!(rows))]);
            assert_eq!(monday(&setup).0, [first]);
            rows.reverse();
        }
    };
    first_of(
        vec![named("a", "A", Value::Null), named("z", "Z", json!(5))],
        "z",
    );
    first_of(
        vec![
            named("a", "Zumba", Value::Null),
            named("z", "arts", Value::Null),
        ],
        "z",
    );
    first_of(
        vec![
            named("a", "rest", Value::Null),
            named("b", "Rest", Value::Null),
        ],
        "a",
    );
}

/// CORE-6.1: a slot already taken is never cut into: a set time two blocks long with its second
/// taken is left out whole, and named.
#[test]
fn core_6_1_a_run_is_placed_whole_or_not_at_all() {
    let setup = with(&[
        ("fixedActivities", json!([item("lunch", "p2")])),
        (
            "recurringActivities",
            json!([more(item("hike", "p1"), &[("length", json!(2))])]),
        ),
    ]);
    assert_eq!(
        monday(&setup),
        (vec!["lunch".to_owned()], json!([",1,", ",1,"]))
    );
}

/// The refusals, in `BlankWeek`'s order: a setup with every problem from one on names that one.
#[test]
fn the_first_refusal_is_the_one_today_gives() {
    // Each fix takes away the first problem left.
    let mut setup = with(&[
        ("programs", json!([])),
        ("weeks", json!([])),
        ("divisions", json!([])),
        ("groups", json!([])),
        ("timeBlocks", json!([])),
        ("activities", json!([])),
    ]);
    let good = self::setup();
    let mut answers = vec![ask("startWeek", &setup)];
    let tuesday_only = json!([{ "id": "main", "name": "Main", "days": ["Sunday"] }]);
    for (list, rows) in [
        ("programs", &tuesday_only),
        ("weeks", &good["weeks"]),
        ("timeBlocks", &good["timeBlocks"]),
        ("activities", &good["activities"]),
        ("divisions", &good["divisions"]),
        ("groups", &good["groups"]),
    ] {
        setup[list] = rows.clone();
        answers.push(ask("startWeek", &setup));
    }
    let says = [
        "programNotFound",
        "weekNotInSeason",
        "noTimeBlocks",
        "noActivities",
        "noGroupsAtCamp",
        "noGroupsAtCamp",
        "noDaysInWeek",
    ];
    assert_eq!(answers, says.map(|s| refused(s, None)));
}

/// CORE-3.6: a location with a blank "groups that fit" fits one.
#[test]
fn core_3_6_a_blank_groups_that_fit_is_one() {
    let at_pool = |id: &str, block: &str| more(item(id, block), &[("location", json!("pool"))]);
    let clash = |fits: Value| {
        let setup = with(&[
            (
                "locations",
                json!([{ "id": "pool", "name": "Pool", "groupsThatFit": fits }]),
            ),
            ("recurringActivities", json!([at_pool("swim", "p1")])),
        ]);
        ask("setTimeClash", &setup)["answer"]["count"].clone()
    };
    assert_eq!(clash(Value::Null), 2);
    assert_eq!(clash(json!(2)), Value::Null);
}

/// "At once" is by the clock: a block that starts as another ends is not at once.
#[test]
fn blocks_that_only_touch_are_not_at_once() {
    let row = |owner: &str, group: &str| json!({ "recurringActivity": owner, "group": group });
    let at_pool = |id: &str, block: &str| more(item(id, block), &[("location", json!("pool"))]);
    let setup = with(&[
        ("locations", json!([{ "id": "pool", "name": "Pool" }])),
        (
            "recurringActivities",
            json!([at_pool("swim", "p1"), at_pool("polo", "p2")]),
        ),
        ("coverages", json!([row("swim", "g1"), row("polo", "g2")])),
    ]);
    assert_eq!(ask("setTimeClash", &setup), json!({ "answer": null }));
}

/// CLOSE-4.4: a group away that week counts at no place, and one there every other week does.
#[test]
fn close_4_4_a_group_away_is_not_counted() {
    let setup = with(&[
        ("locations", json!([{ "id": "pool", "name": "Pool" }])),
        (
            "recurringActivities",
            json!([more(item("swim", "p1"), &[("location", json!("pool"))])]),
        ),
        ("weekExceptions", json!([{ "week": "w1", "group": "g1" }])),
    ]);
    assert_eq!(ask("setTimeClash", &setup), json!({ "answer": null }));
}

/// A setup the core can't read is refused, naming the field, whichever call takes it.
#[test]
fn what_it_cannot_read_is_refused_by_field() {
    let cases = [
        // GEN-1.13: an id is text.
        (
            "idNotText",
            "id",
            "groups",
            json!([{ "id": 1, "name": "A", "division": "d1" }]),
        ),
        (
            "idNotText",
            "timeBlock",
            "fixedActivities",
            json!([{ "id": "f", "name": "F", "program": "main", "timeBlock": 3 }]),
        ),
        ("requestMissing", "locations", "locations", Value::Null),
        // A link to a record the setup doesn't hold.
        (
            "requestMissing",
            "division",
            "groups",
            json!([{ "id": "g", "name": "G", "division": "none" }]),
        ),
        (
            "requestMissing",
            "timeBlock",
            "recurringActivities",
            json!([item("r", "none")]),
        ),
        (
            "requestMissing",
            "program",
            "divisions",
            json!([{ "id": "d1", "name": "D", "program": "none" }]),
        ),
        // Each row one owner and one of a division or a group.
        (
            "requestMissing",
            "coverages",
            "coverages",
            json!([{ "electiveSet": "s", "division": "d1", "group": "g1" }]),
        ),
        (
            "requestMissing",
            "coverages",
            "coverages",
            json!([{ "division": "d1" }]),
        ),
        (
            "requestMissing",
            "weekExceptions",
            "weekExceptions",
            json!([{ "week": "w1" }]),
        ),
        // Numbers and words no setup screen can give.
        (
            "requestMissing",
            "length",
            "fixedActivities",
            json!([more(item("f", "p1"), &[("length", json!(0))])]),
        ),
        (
            "requestMissing",
            "days",
            "recurringActivities",
            json!([more(item("r", "p1"), &[("days", json!(["Mon"]))])]),
        ),
        (
            "requestMissing",
            "endDate",
            "weeks",
            json!([{ "id": "w1", "name": "W", "startDate": "2026-07-06", "endDate": "2026-07-32" }]),
        ),
    ];
    for (says, field, list, rows) in cases {
        for call in ["startWeek", "startSpecialDay", "setTimeClash"] {
            let setup = with(&[(list, rows.clone())]);
            assert_eq!(
                ask(call, &setup),
                refused(says, Some(field)),
                "{list}: {rows}"
            );
        }
    }
    assert_eq!(
        ask("startWeek", &Value::Null),
        refused("requestMissing", Some("setup"))
    );
}

/// The largest whole numbers a request can hold are cut at the day's ends, never a panic.
#[test]
fn a_length_past_any_day_is_cut_at_its_end() {
    let huge = json!(u64::MAX);
    let setup = with(&[(
        "fixedActivities",
        json!([more(
            item("long", "p2"),
            &[
                ("length", huge.clone()),
                ("earlyDay", json!("Monday")),
                ("earlyBlocks", huge)
            ]
        )]),
    )]);
    assert_eq!(monday(&setup).1, json!(["1,^,^", "1,^,^"]));
    assert_eq!(ask("setTimeClash", &setup)["answer"]["says"], "pastEnd");
    assert_eq!(
        ask("startSpecialDay", &setup)["answer"]["day"]["rows"],
        json!([",1,^", ",1,^"])
    );
}
