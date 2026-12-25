//! What the build tells the screen while it builds (`progress.js`, `engine.js` generateWeekSteps;
//! `docs/engine/protocol.md`, "What the build is doing now", and GEN-8.22's halves of the bar).
//!
//! JavaScript builds a week as a generator: at each pause it yields how far the bar is (0 to 1)
//! and the screen reads what the build said it is doing then (`watch.now`). The Rust engine runs
//! straight through, so a watched build writes each pause down instead ([`Watch`]), at the same
//! places, with the same numbers and the same `now` ([`Points`]). With a [`Listener`] the same
//! points are said as they come instead of kept, for a screen that is waiting. Nothing here is read
//! by the build: a build with no watch does nothing at a pause, so a week is the same watched or not.

use std::rc::Rc;

use serde_json::{Value, json};

use crate::canonical::canonical;
use crate::js::num;
use crate::read::Model;
use crate::week_state::{Act, Board, Day, Group, Period, Slot, WeekState};

/// How much of a build each pass is, roughly (`week.js` SHARE): for the bar, never for the week.
pub mod share {
    /// Steps 4 to 6, both rounds.
    pub const ROUNDS: f64 = 0.03;
    /// Repair 1.
    pub const REPAIR: f64 = 0.02;
    /// Repair 2, the minimum repair.
    pub const MIN_REPAIR: f64 = 0.3;
    /// Repair 3.
    pub const FILL_REPAIR: f64 = 0.3;
    /// Step 7, never blank.
    pub const NEVER_BLANK: f64 = 0.02;
    /// Step 8's search.
    pub const SEARCH: f64 = 0.33;
}

/// A group a now names, by its id or by the id's text, as read back from a cell's key. The two
/// differ only for a group of the grid whose id is null or missing: setup's records all have one.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Named {
    /// By its id.
    Id(Group),
    /// By its id's text.
    Text(Group),
}

/// What the build is doing now (`progress.js` nowOf): a code, the protocol step, and what it
/// names (each none where it doesn't apply; `for_group` only for a trade).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Now {
    /// What it is doing (`NOW`).
    pub code: &'static str,
    /// The protocol step.
    pub step: u8,
    /// The day.
    pub day: Option<Day>,
    /// The group.
    pub group: Option<Named>,
    /// The time block.
    pub block: Option<Period>,
    /// The activity.
    pub activity: Option<Act>,
    /// The activity it moves to, or the one a group is short of.
    pub to_activity: Option<Act>,
    /// The day it moves to.
    pub to_day: Option<Day>,
    /// How many the group then has this week.
    pub times: Option<u32>,
    /// The group a trade is for.
    pub for_group: Option<Group>,
}

impl Now {
    /// `nowOf(code, step)`: nothing named.
    pub fn of(code: &'static str, step: u8) -> Self {
        Self {
            code,
            step,
            day: None,
            group: None,
            block: None,
            activity: None,
            to_activity: None,
            to_day: None,
            times: None,
            for_group: None,
        }
    }

    /// `tell(st, code, step, s)`: at a cell.
    pub fn at_cell(code: &'static str, step: u8, s: &Slot) -> Self {
        Self {
            day: Some(s.day),
            group: Some(Named::Id(s.group)),
            block: Some(s.period),
            ..Self::of(code, step)
        }
    }

