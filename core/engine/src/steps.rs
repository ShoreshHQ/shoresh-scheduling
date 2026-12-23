//! The build's protocol steps as the rulebook's step cases hold them (`rulebook/js/steps.js`
//! ledgerState): step 2, lay down what's fixed, step 3, each cell's options, steps 4 to 6,
//! place by priority, and step 8's first part (8.1-8.8), the desktop's three repairs, step 7,
//! never blank, and step 8's second part (8.10-8.18, with the moves between days, 8.24-8.32), the
//! search, each answered with the build's ledgers as they stand after it.

use serde_json::{Map, Value, json};

use crate::checks::{Checked, ShownDay, check_week};
use crate::grid::identity;
use crate::js::{JsMap, num, truthy};
use crate::progress::{Points, share};
use crate::read::{Model, read_setup, split_replaced};
use crate::setup::{list, read_days, read_parts_of_day};
use crate::terms::Terms;
use crate::week_fixed::read_grid;
use crate::week_floor::{
    filled, fuller, imported_filled, locked_placements, same_frame, seed_from_import, worse,
    write_days,
};
use crate::week_never_blank::run_never_blank;
use crate::week_options::{draw_tie_keys, read_early_goals, tie_of};
use crate::week_place::place_by_priority;
use crate::week_repair::{run_repairs, start_repairs};
use crate::week_search::{explain_open, search_week};
use crate::week_state::{Board, Cell, Id, Kept, Ledger, Occupant, Slot, User, WeekState};
use crate::why::check_model;

/// How far a build is taken: through step 2, or on through step 3.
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

/// Every protocol step, in the order a build runs them, with the step case's name for each.
const BUILD_STEPS: [(Through, &str); 7] = [
    (Through::Fixed, "2"),
    (Through::Options, "3"),
    (Through::Place, "4-6"),
    (Through::Repair, "8.1-8.8"),
    (Through::NeverBlank, "7"),
    (Through::Search, "8.10-8.18"),
    (Through::Search, ""),
];

/// One build (`week.js` scheduleWeekSteps), each step's ledgers told to `told` as it is done.
/// run_work_left: the run's work still allowed (GEN-8.8); strict: without the minimum repair's
/// leniency (GEN-8.4).
/// watched: each pause written down for the screen (`progress.rs`); the build is the same either
/// way. The bar's parts are `week.js`'s (`share`), worked out as it works them.
pub fn build(
    model: &Model,
    run_work_left: u64,
    strict: bool,
    watched: bool,
    told: &mut dyn FnMut(&'static str, &WeekState),
) -> WeekState {
    let mut st = WeekState::new(model);
    st.lenient_repair = !strict;
    st.run_work_left = Some(run_work_left);
    if watched {
        st.watch = Some(Box::default());
    }
    // Where the bar is (`week.js` at).
    let mut at = 0.0;
    for (through, name) in BUILD_STEPS {
        if name.is_empty() {
            break;
        }
        match through {
            Through::Fixed => {
                st.pause();
                read_grid(&mut st);
            }
            Through::Options => {
                // Step 3 (`week.js`): the tie keys, the repairs' budgets (read by step 8), the
                // early goals.
                draw_tie_keys(&mut st);
                start_repairs(&mut st);
                read_early_goals(&mut st);
            }
            Through::Place => {
                st.pause();
                st.pass(0.0, share::ROUNDS);
                place_by_priority(&mut st);
            }
            Through::Repair => {
                at = share::ROUNDS;
                st.bar_at(at);
                st.pause();
                at = run_repairs(&mut st, at);
            }
            Through::NeverBlank => {
                st.bar_at(at);
                run_never_blank(&mut st);
                at += share::NEVER_BLANK;
            }
            Through::Search => {
                st.pass(at, share::SEARCH);
                search_week(&mut st);
                explain_open(&mut st);
            }
        }
        told(name, &st);
    }
    st
}

/// The step's kind by the step case's name.
fn through_of(name: &str) -> Through {
    BUILD_STEPS
        .iter()
        .find(|(_, n)| *n == name)
        .map_or(Through::Search, |(t, _)| *t)
}

/// A finished build: its ledgers, its week written out, and that week checked.
pub(crate) struct Built {
    pub(crate) state: WeekState,
    pub(crate) built: Vec<Value>,
    pub(crate) checked: Checked,
}

/// A Generate's run (`engine.js` generateWeekSteps), writing down each step as the rulebook's
/// step cases hold it: [{ step, build, state }].
pub(crate) struct Run<'a> {
    camp: &'a Value,
    parts: JsMap<Value>,
    /// The camp's words, for the checks.
    terms: Terms,
    /// The most work the run may do (GEN-8.8).
    run_work: u64,
    /// The run's work so far, over every build (GEN-8.8).
    work_used: u64,
    builds: u64,
    /// The run's rule checks, over every build and the seeding (`engine.js` ruleChecks).
    pub(crate) rule_checks: u64,
    /// Whether each step's ledgers are written down (the step cases), or only the week built.
    record: bool,
    out: Vec<Value>,
    /// What the screen is told as the run goes (`progress.rs`), when it is watched.
    pub(crate) points: Option<Points>,
}

