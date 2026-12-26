//! Running a Generate (`week.js` scheduleWeekSteps, `engine.js` generateWeekSteps): one build,
//! step by step ([`build`]), and a run of them ([`Run`]), which shares the run's work out among its
//! builds (GEN-8.8), checks each finished week, and keeps the better of a lenient build and a
//! stricter one (GEN-8.4). Which builds a Generate makes is step 8's floor's ([`crate::week_floor`]).

use serde_json::Value;

use crate::checks::{CheckModel, Checked, ShownDay, check_week};
use crate::js::JsMap;
use crate::progress::{Bar, Points, Watch, share};
use crate::read::Model;
use crate::setup::read_parts_of_day;
use crate::terms::Terms;
use crate::week_fixed::read_grid;
use crate::week_never_blank::run_never_blank;
use crate::week_options::{draw_tie_keys, read_early_goals};
use crate::week_place::place_by_priority;
use crate::week_repair::{run_repairs, start_repairs};
use crate::week_search::{explain_open, search_week};
use crate::week_state::WeekState;
use crate::week_ties::break_last_ties;
use crate::week_written::{locked_placements, write_days};
use crate::why::check_model;

/// A protocol step of a build, in the order a build runs them.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Through {
    /// Step 2, lay down what's fixed.
    Fixed,
    /// Step 3, each cell's options.
    Options,
    /// Steps 4 to 6, place by priority, then top up.
    Place,
    /// Step 8, part 1 (8.1-8.8): the desktop's three repairs.
    Repair,
    /// Step 7, never blank.
    NeverBlank,
    /// Step 8, part 2 (8.10-8.18), with the moves between days (8.24-8.32): the search.
    Search,
}

/// GEN-8.8: the most work one Generate may do, over every build it makes (`engine.js` RUN_WORK):
/// rule checks plus cells the search looked at. The first build may use all of it.
pub const RUN_WORK: u64 = 40_000_000;

/// One build (`week.js` scheduleWeekSteps), each step's ledgers told to `told` as it is done.
/// run_work_left: the run's work still allowed (GEN-8.8); strict: without the minimum repair's
/// leniency (GEN-8.4).
/// watch: hears each pause, for the screen (`progress.rs`); the build is the same either
/// way. The bar's parts are `week.js`'s (`share`), worked out as it works them.
pub fn build(
    model: &Model,
    run_work_left: u64,
    strict: bool,
    watch: Option<Watch>,
    told: &mut dyn FnMut(Through, &WeekState),
) -> WeekState {
    let mut st = WeekState::new(model);
    st.lenient_repair = !strict;
    st.run_work_left = Some(run_work_left);
    st.watch = watch.map(Box::new);

    st.pause();
    read_grid(&mut st);
    told(Through::Fixed, &st);

    // Step 3 (`week.js`): the tie keys, the repairs' budgets (read by step 8), the early goals.
    draw_tie_keys(&mut st);
    start_repairs(&mut st);
    read_early_goals(&mut st);
    told(Through::Options, &st);

    st.pause();
    st.pass(0.0, share::ROUNDS);
    place_by_priority(&mut st);
    told(Through::Place, &st);

    st.bar_at(share::ROUNDS);
    st.pause();
    let at = run_repairs(&mut st, share::ROUNDS);
    told(Through::Repair, &st);

    st.bar_at(at);
    run_never_blank(&mut st);
    told(Through::NeverBlank, &st);

    st.pass(at + share::NEVER_BLANK, share::SEARCH);
    search_week(&mut st);
    explain_open(&mut st);
    told(Through::Search, &st);
    st
}

/// A finished build: its ledgers, its week written out, and that week read back and checked.
pub(crate) struct Built {
    pub(crate) state: WeekState,
    pub(crate) days: Vec<Value>,
    pub(crate) shown: Vec<ShownDay>,
    pub(crate) checked: Checked,
    /// The director's own placements, as the checks key them ([`locked_placements`]).
    pub(crate) locked: Vec<String>,
}

/// Who a run tells of each step: the build's number from 1, the step, the ledgers after it.
pub(crate) type Told<'a> = &'a mut dyn FnMut(u64, Through, &WeekState);

/// A Generate's run (`engine.js` generateWeekSteps): every build it makes, the work they share, and
/// whoever is told of them.
pub(crate) struct Run<'a> {
    pub(crate) camp: &'a Value,
    /// Each time block's part of day.
    pub(crate) parts: JsMap<Value>,
    /// The camp's words, for the checks.
    pub(crate) terms: Terms,
    /// The most work the run may do (GEN-8.8).
    run_work: u64,
    /// The run's work so far, over every build and the seeding (GEN-8.8).
    work_used: u64,
    builds: u64,
    /// The run's rule checks, over every build and the seeding (`engine.js` ruleChecks).
    pub(crate) rule_checks: u64,
    /// Told each build's ledgers after each of its steps, with the build's number from 1.
    pub(crate) told: Option<Told<'a>>,
    /// What the screen is told as the run goes (`progress.rs`), when it is watched.
    pub(crate) points: Option<Points>,
}

impl<'a> Run<'a> {
    /// A Generate's run on a camp, nothing built yet.
    pub(crate) fn new(camp: &'a Value, run_work: u64) -> Self {
        Run {
            camp,
            parts: read_parts_of_day(camp.get("timeBlocks")),
            terms: Terms::new(camp.get("campWords")),
            run_work,
            work_used: 0,
            builds: 0,
            rule_checks: 0,
            told: None,
            points: None,
        }
    }

