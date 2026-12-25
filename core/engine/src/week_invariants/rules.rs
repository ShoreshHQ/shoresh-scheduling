//! What every built week must be, whatever the camp and however much work the run may do, read from
//! the protocol rather than from another build: [`hold`] finds the first rule a camp's Generate
//! breaks.

use std::collections::BTreeSet;

use serde_json::{Value, json};

use crate::at_camp::at_camp;
use crate::checks::{Dot, Placement, ShownDay};
use crate::js::text;
use crate::progress::{Listener, Points};
use crate::read::{Model, read_setup};
use crate::steps;
use crate::week::run_generate;
use crate::week_floor::{Reason, Used, floor};
use crate::week_options::allowed;
use crate::week_rules::{OpenWhy, Rule};
use crate::week_run::{self, Built, Run, Through};
use crate::week_state::WeekState;

/// What a rule says when it is broken.
type Broken = Result<(), String>;

fn holds(it: bool, what: impl FnOnce() -> String) -> Broken {
    if it { Ok(()) } else { Err(what()) }
}

/// Every rule here on one camp's Generate with this much work: the answer, or the first broken.
pub(super) fn hold(camp: &Value, work: u64) -> Result<Value, String> {
    let answer = crate::week::generate_within(camp, work);
    let Ok(model) = read_setup(camp) else {
        // GEN-1.11: a setup that can't be built says why, and builds nothing.
        let said = answer["error"].as_str().is_some_and(|e| !e.is_empty());
        holds(answer["ok"] == false && said, || {
            "stopped, saying nothing".into()
        })?;
        return Ok(answer);
    };
    // The same camp again gets the same week, heard by a screen as it is built or not.
    let nobody = Listener {
        at: |_| false,
        now: |_| {},
    };
    let heard = run_generate(camp, work, Some(Points::heard_by(nobody)));
    holds(answer == heard, || "the same camp built two weeks".into())?;
    let mut run = Run::new(camp, work);
    run.points = Some(Points::default());
    let (found, built) = floor(&mut run, &model);
    let days = answer["days"].as_array().unwrap();
    holds(built.days.iter().all(|day| days.contains(day)), || {
        "the same camp got two weeks".into()
    })?;
    // GEN-8.19, 8.20, 8.23: it says the week is emptier exactly when it is.
    let emptier = found.imported.is_some_and(|there| found.built < there);
    holds(emptier == (found.reason == Some(Reason::Emptier)), || {
        format!("the floor's reason: {found:?}")
    })?;
    holds(found.built == built.checked.cells.filled, || {
        format!("the floor's count: {found:?}")
    })?;
    holds(found.imported.is_some() || found.used == Used::None, || {
        format!("a second build from a week not compared: {found:?}")
    })?;
    bar(&run.points.unwrap_or_default().out, &model)?;
    if own_ids(camp) {
        // The stricter build is made only after one that left a cell for never-blank (GEN-8.4).
        if taken_back(&model, work, false)?.left_for_never_blank {
            taken_back(&model, work, true)?;
        }
        nothing_fits_an_open_cell(&built)?;
        let week = Week::of(camp, &model, &built);
        week.keeps_the_directors()?;
        if whole_groups(camp) {
            week.breaks_no_limit()?;
        }
        week.says_why_of_each_open_cell(&answer)?;
    }
    Ok(answer)
}

/// Whether each group, time block and activity has an id of its own, and none a "|", nor any place:
/// only then is it plain which cell, and which place then, is whose. (A key two share counts for
/// both, as in JavaScript.)
fn own_ids(camp: &Value) -> bool {
    let own = |list: &Value| {
        let list = list.as_array().unwrap();
        let ids: Vec<String> = list.iter().map(|x| text(x.get("id"))).collect();
        let plain = ids
            .iter()
            .all(|id| !id.is_empty() && !id.contains('|') && id != "undefined");
        let given = list.iter().all(|x| !x["id"].is_null());
        given && plain && ids.iter().collect::<BTreeSet<_>>().len() == ids.len()
    };
    let days = camp["days"].as_array().unwrap();
    let dates: BTreeSet<String> = days.iter().map(|d| text(d.get("dateValue"))).collect();
    let mut places = camp["locations"].as_array().into_iter().flatten();
    dates.len() == days.len()
        && !places.any(|l| text(l.get("id")).contains('|'))
        && own(&camp["groups"])
        && own(&camp["activities"])
        && days.iter().all(|d| own(&d["groups"]) && own(&d["blocks"]))
}

/// Whether other programs send whole groups only. A sent half counts as room for a whole one, here
/// and in JavaScript, and no camp sends one.
fn whole_groups(camp: &Value) -> bool {
    let others = camp["otherPrograms"].as_array().into_iter().flatten();
    others
        .filter_map(|o| o["groups"].as_f64())
        .all(|n| n.fract() == 0.0)
}

