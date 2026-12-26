//! Step 8's floor (GEN-8.19 to 8.23, `weekFloor.js`): a full build is never emptier than the week
//! as it was imported. When the first build fills fewer cells than the imported week, a second
//! starts from it: what the director keeps stays, the imported week's activity goes into every
//! other cell where it is still allowed ([`seed`]), and the rest is filled as "fill the open cells"
//! fills it. [`floor`] runs the builds and keeps the fuller; [`imported`] compares the imported
//! week's frame and counts its cells.

mod imported;
mod seed;

use std::cmp::Ordering;

use serde_json::{Value, json};

use crate::checks::{Checked, ShownDay};
use crate::js::truthy;
use crate::read::Model;
use crate::setup::{list, read_days};
use crate::week_rules::Rule;
use crate::week_run::{Built, Run};
use crate::week_written::{locked_placements, write_days};

/// Which build was kept, once the imported week was fuller than the first.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Used {
    /// No second build was made.
    None,
    /// The first.
    First,
    /// The build from the imported week.
    Seeded,
}

/// GEN-8.20, 8.23: what the floor has to say.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reason {
    /// The imported week has another frame, so it wasn't compared.
    Frame,
    /// The week kept is still emptier than the imported one.
    Emptier,
}

impl Reason {
    /// The reason a code says. Any but "frame" is worded as emptier (`words.js` floorNote).
    pub fn read(code: &Value) -> Self {
        match code.as_str() {
            Some("frame") => Self::Frame,
            _ => Self::Emptier,
        }
    }

    /// Its code, which `words::floor_note` words.
    pub(crate) fn code(self) -> &'static str {
        match self {
            Self::Frame => "frame",
            Self::Emptier => "emptier",
        }
    }
}

/// GEN-8.23: what the floor found, carried on the answer.
#[derive(Debug)]
pub(crate) struct Found {
    /// The imported week's name as the camp has it, null when blank.
    pub(crate) name: Value,
    /// Its cells filled, where this week counts them; none when it wasn't compared.
    pub(crate) imported: Option<usize>,
    /// The kept week's cells filled.
    pub(crate) built: usize,
    pub(crate) used: Used,
    pub(crate) reason: Option<Reason>,
}

impl Found {
    /// As JSON, with this for its reason: the code (the step cases) or the sentence (the answer).
    pub(crate) fn json(&self, reason: impl Into<Value>) -> Value {
        let used = match self.used {
            Used::None => "none",
            Used::First => "first",
            Used::Seeded => "seeded",
        };
        json!({ "importedName": self.name, "imported": self.imported, "built": self.built,
                "used": used, "reason": reason.into() })
    }
}

/// The imported week's days this week is built over; none in "fill the open cells", which keeps
/// every filled cell already (GEN-8.19).
fn days_imported<'c>(camp: &'c Value, model: &Model) -> Vec<&'c Value> {
    if model.mode != "full" {
        return Vec::new();
    }
    let has_date = |day: &&Value| {
        let date = day.get("dateValue");
        truthy(date) && !model.replaced.iter().any(|r| Some(r) == date)
    };
    list(camp.get("imported")).iter().filter(has_date).collect()
}

/// Every build of a Generate: what the floor found, and the build kept, its last ties broken
/// (GEN-8.33).
pub(crate) fn floor(run: &mut Run, model: &Model) -> (Found, Built) {
    let (found, mut kept) = keep_fuller(run, model);
    run.break_ties(model, &mut kept);
    (found, kept)
}

/// GEN-8.19 to 8.23: what the floor found, and the build kept. With an
/// imported week to compare, the first build has the first half of the screen's bar and the build
/// from the imported week the second (GEN-8.22).
pub(crate) fn keep_fuller(run: &mut Run, model: &Model) -> (Found, Built) {
    run.tell_read(model);
    let imported = days_imported(run.camp, model);
    let share = if imported.is_empty() { 1.0 } else { 0.5 };
    let first = run.build_best(model, 0.0, share, None);
    let name = run.camp.get("importedName").filter(|v| truthy(Some(v)));
    let mut found = Found {
        name: name.cloned().unwrap_or_default(),
        imported: None,
        built: first.checked.cells.filled,
        used: Used::None,
        reason: None,
    };
    if imported.is_empty() {
        return (found, first);
    }
    let kept = weigh(run, model, &imported, first, &mut found);
    run.tell_done();
    (found, kept)
}

