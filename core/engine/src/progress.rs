//! What the build tells the screen while it builds (`progress.js`, `engine.js` generateWeekSteps;
//! `docs/engine/protocol.md`, "What the build is doing now", and GEN-8.22's halves of the bar).
//!
//! JavaScript builds a week as a generator: at each pause it yields how far the bar is (0 to 1)
//! and the screen reads what the build said it is doing then (`watch.now`). The Rust engine runs
//! straight through, so a watched build writes each pause down instead ([`Watch`]), at the same
//! places, with the same numbers and the same `now` ([`Points`]). With a [`Listener`] the same
//! points are said as they come instead of kept, for a screen that is waiting. Nothing here is read
//! by the build: a build with no watch does nothing at a pause, so a week is the same watched or not.

use serde_json::{Map, Value, json};

use crate::canonical::canonical;
use crate::js::num;
use crate::week_state::{Board, Slot, WeekState};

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

/// What the build is doing now (`progress.js` nowOf): a code, the protocol step, and the ids it
/// names (each null where it doesn't apply; `forGroupId` only for a trade).
#[derive(Debug, Clone, PartialEq)]
pub struct Now {
    /// What it is doing (`NOW`).
    pub code: &'static str,
    /// The protocol step.
    pub step: u8,
    /// The day's index.
    pub day: Option<usize>,
    /// The group's id.
    pub group: Value,
    /// The time block's id.
    pub block: Value,
    /// The activity's id.
    pub activity: Value,
    /// The activity it moves to, or the one a group is short of.
    pub to_activity: Value,
    /// The day it moves to.
    pub to_day: Option<usize>,
    /// How many the group then has this week.
    pub times: Option<u32>,
    /// The group a trade is for.
    pub for_group: Option<Value>,
}

impl Now {
    /// `nowOf(code, step)`: nothing named.
    pub fn of(code: &'static str, step: u8) -> Self {
        Self {
            code,
            step,
            day: None,
            group: Value::Null,
            block: Value::Null,
            activity: Value::Null,
            to_activity: Value::Null,
            to_day: None,
            times: None,
            for_group: None,
        }
    }

    /// `tell(st, code, step, s, activityId, to)`: a cell, and the activities it names.
    pub fn at_cell(
        board: &Board,
        code: &'static str,
        step: u8,
        s: &Slot,
        activity: Value,
        to: Value,
    ) -> Self {
        Self {
            day: Some(board.day_number(s.day)),
            group: board.group_id(s.group).clone(),
            block: Value::from(board.block(s.period)),
            activity,
            to_activity: to,
            ..Self::of(code, step)
        }
    }

    /// A day and cell named by id (the search's own nows).
    pub fn in_day(code: &'static str, d: usize, group: Value, block: Value) -> Self {
        Self {
            day: Some(d),
            group,
            block,
            ..Self::of(code, 8)
        }
    }

    /// The same, on day d.
    #[must_use]
    pub fn on(self, d: usize) -> Self {
        Self {
            day: Some(d),
            ..self
        }
    }

