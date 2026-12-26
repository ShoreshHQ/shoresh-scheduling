//! Convention point 5: the typed seat solver against the old one ([`super::reference`]), whole
//! answers byte for byte. Every recorded seat case as it is, then seeded random camps made odd on
//! purpose: ids holding "|" or a NUL (the old code joined a time and an activity with one), ids
//! that are bare numbers, shared or missing; choices repeated, blank, or for a time or linked
//! choice the run doesn't have; ranks that tie, are 0, negative, fractional or huge; limits of 0,
//! below 0 and fractional; minimums no one can meet; campers with no choices or away; linked
//! choices sharing seats, a name or an id. About one request in eight has a field of the wrong
//! kind. The test fails unless every rule was reached often enough ([`RULES`]).
//!
//! `DIFF_SEEDS` sets how many camps (20,000 by default), `DIFF_FROM` the first seed.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_precision_loss
)]

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs;
use std::path::Path;

use serde_json::{Map, Value, json};

use crate::failure::Failure;
use crate::min_cost::{FORBIDDEN, min_cost_assign};
use crate::random::Mulberry32;

use super::reference;

fn written(r: Result<Value, Failure>) -> String {
    match r {
        Ok(v) => json!({ "answer": v }).to_string(),
        Err(f) => json!({ "failure": f.to_json() }).to_string(),
    }
}

pub(super) fn old(input: &Value) -> String {
    written(reference::assign_seats(input))
}

pub(super) fn new(input: &Value) -> String {
    written(super::assign_seats(input))
}

// ---- drawing ----

struct Draw(Mulberry32);

impl Draw {
    fn below(&mut self, n: usize) -> usize {
        ((self.0.next_draw() * n as f64) as usize).min(n.saturating_sub(1))
    }
    fn chance(&mut self, p: f64) -> bool {
        self.0.next_draw() < p
    }
    fn of<T: Clone>(&mut self, list: &[T]) -> T {
        list[self.below(list.len())].clone()
    }
    /// Sets the field, or now and then (`p`) null, or leaves it out.
    fn maybe(&mut self, row: &mut Value, field: &str, value: Value, p: f64) {
        if self.chance(p) {
            if self.chance(0.5) {
                row[field] = Value::Null;
            }
        } else {
            row[field] = value;
        }
    }
}

// Ids whose order by code unit is not their order as numbers, by letter or by UTF-8 byte.
const CAMPERS: [&str; 14] = [
    "c1",
    "c2",
    "c10",
    "9",
    "10",
    "c|1",
    "c",
    "C1",
    "",
    "\u{1F600}",
    "\u{FF5E}",
    "c3",
    "c4",
    "c5",
];
const TIMES: [&str; 7] = ["t2", "t1", "t1\u{0}a", "10", "9", "t|1", "t1|a"];
const ACTIVITIES: [&str; 8] = ["x", "a\u{0}x", "a1", "a2", "7", "10", "a|x", "\u{1F600}"];
const KEYS: [&str; 7] = ["k1", "k2", "k|1", "7", "k3", "", "k4"];
const LINKED: [&str; 5] = ["l1", "l2", "10", "9", "l|1"];
const KINDS: [&str; 4] = ["cell-choice", "ordered-fallback", "unordered-set", "other"];

fn rank(r: &mut Draw, plain: bool) -> Value {
    if plain || r.chance(0.8) {
        return json!(1 + r.below(3));
    }
    r.of(&[
        json!(0),
        json!(-0.0),
        json!(-1),
        json!(1.5),
        json!(0.1),
        json!(0.7),
        json!(1000),
        json!(1001),
        json!(1e300),
        json!(7),
    ])
}

