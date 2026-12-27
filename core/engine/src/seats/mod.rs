//! Elective seats (ADR 0016; ELECT-4.1-4.4, 4.6, 5.1, 5.2, 5.4): which camper sits in which offering at each elective
//! time, as `electiveEngine.js` assignSeats answers it, byte for byte (the rulebook's seat
//! cases, `rulebook/README.md` "A seat case").
//!
//! Pure: no clock, no randomness. Every order is a total order over the input's ids, compared by
//! UTF-16 code unit (GEN-1.1), so the same input gives the same seats on every machine.
//!
//! The order of the work, as today's solver does it:
//! 1. Locked seats are taken first, never re-decided.
//! 2. Linked choices (a set of periods taken together, more than one time) are placed as sets,
//!    one matching of campers to sets.
//! 3. Each time is solved in turn (by date, block order, division order, id): a min-cost
//!    matching ([`crate::min_cost`]) where an unranked seat costs more than any rank and less
//!    than no seat, so everyone is placed if a seat exists.
//! 4. An offering under its minimum is dropped, furthest below first, one per round, and its
//!    campers placed again; one holding a taken seat is never dropped.
//! 5. A seat a camper didn't ask for says why when the time shows it (`notRequestedReason`).
//!
//! What a director is told about a run is worded by the seats screen, never here. What it can't
//! see in the seats, which linked choices couldn't be given whole and why, [`linked_given`] answers
//! by the same reading the seating goes by.
//!
//! | File | What it does |
//! |---|---|
//! | `read.rs` | The edge: the request read once into typed rows, refused at its first wrong field |
//! | `saved.rs` | A run's choices as the camp keeps them: the time each is for, and each linked choice for each division |
//! | `camp.rs` | The run's campers and times in order, and what each time holds: offerings, who is here, locks |
//! | `choices.rs` | The best rank each camper gave each key and each linked choice, at each time |
//! | `linked.rs` | Linked choices: which are sets here, over which periods, and who gets each |
//! | `one_time.rs` | One time solved: placed, minimums to run, why a camper got what they didn't ask for |
//! | `output.rs` | The typed seats and what didn't run, written as JSON |
//! | `random.rs`, `error_order.rs` | Tests only: seeded random camps and what they must keep, and which wrong field is named first |

mod camp;
mod choices;
mod linked;
mod one_time;
mod output;
mod read;
mod saved;

#[cfg(test)]
mod error_order;
#[cfg(test)]
mod random;

use serde_json::{Map, Value};

use crate::failure::Failure;
use crate::js::compare_text;
use crate::order::{sort_by, sort_by_key};

use camp::Camp;
use choices::Choices;
use linked::Set;
use output::{SetAside, Split};
use read::Request;
use saved::Saved;

/// `assignSeats(input)`: `{ ok: true, seats, dropped }`, or a refusal for a request it can't read.
pub fn assign_seats(input: &Value) -> Result<Value, Failure> {
    answer(input, Asked::Seats)
}

