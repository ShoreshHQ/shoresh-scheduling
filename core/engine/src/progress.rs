//! What the build tells the screen while it builds (`progress.js`, `engine.js` generateWeekSteps;
//! `docs/engine/protocol.md`, "What the build is doing now", and GEN-8.22's halves of the bar).
//!
//! JavaScript builds a week as a generator: at each pause it yields how far the bar is (0 to 1)
//! and the screen reads what the build said it is doing then (`watch.now`). The Rust engine runs
//! straight through, so a watched build writes each pause down instead ([`Watch`]), at the same
//! places, with the same numbers and the same `now`; [`points`] turns a Generate's pauses into
//! the points the screen would have been told. Nothing here is read by the build: a build with
//! no watch does nothing at a pause, so a week is the same watched or not.

use serde_json::{Map, Value, json};

use crate::js::num;
use crate::read::Model;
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

/// One pause of a build: how far the build is (0 to 1), what it said it is doing, and whether the
/// minimum repair had settled the build by then, with whether it left a cell for never-blank.
#[derive(Debug, Clone)]
pub struct Pause {
    at: f64,
    now: Now,
    settled: Option<bool>,
}

/// A build's watcher (`week.js` scheduleWeekSteps' notes): what the build says it is doing now,
/// where on the bar its pass is, and every pause so far.
#[derive(Debug, Clone)]
pub struct Watch {
    now: Now,
    /// Where the bar is at the next pause.
    at: f64,
    /// The pass's part of the bar: where it starts and how much it is.
    from: f64,
    share: f64,
    settled: Option<bool>,
    pauses: Vec<Pause>,
}

impl Watch {
    /// A watcher with nothing told yet.
    pub fn new() -> Self {
        Self {
            now: Now::of("fixed", 2),
            at: 0.0,
            from: 0.0,
            share: 0.0,
            settled: None,
            pauses: Vec::new(),
        }
    }
}

impl Default for Watch {
    fn default() -> Self {
        Self::new()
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
            w.pauses.push(Pause {
                at: w.at,
                now: w.now.clone(),
                settled: w.settled,
            });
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

    /// The pauses so far, taken from the watcher.
    pub(crate) fn take_pauses(&mut self) -> Vec<Pause> {
        self.watch
            .as_mut()
            .map(|w| std::mem::take(&mut w.pauses))
            .unwrap_or_default()
    }
}

/// A build's part of the screen's bar.
#[derive(Debug, Clone, Copy)]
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
/// `watch.now`), written as the rulebook's progress cases hold them: `[at, now]`.
#[derive(Debug, Default)]
pub struct Points {
    pub(crate) out: Vec<Value>,
    /// What the screen was told last (`watch.now`).
    last: Value,
    /// The week's days' dates (the first build's days).
    dates: Vec<Value>,
}

impl Points {
    /// Step 1 read the setup: the Generate's first pause (`yield 0`, `NOW.READ`).
    pub(crate) fn read(&mut self, model: &Model) {
        self.dates = model.days.iter().map(|d| d.date.clone()).collect();
        self.last = Now::of("read", 1).json(None);
        self.push(0.0);
    }

    /// A pause with what the screen was told last.
    pub(crate) fn push(&mut self, at: f64) {
        self.out.push(json!([num(at), self.last]));
    }

    /// A second build (the stricter one, or from the imported week) is said first.
    pub(crate) fn again(&mut self, code: &'static str, from: f64) {
        self.last = Now::of(code, 8).json(None);
        self.push(from);
    }

    /// One build's pauses on its part of the bar (`engine.js` build), and its last, when it is
    /// done. From the pause after the one where it became known that this is the only build, the
    /// rest of it runs on to `alone_to`. `left`: whether the build left a cell for never-blank, so
    /// a stricter one follows.
    pub(crate) fn build(&mut self, pauses: &[Pause], bar: Bar, left: bool) {
        // Where the build, and the bar, were when it became known, if it is.
        let mut alone: Option<(f64, f64, f64)> = None;
        for p in pauses {
            let own = bar.from + bar.share * p.at;
            if alone.is_none() && p.settled == Some(false) {
                alone = bar.alone_to.map(|end| (p.at, own, end));
            }
            self.last = p.now.json(Some(&self.dates));
            self.push(match alone {
                Some((then, at, end)) if then < 1.0 => {
                    at + ((p.at - then) / (1.0 - then)) * (end - at)
                }
                _ => own,
            });
        }
        self.push(match bar.alone_to {
            Some(end) if !left => end,
            _ => bar.from + bar.share,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pause(at: f64, settled: Option<bool>) -> Pause {
        Pause {
            at,
            now: Now::of("fill", 8),
            settled,
        }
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
        let mut p = Points::default();
        let pauses = [
            pause(0.0, None),
            pause(0.5, Some(false)),
            pause(0.75, Some(false)),
        ];
        p.build(&pauses, bar, false);
        assert_eq!(bars(&p), vec![0.0, 0.25, 0.625, 1.0]);
        // Left a cell for never-blank: the build keeps its half, and so does its last pause.
        let mut p = Points::default();
        let pauses = [
            pause(0.0, None),
            pause(0.5, Some(true)),
            pause(0.75, Some(true)),
        ];
        p.build(&pauses, bar, true);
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
