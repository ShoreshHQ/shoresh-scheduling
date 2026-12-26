//! The week's measure (`measure.js` measureWeek; wiki decisions 38 and 41, CORE-6.4): what the
//! counter, its dropdown and the drawer all show, worked out once from the week checked so they
//! can never disagree: cells placed of the cells to fill, activities under their weekly goal and
//! over their limit, what needs a look, priorities met and spread across the week. Counts only:
//! reported, never chased.

use serde_json::{Value, json};

use crate::canonical::js_number;
use crate::checks::{Cells, CheckModel, Checked, Placement, ShownDay, grouped, push_new};
use crate::js::{JsMap, num, text};
use crate::setup::Activity;
use crate::week_rules::Rule;

/// An activity under its weekly goal, or over its limit.
struct Row<'a> {
    act: &'a Activity,
    placed: f64,
    goal: f64,
    /// How many groups are.
    groups: usize,
}

/// How an activity stands: sessions placed, its goal over the groups it is set up for, how many
/// are short of it, and how many are past its limit.
struct Tally {
    placed: f64,
    goal: f64,
    short: f64,
    extra: f64,
}

/// Groups that meet a goal, of those that have one.
#[derive(Default)]
struct Met {
    met: usize,
    total: usize,
}

/// The measure of a checked week.
pub struct Measure<'a> {
    checked: &'a Checked,
    has_goals: bool,
    has_limits: bool,
    under: Vec<Row<'a>>,
    over: Vec<Row<'a>>,
    high: Met,
    low: Met,
    /// Of the activities a group has more than once: their sessions, and the days those are on.
    sessions: usize,
    days: usize,
    /// By activity id, as setup has it: an id met again keeps its first place and takes the later
    /// numbers.
    by_activity: JsMap<Tally>,
}

#[allow(clippy::cast_precision_loss)]
fn float(n: usize) -> f64 {
    n as f64
}

/// How many different things these placements have.
fn distinct<'a, T: PartialEq>(list: &[&'a Placement], of: impl Fn(&'a Placement) -> T) -> usize {
    let mut found = Vec::new();
    for p in list {
        push_new(&mut found, of(p));
    }
    found.len()
}

/// The measure of a checked week. acts: the activities checked, in order; m: what they were
/// checked with; days: the week's days.
pub fn measure_week<'a>(
    checked: &'a Checked,
    acts: &'a [Activity],
    m: &CheckModel<'_>,
    days: &[ShownDay],
) -> Measure<'a> {
    let mut groups: Vec<&str> = Vec::new();
    for g in days.iter().flat_map(|day| &day.groups) {
        if !groups.contains(&g.id.as_str()) {
            groups.push(&g.id);
        }
    }
    let key = |group: &str, act: &str| format!("{group}|{act}");
    let placements = || checked.placements.iter().filter(|p| p.is_activity());
    // Each group's sessions of each activity.
    let sessions = grouped(placements(), |p| Some(key(&p.group_id, &p.id)));
    let again = || sessions.iter().filter(|(_, list)| list.len() > 1);
    let mut out = Measure {
        checked,
        has_goals: acts.iter().any(|a| a.full_min > 0.0),
        has_limits: acts.iter().any(|a| a.max.is_some()),
        under: Vec::new(),
        over: Vec::new(),
        high: Met::default(),
        low: Met::default(),
        sessions: again().map(|(_, list)| list.len()).sum(),
        days: again().map(|(_, list)| distinct(list, |p| p.d)).sum(),
        by_activity: JsMap::new(),
    };
    for act in acts {
        let id = text(Some(&act.id));
        let count = |g: &str| {
            let key = key(g, &id);
            let found = sessions.iter().find(|(k, _)| *k == key);
            found.map_or(0.0, |(_, list)| float(list.len()))
        };
        let total = |groups: &[&str]| groups.iter().map(|g| count(g)).fold(0.0, |a, b| a + b);
        let mut eligible = groups.clone();
        eligible.retain(|g| !m.not_for(&id, g));
        // A short week's (WEEK-4.2), as the checks give it by id.
        let lowered = |a: &&Activity| a.full_min != a.min && text(Some(&a.id)) == id;
        let min = acts.iter().rfind(lowered).map_or(act.full_min, |a| a.min);
        let goal = min * float(eligible.len());
        let got = eligible
            .iter()
            .map(|g| count(g).min(min))
            .fold(0.0, |a, b| a + b);
        let under = eligible.iter().filter(|g| count(g) < min).count();
        if min > 0.0 {
            let met = if act.priority == "high" {
                &mut out.high
            } else {
                &mut out.low
            };
            met.total += eligible.len();
            met.met += eligible.len() - under;
        }
        if goal > got {
            out.under.push(Row {
                act,
                placed: got,
                goal,
                groups: under,
            });
        }
        let over = act.max.map(|max| {
            let (placed, groups) = if max == 0.0 {
                // Placed by hand only (LOCK-4.12): only the placements the check calls over.
                let past = |p: &&Placement| {
                    let dot = checked.dot(p);
                    p.id == id && dot.is_some_and(|d| d.rules.contains(&Rule::WeeklyMax))
                };
                let past: Vec<&Placement> = placements().filter(past).collect();
                (float(past.len()), distinct(&past, |p| &p.group_id))
            } else {
                let past: Vec<&str> = groups.iter().copied().filter(|g| count(g) > max).collect();
                (total(&past), past.len())
            };
            Row {
                act,
                placed,
                goal: max * float(groups),
                groups,
            }
        });
        let over = over.filter(|row| row.groups > 0);
        let tally = Tally {
            placed: total(&groups),
            goal,
            short: goal - got,
            extra: over.as_ref().map_or(0.0, |row| row.placed - row.goal),
        };
        out.over.extend(over);
        out.by_activity.set(act.id.clone(), tally);
    }
    out
}