/// A made-up camp's seat run.
pub(super) fn request(seed: u32) -> Value {
    let mut r = Draw(Mulberry32::new(seed.wrapping_mul(0x9E37_79B9)));
    let r = &mut r;
    // One camp in three is plain (whole ranks, few blanks), so deeper rules are reached too.
    let plain = r.chance(0.33);
    let gap = if plain { 0.0 } else { 0.08 };
    let wide = r.chance(0.04);

    let mut camper_ids: Vec<String> = if wide {
        (0..25 + r.below(30)).map(|i| format!("c{i}")).collect()
    } else {
        let n = r.below(10);
        (0..n).map(|_| r.of(&CAMPERS).to_owned()).collect()
    };
    let campers: Vec<Value> = camper_ids.iter().map(|c| json!({ "id": c })).collect();
    // Choices and locks may name someone not in the list.
    camper_ids.push(r.of(&CAMPERS).to_owned());

    let time_ids: Vec<&str> = (0..1 + r.below(5)).map(|_| r.of(&TIMES)).collect();
    let mut times = Vec::new();
    for t in &time_ids {
        let mut row = json!({ "id": t });
        let date = r.of(&["2027-07-06", "2027-07-07", "2027-07-10", ""]);
        r.maybe(&mut row, "date", json!(date), gap);
        let block = r.of(&[
            json!(0),
            json!(-0.0),
            json!(1),
            json!(2),
            json!(1.5),
            json!(10),
        ]);
        r.maybe(&mut row, "blockOrder", block, gap);
        let division = r.of(&[json!(0), json!(-0.0), json!(1), json!(-2)]);
        r.maybe(&mut row, "divisionOrder", division, gap);
        times.push(row);
    }
    // Rows below may name a time the run doesn't have.
    let mut named_times = time_ids.clone();
    if r.chance(0.3) {
        named_times.push(r.of(&TIMES));
    }

    // One activity mostly keeps one key, as a camp's does.
    let mut offerings = Vec::new();
    for t in &named_times {
        for _ in 0..r.below(6) {
            let a = r.below(ACTIVITIES.len());
            let mut row = json!({ "timeId": t, "activityId": ACTIVITIES[a] });
            let key = if r.chance(0.8) {
                KEYS[a % KEYS.len()]
            } else {
                r.of(&KEYS)
            };
            r.maybe(&mut row, "key", json!(key), gap);
            if r.chance(0.3) {
                let o = r.of(&["o1", "o2", ACTIVITIES[a]]);
                r.maybe(&mut row, "offeringId", json!(o), gap);
            }
            let seats = if plain || r.chance(0.8) {
                json!(if wide { 3 + r.below(8) } else { r.below(4) })
            } else {
                r.of(&[json!(-1), json!(-0.0), json!(1.5), json!(0.5), json!(1e300)])
            };
            r.maybe(&mut row, "seats", seats, gap);
            if r.chance(0.15) {
                row["noLimit"] = r.of(&[
                    json!(true),
                    json!(false),
                    json!(0),
                    json!(1),
                    json!(""),
                    json!("no"),
                    Value::Null,
                ]);
            }
            if r.chance(0.5) {
                let m = if wide {
                    2 + r.below(12)
                } else {
                    1 + r.below(4)
                };
                let odd = [json!(0), json!(-1), json!(1.5), json!(99), json!(0.5)];
                let minimum = if plain || r.chance(0.8) {
                    json!(m)
                } else {
                    r.of(&odd)
                };
                r.maybe(&mut row, "minimum", minimum, gap);
            }
            offerings.push(row);
        }
    }

    let mut linked = Vec::new();
    let mut linked_times = Vec::new();
    for _ in 0..r.of(&[0, 0, 1, 2, 3, 4]) {
        let id = r.of(&LINKED);
        let mut row = json!({ "id": id });
        let key = r.of(&KEYS);
        r.maybe(&mut row, "key", json!(key), 0.1);
        let name = r.of(&["Pottery", "Archery", "l1", "\u{1F600}", "\u{FF5E}"]);
        r.maybe(&mut row, "name", json!(name), 0.3);
        linked.push(row);
        let id = if r.chance(0.05) { r.of(&LINKED) } else { id };
        for _ in 0..r.below(5) {
            // Mostly something offered; else any time and activity.
            let (t, a, o) = match offerings.len() {
                n if n > 0 && r.chance(0.9) => {
                    let o = &offerings[r.below(n)];
                    let named = o["offeringId"].clone();
                    (o["timeId"].clone(), o["activityId"].clone(), named)
                }
                _ => {
                    let (t, a) = (r.of(&TIMES), r.of(&ACTIVITIES));
                    (json!(t), json!(a), Value::Null)
                }
            };
            let mut row = json!({ "linkedChoiceId": id, "timeId": t, "activityId": a });
            if o.is_string() && r.chance(0.9) {
                row["offeringId"] = o;
                // An offering named by its id, its activity another: a period with no seats.
                if r.chance(0.1) {
                    row["activityId"] = json!(r.of(&ACTIVITIES));
                }
            }
            linked_times.push(row);
        }
    }

    let mut choices: Vec<Value> = Vec::new();
    for c in &camper_ids {
        for _ in 0..r.below(6) {
            let mut row = json!({});
            r.maybe(&mut row, "camperId", json!(c), gap / 4.0);
            let key = r.of(&KEYS);
            let by_linked = !linked.is_empty() && r.chance(0.4);
            r.maybe(
                &mut row,
                "key",
                json!(key),
                if by_linked { 0.6 } else { gap },
            );
            if by_linked {
                row["linkedChoiceId"] = if r.chance(0.9) {
                    linked[r.below(linked.len())]["id"].clone()
                } else {
                    json!(r.of(&LINKED))
                };
            }
            if r.chance(0.5) {
                row["timeId"] = json!(r.of(&named_times));
            }
            let given = rank(r, plain);
            r.maybe(&mut row, "rank", given, gap);
            let kind = r.of(&KINDS);
            r.maybe(&mut row, "rankKind", json!(kind), 0.1);
            choices.push(row.clone());
            // The same choice again, another rank or kind.
            if r.chance(0.15) {
                if r.chance(0.5) {
                    row["rankKind"] = json!(r.of(&KINDS));
                } else {
                    row["rank"] = rank(r, plain);
                }
                choices.push(row);
            }
        }
    }

    let mut locks = Vec::new();
    for _ in 0..r.of(&[0, 0, 0, 1, 2, 5]) {
        let (t, a) = match offerings.len() {
            n if n > 0 && r.chance(0.85) => {
                let o = &offerings[r.below(n)];
                (o["timeId"].clone(), o["activityId"].clone())
            }
            _ => (json!(r.of(&named_times)), json!(r.of(&ACTIVITIES))),
        };
        locks.push(json!({ "camperId": r.of(&camper_ids), "timeId": t, "activityId": a }));
    }

    let mut input = json!({
        "campers": campers, "times": times, "offerings": offerings, "choices": choices,
        "locks": locks, "linkedChoices": linked, "linkedChoiceTimes": linked_times,
    });
    if r.chance(0.4) {
        let mut attendance = Map::new();
        for c in &camper_ids {
            if r.chance(0.92) {
                let here: Vec<Value> = named_times
                    .iter()
                    .filter(|_| r.chance(0.8))
                    .map(|t| json!(t))
                    .collect();
                let here = if r.chance(0.04) {
                    Value::Null
                } else {
                    Value::Array(here)
                };
                attendance.insert(c.clone(), here);
            }
        }
        input["attendance"] = Value::Object(attendance);
    }
    if r.chance(0.12) {
        for _ in 0..1 + r.below(3) {
            break_a_field(r, &mut input);
        }
    }
    input
}

