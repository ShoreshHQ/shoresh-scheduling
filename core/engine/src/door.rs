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
//! - `{"call":"steps","camp":{...}}` answers every protocol step of the camp's Generate, as the
//!   step cases hold them: `[{ step, build, state }]`, step 1 and the floor ("8.19-8.23") with
//!   no build, then each build's steps "2", "3", "4-6", "8.1-8.8", "7" and "8.10-8.18"
//! - `{"call":"generate","camp":{...}}` answers the week a whole Generate builds, as
//!   `engine.js` generateWeek answers it (the rulebook's week cases, plus `ruleChecks`)
//! - `{"call":"progress","camp":{...}}` answers what that Generate tells the screen as it builds,
//!   `[[at, now], ...]`, one per pause (`engine.js` generateWeekSteps' yields with `watch.now`)
//! - `{"call":"assignSeats","input":{...}}` answers the elective seats, as `electiveEngine.js`
//!   assignSeats answers them: `{ ok, seats, dropped }` (the rulebook's seat cases)
//! - `{"call":"linkedGiven","input":{...}}`, the same input, answers what became of its linked
//!   choices, as `electiveEngine.js` linkedGiven does: `{ setAside, split }` (the same cases)
//! - both also take `input.saved` in place of `choices`, `linkedChoices` and `linkedChoiceTimes`: the
//!   campers' choices as the camp keeps them, read here (`seats/saved.rs`; the rulebook's `seatChoices/`
//!   cases). `linkedGiven` then also answers what was read: `{ campers, uncovered, linked, gaps }`
//! - `{"call":"campWords","words":[...],"terms":["Group"]}`, `englishWords` and `campWordsSave`
//!   answer the camp's words (`camp_words.rs`; the rulebook's `campWords/` cases)
//! - `{"call":"lockGate","was":[...],"now":[...],"locked":[...]}` answers `{"kept":1}` or
//!   `{"kept":null}` (`lock_gate.rs`; the rulebook's `locks/` cases)
//! - `learnedAllows`, `forgetPattern`, `answerKey`, `answersRemember` and the guess values
//!   (`guessOften`, `guessWho`, `guessTarget`, `guessPeriods`, `keyPart`) answer the learned
//!   answers' rules (`learned.rs`; the rulebook's `learned/` cases), with `guessOf`
//! - `seatLimit`, `electiveTimes` and `seatCounts` answer the pure elective seat rules
//!   (`seat_rules/`; the rulebook's `seatRules/` cases), and `linkedSeats`, `seatsSeen` and
//!   `seatDifference` Assign seats' save checks (`seat_saves.rs`; the same cases), and
//!   `seatChange`, `othersAt`, `placeClashes`, `clearEarlier` and `linkedChoiceEdit` the seat
//!   rules Apex reads records for (`seat_rules/`; the same cases)
//! - `patternTemplates` and `patterns` answer the patterns in a camp's remembered answers
//!   (`patterns/`; the rulebook's `patterns/` cases), and `patternSuggestions`,
//!   `builtInSuggestion`, `autoAnswers`, `withLearning`, `whose` and `fromAnswers` what they
//!   suggest on an import's questions (`patterns/`; the same cases), with `staleAuto` and
//!   `autoAppliedIn`
//! - `learnedDescribe`, `learnedRow`, `learnedPatternRows`, `learnedBuiltIn`, `learnedMatches`,
//!   `learnedIsAnswer` and `learnedHistory` answer "What Shoresh has learned" in camp words
//!   (`learned_screen/`; the rulebook's `learnedScreen/` cases)
//! - `startWeek`, `startSpecialDay` and `setTimeClash` answer what setup puts in a new week or
//!   special day, and which set times can't both happen (`set_times/`; the rulebook's
//!   `setTimes/` cases), and `otherProgramsUse` what a season's other programs do in a week
//! - anything it can't read answers `{"failure":{"kind":"refused","problem":{...}}}`
//!
//! The answer is written canonically (keys sorted, no spaces), as the rulebook compares it.

use serde_json::{Map, Value};

use crate::canonical::canonical;
use crate::failure::{Failure, Problem};
use crate::progress::Listener;
use crate::{at_camp, cell, ids_apart};

/// Answers one request. Never panics: a request it can't read is refused.
pub fn answer(request: &str) -> String {
    answer_heard(request, None)
}