/// What needs a look: each line of the checks that isn't a dot, under a key that tells it from the
/// others. `same` is the key without its `size`, so a line that only grew is known again.
fn look(checked: &Checked) -> Vec<Value> {
    let text = |v: &Value| text(Some(v));
    let overlapping = checked.overlapping.iter().map(|l| {
        let key = format!(
            "overlap|{}|{}|{}",
            text(&l.date),
            text(&l.group),
            text(&l.block)
        );
        json!({ "key": key, "kind": "overlapping", "text": l.text, "groupId": l.group,
                "dateValue": l.date, "blockId": l.block })
    });
    let leading = checked.leading.iter().map(|l| {
        let key = format!(
            "leading|{}|{}|{}",
            text(&l.date),
            text(&l.block),
            text(&l.staff)
        );
        json!({ "key": key, "kind": "leading", "text": l.text, "dateValue": l.date,
                "blockId": l.block })
    });
    let spread = checked.still.spread.iter().map(|s| {
        let of = format!("spread|{}|{}", text(&s.group), text(&s.activity));
        let by_day = s.by_day.unwrap_or_default();
        json!({ "key": format!("{of}|{}|{by_day}", js_number(s.missing)),
                "same": format!("{of}|{by_day}"), "size": num(s.missing), "kind": "spread",
                "text": s.text, "groupId": s.group, "activityId": s.activity })
    });
    overlapping.chain(leading).chain(spread).collect()
}

/// CORE-6.21: movement between areas of camp, noted beside what needs a look and never in it.
fn movement(checked: &Checked) -> Vec<Value> {
    let rows = checked.walks.iter().map(|row| {
        let mut out = row.fields();
        let key = format!("walks|{}", text(Some(&row.group)));
        out.insert("key".into(), key.into());
        out.insert("kind".into(), "walks".into());
        Value::Object(out)
    });
    rows.collect()
}

/// Rows, and how many sessions they are away from their goals together.
fn rows(rows: &[Row<'_>]) -> Value {
    let away = rows.iter().map(|r| (r.goal - r.placed).abs());
    let row = |r: &Row<'_>| {
        json!({ "id": r.act.id, "name": r.act.name, "placed": num(r.placed), "goal": num(r.goal),
                "groups": r.groups })
    };
    json!({ "count": num(away.sum()), "rows": rows.iter().map(row).collect::<Vec<_>>() })
}