/// One field of the request made another kind, null, or left out.
fn break_a_field(r: &mut Draw, input: &mut Value) {
    const LISTS: [(&str, &[&str]); 7] = [
        ("campers", &["id"]),
        ("times", &["id", "date", "blockOrder", "divisionOrder"]),
        (
            "offerings",
            &[
                "key",
                "timeId",
                "activityId",
                "offeringId",
                "seats",
                "minimum",
            ],
        ),
        (
            "choices",
            &[
                "camperId",
                "key",
                "linkedChoiceId",
                "timeId",
                "rank",
                "rankKind",
            ],
        ),
        ("locks", &["camperId", "timeId", "activityId"]),
        ("linkedChoices", &["id", "key", "name"]),
        (
            "linkedChoiceTimes",
            &["linkedChoiceId", "timeId", "activityId", "offeringId"],
        ),
    ];
    let bad = r.of(&[
        json!(7),
        json!("5"),
        json!(true),
        json!([]),
        json!({}),
        Value::Null,
    ]);
    if r.chance(0.12) {
        input["attendance"] = r.of(&[
            json!([]),
            json!("x"),
            json!({ "c1": [3] }),
            json!({ "c1": "t1" }),
            json!({ "a": 1, "b": [2] }),
            json!({ "a": [null], "b": 2 }),
        ]);
        return;
    }
    let (list, fields) = r.of(&LISTS);
    let n = input[list].as_array().map_or(0, Vec::len);
    if n == 0 || r.chance(0.15) {
        input[list] = r.of(&[bad, json!([1]), Value::Null]);
        return;
    }
    let at = r.below(n);
    if let Some(row) = input[list][at].as_object_mut() {
        let field = r.of(fields);
        if r.chance(0.2) {
            row.remove(field);
        } else {
            row.insert(field.into(), bad);
        }
    }
}