/// The first build against the imported week, and against the build from it when that week was
/// fuller: the one kept.
fn weigh(
    run: &mut Run,
    model: &Model,
    imported: &[&Value],
    first: Built,
    found: &mut Found,
) -> Built {
    let shown: Vec<ShownDay> = imported.iter().map(|day| ShownDay::read(day)).collect();
    if !imported::same_frame(&first.shown, &shown) {
        found.reason = Some(Reason::Frame);
        return first;
    }
    let checks = run.check_model(model, &first.state);
    let there = imported::filled(&checks, &first.shown, &shown);
    found.imported = Some(there);
    if there <= first.checked.cells.filled {
        return first;
    }
    let seeded = build_from(run, model, imported);
    let (used, kept) = if fuller(&seeded.checked, &first.checked) {
        (Used::Seeded, seeded)
    } else {
        (Used::First, first)
    };
    found.used = used;
    found.built = kept.checked.cells.filled;
    found.reason = (found.built < there).then_some(Reason::Emptier);
    kept
}

/// GEN-8.21: the build from the imported week. It is checked as the first build is: only the
/// director's cells count as kept, not the seeded ones it was given to keep.
fn build_from(run: &mut Run, model: &Model, imported: &[&Value]) -> Built {
    let start = seed::seed(model, &read_days(imported, &run.parts));
    run.charge(start.rule_checks);
    let days = write_days(model, &start);
    let seeded = Model {
        days: read_days(&days.iter().collect::<Vec<_>>(), &run.parts),
        mode: "fillOpen",
        ..model.clone()
    };
    let mut built = run.build_best(&seeded, 0.5, 0.5, Some("imported"));
    built.locked = locked_placements(model, &start);
    run.check(&mut built, model);
    built
}

/// The groups short of a weekly minimum, each once.
fn groups_short(c: &Checked) -> usize {
    let mut groups: Vec<&Value> = Vec::new();
    for s in &c.still.needed {
        if !groups.contains(&&s.group) {
            groups.push(&s.group);
        }
    }
    groups.len()
}