/// `linkedGiven(input)`: `{ setAside, split }`, what became of the linked choices in the run
/// `assignSeats` would make of the same input. Asked with the choices as they were `saved`, it also
/// says what was read of them, and how each camper ranked what they chose at each of their times.
pub fn linked_given(input: &Value) -> Result<Value, Failure> {
    answer(input, Asked::LinkedGiven)
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Asked {
    Seats,
    LinkedGiven,
}

/// Both read a run in this one place, so what is said of the seating can't come to differ from it.
fn answer(input: &Value, asked: Asked) -> Result<Value, Failure> {
    let mut request = Request::read(input)?;
    let saved = Saved::read(input)?;
    if let Some(saved) = &saved {
        saved.fill(&mut request);
    }
    let camp = Camp::of(&request);
    let mut sets = linked::sets(&request, &camp);
    if asked == Asked::Seats {
        sets.all.retain(|set| !set.is_aside);
    }
    let choices = Choices::of(&request, &camp, &sets.all);
    Ok(match asked {
        Asked::Seats => seated(&camp, &sets.all, &choices),
        Asked::LinkedGiven => {
            let split = linked::split(&camp, &sets, &choices, &request.campers);
            let aside: Vec<Value> = sets.aside.iter().map(SetAside::to_json).collect();
            let split: Vec<Value> = split.iter().map(Split::to_json).collect();
            let mut answer = Map::new();
            answer.insert("setAside".into(), Value::Array(aside));
            answer.insert("split".into(), Value::Array(split));
            if let Some(saved) = &saved {
                saved.say(&request, &camp, &choices, &mut answer);
            }
            Value::Object(answer)
        }
    })
}

fn seated<'a>(camp: &Camp<'a>, sets: &[Set<'a>], choices: &Choices<'a>) -> Value {
    let set_seats = linked::place(camp, sets, choices);

    let mut solved = Vec::new();
    let mut dropped = Vec::new();
    for (at, (time, set_seats)) in camp.times.iter().zip(set_seats).enumerate() {
        let (mut seats, not_run) = one_time::solve(at, time, set_seats, choices);
        sort_by_key(&mut seats, |s| s.camper.at);
        let seats: Vec<Value> = seats.iter().map(|s| s.to_json(time.id)).collect();
        solved.push((time.id, seats));
        dropped.extend(not_run.iter().map(|d| d.to_json(time.id)));
    }
    // Answered by time id, then camper id; what was dropped stays in the order it was.
    sort_by(&mut solved, |a, b| compare_text(a.0, b.0));
    let seats = solved.into_iter().flat_map(|(_, seats)| seats).collect();
    // Put in by hand: `json!` would copy every seat.
    let mut answer = Map::new();
    answer.insert("ok".into(), Value::Bool(true));
    answer.insert("seats".into(), Value::Array(seats));
    answer.insert("dropped".into(), Value::Array(dropped));
    Value::Object(answer)
}

#[cfg(test)]
mod tests {
    use crate::answer;

    fn ask(input: &str) -> String {
        answer(&format!(r#"{{"call":"assignSeats","input":{input}}}"#))
    }

    fn refused(says: &str, field: &str) -> String {
        format!(
            r#"{{"failure":{{"kind":"refused","problem":{{"field":"{field}","says":"{says}"}}}}}}"#
        )
    }

    /// GEN-1.13, held for seats too: every id arrives as text, or the request is refused.
    #[test]
    fn every_id_arrives_as_text() {
        assert_eq!(ask(r#"{"campers":[{"id":1}]}"#), refused("idNotText", "id"));
        assert_eq!(
            ask(r#"{"choices":[{"camperId":"c1","timeId":2}]}"#),
            refused("idNotText", "timeId")
        );
        assert_eq!(
            ask(r#"{"attendance":{"c1":[3]}}"#),
            refused("idNotText", "attendance")
        );
        assert_eq!(
            ask(r#"{"locks":[{"camperId":"c1","timeId":"t1"}]}"#),
            refused("requestMissing", "activityId")
        );
        assert_eq!(
            ask(r#"{"offerings":[{"timeId":"t1","activityId":"a1","seats":"5"}]}"#),
            refused("requestMissing", "seats")
        );
    }

    /// A list of records with a row that is no record is refused whole, naming the list; the
    /// door reads stricter than JavaScript here on purpose (a row that is not an object).
    #[test]
    fn a_list_with_a_row_that_is_no_record_is_refused() {
        assert_eq!(
            ask(r#"{"campers":[7]}"#),
            refused("requestMissing", "campers")
        );
        assert_eq!(
            ask(r#"{"campers":[{"id":"c1"},"x"]}"#),
            refused("requestMissing", "campers")
        );
        assert_eq!(
            ask(r#"{"offerings":[null]}"#),
            refused("requestMissing", "offerings")
        );
        assert_eq!(
            ask(r#"{"campers":"c1"}"#),
            refused("requestMissing", "campers")
        );
    }

    #[test]
    fn nothing_given_seats_nobody() {
        assert_eq!(
            ask("{}"),
            r#"{"answer":{"dropped":[],"ok":true,"seats":[]}}"#
        );
        assert_eq!(
            answer(r#"{"call":"assignSeats"}"#),
            r#"{"answer":{"dropped":[],"ok":true,"seats":[]}}"#
        );
    }

    /// ELECT-6.9: Archery on Wednesday for divisions 1 and 2, on Friday for division 2 alone, and a
    /// camper in no bunk, who takes the first division's time each day. They are given division 1's
    /// copy whole, so division 2's, which they are at camp for on Friday only, isn't said.
    #[test]
    fn a_camper_given_one_copy_whole_is_not_told_of_another() {
        let ask = |call: &str, locks: &str| {
            answer(&format!(
                r#"{{"call":"{call}","input":{{"campers":[{{"id":"c1"}}],
                "times":[{{"id":"wed1"}},{{"id":"wed2"}},{{"id":"fri2"}}],
                "offerings":[{{"timeId":"wed1","activityId":"a","key":"a"}},
                    {{"timeId":"wed2","activityId":"a","key":"a"}},{{"timeId":"fri2","activityId":"a","key":"a"}}],
                "choices":[{{"camperId":"c1","key":"both","rank":1}}],
                "attendance":{{"c1":["wed1","fri2"]}},"locks":[{locks}],
                "linkedChoices":[{{"id":"both|1","key":"both"}},{{"id":"both|2","key":"both"}}],
                "linkedChoiceTimes":[{{"linkedChoiceId":"both|1","timeId":"wed1","activityId":"a"}},
                    {{"linkedChoiceId":"both|1","timeId":"fri1","activityId":"a"}},
                    {{"linkedChoiceId":"both|2","timeId":"wed2","activityId":"a"}},
                    {{"linkedChoiceId":"both|2","timeId":"fri2","activityId":"a"}}]}}}}"#
            ))
        };
        assert!(ask("assignSeats", "").contains(r#""linkedChoiceId":"both|1""#));
        assert_eq!(
            ask("linkedGiven", ""),
            r#"{"answer":{"setAside":[],"split":[]}}"#
        );
        let locked = r#"{"camperId":"c1","timeId":"wed1","activityId":"a"}"#;
        assert!(!ask("assignSeats", locked).contains("linkedChoiceId"));
        assert_eq!(
            ask("linkedGiven", locked),
            r#"{"answer":{"setAside":[],"split":[{"camperId":"c1","id":"both|1","reason":"locked"},{"camperId":"c1","id":"both|2","reason":"absent"}]}}"#
        );
    }

    /// ELECT-5.4, and ADR 0016 (`docs/adr/0016-elective-seat-engine.md`, "costs more than any rank
    /// and less than no seat"): an unranked seat costs more than any rank, so the camper who asked
    /// takes the last seat, and the other is left for the seats screen to say.
    #[test]
    fn the_camper_who_asked_takes_the_last_seat() {
        let got = ask(
            r#"{"campers":[{"id":"c1"},{"id":"c2"}],"times":[{"id":"t1"}],
               "offerings":[{"timeId":"t1","activityId":"a1","key":"a1","seats":1}],
               "choices":[{"camperId":"c2","key":"a1","rank":3,"rankKind":"cell-choice"}]}"#,
        );
        assert_eq!(
            got,
            r#"{"answer":{"dropped":[],"ok":true,"seats":[{"activityId":"a1","camperId":"c2","flags":["NOT_TOP_CHOICE"],"key":"a1","rank":3,"timeId":"t1"}]}}"#
        );
    }

    /// ELECT-6.9: who couldn't take a linked choice whole is told by linked choice, by id, whatever
    /// the choices are named.
    #[test]
    fn split_linked_choices_are_told_by_id_not_name() {
        let got = answer(
            r#"{"call":"linkedGiven","input":{"campers":[{"id":"c1"},{"id":"c2"}],
               "times":[{"id":"t1"},{"id":"t2"}],
               "offerings":[{"timeId":"t1","activityId":"a1","key":"a1","seats":5},{"timeId":"t2","activityId":"a1","key":"a1","seats":5},
                            {"timeId":"t1","activityId":"a2","key":"a2","seats":5},{"timeId":"t2","activityId":"a2","key":"a2","seats":5}],
               "linkedChoices":[{"id":"l1","name":"Zipline"},{"id":"l2","name":"Archery"}],
               "linkedChoiceTimes":[{"linkedChoiceId":"l1","timeId":"t1","activityId":"a1"},{"linkedChoiceId":"l1","timeId":"t2","activityId":"a1"},
                                    {"linkedChoiceId":"l2","timeId":"t1","activityId":"a2"},{"linkedChoiceId":"l2","timeId":"t2","activityId":"a2"}],
               "choices":[{"camperId":"c1","linkedChoiceId":"l1","rank":1},{"camperId":"c2","linkedChoiceId":"l2","rank":1}],
               "locks":[{"camperId":"c1","timeId":"t1","activityId":"a2"},{"camperId":"c2","timeId":"t1","activityId":"a1"}]}}"#,
        );
        assert_eq!(
            got,
            r#"{"answer":{"setAside":[],"split":[{"camperId":"c1","id":"l1","reason":"locked"},{"camperId":"c2","id":"l2","reason":"locked"}]}}"#
        );
    }
}