// ---- what a camp reached ----

/// Every rule a run of the test must reach, read from the request and the old code's answer.
const RULES: &[&str] = &[
    "seat asked for",
    "NOT_REQUESTED",
    "NOT_TOP_CHOICE",
    "NO_CHOICE_OFFERED",
    "CHOICES_DID_NOT_RUN",
    "CHOICES_FULL",
    "CHOICES_FULL_OR_DID_NOT_RUN",
    "asked for with room, no reason",
    "nobody left to place, an offering still dropped",
    "camper unplaced",
    "locked",
    "locked, offering gone",
    "locked twice at one time",
    "locked over the limit",
    "locked camper not in the list",
    "locks at a time not in the run",
    "linked seat",
    "linked seat, not top choice",
    "linked seat named by the linked choice's id",
    "linked choice with two activities at one time",
    "linked choices sharing seats",
    "linked choices sharing a name",
    "linked choices sharing an id",
    "linked choice short of a period",
    "linked choice's period with no seats of its own",
    "linked choice wanted, camper away",
    "linked choice wanted, camper locked",
    "two pairs of ids joined alike",
    "dropped",
    "dropped twice at one time",
    "dropped, a tie for furthest below",
    "seat with no key",
    "seat with a null key",
    "offering twice at one time",
    "limit 0",
    "limit below 0",
    "limit fractional",
    "time twice",
    "camper twice",
    "blank rank at a time over a whole-week rank",
    "one rank, two kinds",
    "choice for a linked choice not in the run",
    "refused",
];

fn rows<'a>(v: &'a Value, field: &str) -> &'a [Value] {
    v[field].as_array().map_or(&[], Vec::as_slice)
}

fn s<'a>(v: &'a Value, field: &str) -> &'a str {
    v[field].as_str().unwrap_or("")
}

fn repeats<T: std::hash::Hash + Eq>(items: impl IntoIterator<Item = T>) -> bool {
    let mut seen = HashSet::new();
    items.into_iter().any(|x| !seen.insert(x))
}