    /// As JSON, the way `nowOf` writes it. `build`: the build it was said in, its board and its
    /// days' dates, for the date and toDate the watcher adds (`engine.js` build); none for one
    /// said between builds, which names nothing.
    fn json(&self, build: Option<(&Board, &[Value])>) -> Value {
        let board = build.map(|(board, _)| board);
        let day = |d: Option<Day>| Some(board?.day_number(d?));
        let group = |g: Option<Named>| {
            Some(match g? {
                Named::Id(g) => board?.group_id(g).clone(),
                Named::Text(g) => Value::from(board?.group_text(g)),
            })
        };
        let act = |a: Option<Act>| Some(board?.act_text(a?));
        let block = self.block.and_then(|p| Some(board?.block(p)));
        let mut out = vec![
            ("code", json!(self.code)),
            ("step", json!(self.step)),
            ("dayIndex", json!(day(self.day))),
            ("groupId", json!(group(self.group))),
            ("blockId", json!(block)),
            ("activityId", json!(act(self.activity))),
            ("toActivityId", json!(act(self.to_activity))),
            ("toDayIndex", json!(day(self.to_day))),
            ("times", json!(self.times)),
        ];
        if self.for_group.is_some() {
            out.push(("forGroupId", json!(group(self.for_group.map(Named::Id)))));
        }
        if let Some((_, dates)) = build {
            let date = |d| day(d).and_then(|d| dates.get(d));
            out.push(("date", json!(date(self.day))));
            out.push(("toDate", json!(date(self.to_day))));
        }
        out.into_iter().map(|(k, v)| (k.to_owned(), v)).collect()
    }
}

/// Who hears a Generate as it goes: the browser's background worker (`wasm.rs`).
#[derive(Debug, Clone, Copy)]
pub struct Listener {
    /// Told how far the bar is (0 to 1) at every pause; answers whether to say what the build is
    /// doing now too. A big week pauses often, so the listener chooses how often it reads that.
    pub at: fn(f64) -> bool,
    /// What the build is doing now, as JSON (`watch.now`).
    pub now: fn(&str),
}

/// A build's watcher (`week.js` scheduleWeekSteps' notes): what the build says it is doing now,
/// where on the bar its pass is, and the points told so far.
#[derive(Debug, Clone)]
pub struct Watch {
    now: Now,
    /// Where the bar is at the next pause.
    at: f64,
    /// The pass's part of the bar: where it starts and how much it is.
    from: f64,
    share: f64,
    /// Whether the minimum repair has settled the build, with whether it left a cell for
    /// never-blank.
    settled: Option<bool>,
    points: Points,
}

impl Watch {
    /// A watcher with nothing told yet of this build, after the `points` told before it.
    pub(crate) fn after(points: Points) -> Self {
        Self {
            now: Now::of("fixed", 2),
            at: 0.0,
            from: 0.0,
            share: 0.0,
            settled: None,
            points,
        }
    }

    /// The points told, this build's among them.
    pub(crate) fn into_points(self) -> Points {
        self.points
    }
}

impl Default for Watch {
    fn default() -> Self {
        Self::after(Points::default())
    }
}

impl WeekState {
    /// Whether the build is watched.
    pub fn watched(&self) -> bool {
        self.watch.is_some()
    }

    /// Tells the watcher what the build is doing now (`tell`, `st.watch.now = ...`).
    pub fn tell(&mut self, now: Now) {
        if let Some(w) = self.watch.as_mut() {
            w.now = now;
        }
    }

    /// A pause (`yield at`): the bar where the pass has it, and what the build said last.
    pub fn pause(&mut self) {
        if let Some(w) = self.watch.as_mut() {
            w.points.pause(w.at, w.now, w.settled, &self.board);
        }
    }

    /// The bar at `at` from here on (a pass's `from`, or `week.js`'s own `at`).
    pub fn bar_at(&mut self, at: f64) {
        if let Some(w) = self.watch.as_mut() {
            w.at = at;
        }
    }

    /// A pass's part of the bar: it starts at `from` and is `share` of it.
    pub fn pass(&mut self, from: f64, share: f64) {
        if let Some(w) = self.watch.as_mut() {
            w.from = from;
            w.share = share;
            w.at = from;
        }
    }

    /// The bar at `i` of `n` through the pass: `from + (share * i) / n`, as JavaScript works it.
    #[allow(clippy::cast_precision_loss)]
    pub fn part(&mut self, i: usize, n: usize) {
        if let Some(w) = self.watch.as_mut() {
            w.at = w.from + (w.share * i as f64) / n as f64;
        }
    }