    /// Tells the screen that setup is read: the run's first pause.
    pub(crate) fn tell_read(&mut self, model: &Model) {
        if let Some(p) = self.points.as_mut() {
            p.read(model);
        }
    }

    /// Tells the screen that every build is done, with the bar at its end.
    pub(crate) fn tell_done(&mut self) {
        if let Some(p) = self.points.as_mut() {
            p.push(1.0);
        }
    }

    /// Counts rule checks made toward the run's work (GEN-8.8).
    pub(crate) fn charge(&mut self, rule_checks: u64) {
        self.work_used += rule_checks;
        self.rule_checks += rule_checks;
    }

    /// One build. `again`: what a second build is said to be, before it starts.
    fn build(
        &mut self,
        model: &Model,
        strict: bool,
        bar: Bar,
        again: Option<&'static str>,
    ) -> Built {
        let watch = self.points.take().map(|mut p| {
            if let Some(code) = again {
                p.again(code, bar.from);
            }
            p.start(bar);
            Watch::after(p)
        });
        self.builds += 1;
        let n = self.builds;
        let told = &mut self.told;
        // JS may give a negative limit; every limit is read as `work >= limit` with work never
        // negative, so 0 stops at the same place.
        let left = self.run_work.saturating_sub(self.work_used);
        let mut st = build(model, left, strict, watch, &mut |step, st| {
            if let Some(told) = told {
                told(n, step, st);
            }
        });
        self.points = st.watch.take().map(|w| {
            let mut p = w.into_points();
            p.done(st.left_for_never_blank);
            p
        });
        self.charge(st.rule_checks);
        self.work_used += st.looks_used;
        let days = write_days(model, &st);
        let shown: Vec<ShownDay> = days.iter().map(ShownDay::read).collect();
        let mut built = Built {
            locked: locked_placements(model, &st),
            state: st,
            days,
            shown,
            checked: Checked::default(),
        };
        self.check(&mut built, model);
        built
    }

    /// GEN-8.33: the last tie-breaks, on the week kept; `model` is the one it is checked with.
    pub(crate) fn break_ties(&mut self, model: &Model, kept: &mut Built) {
        let before = kept.state.rule_checks;
        if break_last_ties(&mut kept.state) {
            kept.days = write_days(&kept.state.model, &kept.state);
            kept.shown = kept.days.iter().map(ShownDay::read).collect();
            self.check(kept, model);
        }
        self.rule_checks += kept.state.rule_checks - before;
    }

    /// What a week is checked with: the activities `st` kept are the director's.
    pub(crate) fn check_model<'m>(&self, model: &'m Model, st: &WeekState) -> CheckModel<'m> {
        check_model(self.camp, model, &self.parts, locked_placements(model, st))
    }

    /// Checks a written week (`checks.js` checkWeek on `engine.js` checkModel).
    pub(crate) fn check(&self, built: &mut Built, model: &Model) {
        let with = check_model(self.camp, model, &self.parts, built.locked.clone());
        built.checked = check_week(&built.shown, &with, &self.terms);
    }

    /// One build, and when the minimum repair left a cell for never-blank, the same again without
    /// that leniency: the week kept is the one no worse (GEN-8.4, buildBest). They fill the bar
    /// from `from` by `share`: the first build half of it, or all when it turns out the only one.
    pub(crate) fn build_best(
        &mut self,
        model: &Model,
        from: f64,
        share: f64,
        again: Option<&'static str>,
    ) -> Built {
        let half = share / 2.0;
        let bar = Bar {
            from,
            share: half,
            alone_to: Some(from + share),
        };
        let first = self.build(model, false, bar, again);
        if !first.state.left_for_never_blank {
            return first;
        }
        let bar = Bar {
            from: from + half,
            share: half,
            alone_to: None,
        };
        let strict = self.build(model, true, bar, Some("again"));
        if worse(&first.checked, &strict.checked) {
            strict
        } else {
            first
        }
    }
}

/// GEN-8.4, 8.5: whether week a is worse than b: more lines still needed, or as many and more
/// bends.
fn worse(a: &Checked, b: &Checked) -> bool {
    let bends = |c: &Checked| c.dots.iter().map(|dot| dot.rules.len()).sum::<usize>();
    (a.still.needed.len(), bends(a)) > (b.still.needed.len(), bends(b))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::checks::{Dot, Short, Still};
    use crate::week_rules::Rule;

    /// GEN-8.4: more lines still needed is worse; as many, more bends of any rule.
    #[test]
    fn gen_8_4_worse_weighs_lines_then_bends() {
        let week = |lines: usize, rules: Vec<Rule>| Checked {
            dots: vec![Dot {
                key: "x".into(),
                rules,
                reason: String::new(),
            }],
            still: Still {
                needed: vec![Short::default(); lines],
                spread: Vec::new(),
            },
            ..Checked::default()
        };
        let (two, one) = ([Rule::WeeklyMax, Rule::OnceADay], [Rule::WeeklyMax]);
        assert!(worse(&week(2, vec![]), &week(1, two.to_vec())));
        assert!(!worse(&week(1, two.to_vec()), &week(2, vec![])));
        assert!(worse(&week(1, two.to_vec()), &week(1, one.to_vec())));
        assert!(!worse(&week(1, one.to_vec()), &week(1, one.to_vec())));
    }
}