fn reached(input: &Value, reply: &str) -> BTreeSet<String> {
    let mut out: BTreeSet<String> = BTreeSet::new();
    let reply: Value = serde_json::from_str(reply).unwrap();
    if let Some(p) = reply["failure"].get("problem") {
        out.insert("refused".into());
        out.insert(format!("{} {}", s(p, "says"), s(p, "field")));
        return out;
    }
    let mut hit = |name: &str, yes: bool| {
        if yes {
            assert!(RULES.contains(&name), "{name}");
            out.insert(name.into());
        }
    };
    let answer = &reply["answer"];
    let (seats, dropped) = (rows(answer, "seats"), rows(answer, "dropped"));
    let (offerings, choices) = (rows(input, "offerings"), rows(input, "choices"));
    let listed: HashSet<&str> = rows(input, "campers").iter().map(|c| s(c, "id")).collect();
    let run: BTreeSet<&str> = rows(input, "times").iter().map(|t| s(t, "id")).collect();
    let attends = |c: &str, t: &str| match input["attendance"].as_object() {
        None => true,
        Some(a) => a
            .get(c)
            .is_some_and(|l| l.as_array().is_some_and(|l| l.iter().any(|x| x == t))),
    };

    let mut taken: HashMap<(&str, &str), usize> = HashMap::new();
    for seat in seats {
        let flags: Vec<&str> = rows(seat, "flags")
            .iter()
            .filter_map(Value::as_str)
            .collect();
        let (locked, linked) = (seat.get("locked").is_some(), seat.get("linkedChoiceId"));
        let placed = !locked && linked.is_none();
        hit("seat asked for", placed && !seat["rank"].is_null());
        hit("NOT_REQUESTED", flags == ["NOT_REQUESTED"]);
        hit("NOT_TOP_CHOICE", placed && flags == ["NOT_TOP_CHOICE"]);
        if let Some(reason) = seat.get("notRequestedReason") {
            hit(reason.as_str().unwrap(), true);
        } else {
            hit("asked for with room, no reason", flags == ["NOT_REQUESTED"]);
        }
        hit("seat with no key", placed && seat.get("key").is_none());
        hit(
            "seat with a null key",
            placed && seat.get("key") == Some(&Value::Null),
        );
        let offered = offerings
            .iter()
            .any(|o| o["timeId"] == seat["timeId"] && o["activityId"] == seat["activityId"]);
        hit("locked", locked);
        hit("locked, offering gone", locked && !offered);
        hit(
            "locked camper not in the list",
            locked && !listed.contains(s(seat, "camperId")),
        );
        hit("linked seat", linked.is_some());
        hit(
            "linked seat, not top choice",
            linked.is_some() && flags == ["NOT_TOP_CHOICE"],
        );
        hit(
            "linked seat named by the linked choice's id",
            linked.is_some() && linked == seat.get("key"),
        );
        if locked || linked.is_some() {
            *taken
                .entry((s(seat, "timeId"), s(seat, "activityId")))
                .or_default() += 1;
        }
    }
    let of_kind = |field: &'static str| {
        seats
            .iter()
            .filter(move |x| x.get(field).is_some())
            .map(|x| (s(x, "camperId"), s(x, "timeId")))
    };
    hit("locked twice at one time", repeats(of_kind("locked")));
    hit(
        "linked choice with two activities at one time",
        repeats(of_kind("linkedChoiceId")),
    );
    for o in offerings {
        let limit = o["seats"].as_f64();
        let limited = !crate::js::truthy(o.get("noLimit"));
        let here = taken.get(&(s(o, "timeId"), s(o, "activityId")));
        hit(
            "locked over the limit",
            limited && here.is_some_and(|n| limit.is_some_and(|l| l > 0.0 && *n as f64 > l)),
        );
        let used = limited && run.contains(s(o, "timeId"));
        hit("limit 0", used && limit == Some(0.0));
        hit("limit below 0", used && limit.is_some_and(|l| l < 0.0));
        hit(
            "limit fractional",
            used && limit.is_some_and(|l| l.fract() != 0.0),
        );
    }
    hit(
        "locks at a time not in the run",
        rows(input, "locks")
            .iter()
            .any(|l| !run.contains(s(l, "timeId"))),
    );
    for t in &run {
        let mut placed = seats.iter().filter(|x| s(x, "timeId") == *t);
        let offered = offerings.iter().any(|o| s(o, "timeId") == *t);
        let here: Vec<&&str> = listed.iter().filter(|c| attends(c, t)).collect();
        hit(
            "camper unplaced",
            offered
                && here.iter().any(|c| {
                    !seats
                        .iter()
                        .any(|x| s(x, "timeId") == *t && s(x, "camperId") == **c)
                }),
        );
        let drops: Vec<&Value> = dropped.iter().filter(|d| s(d, "timeId") == *t).collect();
        hit("dropped", !drops.is_empty());
        hit("dropped twice at one time", drops.len() > 1);
        let short = |d: &Value| d["minimum"].as_f64().unwrap() - d["enrolled"].as_f64().unwrap();
        hit(
            "dropped, a tie for furthest below",
            drops
                .windows(2)
                .any(|w| short(w[0]).total_cmp(&short(w[1])).is_eq() && w[1]["enrolled"] == 0.0),
        );
        hit(
            "nobody left to place, an offering still dropped",
            !drops.is_empty()
                && placed.all(|x| x.get("locked").is_some() || x.get("linkedChoiceId").is_some())
                && here.iter().all(|c| {
                    seats
                        .iter()
                        .any(|x| s(x, "timeId") == *t && s(x, "camperId") == **c)
                }),
        );
    }
    let pairs = offerings
        .iter()
        .map(|o| (s(o, "timeId"), s(o, "activityId")));
    hit("offering twice at one time", repeats(pairs.clone()));
    hit(
        "time twice",
        repeats(rows(input, "times").iter().map(|t| s(t, "id"))),
    );
    hit(
        "camper twice",
        repeats(rows(input, "campers").iter().map(|t| s(t, "id"))),
    );

    let mut ranks: BTreeMap<(&str, &str), Vec<&Value>> = BTreeMap::new();
    let linked = rows(input, "linkedChoices");
    let known = |id: &str| linked.iter().any(|l| s(l, "id") == id);
    for p in choices {
        ranks
            .entry((s(p, "camperId"), s(p, "key")))
            .or_default()
            .push(p);
        hit(
            "choice for a linked choice not in the run",
            p["linkedChoiceId"].is_string() && !known(s(p, "linkedChoiceId")),
        );
    }
    for given in ranks.values() {
        hit(
            "blank rank at a time over a whole-week rank",
            given
                .iter()
                .any(|p| p["timeId"].is_string() && p["rank"].is_null())
                && given
                    .iter()
                    .any(|p| p["timeId"].is_null() && p["rank"].is_number()),
        );
        hit(
            "one rank, two kinds",
            given.iter().enumerate().any(|(i, p)| {
                given[..i].iter().any(|q| {
                    p["rank"].is_number()
                        && p["rank"] == q["rank"]
                        && p["timeId"] == q["timeId"]
                        && p["rankKind"] != q["rankKind"]
                })
            }),
        );
    }

    // Linked choices with more than one time, and the periods each has here.
    let mut sets: BTreeMap<&str, Vec<&Value>> = BTreeMap::new();
    for m in rows(input, "linkedChoiceTimes") {
        if known(s(m, "linkedChoiceId")) {
            sets.entry(s(m, "linkedChoiceId")).or_default().push(m);
        }
    }
    sets.retain(|_, ms| {
        ms.iter()
            .map(|m| s(m, "timeId"))
            .collect::<HashSet<_>>()
            .len()
            > 1
    });
    let has = |m: &Value| {
        run.contains(s(m, "timeId"))
            && pairs
                .clone()
                .any(|p| p == (s(m, "timeId"), s(m, "activityId")))
    };
    let mut slots: Vec<(&str, &str, &str)> = Vec::new();
    for (id, ms) in &sets {
        hit(
            "linked choice's period with no seats of its own",
            ms.iter().any(|m| {
                let mut there = offerings.iter().filter(|o| o["timeId"] == m["timeId"]);
                m["offeringId"].is_string()
                    && there.clone().any(|o| o["offeringId"] == m["offeringId"])
                    && there.all(|o| o["activityId"] != m["activityId"])
            }),
        );
        hit(
            "linked choice short of a period",
            ms.iter().any(|m| has(m)) && ms.iter().any(|m| !has(m)),
        );
        slots.extend(
            ms.iter()
                .filter(|m| has(m))
                .map(|m| (*id, s(m, "timeId"), s(m, "activityId"))),
        );
        let mine = choices.iter().filter(|p| {
            s(p, "linkedChoiceId") == *id
                && p["rank"].is_number()
                && listed.contains(s(p, "camperId"))
        });
        for c in mine.map(|p| s(p, "camperId")) {
            let mut there = ms.iter().filter(|m| has(m)).map(|m| s(m, "timeId"));
            hit(
                "linked choice wanted, camper away",
                there.clone().any(|t| !attends(c, t)),
            );
            hit(
                "linked choice wanted, camper locked",
                there.any(|t| {
                    let mut locks = rows(input, "locks").iter();
                    locks.any(|l| s(l, "timeId") == t && s(l, "camperId") == c)
                }),
            );
        }
    }
    for (i, a) in slots.iter().enumerate() {
        for b in &slots[..i] {
            hit(
                "linked choices sharing seats",
                a.0 != b.0 && (a.1, a.2) == (b.1, b.2),
            );
        }
        let joined = |t: &str, x: &str| format!("{t}\u{0}{x}");
        let locks = rows(input, "locks")
            .iter()
            .map(|l| (s(l, "timeId"), s(l, "activityId")));
        hit(
            "two pairs of ids joined alike",
            locks
                .chain(pairs.clone())
                .chain(slots.iter().map(|x| (x.1, x.2)))
                .any(|p| p != (a.1, a.2) && joined(p.0, p.1) == joined(a.1, a.2)),
        );
    }
    let named = linked.iter().filter(|l| sets.contains_key(s(l, "id")));
    hit(
        "linked choices sharing a name",
        repeats(
            named
                .clone()
                .filter(|l| l["name"].is_string())
                .map(|l| s(l, "name")),
        ),
    );
    hit(
        "linked choices sharing an id",
        repeats(named.map(|l| s(l, "id"))),
    );
    out
}