/// [`answer`], with a Generate heard as it goes (`progress.rs`). The answer is the same.
pub fn answer_heard(request: &str, listener: Option<Listener>) -> String {
    let mut out = Map::new();
    match call(request, listener) {
        Ok(value) => out.insert("answer".into(), value),
        Err(failure) => out.insert("failure".into(), failure.to_json()),
    };
    canonical(&Value::Object(out))
}

fn refused(says: &'static str, field: Option<&'static str>) -> Failure {
    Failure::Refused {
        problem: Problem {
            field,
            ..Problem::of(says)
        },
    }
}

/// GEN-1.13: the fields that hold an id: a record's own (`id`), the ids a request names
/// (`groupId`, `blockId`, ...), and a link to another record (`location`, `activity`, ...).
const ID_FIELDS: [&str; 15] = [
    "id",
    "programId",
    "weekId",
    "groupId",
    "blockId",
    "locationId",
    "activityId",
    "activity",
    "division",
    "group",
    "location",
    "electiveSet",
    "timeBlock",
    "week",
    "rainPlan",
];

/// GEN-1.13: every id reaches the engine as text. An id field holding anything else (a number,
/// true or false, a list) is a request error naming the field; null or left out is no id, and a
/// link may hold the record itself (`staffMember`, a program's `division`), whose own id is
/// checked in turn. So the two engines never meet a number id, which JavaScript would tell apart
/// from the same digits as text (1 and "1") where Rust's week state keeps text.
///
/// GEN-1.14: and none holds a "|", which joins ids in the keys an answer is written with
/// (`group|day|block`): with one inside an id, two cells could read as the same.
fn ids_as_text(value: &Value) -> Result<(), Failure> {
    match value {
        Value::Array(items) => items.iter().try_for_each(ids_as_text),
        Value::Object(fields) => fields.iter().try_for_each(|(k, v)| {
            let id_field = ID_FIELDS.iter().find(|f| **f == k.as_str());
            match (id_field, v) {
                (Some(field), Value::String(id)) if id.contains('|') => {
                    Err(refused("idHoldsBar", Some(field)))
                }
                (Some(_), Value::Null | Value::String(_)) => Ok(()),
                (Some(_), Value::Object(_)) if k != "id" && !k.ends_with("Id") => ids_as_text(v),
                (Some(field), _) => Err(refused("idNotText", Some(field))),
                (None, _) => ids_as_text(v),
            }
        }),
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => Ok(()),
    }
}

/// The request's field `name` as an object (a camp, a week), its ids text (GEN-1.13).
fn object_of<'a>(request: &'a Value, name: &'static str) -> Result<&'a Value, Failure> {
    let value = request
        .get(name)
        .filter(|c| c.is_object())
        .ok_or_else(|| refused("requestMissing", Some(name)))?;
    ids_as_text(value)?;
    Ok(value)
}

/// The request's camp, its ids fit to tell its records and cells apart by (GEN-1.13, 1.14).
fn camp_of(request: &Value) -> Result<&Value, Failure> {
    let camp = object_of(request, "camp")?;
    ids_apart::camp(camp)?;
    Ok(camp)
}