    /// The minimum repair is done (`notes.settled`, `notes.leftForNeverBlank`): from now on it is
    /// known whether the week is built a second time.
    pub fn settle(&mut self) {
        let left = self.left_for_never_blank;
        if let Some(w) = self.watch.as_mut() {
            w.settled = Some(left);
        }
    }

    /// How many points were told so far.
    #[cfg(test)]
    pub(crate) fn told(&self) -> usize {
        self.watch.as_ref().map_or(0, |w| w.points.out.len())
    }
}

/// A build's part of the screen's bar.
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct Bar {
    /// Where it starts.
    pub(crate) from: f64,
    /// How much of the bar it is.
    pub(crate) share: f64,
    /// Where it runs on to once the minimum repair has settled that no stricter build follows
    /// (GEN-8.4); none for the stricter build itself.
    pub(crate) alone_to: Option<f64>,
}

/// The points a Generate tells the screen (`engine.js` generateWeekSteps' yields, each with
/// `watch.now`): kept as the rulebook's progress cases hold them, `[at, now]`, or said to a
/// listener as they come.
#[derive(Debug, Clone, Default)]
pub struct Points {
    pub(crate) out: Vec<Value>,
    listener: Option<Listener>,
    /// What the screen was told last (`watch.now`), with the board of the build that said it; none
    /// for one said between builds.
    last: Option<(Now, Option<Rc<Board>>)>,
    /// The week's days' dates (the first build's days).
    dates: Vec<Value>,
    /// The part of the bar the build under way fills.
    bar: Bar,
    /// Where the build and the bar were, and where the bar runs on to, from when it became known
    /// that this is the only build, if it is.
    alone: Option<(f64, f64, f64)>,
}

impl Points {
    /// Points said to this listener as they come, and not kept.
    pub(crate) fn heard_by(listener: Listener) -> Self {
        Self {
            listener: Some(listener),
            ..Self::default()
        }
    }

    /// Step 1 read the setup: the Generate's first pause (`yield 0`, `NOW.READ`).
    pub(crate) fn read(&mut self, model: &Model) {
        self.dates = model.days.iter().map(|d| d.date.clone()).collect();
        self.last = Some((Now::of("read", 1), None));
        self.push(0.0);
    }

    /// A pause with what the screen was told last.
    pub(crate) fn push(&mut self, at: f64) {
        let last = || {
            self.last.as_ref().map_or(Value::Null, |(now, board)| {
                now.json(board.as_deref().map(|b| (b, self.dates.as_slice())))
            })
        };
        if let Some(l) = self.listener {
            if (l.at)(at) {
                (l.now)(&canonical(&last()));
            }
        } else {
            let point = json!([num(at), last()]);
            self.out.push(point);
        }
    }

    /// A second build (the stricter one, or from the imported week) is said first.
    pub(crate) fn again(&mut self, code: &'static str, from: f64) {
        self.last = Some((Now::of(code, 8), None));
        self.push(from);
    }

    /// A build starts, with this part of the bar.
    pub(crate) fn start(&mut self, bar: Bar) {
        self.bar = bar;
        self.alone = None;
    }

    /// A build's pause (`engine.js` build), `f` of the way through it. From the pause after the one
    /// where it became known that this is the only build, the rest of it runs on to `alone_to`.
    fn pause(&mut self, f: f64, now: Now, settled: Option<bool>, board: &Rc<Board>) {
        let own = self.bar.from + self.bar.share * f;
        if self.alone.is_none() && settled == Some(false) {
            self.alone = self.bar.alone_to.map(|end| (f, own, end));
        }
        self.last = Some((now, Some(Rc::clone(board))));
        self.push(match self.alone {
            Some((then, at, end)) if then < 1.0 => at + ((f - then) / (1.0 - then)) * (end - at),
            _ => own,
        });
    }