/// A build's part of the screen's bar (`engine.js` build): it fills from `from` by `share`;
/// `once`, it may be the only build in its part, and then runs on to `end`; `code`, a second
/// build, said first.
#[derive(Clone, Copy)]
struct Bar {
    from: f64,
    share: f64,
    once: bool,
    end: f64,
    code: Option<&'static str>,
}

impl Run<'_> {
    fn build(&mut self, model: &Model, strict: bool, bar: Bar) -> Built {
        if let (Some(p), Some(code)) = (self.points.as_mut(), bar.code) {
            p.again(code, bar.from);
        }
        self.builds += 1;
        let n = self.builds;
        let out = &mut self.out;
        let record = self.record;
        // JS may give a negative limit; every limit is read as `work >= limit` with work never
        // negative, so 0 stops at the same place.
        let left = self.run_work.saturating_sub(self.work_used);
        let watched = self.points.is_some();
        let mut state = build(model, left, strict, watched, &mut |name, st| {
            if !record {
                return;
            }
            out.push(json!({ "step": name, "build": n, "state": state(st, through_of(name)) }));
        });
        if let Some(p) = self.points.as_mut() {
            let pauses = state.take_pauses();
            p.build(
                &pauses,
                (bar.from, bar.share, bar.end),
                bar.once,
                state.left_for_never_blank,
            );
        }
        self.work_used += state.rule_checks + state.looks_used;
        self.rule_checks += state.rule_checks;
        let built = write_days(model, &state);
        let checked = self.check(&built, model, &state);
        Built {
            state,
            built,
            checked,
        }
    }

    /// A written week checked (`checks.js` checkWeek on `engine.js` checkModel): state's kept
    /// activities are the director's.
    pub(crate) fn check(&self, built: &[Value], model: &Model, state: &WeekState) -> Checked {
        let days: Vec<ShownDay> = built.iter().map(ShownDay::read).collect();
        let cx = check_model(
            self.camp,
            model,
            &self.parts,
            locked_placements(model, state),
        );
        check_week(&days, &cx, &self.terms)
    }

    /// One build, and when the minimum repair left a cell for never-blank, the same again without
    /// that leniency: the week kept is the one no worse (GEN-8.4, buildBest).
    /// `from`, `share`, `once`, `code`: the bar, as `buildBest` is given it; the first build has
    /// the first half of it, the stricter one the second.
    fn build_best(
        &mut self,
        model: &Model,
        from: f64,
        share: f64,
        once: bool,
        code: Option<&'static str>,
    ) -> Built {
        let half = Bar {
            from,
            share: share / 2.0,
            once,
            end: from + share,
            code,
        };
        let first = self.build(model, false, half);
        if !first.state.left_for_never_blank {
            return first;
        }
        let again = Bar {
            from: from + share / 2.0,
            share: share / 2.0,
            once: false,
            end: 1.0,
            code: Some("again"),
        };
        let strict = self.build(model, true, again);
        if worse(&first.checked, &strict.checked) {
            strict
        } else {
            first
        }
    }
}