/// Every refusal the request's fields can bring.
fn refusals() -> Vec<String> {
    let ids = [
        "id",
        "timeId",
        "activityId",
        "offeringId",
        "camperId",
        "linkedChoiceId",
        "attendance",
    ];
    let missing = [
        "id",
        "timeId",
        "activityId",
        "camperId",
        "linkedChoiceId",
        "attendance",
        "key",
        "name",
        "date",
        "rankKind",
        "seats",
        "minimum",
        "rank",
        "blockOrder",
        "divisionOrder",
        "campers",
        "times",
        "offerings",
        "choices",
        "locks",
        "linkedChoices",
        "linkedChoiceTimes",
    ];
    ids.iter()
        .map(|f| format!("idNotText {f}"))
        .chain(missing.iter().map(|f| format!("requestMissing {f}")))
        .collect()
}

// ---- old against new ----

/// Every recorded seat case's input.
pub(super) fn recorded() -> Vec<(String, Value)> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../rulebook/cases/seats");
    let mut paths: Vec<_> = fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect();
    paths.sort();
    let mut out = Vec::new();
    for path in paths {
        let doc: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        for case in rows(&doc, "cases") {
            out.push((s(case, "id").to_owned(), case["input"].clone()));
        }
    }
    out
}

#[test]
fn recorded_cases_answer_as_before() {
    let cases = recorded();
    assert!(cases.len() > 500, "{}", cases.len());
    for (id, input) in cases {
        assert_eq!(new(&input), old(&input), "{id}");
    }
}