    /// As JSON, the way `nowOf` writes it; `dates`: the week's days' dates, for the date and
    /// toDate a build's watcher adds (`engine.js` build), or None for a now said outside a build.
    fn json(&self, dates: Option<&[Value]>) -> Value {
        let idx = |d: Option<usize>| d.map_or(Value::Null, Value::from);
        let mut out = Map::new();
        out.insert("code".into(), Value::from(self.code));
        out.insert("step".into(), Value::from(self.step));
        out.insert("dayIndex".into(), idx(self.day));
        out.insert("groupId".into(), self.group.clone());
        out.insert("blockId".into(), self.block.clone());
        out.insert("activityId".into(), self.activity.clone());
        out.insert("toActivityId".into(), self.to_activity.clone());
        out.insert("toDayIndex".into(), idx(self.to_day));
        out.insert("times".into(), self.times.map_or(Value::Null, Value::from));
        if let Some(g) = &self.for_group {
            out.insert("forGroupId".into(), g.clone());
        }
        if let Some(dates) = dates {
            let date =
                |d: Option<usize>| d.and_then(|d| dates.get(d)).cloned().unwrap_or(Value::Null);
            out.insert("date".into(), date(self.day));
            out.insert("toDate".into(), date(self.to_day));
        }
        Value::Object(out)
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

    /// Tells the watcher what the build is doing now (`tell`, `st.watch.now = ...`); `now` is
    /// only made when watched.
    pub fn tell(&mut self, now: impl FnOnce(&Board) -> Now) {
        if let Some(w) = self.watch.as_mut() {
            w.now = now(&self.board);
        }
    }

    /// A pause (`yield at`): the bar where the pass has it, and what the build said last.
    pub fn pause(&mut self) {
        if let Some(w) = self.watch.as_mut() {
            w.points.pause(w.at, &w.now, w.settled);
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

/// One build's part of the bar (`engine.js` build): it fills from `from` by `share`; `once`, it may
/// be the only build in its part of the bar: once the minimum repair has settled that it is (the
/// pause after), the rest of the build runs on to `end` instead.
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct Fill {
    pub(crate) from: f64,
    pub(crate) share: f64,
    pub(crate) end: f64,
    pub(crate) once: bool,
}

/// The points a Generate tells the screen (`engine.js` generateWeekSteps' yields, each with
/// `watch.now`): kept as the rulebook's progress cases hold them, `[at, now]`, or said to a
/// listener as they come.
#[derive(Debug, Clone, Default)]
pub struct Points {
    pub(crate) out: Vec<Value>,
    listener: Option<Listener>,
    /// What the screen was told last (`watch.now`), and whether a build said it, with its dates.
    last: Option<(Now, bool)>,
    /// The week's days' dates (the first build's days).
    pub(crate) dates: Vec<Value>,
    fill: Fill,
    /// Where the build and the bar were when it became known this is the only build, if it is.
    alone: Option<(f64, f64)>,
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
    pub(crate) fn read(&mut self) {
        self.last = Some((Now::of("read", 1), false));
        self.push(0.0);
    }

    /// A pause with what the screen was told last.
    pub(crate) fn push(&mut self, at: f64) {
        let last = || match &self.last {
            Some((now, true)) => now.json(Some(&self.dates)),
            Some((now, false)) => now.json(None),
            None => Value::Null,
        };
        match self.listener {
            Some(l) => {
                if (l.at)(at) {
                    (l.now)(&canonical(&last()));
                }
            }
            None => {
                let point = json!([num(at), last()]);
                self.out.push(point);
            }
        }
    }

    /// A second build (the stricter one, or from the imported week) is said first.
    pub(crate) fn again(&mut self, code: &'static str, from: f64) {
        self.last = Some((Now::of(code, 8), false));
        self.push(from);
    }

    /// A build starts, with this part of the bar.
    pub(crate) fn start(&mut self, fill: Fill) {
        self.fill = fill;
        self.alone = None;
    }

    /// A build's pause, `f` of the way through it.
    fn pause(&mut self, f: f64, now: &Now, settled: Option<bool>) {
        let Fill {
            from,
            share,
            end,
            once,
        } = self.fill;
        if once && self.alone.is_none() && settled == Some(false) {
            self.alone = Some((f, from + share * f));
        }
        self.last = Some((now.clone(), true));
        self.push(match self.alone {
            Some((af, aat)) if af < 1.0 => aat + ((f - af) / (1.0 - af)) * (end - aat),
            _ => from + share * f,
        });
    }

    /// The build is done. `left`: whether it left a cell for never-blank.
    pub(crate) fn done(&mut self, left: bool) {
        let Fill {
            from,
            share,
            end,
            once,
        } = self.fill;
        self.push(if once && !left { end } else { from + share });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The points of one build with these pauses.
    fn built(fill: Fill, pauses: &[(f64, Option<bool>)], left: bool) -> Points {
        let mut p = Points::default();
        p.start(fill);
        for (at, settled) in pauses {
            p.pause(*at, &Now::of("fill", 8), *settled);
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
        let half = Fill {
            from: 0.0,
            share: 0.5,
            end: 1.0,
            once: true,
        };
        let settled = Some(false);
        let p = built(half, &[(0.0, None), (0.5, settled), (0.75, settled)], false);
        assert_eq!(bars(&p), vec![0.0, 0.25, 0.625, 1.0]);
        // Left a cell for never-blank: the build keeps its half, and so does its last pause.
        let settled = Some(true);
        let p = built(half, &[(0.0, None), (0.5, settled), (0.75, settled)], true);
        assert_eq!(bars(&p), vec![0.0, 0.25, 0.375, 0.5]);
    }

    /// The date a build's watcher adds is the week's day's; a now said outside a build has none.
    #[test]
    fn a_builds_now_carries_its_dates() {
        let mut now = Now::of("across", 8);
        now.day = Some(1);
        now.to_day = Some(0);
        let dates = [Value::from("2026-07-06"), Value::from("2026-07-07")];
        let j = now.json(Some(&dates));
        assert_eq!((&j["date"], &j["toDate"]), (&dates[1], &dates[0]));
        assert!(Now::of("read", 1).json(None).get("date").is_none());
    }
}