/// GEN-8.19 to 8.23: the floor's step state (`engine.js`): the imported week's count, the first
/// build's or the kept build's, which was kept, and why a reason is said, as codes.
pub(crate) fn floor(run: &mut Run, model: &Model) -> (Value, Built) {
    if let Some(p) = run.points.as_mut() {
        p.dates = model.days.iter().map(|d| d.date.clone()).collect();
        p.read();
    }
    let (found, built, floor_share) = weigh(run, model);
    // With an imported week to compare, the bar ends at 1 once the floor is weighed.
    if floor_share > 0.0
        && let Some(p) = run.points.as_mut()
    {
        p.push(1.0);
    }
    (found, built)
}

/// [`floor`]'s weighing, with the floor's part of the bar: with an imported week to compare, the
/// first build has the first half and the build from the imported week the second (GEN-8.22).
fn weigh(run: &mut Run, model: &Model) -> (Value, Built, f64) {
    let camp = run.camp;
    let (to_build, _) = split_replaced(camp);
    let imported: Vec<&Value> = list(camp.get("imported"))
        .iter()
        .filter(|d| {
            truthy(Some(d))
                && truthy(d.get("dateValue"))
                && !model.replaced.iter().any(|r| Some(r) == d.get("dateValue"))
        })
        .collect();
    let name = camp
        .get("importedName")
        .filter(|v| truthy(Some(v)))
        .cloned()
        .unwrap_or(Value::Null);
    let said = |imported: Option<usize>, built: usize, used: &str, reason: Option<&str>| json!({ "importedName": name, "imported": imported, "built": built, "used": used, "reason": reason });
    let floor_share = if imported.is_empty() || model.mode != "full" {
        0.0
    } else {
        0.5
    };
    let first = run.build_best(model, 0.0, 1.0 - floor_share, true, None);
    if floor_share == 0.0 {
        return (said(None, filled(&first.checked), "none", None), first, 0.0);
    }
    if !same_frame(&to_build, &imported) {
        return (
            said(None, filled(&first.checked), "none", Some("frame")),
            first,
            floor_share,
        );
    }
    let from_import = read_days(&imported, &run.parts);
    let first_days: Vec<ShownDay> = first.built.iter().map(ShownDay::read).collect();
    let cx = check_model(
        camp,
        model,
        &run.parts,
        locked_placements(model, &first.state),
    );
    let counted = imported_filled(&cx, &first_days, &imported);
    drop(cx);
    if counted <= filled(&first.checked) {
        return (
            said(Some(counted), filled(&first.checked), "none", None),
            first,
            floor_share,
        );
    }
    let (kept, _) = seed_from_import(model, &from_import);
    run.work_used += kept.rule_checks;
    run.rule_checks += kept.rule_checks;
    let mut seeded_model = model.clone();
    let seed_days = write_days(model, &kept);
    seeded_model.days = read_days(&seed_days.iter().collect::<Vec<_>>(), &run.parts);
    seeded_model.mode = "fillOpen";
    let mut seeded = run.build_best(
        &seeded_model,
        1.0 - floor_share,
        floor_share,
        true,
        Some("imported"),
    );
    // Checked as the director's week: only what the first build kept counts as kept. Of what
    // the floor reads, that moves only which session carries a weekly-limit dot, never how many
    // (a limit of 0 is never placed by a build, and the director's are kept in both).
    let checked = run.check(&seeded.built, model, &kept);
    let (used, built, chosen) = if fuller(&checked, &first.checked) {
        let n = filled(&checked);
        seeded.checked = checked;
        ("seeded", n, seeded)
    } else {
        ("first", filled(&first.checked), first)
    };
    let reason = (built < counted).then_some("emptier");
    (
        said(Some(counted), built, used, reason),
        chosen,
        floor_share,
    )
}

/// What a camp's Generate tells the screen as it builds (`engine.js` generateWeekSteps' yields,
/// each with `watch.now`), as the rulebook's progress cases hold it: `[at, now]` per pause. A
/// setup step 1 stops tells nothing.
pub fn progress_of(camp: &Value) -> Vec<Value> {
    let Ok(model) = read_setup(camp) else {
        return Vec::new();
    };
    let mut run = Run::new(camp, RUN_WORK);
    run.points = Some(Points::default());
    floor(&mut run, &model);
    run.points.map(|p| p.out).unwrap_or_default()
}