fn setting(name: &str, otherwise: u32) -> u32 {
    std::env::var(name)
        .ok()
        .and_then(|n| n.parse().ok())
        .unwrap_or(otherwise)
}

#[test]
fn random_camps_answer_as_before() {
    let (from, seeds) = (setting("DIFF_FROM", 1), setting("DIFF_SEEDS", 20_000));
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    for seed in from..from + seeds {
        let input = request(seed);
        let (a, b) = (new(&input), old(&input));
        assert_eq!(a, b, "seed {seed}: {input}");
        for rule in reached(&input, &b) {
            *counts.entry(rule).or_default() += 1;
        }
    }
    println!("{seeds} camps from seed {from}, 0 differ. Reached:");
    for (rule, n) in &counts {
        println!("{n:>7}  {}", rule.escape_debug());
    }
    if seeds < 6000 {
        return;
    }
    let count = |rule: &str| counts.get(rule).copied().unwrap_or(0);
    let rare: Vec<&str> = RULES.iter().copied().filter(|r| count(r) < 10).collect();
    assert!(rare.is_empty(), "reached fewer than 10 times: {rare:?}");
    let missed: Vec<String> = refusals().into_iter().filter(|r| count(r) == 0).collect();
    assert!(missed.is_empty(), "never reached: {missed:?}");
}

/// The matching on its own, on tables no camp makes: more rows than room, costs that tie,
/// fractions whose sums round, below 0, and pairings not allowed.
#[test]
fn random_tables_match_as_before() {
    let mut r = Draw(Mulberry32::new(setting("DIFF_FROM", 1)));
    let fractions = [0.1, 0.2, 0.3, 0.7, 1.1, 1e16, 1.0, -0.3, 1000.0];
    let tenths = [0.1, 0.2, 0.3, 0.6, 0.7, 1.1, 2.2, 3.3];
    let (mut moved, mut left_out) = (0, 0);
    for table in 0..setting("DIFF_SEEDS", 20_000) {
        let (rows, cols) = (r.below(14), 1 + r.below(6));
        let (kind, blank) = (r.below(5), r.of(&[0.0, 0.1, 0.5]));
        let mut cell = |_| {
            (!r.chance(blank)).then(|| match kind {
                0 => (1 + r.below(3)) as f64,
                1 => r.of(&fractions),
                2 => r.below(9) as f64 - 4.0,
                3 => r.of(&tenths),
                _ => r.0.next_draw(),
            })
        };
        let cost: Vec<Vec<Option<f64>>> = (0..rows)
            .map(|_| (0..cols).map(&mut cell).collect())
            .collect();
        let room: Vec<f64> = (0..cols)
            .map(|_| r.of(&[0.0, 1.0, 1.0, 2.0, 3.0, 0.5, 2.5]))
            .collect();
        let want = reference::min_cost::min_cost_assign(&cost, &room);
        let flat: Vec<f64> = cost
            .iter()
            .flatten()
            .map(|c| c.unwrap_or(FORBIDDEN))
            .collect();
        let seats: Vec<u32> = room.iter().map(|x| x.ceil() as u32).collect();
        let got = min_cost_assign(&flat, &seats);
        assert_eq!(got, want, "table {table}: {cost:?} {room:?}");
        left_out += usize::from(want.contains(&None));
        let cheapest = |row: &Vec<Option<f64>>| {
            let costs = row.iter().flatten();
            costs.copied().fold(f64::INFINITY, f64::min)
        };
        moved += usize::from(
            cost.iter()
                .zip(&want)
                .any(|(row, col)| col.is_some_and(|c| row[c].is_some_and(|x| x > cheapest(row)))),
        );
    }
    println!("{moved} tables seat a row past its cheapest column, {left_out} leave one out");
}