/// What each cell holds and what the ledgers count of it, whatever order it was put there in.
fn ledgers(st: &WeekState) -> Value {
    let state = steps::state(st, Through::Place);
    let of = |ledger: &str| -> Vec<String> {
        let rows = state[ledger].as_array().unwrap().iter();
        let left = rows.filter(|row| row[1].as_array().is_none_or(|l| !l.is_empty()));
        let mut rows: Vec<String> = left.map(Value::to_string).collect();
        rows.sort();
        rows
    };
    [
        "assigned",
        "spanTails",
        "usageCount",
        "dailyUsage",
        "placeUsage",
        "activityUsers",
    ]
    .map(of)
    .to_vec()
    .into()
}

/// A build's ledgers agree with its cells after every step: with everything the build placed taken
/// out again, they are as step 2 left them, and its count of empty cells is the cells empty.
fn taken_back(model: &Model, work: u64, strict: bool) -> Result<WeekState, String> {
    let (mut fixed, mut broken) = (Value::Null, Ok(()));
    let st = week_run::build(model, work, strict, None, &mut |step, st| {
        if step == Through::Fixed {
            fixed = ledgers(st);
        }
        if broken.is_err() {
            return;
        }
        let mut bare = st.clone();
        for (k, &a) in st.assigned.iter() {
            if !st.kept_keys.has(k) && !st.span_tails.has(k) {
                let cut = st.board.cut(k);
                bare.unplace(a, cut.group, cut.period);
            }
        }
        let open = st.open_slots.iter();
        let empty = open.filter(|s| !st.assigned.has(s.cell)).count();
        let told = || format!("step {}: the ledgers and the cells disagree", step.name());
        let agree = ledgers(&bare) == fixed && i64::try_from(empty) == Ok(st.empty_cells);
        broken = holds(agree, told);
    });
    broken.map(|()| st)
}

/// GEN-7.8, 9.6: a cell said to be Open because nothing may go there has nothing that may.
fn nothing_fits_an_open_cell(built: &Built) -> Broken {
    let mut st: WeekState = built.state.clone();
    for c in &built.state.search.open_cells {
        match c.why {
            OpenWhy::Trade | OpenWhy::MinCost | OpenWhy::Searched | OpenWhy::Budget => continue,
            OpenWhy::Overlap
            | OpenWhy::Length
            | OpenWhy::OffTime
            | OpenWhy::Full
            | OpenWhy::NoneFor => {}
        }
        let cut = st.board.cut(c.cell);
        for a in st.board.eligible(cut.group).to_vec() {
            let fits = allowed(&mut st, a, cut.group, cut.period).is_some();
            holds(!fits, || {
                let cell = st.board.cell_text(c.cell);
                format!(
                    "{cell} is Open ({}), and {} fits it",
                    c.why.code(),
                    st.board.act_text(a)
                )
            })?;
        }
    }
    Ok(())
}

/// The screen's bar starts at 0, never goes back and ends at 1, and each day it names is a day of
/// the week, by its date.
fn bar(points: &[Value], model: &Model) -> Broken {
    let at: Vec<f64> = points.iter().map(|p| p[0].as_f64().unwrap()).collect();
    let ends = (at.first().copied(), at.last().copied());
    holds(ends == (Some(0.0), Some(1.0)), || {
        format!("the bar runs {ends:?}")
    })?;
    holds(at.windows(2).all(|w| w[0] <= w[1]), || {
        "the bar goes back".into()
    })?;
    for now in points.iter().map(|p| &p[1]) {
        for (day, date) in [("dayIndex", "date"), ("toDayIndex", "toDate")] {
            if let Some(d) = now[day].as_u64() {
                let is = &model.days[usize::try_from(d).unwrap()].date;
                holds(now[date] == *is, || {
                    format!("{day} {d} is said to be {}", now[date])
                })?;
            }
        }
    }
    Ok(())
}

/// A finished week beside the camp it was built for.
struct Week<'a> {
    camp: &'a Value,
    model: &'a Model,
    built: &'a Built,
    /// The days it was built from, as they came.
    before: Vec<ShownDay>,
    /// Each locked cell, as date, group and block.
    locks: BTreeSet<[String; 3]>,
}

impl<'a> Week<'a> {
    fn of(camp: &'a Value, model: &'a Model, built: &'a Built) -> Self {
        let days = camp["days"].as_array().unwrap();
        let locks = camp["locks"].as_array().into_iter().flatten();
        Self {
            camp,
            model,
            built,
            before: model
                .days
                .iter()
                .map(|day| {
                    ShownDay::read(days.iter().find(|d| d["dateValue"] == day.date).unwrap())
                })
                .collect(),
            locks: locks
                .map(|l| ["date", "groupId", "blockId"].map(|of| text(l.get(of))))
                .collect(),
        }
    }

