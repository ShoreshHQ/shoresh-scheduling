//! The week's measure (`measure.js` measureWeek; wiki decisions 38 and 41, CORE-6.4): what the
//! counter, its dropdown and the drawer all show, worked out once from the week checked so they
//! can never disagree: cells placed of the cells to fill, activities under their weekly goal and
//! over their limit, what needs a look, priorities met and spread across the week. Counts only:
//! reported, never chased.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Value, json};

use crate::canonical::js_number;
use crate::checks::{Cells, CheckModel, Checked, Placement, ShownDay, lowered};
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
    // The day of each session of a group's activity.
    let mut sessions: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for p in placements() {
        let days = sessions.entry(key(&p.group_id, &p.id)).or_default();
        days.push(p.d);
    }
    let again = || sessions.values().filter(|days| days.len() > 1);
    let mut out = Measure {
        checked,
        has_goals: acts.iter().any(|a| a.full_min > 0.0),
        has_limits: acts.iter().any(|a| a.max.is_some()),
        under: Vec::new(),
        over: Vec::new(),
        high: Met::default(),
        low: Met::default(),
        sessions: again().map(Vec::len).sum(),
        days: again()
            .map(|d| d.iter().collect::<BTreeSet<_>>().len())
            .sum(),
        by_activity: JsMap::new(),
    };
    let lowered = lowered(acts);
    for act in acts {
        let id = text(Some(&act.id));
        let count = |g: &str| sessions.get(&key(g, &id)).map_or(0.0, |d| float(d.len()));
        let total = |groups: &[&str]| groups.iter().map(|g| count(g)).fold(0.0, |a, b| a + b);
        let mut eligible = groups.clone();
        eligible.retain(|g| !m.not_for(&id, g));
        let min = lowered.get(&id).copied().unwrap_or(act.full_min);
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
            let (placed, past): (f64, BTreeSet<&str>) = if max == 0.0 {
                // Placed by hand only (LOCK-4.12): only the placements the check calls over.
                let past = |p: &&Placement| {
                    let dot = checked.dot(p);
                    p.id == id && dot.is_some_and(|d| d.rules.contains(&Rule::WeeklyMax))
                };
                let past = || placements().filter(past);
                (
                    float(past().count()),
                    past().map(|p| p.group_id.as_str()).collect(),
                )
            } else {
                let past: Vec<&str> = groups.iter().copied().filter(|g| count(g) > max).collect();
                (total(&past), past.into_iter().collect())
            };
            Row {
                act,
                placed,
                goal: max * float(past.len()),
                groups: past.len(),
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
    let walks = checked.walks.iter().map(|l| {
        let same = format!("walks|{}|{}", text(&l.date), text(&l.group));
        json!({ "key": format!("{same}|{}", l.changes), "same": same, "size": l.changes,
                "kind": "walks", "text": l.text, "groupId": l.group, "dateValue": l.date })
    });
    let spread = checked.still.spread.iter().map(|s| {
        let of = format!("spread|{}|{}", text(&s.group), text(&s.activity));
        let by_day = s.by_day.unwrap_or_default();
        json!({ "key": format!("{of}|{}|{by_day}", js_number(s.missing)),
                "same": format!("{of}|{by_day}"), "size": num(s.missing), "kind": "spread",
                "text": s.text, "groupId": s.group, "activityId": s.activity })
    });
    overlapping
        .chain(leading)
        .chain(walks)
        .chain(spread)
        .collect()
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
        json!({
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
        })
    }
}