// ---- invariants that don't lean on the old code ----

fn answer(input: &Value) -> Option<Value> {
    let reply: Value = serde_json::from_str(&new(input)).unwrap();
    reply.get("answer").cloned()
}

/// ELECT-5.1: the same choices give the same seats, whatever order they arrive in.
#[test]
fn rows_in_another_order_give_the_same_seats() {
    for seed in 1..3000 {
        let input = request(seed);
        let Some(want) = answer(&input) else {
            continue;
        };
        let mut turned = input.clone();
        for list in ["campers", "times", "choices", "locks", "linkedChoiceTimes"] {
            if let Some(rows) = turned[list].as_array_mut() {
                rows.reverse();
            }
        }
        assert_eq!(answer(&turned), Some(want), "seed {seed}: {input}");
    }
}

#[test]
fn seats_keep_the_rules() {
    let mut checked = 0;
    for seed in 1..6000 {
        let input = request(seed);
        let Some(answer) = answer(&input) else {
            continue;
        };
        let seats = rows(&answer, "seats");
        let locked = |x: &Value| x.get("locked").is_some();
        let place = |x: &Value| (s(x, "timeId").to_owned(), s(x, "activityId").to_owned());
        // ELECT-5.2: every lock at a time in the run comes back as it was.
        let run: HashSet<&str> = rows(&input, "times").iter().map(|t| s(t, "id")).collect();
        let locks = rows(&input, "locks");
        let given = locks.iter().filter(|l| run.contains(s(l, "timeId")));
        assert_eq!(
            given.count(),
            seats.iter().filter(|x| locked(x)).count(),
            "{seed}"
        );
        // ELECT-4.6: no one is seated at a time they are away, a lock aside.
        if let Some(attendance) = input["attendance"].as_object() {
            for x in seats.iter().filter(|x| !locked(x)) {
                let here = attendance.get(s(x, "camperId")).and_then(Value::as_array);
                assert!(here.is_some_and(|h| h.contains(&x["timeId"])), "{seed}");
            }
        }
        // ELECT-4.2: a linked choice's campers all have as many of its periods.
        let mut periods: BTreeMap<&str, BTreeMap<&str, usize>> = BTreeMap::new();
        for x in seats.iter().filter(|x| x.get("linkedChoiceId").is_some()) {
            let campers = periods.entry(s(x, "linkedChoiceId")).or_default();
            *campers.entry(s(x, "camperId")).or_default() += 1;
        }
        for campers in periods.values() {
            assert_eq!(campers.values().collect::<BTreeSet<_>>().len(), 1, "{seed}");
        }
        // ELECT-4.4: past its locks, an offering never goes over its seats. An offering or a
        // linked choice's period listed twice is left aside: each copy has seats of its own.
        let offered = rows(&input, "offerings");
        let linked = rows(&input, "linkedChoiceTimes");
        let twice = repeats(offered.iter().map(place))
            || repeats(linked.iter().map(|m| (place(m), s(m, "linkedChoiceId"))));
        if twice {
            continue;
        }
        for o in offered {
            let Some(limit) = o["seats"].as_f64().filter(|l| *l != 0.0) else {
                continue;
            };
            let there = seats.iter().filter(|x| place(x) == place(o));
            let (locks, placed): (Vec<_>, Vec<_>) = there.partition(|x| locked(x));
            if !crate::js::truthy(o.get("noLimit")) && !placed.is_empty() {
                assert!(
                    (locks.len() + placed.len()) as f64 <= limit.ceil(),
                    "{seed}"
                );
                checked += 1;
            }
        }
    }
    assert!(checked > 500, "{checked}");
}