    /// The build is done. `left`: whether it left a cell for never-blank, so a stricter one follows.
    pub(crate) fn done(&mut self, left: bool) {
        self.push(match self.bar.alone_to {
            Some(end) if !left => end,
            _ => self.bar.from + self.bar.share,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;

    /// The points of one build with these pauses.
    fn built(bar: Bar, pauses: &[(f64, Option<bool>)], left: bool) -> Points {
        let camp =
            json!({ "activities": [{ "id": "a" }], "days": [{ "dateValue": "2026-07-06" }] });
        let board = Rc::new(Board::new(&read_setup(&camp).unwrap()));
        let mut p = Points::default();
        p.start(bar);
        for (at, settled) in pauses {
            p.pause(*at, Now::of("fill", 8), *settled, &board);
        }
        p.done(left);
        p
    }

    fn bars(p: &Points) -> Vec<f64> {
        p.out
            .iter()
            .map(|x| x[0].as_f64().unwrap_or(-1.0))
            .collect()
    }

    /// GEN-8.4 (`engine.js` build): a first build has half its part of the bar while it may be
    /// built again; once the minimum repair settles that it won't be, the rest runs on to the end.
    #[test]
    fn gen_8_4_the_only_build_runs_on_to_the_end() {
        let bar = Bar {
            from: 0.0,
            share: 0.5,
            alone_to: Some(1.0),
        };
        let settled = Some(false);
        let p = built(bar, &[(0.0, None), (0.5, settled), (0.75, settled)], false);
        assert_eq!(bars(&p), vec![0.0, 0.25, 0.625, 1.0]);
        // Left a cell for never-blank: the build keeps its half, and so does its last pause.
        let settled = Some(true);
        let p = built(bar, &[(0.0, None), (0.5, settled), (0.75, settled)], true);
        assert_eq!(bars(&p), vec![0.0, 0.25, 0.375, 0.5]);
    }

    /// A group with a null id reads "null" once it has been part of a cell's key.
    #[test]
    fn a_null_id_said_by_its_text() {
        let camp = json!({ "activities": [{ "id": "swim" }],
            "days": [{ "dateValue": "2026-07-06", "groups": [{ "id": null }], "blocks": [] }] });
        let board = Board::new(&read_setup(&camp).unwrap());
        let g = board.grid_groups().next().unwrap();
        let say = |group| {
            let now = Now {
                group: Some(group),
                ..Now::of("move", 8)
            };
            now.json(Some((&board, &[])))["groupId"].clone()
        };
        assert_eq!(say(Named::Id(g)), Value::Null);
        assert_eq!(say(Named::Text(g)), json!("null"));
    }

    /// The date a build's watcher adds is the week's day's; a now said between builds has none.
    #[test]
    fn a_builds_now_carries_its_dates() {
        let dates = ["2026-07-06", "2026-07-07"].map(Value::from);
        let camp = json!({ "activities": [{ "id": "swim" }], "groups": [{ "id": "g" }],
            "days": dates.each_ref().map(|d| json!({ "dateValue": d, "groups": [{ "id": "g" }],
                                                     "blocks": [{ "id": "b0" }] })) });
        let st = WeekState::new(&read_setup(&camp).unwrap());
        let days: Vec<Day> = st.board.week_days().collect();
        let now = Now {
            day: Some(days[1]),
            to_day: Some(days[0]),
            for_group: Some(st.group_id("g")),
            ..Now::of("across", 8)
        };
        let j = now.json(Some((&st.board, &dates)));
        assert_eq!((&j["date"], &j["toDate"]), (&dates[1], &dates[0]));
        assert_eq!((&j["dayIndex"], &j["forGroupId"]), (&json!(1), &json!("g")));
        let read = Now::of("read", 1).json(None);
        assert!(read.get("date").is_none() && read.get("forGroupId").is_none());
    }
}