fn call(request: &str, listener: Option<Listener>) -> Result<Value, Failure> {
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
            let camp = camp_of(&request)?;
            Ok(crate::read::state(&crate::read::read_setup(camp)))
        }
        // Every protocol step of a Generate: step 1, each build's steps 2 to 8.10-8.18, the floor.
        "steps" => {
            let camp = camp_of(&request)?;
            Ok(Value::Array(crate::steps::steps_of(camp)))
        }
        // What a Generate tells the screen as it builds, pause by pause (the progress cases).
        "progress" => {
            let camp = camp_of(&request)?;
            Ok(Value::Array(crate::steps::progress_of(camp)))
        }
        // A whole Generate: the week built, as the week cases hold it, with the run's rule checks.
        "generate" => {
            let camp = camp_of(&request)?;
            Ok(match listener {
                Some(listener) => crate::week::generate_heard(camp, listener),
                None => crate::week::generate(camp),
            })
        }
        // Protocol step 9: a camp's finished week checked and said, as the step 9 cases hold it.
        "writeWhy" => {
            let camp = camp_of(&request)?;
            let week = object_of(&request, "week")?;
            ids_apart::week(week)?;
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
        // Elective seats: who sits in which offering at each elective time (ADR 0016).
        "assignSeats" => crate::seats::assign_seats(request.get("input").unwrap_or(&Value::Null)),
        // Who couldn't be given a linked choice whole, and why (ELECT-6.9).
        "linkedGiven" => crate::seats::linked_given(request.get("input").unwrap_or(&Value::Null)),
        // The camp's words (CORE-1.34 to 1.37): what each term reads as, English plurals and
        // articles, and what a save of the camp's words writes or why it is refused.
        "campWords" => crate::camp_words::read(&request),
        "englishWords" => crate::camp_words::english(&request),
        "campWordsSave" => crate::camp_words::save(&request),
        // The one lock gate (LOCK-4.13): the first locked cell a change to a row would alter.
        "lockGate" => crate::lock_gate::ask(&request),
        // Learned answers (MEMO-2.1, 4.4, 4.5, 8.1): what a remembered question may be changed
        // to, a forgotten pattern's marker, an answer's key, what a save of answers keeps, and
        // the values a guess is kept as.
        "learnedAllows" => crate::learned::allows(&request),
        "forgetPattern" => crate::learned::forget_pattern(&request),
        "answerKey" => crate::learned::answer_key(&request),
        "answersRemember" => crate::learned::remember(&request),
        "guessOf" => Ok(crate::learned::guess_of(&request)),
        // The patterns in a camp's remembered answers (MEMO-3.1 to 3.4, 4.1, 4.5).
        "patternTemplates" => Ok(crate::patterns::ask_templates(&request)),
        "patterns" => crate::patterns::ask_patterns(&request),
        // What they suggest on an import's questions (MEMO-3.3, 5.1, 6.5, 6.9 to 6.11), the
        // answers to remember with them, and whose answers a card names.
        "patternSuggestions" => crate::patterns::ask_suggestions(&request),
        "builtInSuggestion" => Ok(crate::patterns::ask_built_in(&request)),
        "autoAnswers" => crate::patterns::ask_auto_answers(&request),
        "withLearning" => crate::patterns::ask_with_learning(&request),
        "whose" => Ok(crate::patterns::ask_whose(&request)),
        "fromAnswers" => crate::patterns::ask_from_answers(&request),
        "staleAuto" => crate::patterns::ask_stale_auto(&request),
        "autoAppliedIn" => crate::patterns::ask_auto_applied_in(&request),
        // "What Shoresh has learned" in camp words (MEMO-6.7, 6.8, 7.2, 7.5, 7.6).
        "learnedDescribe" => Ok(crate::learned_screen::ask_describe(&request)),
        "learnedRow" => Ok(crate::learned_screen::ask_row(&request)),
        "learnedPatternRows" => Ok(crate::learned_screen::ask_pattern_rows(&request)),
        "learnedBuiltIn" => Ok(crate::learned_screen::ask_built_in(&request)),
        "learnedMatches" => Ok(crate::learned_screen::ask_matches(&request)),
        "learnedIsAnswer" => Ok(crate::learned_screen::ask_is_answer(&request)),
        "learnedHistory" => Ok(crate::learned_screen::ask_history(&request)),
        "guessOften" | "guessWho" | "guessTarget" | "guessPeriods" | "keyPart" => {
            crate::learned::guess(name, &request)
        }
        // The pure elective seat rules (ELECT-4.1, 4.4, 4.10, 4.11, 5.14): an offering's seat
        // limit and free seats, the set's elective times, campers counted at each.
        "seatLimit" => crate::seat_rules::seat_limit(&request),
        "electiveTimes" => crate::seat_rules::elective_times(&request),
        "seatCounts" => crate::seat_rules::seat_counts(&request),
        // Assign seats' save checks (ELECT-4.12, CORE-6.22): linked choices' seats, two seats
        // at one camper and time, and the difference it writes.
        "linkedSeats" => crate::seat_saves::linked_seats(&request),
        "seatsSeen" => crate::seat_saves::seats_seen(&request),
        "seatDifference" => crate::seat_saves::seat_difference(&request),
        // The seat rules that read records in Apex (API-1.106, ELECT-5.13, 5.15, 2.12, 4.12):
        // Assign's preview counts, double-booked places, Clear's earlier schedules, a linked
        // choice's gesture.
        "seatChange" => crate::seat_rules::seat_change(&request),
        "othersAt" => crate::seat_rules::others_at(&request),
        "placeClashes" => crate::seat_rules::place_clashes(&request),
        "clearEarlier" => crate::seat_rules::clear_earlier(&request),
        "linkedChoiceEdit" => crate::seat_rules::linked_choice_edit(&request),
        // What setup puts in a week before it is built (CORE-3.7, ELECT-7.1 to 7.5, CLOSE-4.1 to
        // 4.4): a new week with its set times, a new special day's first plan (SPECIAL-2.1), and
        // the first set times that can't both happen (INGEST-3.16).
        "startWeek" => crate::set_times::start_week(&request),
        "startSpecialDay" => crate::set_times::start_special_day(&request),
        "setTimeClash" => crate::set_times::set_time_clash(&request),
        // What the season's other programs do in a week, for a build's `otherPrograms` (PROG-4.3).
        "otherProgramsUse" => crate::set_times::other_programs_use(&request),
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
            answer(r#"{"call":"weekly"}"#),
            r#"{"failure":{"kind":"refused","problem":{"field":"call","says":"unknownCall"}}}"#
        );
        assert_eq!(
            answer(r#"{"call":"cell","slot":3}"#),
            r#"{"failure":{"kind":"refused","problem":{"field":"slot","says":"requestMissing"}}}"#
        );
    }

    /// GEN-1.13: every id reaches the engine as text; anything else is a request error naming
    /// the field, whichever call takes the camp, before anything is read or built.
    #[test]
    fn gen_1_13_every_id_arrives_as_text() {
        let refused = |field: &str| {
            format!(
                r#"{{"failure":{{"kind":"refused","problem":{{"field":"{field}","says":"idNotText"}}}}}}"#
            )
        };
        let ask = |call: &str, camp: &str| {
            answer(&format!(r#"{{"call":"{call}","camp":{camp},"week":{{}}}}"#))
        };
        for call in ["generate", "steps", "progress", "readSetup", "writeWhy"] {
            // A record's own id, a link to another record, an id a lock names, the run's ids.
            assert_eq!(ask(call, r#"{"groups":[{"id":1}]}"#), refused("id"));
            assert_eq!(
                ask(call, r#"{"activities":[{"id":"swim","location":7}]}"#),
                refused("location")
            );
            assert_eq!(
                ask(call, r#"{"locks":[{"groupId":"g1","blockId":true}]}"#),
                refused("blockId")
            );
            assert_eq!(ask(call, r#"{"programId":["p"]}"#), refused("programId"));
            // Inside a record held in a link, and in a day's grid.
            assert_eq!(
                ask(
                    call,
                    r#"{"activities":[{"leaders":[{"staffMember":{"id":2}}]}]}"#
                ),
                refused("id")
            );
            assert_eq!(
                ask(call, r#"{"days":[{"items":[{"kind":"A","id":3}]}]}"#),
                refused("id")
            );
        }
        // The week step 9 is given is held to it too.
        assert_eq!(
            answer(r#"{"call":"writeWhy","camp":{},"week":{"days":[{"groups":[{"id":1}]}]}}"#),
            refused("id")
        );
        // Text, null or left out is fine: these camps are read (and stop at step 1, as data).
        for camp in [
            r#"{"groups":[{"id":"1"}],"weekId":null}"#,
            r#"{"activities":[{"id":"swim","location":null,"leaders":[{"staffMember":{"id":"s1"}}]}]}"#,
        ] {
            assert!(
                ask("readSetup", camp).starts_with(r#"{"answer":"#),
                "{camp}"
            );
        }
    }

    /// GEN-1.14: a camp whose records or cells can't be told apart is refused, naming the list,
    /// whichever call takes it.
    #[test]
    fn gen_1_14_ids_tell_records_and_cells_apart() {
        let refused = |says: &str, field: &str| {
            format!(
                r#"{{"failure":{{"kind":"refused","problem":{{"field":"{field}","says":"{says}"}}}}}}"#
            )
        };
        let ask = |call: &str, camp: &str| {
            answer(&format!(r#"{{"call":"{call}","camp":{camp},"week":{{}}}}"#))
        };
        let records = [
            "groups",
            "timeBlocks",
            "activities",
            "locations",
            "fixedActivities",
            "recurringActivities",
        ];
        for call in ["generate", "steps", "progress", "readSetup", "writeWhy"] {
            for list in records {
                let twice = format!(r#"{{"{list}":[{{"id":"a"}},{{"id":"b"}},{{"id":"a"}}]}}"#);
                assert_eq!(ask(call, &twice), refused("idTwice", list));
                for none in ["{}", r#"{"id":null}"#, r#"{"id":""}"#] {
                    let missing = format!(r#"{{"{list}":[{{"id":"a"}},{none}]}}"#);
                    assert_eq!(ask(call, &missing), refused("idMissing", list));
                }
            }
            for week in ["days", "imported"] {
                for list in ["blocks", "groups"] {
                    let day = |ids: &str| {
                        format!(r#"{{"{week}":[{{"dateValue":"2026-07-06","{list}":{ids}}}]}}"#)
                    };
                    assert_eq!(
                        ask(call, &day(r#"[{"id":"a"},{"id":"a"}]"#)),
                        refused("idTwice", list)
                    );
                    assert_eq!(
                        ask(call, &day(r#"[{"id":"a"},{"name":"Bunk 1"}]"#)),
                        refused("idMissing", list)
                    );
                }
                let twice = r#"[{"dateValue":"2026-07-06"},{"dateValue":"2026-07-06"}]"#;
                assert_eq!(
                    ask(call, &format!(r#"{{"{week}":{twice}}}"#)),
                    refused("dateTwice", week)
                );
            }
            // A "|", in a record's own id or in one that names it.
            assert_eq!(
                ask(call, r#"{"groups":[{"id":"g|1"}]}"#),
                refused("idHoldsBar", "id")
            );
            assert_eq!(
                ask(call, r#"{"locks":[{"blockId":"0|b"}]}"#),
                refused("idHoldsBar", "blockId")
            );
        }
        // The week step 9 is given is held to it too.
        assert_eq!(
            answer(
                r#"{"call":"writeWhy","camp":{},"week":{"days":[{"groups":[{"id":"g"},{"id":"g"}]}]}}"#
            ),
            refused("idTwice", "groups")
        );
        // What may rightly have no id, or share one: an item noted by name, offerings, programs,
        // two days with no date, the same group on two days, a link to what setup no longer has.
        let camp = r#"{"programs":[{"divisions":[]},{}],"electiveOfferings":[{"activity":"a"},{}],
            "activities":[{"id":"a","location":"gone"}],"groups":[{"id":"a"}],
            "days":[{"dateValue":"2026-07-06","groups":[{"id":"a"}],"blocks":[{"id":"a"}],
                     "items":[{"kind":"S","name":"Fair"},{"kind":"S","name":"Fair"}],"rows":[""]},
                    {"dateValue":"2026-07-07","groups":[{"id":"a"}],"blocks":[],"rows":[""]},
                    {"dateValue":null},{}]}"#;
        assert!(ask("readSetup", camp).starts_with(r#"{"answer":"#));
    }

    /// The rules areas' calls refuse a request they can't read, naming the field, with the
    /// door's own codes.
    #[test]
    fn rules_areas_refuse_what_they_cannot_read() {
        let missing = |field: &str| {
            format!(
                r#"{{"failure":{{"kind":"refused","problem":{{"field":"{field}","says":"requestMissing"}}}}}}"#
            )
        };
        assert_eq!(
            answer(r#"{"call":"lockGate","was":[""],"now":["",""],"locked":[]}"#),
            missing("was")
        );
        assert_eq!(
            answer(r#"{"call":"lockGate","was":["",""],"now":["",""],"locked":["1"]}"#),
            missing("locked")
        );
        assert_eq!(
            answer(r#"{"call":"lockGate","was":[1],"now":[""],"locked":[]}"#),
            missing("was")
        );
        assert_eq!(
            answer(r#"{"call":"campWords","words":[],"terms":["Bunk"]}"#),
            missing("terms")
        );
        assert_eq!(
            answer(r#"{"call":"campWords","words":[{"term":"Group"}],"terms":[]}"#),
            missing("words")
        );
        assert_eq!(
            answer(r#"{"call":"campWordsSave","words":[]}"#),
            missing("sent")
        );
        assert_eq!(
            answer(r#"{"call":"englishWords","english":[2]}"#),
            missing("english")
        );
        assert_eq!(
            answer(r#"{"call":"seatLimit","offering":{"seats":"3"},"locked":0}"#),
            missing("offering")
        );
        assert_eq!(
            answer(r#"{"call":"seatLimit","offering":{"seats":3}}"#),
            missing("locked")
        );
        assert_eq!(
            answer(
                r#"{"call":"electiveTimes","electiveSet":"s1","groups":[],"days":[{"day":"July 6","grid":null}],"offerings":[],"eligibility":[]}"#
            ),
            missing("days")
        );
        assert_eq!(
            answer(
                r#"{"call":"seatCounts","times":[],"seated":[],"added":[{"time":"k","offering":"o1"}],"at":[]}"#
            ),
            missing("added")
        );
    }
}