/// GEN-8.22: whether week a (the build from the imported week) is kept over b (the first build):
/// more cells filled; as many, fewer groups short of a weekly minimum, then fewer sessions short,
/// then fewer weekly-max bends; still a tie, the first is kept.
fn fuller(a: &Checked, b: &Checked) -> bool {
    let sessions = |c: &Checked| c.still.needed.iter().map(|s| s.missing).sum::<f64>();
    let over_max = |c: &Checked| {
        let rules = c.dots.iter().flat_map(|dot| &dot.rules);
        rules.filter(|r| **r == Rule::WeeklyMax).count()
    };
    let order = b
        .cells
        .filled
        .cmp(&a.cells.filled)
        .then_with(|| groups_short(a).cmp(&groups_short(b)))
        .then_with(|| sessions(a).total_cmp(&sessions(b)))
        .then_with(|| over_max(a).cmp(&over_max(b)));
    order == Ordering::Less
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::checks::{Cells, Dot, Short, Still};
    use crate::read::read_setup;
    use crate::week_invariants::floors::floor_camp;
    use crate::week_run::RUN_WORK;

    /// An empty week and the week as imported (its groups in another order): g3's swim at b0
    /// with the lake already full, two hikes one block long (hike runs two), an activity setup no
    /// longer has, g2's activity at a weekly max of 0, g2's arts at a hall g1's arts fills in an
    /// overlapping block, and g3's swim in a block it is away.
    pub(super) const CAMP: &str = r#"{"programId": "p", "weekId": "w", "mode": "full", "groups": [{"id": "g1", "name": "G1", "division": "jr"}, {"id": "g2", "name": "G2", "division": "sr"}, {"id": "g3", "name": "G3", "division": "jr", "availability": "MorningOnly"}], "timeBlocks": [{"id": "b0", "partOfDay": "Morning"}, {"id": "b1", "partOfDay": "Morning"}, {"id": "b2", "partOfDay": "Morning"}, {"id": "b3", "partOfDay": "Afternoon"}], "activities": [{"id": "swim", "name": "Swim", "location": "lake", "groupsAtOnce": 1, "timesPerWeekMin": 2, "timesPerWeekMax": 1, "sortOrder": 1}, {"id": "arts", "name": "Arts", "location": "hall", "groupsAtOnce": 3, "sameDivisionOnly": true, "sortOrder": 2}, {"id": "hike", "name": "Hike", "location": "trail", "length": 2, "groupsAtOnce": 2, "sortOrder": 3, "timesPerWeekMin": 1}, {"id": "zero", "name": "Zero", "timesPerWeekMax": 0, "sortOrder": 4}, {"id": "offy", "name": "Offy", "sortOrder": 5, "offTimes": [{"id": "o1", "activity": "offy", "timeBlock": "b0", "day": "Monday"}]}], "locations": [{"id": "lake", "groupsThatFit": 1}, {"id": "hall", "groupsThatFit": 1}, {"id": "trail", "groupsThatFit": 2}], "locks": [{"date": "2026-07-06", "groupId": "g1", "blockId": "b3"}], "days": [{"dateValue": "2026-07-06", "blocks": [{"id": "b0", "startTime": "09:00", "endTime": "10:00"}, {"id": "b1", "startTime": "10:00", "endTime": "11:00"}, {"id": "b2", "startTime": "10:30", "endTime": "11:30"}, {"id": "b3", "startTime": "13:00", "endTime": "14:00"}], "groups": [{"id": "g1", "name": "G1"}, {"id": "g2", "name": "G2"}, {"id": "g3", "name": "G3"}], "items": [{"kind": "A", "id": "swim", "name": "Swim"}, {"kind": "A", "id": "arts", "name": "Arts"}, {"kind": "A", "id": "hike", "name": "Hike"}, {"kind": "A", "id": "zero", "name": "Zero"}, {"kind": "A", "id": "offy", "name": "Offy"}, {"kind": "F", "id": "fx", "name": "Flag"}], "rows": ["", "", ""]}], "eligibilities": [{"id": "e1", "activity": "hike", "group": "g1"}], "imported": [{"dateValue": "2026-07-06", "blocks": [{"id": "b0", "startTime": "09:00", "endTime": "10:00"}, {"id": "b1", "startTime": "10:00", "endTime": "11:00"}, {"id": "b2", "startTime": "10:30", "endTime": "11:30"}, {"id": "b3", "startTime": "13:00", "endTime": "14:00"}], "groups": [{"id": "g3", "name": "G3"}, {"id": "g2", "name": "G2"}, {"id": "g1", "name": "G1"}], "items": [{"kind": "A", "id": "swim", "name": "Swim"}, {"kind": "A", "id": "hike", "name": "Hike"}, {"kind": "A", "id": "gone", "name": "Gone"}, {"kind": "A", "id": "zero", "name": "Zero"}, {"kind": "A", "id": "arts", "name": "Arts"}], "rows": ["1,2,3,1", "2,4,5,", "1,5,,"]}]}"#;

    fn checked(filled: usize, short: &[(&str, f64)], max_bends: usize) -> Checked {
        let needed = short.iter().map(|&(group, missing)| Short {
            group: Value::from(group),
            missing,
            ..Short::default()
        });
        Checked {
            dots: (0..max_bends).map(|_| dot(Rule::WeeklyMax)).collect(),
            still: Still {
                needed: needed.collect(),
                spread: Vec::new(),
            },
            cells: Cells {
                filled,
                total: filled,
            },
            ..Checked::default()
        }
    }

    fn dot(rule: Rule) -> Dot {
        Dot {
            key: String::new(),
            rules: vec![rule],
            reason: String::new(),
        }
    }

    /// GEN-8.22: more cells filled wins; as many, fewer groups short, then fewer sessions short,
    /// then fewer weekly-max bends, no other rule's; a tie keeps the first build.
    #[test]
    fn gen_8_22_fuller_breaks_each_tie_in_order() {
        let more_cells = checked(5, &[("g1", 9.0)], 9);
        let fewer_groups = checked(5, &[("g1", 5.0), ("g1", 1.0)], 9);
        let fewer_sessions = checked(5, &[("g1", 1.0)], 9);
        let fewer_bends = checked(5, &[("g1", 1.0)], 1);
        for (more, less) in [
            (more_cells, checked(4, &[], 0)),
            (fewer_groups, checked(5, &[("g1", 1.0), ("g2", 1.0)], 0)),
            (fewer_sessions, checked(5, &[("g2", 2.0)], 0)),
            (fewer_bends, checked(5, &[("g2", 1.0)], 2)),
        ] {
            assert!(fuller(&more, &less) && !fuller(&less, &more));
        }
        let first = checked(5, &[("g1", 1.0)], 2);
        let mut other_rule = checked(5, &[("g2", 1.0)], 2);
        other_rule.dots.push(dot(Rule::OnceADay));
        assert!(!fuller(&first, &other_rule) && !fuller(&other_rule, &first));
    }
    /// What decided between the first build and the one from the imported week, where that week
    /// was the fuller, and whether each was the stricter of its two (GEN-8.4).
    fn decided(camp: &Value) -> Option<[&'static str; 3]> {
        let model = read_setup(camp).ok()?;
        let imported = days_imported(camp, &model);
        let (found, kept) = floor(&mut Run::new(camp, RUN_WORK), &model);
        let there = found.imported.filter(|_| found.used != Used::None)?;
        // What the floor promises, whatever the builds are.
        assert_eq!(found.built, kept.checked.cells.filled);
        assert_eq!(found.reason.is_some(), found.built < there);
        let mut run = Run::new(camp, RUN_WORK);
        let first = run.build_best(&model, 0.0, 0.5, None);
        let seeded = build_from(&mut run, &model, &imported);
        let [a, b] = [&seeded, &first].map(|b| &b.checked);
        assert!(found.built == a.cells.filled.max(b.cells.filled));
        let sessions = |c: &Checked| c.still.needed.iter().map(|s| s.missing).sum::<f64>();
        let by = match a.cells.filled.cmp(&b.cells.filled) {
            Ordering::Greater => "more cells",
            Ordering::Less => "fewer cells",
            Ordering::Equal if groups_short(a) != groups_short(b) => "groups short",
            Ordering::Equal if sessions(a).total_cmp(&sessions(b)).is_ne() => "sessions short",
            Ordering::Equal if fuller(a, b) || fuller(b, a) => "weekly max",
            Ordering::Equal => "a tie",
        };
        assert!(by != "a tie" || found.used == Used::First);
        let strict = |b: &Built, yes, no| if b.state.lenient_repair { no } else { yes };
        Some([
            by,
            strict(&first, "first: stricter kept", "first: lenient kept"),
            strict(&seeded, "imported: stricter kept", "imported: lenient kept"),
        ])
    }

    /// GEN-8.22: random camps reach every way the choice is made, and the week kept is never
    /// emptier than the other build. Few camps keep the stricter build: two that do come last.
    #[test]
    fn gen_8_22_random_camps_decide_every_way() {
        let mut seen = std::collections::BTreeMap::new();
        for seed in (1..=2000).chain([4581, 7233]) {
            for what in decided(&floor_camp(seed)).into_iter().flatten() {
                *seen.entry(what).or_insert(0) += 1;
            }
        }
        println!("{seen:#?}");
        assert_eq!(seen.len(), 10, "{seen:?}");
    }
}
