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

/// The refusals, in the order Start a blank week gives them (`ManualDrafts.startWith`: activities
/// before `BlankWeek` looks at the time blocks): a setup with every problem from one on names that one.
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
        ("activities", &good["activities"]),
        ("timeBlocks", &good["timeBlocks"]),
        ("divisions", &good["divisions"]),
        ("groups", &good["groups"]),
    ] {
        setup[list] = rows.clone();
        answers.push(ask("startWeek", &setup));
    }
    let says = [
        "programNotFound",
        "weekNotInSeason",
        "noActivities",
        "noTimeBlocks",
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
        // CORE-6.1: who a time is for, what is off and where it is, each one the setup holds: a row
        // naming anything else would drop a set time, or put it back, without a word.
        (
            "requestMissing",
            "division",
            "coverages",
            json!([{ "recurringActivity": "rest", "division": "none" }]),
        ),
        (
            "requestMissing",
            "group",
            "coverages",
            json!([{ "recurringActivity": "rest", "group": "none" }]),
        ),
        (
            "requestMissing",
            "recurringActivity",
            "coverages",
            json!([{ "recurringActivity": "none", "group": "g1" }]),
        ),
        (
            "requestMissing",
            "electiveSet",
            "coverages",
            json!([{ "electiveSet": "none", "group": "g1" }]),
        ),
        (
            "requestMissing",
            "location",
            "recurringActivities",
            json!([more(item("rest", "p1"), &[("location", json!("none"))])]),
        ),
        (
            "requestMissing",
            "week",
            "weekExceptions",
            json!([{ "week": "none", "group": "g1" }]),
        ),
        (
            "requestMissing",
            "group",
            "weekExceptions",
            json!([{ "week": "w1", "group": "none" }]),
        ),
        (
            "requestMissing",
            "location",
            "weekExceptions",
            json!([{ "week": "w1", "location": "none" }]),
        ),
        (
            "requestMissing",
            "activity",
            "weekExceptions",
            json!([{ "week": "w1", "activity": "none" }]),
        ),
        (
            "requestMissing",
            "fixedActivity",
            "weekExceptions",
            json!([{ "week": "w1", "fixedActivity": "rest" }]),
        ),
        (
            "requestMissing",
            "recurringActivity",
            "weekExceptions",
            json!([{ "week": "w1", "recurringActivity": "none" }]),
        ),
        (
            "requestMissing",
            "week",
            "specialDates",
            json!([{ "week": "none", "day": "Monday", "specialDay": "trip" }]),
        ),
        // An id is never blank.
        ("requestMissing", "id", "activities", json!([{ "id": "" }])),
        (
            "requestMissing",
            "timeBlock",
            "fixedActivities",
            json!([more(item("f", "p1"), &[("timeBlock", json!(""))])]),
        ),
        // Each row one owner and one of a division or a group.
        (
            "requestMissing",
            "coverages",
            "coverages",
            json!([{ "recurringActivity": "rest", "division": "d1", "group": "g1" }]),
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
            json!([{ "week": "w1", "group": "g1", "activity": "a1" }]),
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
            let rest = json!([item("rest", "p1")]);
            let setup = with(&[("recurringActivities", rest), (list, rows.clone())]);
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

/// SPECIAL-2.1: a new special day starts from the regular day's time blocks, so another program's
/// activity comes in only where those blocks are there, one after another, at the same times.
#[test]
fn special_2_1_only_in_time_blocks_the_special_day_has() {
    let other_times = |second: (&str, &str, &str)| {
        let mut setup = setup();
        let add = |list: &mut Value, row: Value| list.as_array_mut().unwrap().push(row);
        add(
            &mut setup["programs"],
            json!({ "id": "teens", "name": "Teens", "days": ["Monday"] }),
        );
        for (id, (name, start, end)) in [("t1", ("Period 1", "09:00", "10:00")), ("t2", second)] {
            add(
                &mut setup["timeBlocks"],
                json!({ "id": id, "name": name, "program": "teens", "startTime": start,
                    "endTime": end, "partOfDay": "Morning" }),
            );
        }
        setup["fixedActivities"] = json!([more(
            item("hike", "t1"),
            &[("program", json!("teens")), ("length", json!(2))]
        )]);
        ask("startSpecialDay", &setup)["answer"]["otherTimes"]
            .as_array()
            .unwrap()
            .len()
    };
    assert_eq!(other_times(("Period 2", "10:00", "11:00")), 0);
    // The same name, but it ends at another time.
    assert_eq!(other_times(("Period 2", "10:00", "11:30")), 1);
    // A block the day has, but not the next one.
    assert_eq!(other_times(("Period 3", "13:00", "14:00")), 1);
}

/// SPECIAL-1.1: a special day takes the place of the regular day on its date: one date, in its own
/// week, however long the week is.
#[test]
fn special_1_1_one_date_in_its_own_week() {
    let setup = with(&[
        (
            "weeks",
            json!([
                { "id": "w1", "name": "Week 1", "startDate": "2026-07-06", "endDate": "2026-07-17" },
                { "id": "w2", "name": "Week 2", "startDate": "2026-07-20", "endDate": "2026-07-24" }
            ]),
        ),
        (
            "specialDates",
            json!([
                { "week": "w1", "day": "Monday", "specialDay": "trip" },
                { "week": "w2", "day": "Monday", "specialDay": "colors" }
            ]),
        ),
    ]);
    assert_eq!(
        ask("startWeek", &setup)["answer"]["replaced"],
        json!([{ "date": "2026-07-06", "specialDay": "trip" }])
    );
}

/// CORE-3.7: "only that day": the earlier block is held at its place on the early day alone.
#[test]
fn core_3_7_the_early_block_fills_its_place_only_that_day() {
    let at_gym = ("location", json!("gym"));
    let clash_on = |day: &str| {
        let setup = with(&[
            (
                "programs",
                json!([{ "id": "main", "name": "Main", "days": ["Monday", "Tuesday"] }]),
            ),
            (
                "groups",
                json!([{ "id": "g1", "name": "Cedar", "division": "d1", "availability": "AfternoonOnly" }]),
            ),
            (
                "timeBlocks",
                json!([
                    { "id": "p1", "name": "1", "program": "main", "startTime": "13:00", "endTime": "14:00", "partOfDay": "Afternoon" },
                    { "id": "p2", "name": "2", "program": "main", "startTime": "14:00", "endTime": "15:00", "partOfDay": "Afternoon" }
                ]),
            ),
            (
                "locations",
                json!([{ "id": "gym", "name": "Gym", "groupsThatFit": 1 }]),
            ),
            (
                "fixedActivities",
                json!([more(
                    item("dismissal", "p2"),
                    &[
                        at_gym.clone(),
                        ("earlyDay", json!("Monday")),
                        ("earlyBlocks", json!(1))
                    ]
                )]),
            ),
            (
                "recurringActivities",
                json!([more(
                    item("ball", "p1"),
                    &[at_gym.clone(), ("days", json!([day]))]
                )]),
            ),
        ]);
        ask("setTimeClash", &setup)["answer"]["says"].clone()
    };
    assert_eq!(clash_on("Monday"), "sameGroup");
    assert_eq!(clash_on("Tuesday"), Value::Null);
}

/// The setup with a second program, Teens, after Main: one division, no groups, and the blocks.
fn with_teens(blocks: &[Value], changes: &[(&str, Value)]) -> Value {
    let mut setup = with(changes);
    let mut add = |list: &str, row: Value| setup[list].as_array_mut().unwrap().push(row);
    add(
        "programs",
        json!({ "id": "teens", "name": "Teens", "days": ["Monday"], "sortOrder": 2 }),
    );
    add(
        "divisions",
        json!({ "id": "d9", "name": "Teens", "program": "teens" }),
    );
    for block in blocks {
        add("timeBlocks", block.clone());
    }
    setup
}

fn block(id: &str, program: &str, (start, end): (&str, &str), part: &str) -> Value {
    json!({ "id": id, "name": id, "program": program, "startTime": start, "endTime": end, "partOfDay": part })
}

/// GEN-2.6: a group gets one unbroken part: it never picks a long activity up again after a time
/// block it isn't at camp for.
#[test]
fn gen_2_6_the_part_a_group_is_there_for_stops_at_a_gap() {
    let setup = with(&[
        (
            "groups",
            json!([{ "id": "g1", "name": "Cedar", "division": "d1", "availability": "MorningOnly" }]),
        ),
        (
            "timeBlocks",
            json!([
                block("p1", "main", ("09:00", "10:00"), "Morning"),
                block("p2", "main", ("10:00", "11:00"), "Afternoon"),
                block("p3", "main", ("11:00", "12:00"), "Morning")
            ]),
        ),
        (
            "fixedActivities",
            json!([more(item("hike", "p1"), &[("length", json!(3))])]),
        ),
    ]);
    assert_eq!(monday(&setup).1, json!(["1,,"]));
}

/// Two time blocks that start together: one with no order goes first (`ElectiveSetTimes.blocksOf`,
/// `ORDER BY StartTime__c, SortOrder__c, Id`), though in every other list it goes last.
#[test]
fn a_time_block_with_no_order_goes_before_one_that_has_one() {
    let time = ("09:00", "10:00");
    let ordered = more(
        block("a", "main", time, "Morning"),
        &[("sortOrder", json!(0))],
    );
    let setup = with(&[(
        "timeBlocks",
        json!([ordered, block("z", "main", time, "Morning")]),
    )]);
    let blocks = &ask("startWeek", &setup)["answer"]["days"][0]["blocks"];
    assert_eq!(
        (&blocks[0]["id"], &blocks[1]["id"]),
        (&json!("z"), &json!("a"))
    );
}

/// Set times go program by program, in the programs' order, whatever their own.
#[test]
fn set_times_go_by_their_programs_order_first() {
    let too_long = |id: &str, program: &str, block: &str, order: i64| {
        more(
            item(id, block),
            &[
                ("program", json!(program)),
                ("length", json!(9)),
                ("sortOrder", json!(order)),
            ],
        )
    };
    let setup = with_teens(
        &[block("t1", "teens", ("09:00", "10:00"), "Morning")],
        &[(
            "fixedActivities",
            json!([
                too_long("a", "teens", "t1", 0),
                too_long("z", "main", "p1", 9)
            ]),
        )],
    );
    assert_eq!(ask("setTimeClash", &setup)["answer"]["item"]["id"], "z");
}

/// ELECT-7.5: a last block of another program is no last block of this set's day.
#[test]
fn elect_7_5_a_last_block_of_another_program_is_ignored() {
    // Later in its own program's day than the set's block is in this one.
    let teens = ["t1", "t2", "t3"].map(|id| block(id, "teens", ("09:00", "10:00"), "Morning"));
    let setup = with_teens(
        &teens,
        &[(
            "electiveSets",
            json!([{ "id": "set", "name": "Set", "timeBlock": "p1", "lastTimeBlock": "t3", "days": ["Monday"] }]),
        )],
    );
    assert_eq!(monday(&setup).1, json!(["1,,", "1,,"]));
}

/// SPECIAL-2.1: what was left out is said by name, so two activities of one name are said once.
#[test]
fn special_2_1_a_name_is_listed_once() {
    let on_tuesday = |id: &str, name: &str| {
        more(
            item(id, "p1"),
            &[("name", json!(name)), ("days", json!(["Tuesday"]))],
        )
    };
    let setup = with(&[(
        "recurringActivities",
        json!([
            on_tuesday("a", "Swim"),
            on_tuesday("b", "Swim"),
            on_tuesday("c", "Arts")
        ]),
    )]);
    assert_eq!(
        ask("startSpecialDay", &setup)["answer"]["notEveryDay"],
        json!([{ "kind": "R", "id": "c" }, { "kind": "R", "id": "a" }])
    );
}

/// Two time blocks with one name and the same times are one place in a new special day: the first
/// (`SpecialDayStart`).
#[test]
fn special_2_1_two_blocks_alike_are_the_first_of_them() {
    let twin = |id: &str| {
        more(
            block(id, "main", ("09:00", "10:00"), "Morning"),
            &[("name", json!("Period 1"))],
        )
    };
    let setup = with(&[
        ("timeBlocks", json!([twin("a"), twin("b")])),
        ("fixedActivities", json!([item("lineup", "b")])),
    ]);
    assert_eq!(
        ask("startSpecialDay", &setup)["answer"]["day"]["rows"],
        json!(["1,", "1,"])
    );
}

/// SPECIAL-2.10: a set time whose time block is another program's, or blank, is named among what a
/// new special day left out, with the ones in other time blocks, never skipped without a word.
#[test]
fn special_2_10_a_block_of_another_program_or_none_is_named_as_left_out() {
    let mut setup = with_teens(
        &[block("t1", "teens", ("09:00", "10:00"), "Morning")],
        &[
            (
                "fixedActivities",
                json!([
                    item("lineup", "t1"),
                    more(item("flag", "p1"), &[("timeBlock", Value::Null)]),
                    item("swim", "p1")
                ]),
            ),
            // No time block, and on Mondays only: said once, as in other time blocks, never also
            // as not every day.
            (
                "recurringActivities",
                json!([more(item("team", "p1"), &[("timeBlock", Value::Null)])]),
            ),
        ],
    );
    setup["programs"][0]["days"] = json!(["Monday", "Tuesday"]);
    let said = ask("startSpecialDay", &setup)["answer"].clone();
    assert_eq!(
        said["otherTimes"],
        json!([
            { "kind": "F", "id": "flag" },
            { "kind": "F", "id": "lineup" },
            { "kind": "R", "id": "team" }
        ])
    );
    assert_eq!(said["notEveryDay"], json!([]));
    assert_eq!(said["broughtIn"], json!([{ "kind": "F", "id": "swim" }]));
}

/// A set time whose block is another program's is never placed, and is a clash (register 177).
#[test]
fn a_block_of_another_program_is_never_placed() {
    let setup = with_teens(
        &[block("t1", "teens", ("09:00", "10:00"), "Morning")],
        &[("fixedActivities", json!([item("lineup", "t1")]))],
    );
    assert_eq!(monday(&setup), (vec![], json!([",,", ",,"])));
    assert_eq!(
        ask("startSpecialDay", &setup)["answer"]["day"]["items"],
        json!([])
    );
    assert_eq!(ask("setTimeClash", &setup)["answer"]["says"], "pastEnd");
}

/// A week's groups go division by division, in the divisions' order, then in their own
/// (`ProgramReads.groupsOf`).
#[test]
fn groups_go_by_their_divisions_order_first() {
    let setup = with(&[
        (
            "divisions",
            json!([
                { "id": "d1", "name": "A", "program": "main", "sortOrder": 2 },
                { "id": "d2", "name": "B", "program": "main", "sortOrder": 1 }
            ]),
        ),
        (
            "groups",
            json!([
                { "id": "g1", "name": "A", "division": "d1", "sortOrder": 0 },
                { "id": "g2", "name": "B", "division": "d2", "sortOrder": 9 },
                { "id": "g3", "name": "C", "division": "d2", "sortOrder": 8 }
            ]),
        ),
    ]);
    let groups = ask("startWeek", &setup)["answer"]["days"][0]["groups"].clone();
    let ids: Vec<_> = groups
        .as_array()
        .unwrap()
        .iter()
        .map(|g| g["id"].clone())
        .collect();
    assert_eq!(ids, ["g3", "g2", "g1"]);
}

/// ELECT-7.1: elective sets go in time block by time block, and by name only within one.
#[test]
fn elect_7_1_elective_sets_go_by_block_before_name() {
    let set = |id: &str, name: &str, first: &str, last: &str| json!({ "id": id, "name": name, "timeBlock": first, "lastTimeBlock": last, "days": ["Monday"] });
    let setup = with(&[(
        "electiveSets",
        json!([
            set("later", "A", "p2", "p2"),
            set("earlier", "Z", "p1", "p2")
        ]),
    )]);
    assert_eq!(
        monday(&setup),
        (vec!["earlier".to_owned()], json!(["1,^,", "1,^,"]))
    );
}

/// CLOSE-4.3: a fixed activity off for a week says nothing of a recurring one, even one whose id
/// reads the same: ids are opaque.
#[test]
fn close_4_3_fixed_and_recurring_closures_are_kept_apart() {
    let both = |off: &str| {
        let setup = with(&[
            ("fixedActivities", json!([item("same", "p1")])),
            ("recurringActivities", json!([item("same", "p2")])),
            ("weekExceptions", json!([{ "week": "w1", off: "same" }])),
        ]);
        monday(&setup).1
    };
    assert_eq!(both("fixedActivity"), json!([",1,", ",1,"]));
    assert_eq!(both("recurringActivity"), json!(["1,,", "1,,"]));
}

/// CLOSE-4.4, INGEST-3.16: a place closed one week can still be too full in a later one.
#[test]
fn close_4_4_a_place_clash_is_found_in_a_later_week() {
    let setup = with(&[
        (
            "weeks",
            json!([
                { "id": "w1", "name": "Week 1", "startDate": "2026-07-06", "endDate": "2026-07-10" },
                { "id": "w2", "name": "Week 2", "startDate": "2026-07-13", "endDate": "2026-07-17" }
            ]),
        ),
        ("locations", json!([{ "id": "pool", "name": "Pool" }])),
        (
            "recurringActivities",
            json!([more(item("swim", "p1"), &[("location", json!("pool"))])]),
        ),
        (
            "weekExceptions",
            json!([{ "week": "w1", "location": "pool" }]),
        ),
    ]);
    let clash = &ask("setTimeClash", &setup)["answer"];
    assert_eq!(
        (&clash["says"], &clash["week"]),
        (&json!("overLocation"), &json!("w2"))
    );
}

/// INGEST-3.16: an activity with no time block is said to run past the end before any day it is
/// ticked for that its program doesn't run.
#[test]
fn ingest_3_16_past_the_end_comes_before_a_closed_day() {
    let tuesday = more(item("swim", "p1"), &[("days", json!(["Tuesday"]))]);
    let says = |item: Value| {
        let setup = with(&[("recurringActivities", json!([item]))]);
        ask("setTimeClash", &setup)["answer"]["says"].clone()
    };
    assert_eq!(says(tuesday.clone()), "closedDay");
    assert_eq!(
        says(more(tuesday, &[("timeBlock", Value::Null)])),
        "pastEnd"
    );
}

fn ids(rows: &Value) -> Vec<&str> {
    let rows = rows.as_array().unwrap().iter();
    rows.map(|row| row["id"].as_str().unwrap()).collect()
}

fn division(id: &str, name: &str, order: Value) -> Value {
    json!({ "id": id, "name": name, "program": "main", "sortOrder": order })
}

fn group(id: &str, division: &str, order: i64) -> Value {
    json!({ "id": id, "name": id, "division": division, "sortOrder": order })
}

/// A new special day keeps each division's groups together, the id settling two divisions that tie
/// on order and name (`SpecialDaySeed.groupsOf`), where a new week mixes theirs
/// (`ProgramReads.groupsOf`). Set times go into the groups in the week's order all the same
/// (`SetTimePlanReader`), each in its own row: so "c", for one group, is in that group's, and the
/// groups whose slot was taken are named in the week's order.
#[test]
fn a_special_day_keeps_tied_divisions_apart_where_a_week_mixes_them() {
    let setup = with(&[
        (
            "divisions",
            json!([
                division("d2", "div a", Value::Null),
                division("d1", "Div A", Value::Null)
            ]),
        ),
        (
            "groups",
            json!([
                group("g1", "d1", 2),
                group("g2", "d2", 1),
                group("g3", "d1", 0)
            ]),
        ),
        (
            "recurringActivities",
            json!([item("a", "p1"), item("b", "p1"), item("c", "p2")]),
        ),
        (
            "coverages",
            json!([{ "recurringActivity": "c", "group": "g2" }]),
        ),
    ]);
    let week = ask("startWeek", &setup);
    assert_eq!(
        ids(&week["answer"]["days"][0]["groups"]),
        ["g3", "g2", "g1"]
    );
    let special = &ask("startSpecialDay", &setup)["answer"];
    assert_eq!(ids(&special["day"]["groups"]), ["g3", "g1", "g2"]);
    assert_eq!(special["day"]["rows"], json!(["1,,", "1,,", "1,2,"]));
    let taken = special["slotTaken"].as_array().unwrap().iter();
    let taken: Vec<_> = taken.map(|line| line["group"].clone()).collect();
    assert_eq!(taken, ["g3", "g2", "g1"]);
}

/// In a new week, divisions are one place only when both their order and their name tie, and then
/// however many of them do.
#[test]
fn divisions_mix_their_groups_only_when_order_and_name_both_tie() {
    let week_of = |divisions: Value| {
        let setup = with(&[
            ("divisions", divisions),
            (
                "groups",
                json!([
                    group("g1", "d1", 3),
                    group("g2", "d2", 2),
                    group("g3", "d3", 1)
                ]),
            ),
        ]);
        let reply = ask("startWeek", &setup);
        ids(&reply["answer"]["days"][0]["groups"]).join(" ")
    };
    let of = |a: (&str, i64), b: (&str, i64), c: (&str, i64)| {
        week_of(json!([
            division("d1", a.0, json!(a.1)),
            division("d2", b.0, json!(b.1)),
            division("d3", c.0, json!(c.1))
        ]))
    };
    assert_eq!(of(("A", 1), ("B", 1), ("C", 1)), "g1 g2 g3", "order alone");
    assert_eq!(of(("A", 1), ("A", 2), ("A", 3)), "g1 g2 g3", "name alone");
    assert_eq!(of(("A", 1), ("a", 1), ("A", 1)), "g3 g2 g1", "all three");
}

/// Two programs with one order are one place for their set times, which go by their own order
/// (`SetTimePlanReader`: `ORDER BY Program__r.SortOrder__c, SortOrder__c, Name, Id`).
#[test]
fn set_times_of_two_programs_with_one_order_go_by_their_own() {
    let too_long = |id: &str, program: &str, block: &str, order: i64| {
        more(
            item(id, block),
            &[
                ("program", json!(program)),
                ("length", json!(9)),
                ("sortOrder", json!(order)),
            ],
        )
    };
    let mut setup = with_teens(
        &[block("t1", "teens", ("09:00", "10:00"), "Morning")],
        &[(
            "fixedActivities",
            json!([
                too_long("main's", "main", "p1", 2),
                too_long("teens'", "teens", "t1", 1)
            ]),
        )],
    );
    setup["programs"][1]["sortOrder"] = json!(1);
    assert_eq!(
        ask("setTimeClash", &setup)["answer"]["item"]["id"],
        "teens'"
    );
}

/// CORE-3.7: an early day starts as many time blocks earlier as it says, however many.
#[test]
fn core_3_7_an_early_day_can_start_many_blocks_earlier() {
    let blocks = [
        ("p1", ("09:00", "10:00")),
        ("p2", ("10:00", "11:00")),
        ("p3", ("11:00", "12:00")),
        ("p4", ("12:00", "13:00")),
        ("p5", ("13:00", "14:00")),
        ("p6", ("14:00", "15:00")),
    ]
    .map(|(id, times)| block(id, "main", times, "Morning"));
    let rows = |early: i64| {
        let setup = with(&[
            ("timeBlocks", json!(blocks)),
            (
                "fixedActivities",
                json!([more(
                    item("dismissal", "p6"),
                    &[("earlyDay", json!("Monday")), ("earlyBlocks", json!(early))]
                )]),
            ),
        ]);
        monday(&setup).1[0].clone()
    };
    assert_eq!(rows(3), ",,1,^,^,^");
    assert_eq!(rows(4), ",1,^,^,^,^");
}

/// Two time blocks that start together with one order go by id: a name says nothing there.
#[test]
fn time_blocks_that_start_together_go_by_id_not_name() {
    let named = |id: &str, name: &str| {
        more(
            block(id, "main", ("09:00", "10:00"), "Morning"),
            &[("name", json!(name))],
        )
    };
    let setup = with(&[("timeBlocks", json!([named("z", "A"), named("a", "Z")]))]);
    let reply = ask("startWeek", &setup);
    assert_eq!(ids(&reply["answer"]["days"][0]["blocks"]), ["a", "z"]);
}

/// A place too full twice in a day is said at the first of its equally busy moments.
#[test]
fn the_first_of_two_equally_busy_moments_is_said() {
    let at_pool = |id: &str, block: &str| more(item(id, block), &[("location", json!("pool"))]);
    let setup = with(&[
        ("locations", json!([{ "id": "pool", "name": "Pool" }])),
        (
            "recurringActivities",
            json!([at_pool("polo", "p1"), at_pool("swim", "p2")]),
        ),
    ]);
    let clash = &ask("setTimeClash", &setup)["answer"];
    assert_eq!(
        (&clash["says"], &clash["block"]),
        (&json!("overLocation"), &json!("p1"))
    );
}