impl Measure<'_> {
    /// The measure as the screens read it.
    pub fn json(&self) -> Value {
        let Cells { filled, total } = self.checked.cells;
        let look = look(self.checked);
        let priorities: Vec<Value> = [("high", &self.high), ("low", &self.low)]
            .into_iter()
            .filter(|(_, m)| m.total > 0)
            .map(|(p, m)| json!({ "priority": p, "met": m.met, "total": m.total }))
            .collect();
        let by_activity = self.by_activity.iter().map(|(id, t)| {
            json!([id, { "placed": num(t.placed), "goal": num(t.goal), "short": num(t.short),
                         "extra": num(t.extra) }])
        });
        let mut out = json!({
            "placed": filled,
            "total": total,
            "stillNeeded": total.saturating_sub(filled),
            "hasGoals": self.has_goals,
            "hasLimits": self.has_limits,
            "under": rows(&self.under),
            "over": rows(&self.over),
            "priorities": priorities,
            "spread": { "days": self.days, "sessions": self.sessions },
            "offTarget": !(self.under.is_empty() && self.over.is_empty() && look.is_empty()),
            "look": look,
            "byActivity": by_activity.collect::<Vec<_>>(),
        });
        // Only when there is some, so a camp with no areas reads as it did.
        let movement = movement(self.checked);
        if let (false, Some(out)) = (movement.is_empty(), out.as_object_mut()) {
            out.insert("movement".into(), movement.into());
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    /// LOCK-4.12: an activity at most 0 times a week that the director placed isn't over its
    /// limit, while one a build placed is: Bunk 1 has Archery three times, once locked, so 2 are
    /// over, both Bunk 1's. The locked one is dotted too, for being on Monday twice, which isn't
    /// over.
    #[test]
    fn lock_4_12_only_what_a_build_placed_is_over_a_limit_of_0() {
        let blocks = json!([{ "id": "b1", "name": "Period 1", "startTime": "09:00", "endTime": "10:00" },
                            { "id": "b2", "name": "Period 2", "startTime": "10:00", "endTime": "11:00" }]);
        let day = |date: &str, row: &str| {
            json!({ "dateValue": date, "blocks": blocks, "groups": [{ "id": "g1", "name": "Bunk 1" }],
                    "items": [{ "kind": "A", "id": "archery", "name": "Archery" }], "rows": [row] })
        };
        let days = json!([day("2026-07-06", "1,1"), day("2026-07-07", "1,")]);
        let request = json!({
            "call": "writeWhy",
            "camp": { "groups": [{ "id": "g1", "name": "Bunk 1" }], "timeBlocks": blocks, "days": days,
                      "activities": [{ "id": "archery", "name": "Archery", "timesPerWeekMin": 0,
                                       "timesPerWeekMax": 0 }] },
            "week": { "days": days },
            "given": { "locked": ["2026-07-06|g1|b1"] },
        });
        let answer: Value =
            serde_json::from_str(&crate::door::answer(&request.to_string())).unwrap();
        let row =
            json!({ "id": "archery", "name": "Archery", "placed": 2, "goal": 0, "groups": 1 });
        let over = &answer["answer"]["measure"]["over"];
        assert_eq!(over, &json!({ "count": 2, "rows": [row] }), "{answer}");
    }

    /// CORE-6.21: movement between areas of camp is beside what needs a look, never in it. Dana leads
    /// Swim and Art in one period (CORE-6.20), and Bunk 1 goes from Lake to Field and back.
    #[test]
    fn core_6_21_movement_is_not_among_what_needs_a_look() {
        let block = |id: &str, from: &str, to: &str| json!({ "id": id, "name": id, "startTime": from, "endTime": to });
        let blocks = json!([
            block("b1", "09:00", "10:00"),
            block("b2", "10:00", "11:00"),
            block("b3", "11:00", "12:00")
        ]);
        let groups = json!([{ "id": "g1", "name": "Bunk 1" }, { "id": "g2", "name": "Bunk 2" }]);
        let days = json!([{ "dateValue": "2026-07-06", "blocks": blocks, "groups": groups,
                            "items": [{ "kind": "A", "id": "swim", "name": "Swim" },
                                      { "kind": "A", "id": "art", "name": "Art" }],
                            "rows": ["1,2,1", "2,,"] }]);
        let dana = json!([{ "staffMember": { "id": "dana", "name": "Dana" } }]);
        let request = json!({
            "call": "writeWhy",
            "camp": { "groups": groups, "timeBlocks": blocks, "days": days,
                      "locations": [{ "id": "pool", "name": "Pool", "area": "Lake" },
                                    { "id": "shed", "name": "Shed", "area": "Field" }],
                      "activities": [{ "id": "swim", "name": "Swim", "location": "pool", "leaders": dana },
                                     { "id": "art", "name": "Art", "location": "shed", "leaders": dana }] },
            "week": { "days": days },
            "given": { "locked": [] },
        });
        let answer: Value =
            serde_json::from_str(&crate::door::answer(&request.to_string())).unwrap();
        let measure = &answer["answer"]["measure"];
        let look = measure["look"].as_array().unwrap();
        let kinds: Vec<&Value> = look.iter().map(|l| &l["kind"]).collect();
        assert_eq!(kinds, ["leading"], "{answer}");
        let row = json!({ "key": "walks|g1", "kind": "walks", "groupId": "g1", "name": "Bunk 1",
                          "total": 2, "text": "Bunk 1: 2 changes of area. Monday: 2.",
                          "days": [{ "dateValue": "2026-07-06", "changes": 2 }] });
        assert_eq!(measure["movement"], json!([row]), "{answer}");
    }
}