/// Every step of a camp's Generate, in the order run, as the step cases hold them
/// (`rulebook/js/steps.js` stepsOf): step 1, each build's steps 2 to 8.10-8.18, and the floor.
pub fn steps_of(camp: &Value) -> Vec<Value> {
    steps_within(camp, RUN_WORK)
}

/// [`steps_of`] with the most work the run may do (GEN-8.8; `generateWeekSteps`' runWork, which a
/// test may set smaller).
pub fn steps_within(camp: &Value, run_work: u64) -> Vec<Value> {
    let read = read_setup(camp);
    let mut run = Run::new(camp, run_work);
    run.record = true;
    run.out
        .push(json!({ "step": "1", "state": crate::read::state(&read) }));
    if let Ok(model) = read {
        let (f, _) = floor(&mut run, &model);
        run.out.push(json!({ "step": "8.19-8.23", "state": f }));
    }
    run.out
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
            record: false,
            out: Vec::new(),
            points: None,
        }
    }

    /// The camp's words.
    pub(crate) fn terms(&self) -> &Terms {
        &self.terms
    }
}

/// A ledger as JavaScript's Map writes: each key's text and its value, in the order they went in.
fn pairs<K: Id, V>(
    map: &Ledger<K, V>,
    key: impl Fn(K) -> String,
    value: impl Fn(&V) -> Value,
) -> Value {
    Value::Array(map.iter().map(|(k, v)| json!([key(k), value(v)])).collect())
}

fn keys<V>(board: &Board, map: &Ledger<Cell, V>) -> Value {
    map.keys()
        .map(|k| Value::from(board.cell_text(k)))
        .collect()
}

fn occupant(board: &Board, o: &Occupant) -> Value {
    json!({ "groupId": board.group_text(o.group), "division": board.division_id(o.division),
            "actId": board.text_of(o.act), "sameDivision": o.same_division })
}

fn user(board: &Board, u: &User) -> Value {
    json!({ "groupId": board.group_text(u.group), "division": board.division_id(u.division) })
}