    fn locked(&self, day: &ShownDay, group: &str, b: usize) -> bool {
        let cell = [day.date.as_str(), group, day.block_id(b)].map(str::to_owned);
        self.locks.contains(&cell)
    }

    fn in_setup(&self, group: &str) -> bool {
        let groups = self.camp["groups"].as_array().unwrap();
        groups.iter().any(|g| text(g.get("id")) == group)
    }

    /// GEN-2.1 to 2.4, 2.9: whether what starts at this cell of the week as it came is the
    /// director's: anything but an activity; in "fill the open cells" everything; and an activity
    /// with a lock on any of its cells, or of a group setup no longer has.
    fn is_directors(&self, day: &ShownDay, group: &str, row: &[String], b: usize) -> bool {
        let tail = format!("^{}", row[b]);
        let length = 1 + row[b + 1..].iter().take_while(|s| **s == tail).count();
        !row[b].starts_with("A:")
            || self.camp["mode"] == "fillOpen"
            || !self.in_setup(group)
            || (b..b + length).any(|b| self.locked(day, group, b))
    }

    /// GEN-2.x, 8.21: what the director keeps is where it was in the week kept, whichever build
    /// that is; a cell locked Open is Open.
    fn keeps_the_directors(&self) -> Broken {
        for (was, is) in self.before.iter().zip(&self.built.shown) {
            for (g, (group, row)) in was.groups.iter().zip(&was.slots).enumerate() {
                let mut directors = false;
                for (b, slot) in row.iter().enumerate().take(was.blocks.len()) {
                    if slot.is_empty() {
                        directors = self.in_setup(&group.id) && self.locked(was, &group.id, b);
                    } else if !slot.starts_with('^') {
                        directors = self.is_directors(was, &group.id, row, b);
                    }
                    holds(!directors || is.slots[g][b] == *slot, || {
                        let (cell, now) = (was.block_id(b), &is.slots[g][b]);
                        format!("{} {} {cell}: {slot:?} became {now:?}", was.date, group.id)
                    })?;
                }
            }
        }
        Ok(())
    }

    /// GEN-3.x, 7.1: an activity the build placed bends no limit but the weekly maximum.
    fn breaks_no_limit(&self) -> Broken {
        let built = &self.built.checked;
        for Dot { key, rules, .. } in &built.dots {
            let p = built.placements.iter().find(|p| p.key == *key).unwrap();
            let bent: Vec<_> = rules.iter().filter(|r| **r != Rule::WeeklyMax).collect();
            holds(
                !p.is_activity() || bent.is_empty() || self.was_there(p),
                || format!("{key} ({}) bends {bent:?}", p.id),
            )?;
        }
        Ok(())
    }

    /// Whether a placement of the finished week is one the director kept.
    fn was_there(&self, p: &Placement) -> bool {
        let day = &self.before[p.d];
        let row = &day.slots[day.row_of(&p.group_id).unwrap()];
        row[p.first] == p.identity() && self.is_directors(day, &p.group_id, row, p.first)
    }

    /// GEN-9.6: the answer lists each cell left Open that the build could have filled (at camp, not
    /// locked, of a group in setup), once, with its reason; and no other.
    fn says_why_of_each_open_cell(&self, answer: &Value) -> Broken {
        let mut open = Vec::new();
        for (day, is) in self.model.days.iter().zip(&self.built.shown) {
            for (group, row) in is.groups.iter().zip(&is.slots) {
                let Some(own) = self.model.groups.get(&group.id_value) else {
                    continue;
                };
                for (b, block) in day.blocks.iter().enumerate() {
                    if row.get(b).is_none_or(String::is_empty)
                        && !self.locked(is, &group.id, b)
                        && at_camp(own.availability.as_str(), block.part_of_day.as_str())
                    {
                        open.push(json!([is.date, group.id, is.block_id(b)]).to_string());
                    }
                }
            }
        }
        let said = answer["openCells"].as_array().unwrap();
        let worded = said
            .iter()
            .all(|c| c["reason"].as_str().is_some_and(|r| !r.is_empty()));
        holds(worded, || "an Open cell with no reason".into())?;
        let mut said: Vec<String> = said
            .iter()
            .map(|c| json!([c["date"], c["groupId"], c["blockId"]]).to_string())
            .collect();
        open.sort();
        said.sort();
        holds(open == said, || format!("Open {open:?}, said of {said:?}"))
    }
}