/// A 64-bit FNV-1a hash of text's UTF-16 code units, as 16 hex digits (`steps.js` fnv64).
pub fn fnv64(text: &str) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for unit in text.encode_utf16() {
        h ^= u64::from(unit);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

/// GEN-3.11: the tie-break draws as a count, the first and last three, and a 64-bit FNV-1a over
/// them all, in the order the free cells and activities run (`steps.js` tieDigest).
fn tie_digest(st: &WeekState) -> Value {
    let draws: Vec<Value> = st
        .free_slots
        .iter()
        .flat_map(|s| {
            st.board
                .acts()
                .map(move |a| tie_of(st, s, a).map_or(Value::Null, num))
        })
        .collect();
    let first: Vec<Value> = draws.iter().take(3).cloned().collect();
    let last: Vec<Value> = draws
        .iter()
        .skip(draws.len().saturating_sub(3))
        .cloned()
        .collect();
    let text = crate::canonical::canonical(&Value::Array(draws.clone()));
    json!({ "count": draws.len(), "first": first, "last": last, "digest": fnv64(&text) })
}

/// The ledgers as `steps.js` ledgerState writes them after this step.
pub fn state(st: &WeekState, through: Through) -> Value {
    let b: &Board = &st.board;
    let mut out = Map::new();
    out.insert(
        "assigned".into(),
        pairs(&st.assigned, |k| b.cell_text(k), |a| b.text_of(Some(*a))),
    );
    out.insert("spanTails".into(), keys(b, &st.span_tails));
    out.insert("keptKeys".into(), keys(b, &st.kept_keys));
    out.insert(
        "usageCount".into(),
        pairs(
            &st.usage_count,
            |k| b.group_act_text(k),
            |n| Value::from(*n),
        ),
    );
    out.insert(
        "dailyUsage".into(),
        pairs(
            &st.daily_usage,
            |k| b.group_day_act_text(k),
            |n| Value::from(*n),
        ),
    );
    out.insert(
        "placeUsage".into(),
        pairs(
            &st.place_usage,
            |k| b.place_time_text(k),
            |l| l.iter().map(|o| occupant(b, o)).collect(),
        ),
    );
    out.insert(
        "activityUsers".into(),
        pairs(
            &st.activity_users,
            |k| b.act_time_text(k),
            |l| l.iter().map(|u| user(b, u)).collect(),
        ),
    );
    out.insert(
        "electiveDivisions".into(),
        pairs(
            &st.elective_divisions,
            |k| b.place_time_text(k),
            |l| l.iter().map(|&d| b.division_id(d).clone()).collect(),
        ),
    );
    out.insert("emptyCells".into(), Value::from(st.empty_cells));
    out.insert("ruleChecks".into(), Value::from(st.rule_checks));
    out.insert("looksUsed".into(), Value::from(st.looks_used));
    out.insert(
        "leftForNeverBlank".into(),
        Value::from(st.left_for_never_blank),
    );
    match through {
        Through::Fixed => {
            let slots = |list: &[Slot]| -> Value {
                list.iter()
                    .map(|s| Value::from(b.cell_text(s.cell)))
                    .collect()
            };
            out.insert("openSlots".into(), slots(&st.open_slots));
            out.insert("freeSlots".into(), slots(&st.free_slots));
            out.insert("busyThen".into(), keys(b, &st.busy_then));
            out.insert("lockedOpen".into(), keys(b, &st.locked_open));
            out.insert("away".into(), keys(b, &st.away));
            out.insert(
                "keptCells".into(),
                Value::Array(
                    st.kept_cells
                        .iter()
                        .map(|(k, Kept { item, head })| {
                            json!([b.cell_text(k), identity(item), head])
                        })
                        .collect(),
                ),
            );
        }
        Through::Options => {
            out.insert("tieKeys".into(), tie_digest(st));
            let days = pairs(
                &st.early_days,
                |k| b.act_group_text(k),
                |l| l.iter().map(|&d| Value::from(b.day_number(d))).collect(),
            );
            out.insert("earlyDays".into(), days);
        }
        Through::Place | Through::Repair | Through::NeverBlank => {}
        Through::Search => {
            let (open, moves) = crate::week_search::state(st);
            out.insert("openCells".into(), open);
            out.insert("searchMoves".into(), moves);
        }
    }
    Value::Object(out)
}

#[cfg(test)]
mod tests {
    use super::{fnv64, steps_within};
    use serde_json::Value;

    /// GEN-8.8: the build from the imported week gets the run's work less everything before it:
    /// the first build's rule checks and cells looked at, and the seeding's rule checks. What
    /// today's JavaScript does with rulebook case floor-009 at each limit (generateWeekSteps with a
    /// smaller runWork): the second build's rule checks and cells looked at, and which build is
    /// kept with how many cells.
    #[test]
    fn gen_8_8_the_second_build_gets_what_the_run_has_left() {
        let cases: Value =
            serde_json::from_str(include_str!("../../../rulebook/cases/week/floor.json")).unwrap();
        let camp = &cases["cases"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["id"] == "floor-009")
            .unwrap()["camp"];
        for (work, checks, looks) in [
            (1830, 8, 9),
            (1834, 11, 9),
            (1838, 14, 9),
            (1845, 24, 9),
            (1860, 26, 12),
        ] {
            let steps = steps_within(camp, work);
            let last = steps
                .iter()
                .find(|s| s["step"] == "8.10-8.18" && s["build"] == 2)
                .unwrap();
            assert_eq!(
                (&last["state"]["ruleChecks"], &last["state"]["looksUsed"]),
                (&Value::from(checks), &Value::from(looks)),
                "run work {work}"
            );
            let floor = &steps.last().unwrap()["state"];
            assert_eq!(
                (&floor["used"], &floor["built"]),
                (&Value::from("seeded"), &Value::from(4))
            );
        }
    }

    /// The digest the step cases keep (`steps.js` fnv64), over UTF-16 code units.
    #[test]
    fn fnv64_as_javascript() {
        assert_eq!(fnv64(""), "cbf29ce484222325");
        assert_eq!(fnv64("a"), "af63dc4c8601ec8c");
    }
}
