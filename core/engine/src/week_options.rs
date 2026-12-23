//! Protocol step 3, each cell's options (`weekOptions.js`; GEN-3.1 to GEN-3.14). Which of a
//! group's overlapping cells are the ones to fill, whether an activity may start in a cell (and,
//! for never-blank, every rule it would bend there), the early-in-the-week goal, and the stable
//! tie-break draws. Nothing here changes the week except the work counted and the draws and early
//! days read once at the start; it only answers questions about it.

use std::collections::BTreeSet;

use serde_json::Value;

use crate::js::text;
use crate::random::stream_for;
use crate::setup::{Block, early_dates};
use crate::week_rules::why::{LENGTH, OFF_TIME, OVERLAP};
use crate::week_rules::{PREFERENCES, lex_less, rule};
use crate::week_state::{
    Act, Cell, Day, Division, Group, GroupAct, Ledger, Period, Slot, Table, WeekState,
};

/// Overlapping Open cells in one group's day beyond which every choice isn't weighed.
const MAX_CONTESTED: usize = 12;

/// GEN-3.10: of a group's Open cells on a day (block indexes, in order), the ones to fill. Cells
/// overlapping a kept cell are left out; among the rest, of every choice of cells that don't
/// overlap, the one that holds the most activity time given the activities' lengths, then the
/// most room for this group's multi-block activities, then the earliest ends; past 12 overlapping
/// cells, earliest end first. The same cells whatever order anything is filled in.
pub fn fillable(
    st: &WeekState,
    d: Day,
    open: &[usize],
    covered: &BTreeSet<usize>,
    eligible: &[Act],
) -> BTreeSet<usize> {
    let board = &st.board;
    let blocks = blocks_of(st, d);
    let peer_indexes = |b: usize| -> Vec<Option<usize>> {
        board.periods_of(d).get(b).map_or_else(Vec::new, |&p| {
            board.peers(p).iter().map(|&q| board.index_of(q)).collect()
        })
    };
    let touches =
        |b: usize, set: &dyn Fn(usize) -> bool| peer_indexes(b).into_iter().flatten().any(set);
    let free: Vec<usize> = open
        .iter()
        .copied()
        .filter(|&b| !touches(b, &|p| covered.contains(&p)))
        .collect();
    let free_set: BTreeSet<usize> = free.iter().copied().collect();
    let contested: Vec<usize> = free
        .iter()
        .copied()
        .filter(|&b| touches(b, &|p| free_set.contains(&p)))
        .collect();
    if contested.is_empty() {
        return free_set;
    }
    let settled: Vec<usize> = free
        .iter()
        .copied()
        .filter(|b| !contested.contains(b))
        .collect();
    if contested.len() > MAX_CONTESTED {
        return earliest_ends(st, d, &free, &settled, &peer_indexes);
    }
    let mut lengths: Vec<f64> = Vec::new();
    for a in board.acts() {
        let span = board.act(a).span;
        if !lengths.contains(&span) {
            lengths.push(span);
        }
    }
    let own_long: Vec<f64> = eligible
        .iter()
        .map(|&a| board.act(a).span)
        .filter(|span| *span > 1.0)
        .collect();
    let mut best: Vec<usize> = Vec::new();
    let mut best_rank: Option<[f64; 4]> = None;
    for mask in 0..(1u32 << contested.len()) {
        let picked: Vec<usize> = contested
            .iter()
            .enumerate()
            .filter(|(i, _)| mask & (1 << i) != 0)
            .map(|(_, b)| *b)
            .collect();
        if picked.iter().any(|&b| touches(b, &|p| picked.contains(&p))) {
            continue;
        }
        let mut cells: Vec<usize> = settled.iter().chain(&picked).copied().collect();
        cells.sort_unstable();
        let (held, long) = holds(&cells, &lengths, &own_long);
        let ends: f64 = picked
            .iter()
            .map(|&b| blocks.get(b).and_then(|x| x.end).unwrap_or(0.0))
            .sum();
        let rank = [-held, -long, ends, f64::from(mask)];
        if best_rank.is_none_or(|r| lex_less(&rank, &r)) {
            best = cells;
            best_rank = Some(rank);
        }
    }
    best.into_iter().collect()
}

/// A day's blocks, as read.
fn blocks_of(st: &WeekState, d: Day) -> &[Block] {
    let day = st.model.days.get(st.board.day_number(d));
    day.map_or(&[], |day| day.blocks.as_slice())
}

/// Where there are too many overlapping cells to weigh every choice: earliest end first.
fn earliest_ends(
    st: &WeekState,
    d: Day,
    free: &[usize],
    settled: &[usize],
    peer_indexes: &dyn Fn(usize) -> Vec<Option<usize>>,
) -> BTreeSet<usize> {
    let blocks = blocks_of(st, d);
    let mut chosen: BTreeSet<usize> = settled.iter().copied().collect();
    let time = |b: usize| {
        blocks.get(b).map_or((0.0, 0.0), |x| {
            (x.end.unwrap_or(0.0), x.start.unwrap_or(0.0))
        })
    };
    let mut order: Vec<usize> = free
        .iter()
        .copied()
        .filter(|b| !chosen.contains(b))
        .collect();
    order.sort_by(|&x, &y| {
        let ((xe, xs), (ye, ys)) = (time(x), time(y));
        xe.total_cmp(&ye).then(xs.total_cmp(&ys)).then(x.cmp(&y))
    });
    for b in order {
        if !peer_indexes(b)
            .into_iter()
            .flatten()
            .any(|p| chosen.contains(&p))
        {
            chosen.insert(b);
        }
    }
    chosen
}

/// How many of these cells (block indexes, in order) activities of these lengths can hold, each
/// run of cells next to each other tiled by lengths that fit; and of those, how many this group's
/// multi-block activities could hold. (held, long).
fn holds(cells: &[usize], lengths: &[f64], own_long: &[f64]) -> (f64, f64) {
    let (mut held, mut long) = (0.0, 0.0);
    let mut i = 0;
    while i < cells.len() {
        let mut j = i + 1;
        while j < cells.len() && cells.get(j) == cells.get(j - 1).map(|c| c + 1).as_ref() {
            j += 1;
        }
        let n = j - i;
        let mut best: Vec<(f64, f64)> = vec![(0.0, 0.0)];
        for k in 1..=n {
            let mut pick = best.get(k - 1).copied().unwrap_or_default();
            for &len in lengths {
                #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
                let whole = len as usize;
                // A length is a whole number of blocks, at least 1 (GEN-1.8).
                if len.fract() != 0.0 || whole == 0 || whole > k {
                    continue;
                }
                let before = best.get(k - whole).copied().unwrap_or_default();
                let option = (
                    before.0 + len,
                    before.1 + if own_long.contains(&len) { len } else { 0.0 },
                );
                if option.0 > pick.0 || (option.0 == pick.0 && option.1 > pick.1) {
                    pick = option;
                }
            }
            best.push(pick);
        }
        let last = best.get(n).copied().unwrap_or_default();
        held += last.0;
        long += last.1;
        i = j;
    }
    (held, long)
}

/// GEN-3.11: stable tie-break keys, drawn once per (cell, activity) from a stream seeded by the
/// program, week, option and cell: never a random sort.
pub fn draw_tie_keys(st: &mut WeekState) {
    let board = &st.board;
    let mut ties = Table::filled(board.cell_act_count(), None);
    for s in &st.free_slots {
        let date = st
            .model
            .days
            .get(board.day_number(s.day))
            .map_or_else(|| "undefined".to_owned(), |d| text(Some(&d.date)));
        let (seed, group, block) = (
            &st.model.seed,
            board.group_text(s.group),
            board.block(s.period),
        );
        let mut next = stream_for(&format!("{seed}|{date}|{group}|{block}"));
        for a in board.acts() {
            let draw = next.next_draw();
            if let Some(tie) = ties.get_mut(board.cell_act(s.cell, a)) {
                *tie = Some(draw);
            }
        }
    }
    st.tie_keys = ties;
}

/// A cell's tie-break draw for an activity.
pub fn tie_of(st: &WeekState, s: &Slot, a: Act) -> Option<f64> {
    *st.tie_keys.get(st.board.cell_act(s.cell, a))
}

/// GEN-3.4, 3.5, 3.7: the first reason the place can't take `a` for a group of this division then.
fn place_problem(st: &WeekState, a: Act, division: Division, p: Period) -> Option<&'static str> {
    let board = &st.board;
    let (l, fit) = board.shared_place(a)?;
    let there = board.place_time(l, p);
    let occupants = st.place_usage.list(there);
    let others = board.others_there(there);
    #[allow(clippy::cast_precision_loss)]
    if occupants.len() as f64 + others >= fit {
        return Some(rule::PLACE_CAPACITY);
    }
    // Same division only holds whoever arrived first, so the result can't depend on order.
    let own_kept = !board.act(a).same_division
        || (others <= 0.0
            && occupants.iter().all(|o| o.division == division)
            && st
                .elective_divisions
                .list(there)
                .iter()
                .all(|x| *x == division));
    let theirs_kept = occupants
        .iter()
        .all(|o| !o.same_division || o.division == division);
    (!own_kept || !theirs_kept).then_some(rule::SAME_DIVISION)
}

/// GEN-3.6, 3.7: the first reason the activity itself can't take one more group then.
fn activity_problem(st: &WeekState, a: Act, division: Division, p: Period) -> Option<&'static str> {
    let then = st.board.act_time(a, p);
    let users = st.activity_users.list(then);
    let others = st.board.others_doing(then);
    let act = st.board.act(a);
    #[allow(clippy::cast_precision_loss)]
    if act
        .at_once
        .is_some_and(|n| users.len() as f64 + others >= n)
    {
        return Some(rule::GROUPS_AT_ONCE);
    }
    (act.same_division && (others > 0.0 || users.iter().any(|u| u.division != division)))
        .then_some(rule::SAME_DIVISION)
}

/// GEN-3.2 to 3.9, 3.14: whether `a` can start at this cell, or the first reason it can't, in the
/// desktop's blockedBy order. With `bend`, a preference may give way ([`PREFERENCES`], GEN-7.x):
/// whether one has to. Counts one rule check (GEN-8.8).
fn check(
    st: &mut WeekState,
    a: Act,
    g: Group,
    p: Period,
    bend: bool,
) -> Result<bool, &'static str> {
    st.rule_checks += 1;
    let st: &WeekState = st;
    let board = &st.board;
    if !runs_here(st, a, p) {
        return Err(OFF_TIME);
    }
    let gives_way = |broken: &'static str| {
        if bend && PREFERENCES.contains(&broken) {
            Ok(true)
        } else {
            Err(broken)
        }
    };
    let mut bends = false;
    let division = board.division(g);
    if let Some(max) = board.act(a).max
        && f64::from(st.count(g, a)) >= max
    {
        // At most 0 times a week is a limit, not a preference: a build never spreads it.
        if max == 0.0 {
            return Err(rule::WEEKLY_MAX);
        }
        bends = gives_way(rule::WEEKLY_MAX)?;
    }
    if st.on_day(g, board.day_of(p), a) {
        bends |= gives_way(rule::ONCE_A_DAY)?;
    }
    if let Some(broken) = place_problem(st, a, division, p) {
        bends |= gives_way(broken)?;
    }
    for (i, next) in board.covers(a, p).enumerate().skip(1) {
        // GEN-3.8: a multi-block activity needs its whole length in consecutive Open, at-camp
        // cells whose times don't overlap each other.
        let k = board.cell(g, next);
        let mut before = board.covers(a, p).take(i);
        if !st.to_fill.has(k)
            || st.assigned.has(k)
            || before.any(|q| board.peers(q).contains(&next))
        {
            return Err(LENGTH);
        }
        if let Some(broken) = place_problem(st, a, division, next) {
            bends |= gives_way(broken)?;
        }
    }
    if !board.fits_day(a, p) {
        return Err(LENGTH);
    }
    // GEN-3.9: one placement per group across time-overlapping blocks.
    if board.covers(a, p).any(|q| busy_at(st, g, q)) {
        return Err(OVERLAP);
    }
    for q in board.covers(a, p) {
        if let Some(broken) = activity_problem(st, a, division, q) {
            bends |= gives_way(broken)?;
        }
    }
    if bend && !board.is_for(a, g) {
        bends |= gives_way(rule::ELIGIBILITY)?;
    }
    Ok(bends)
}

/// GEN-3.14: whether `a` can start a placement in this period as far as When it runs goes: it runs
/// then, and in each block of its length after it.
pub fn runs_here(st: &WeekState, a: Act, p: Period) -> bool {
    let board = &st.board;
    board.act(a).off.is_empty()
        || board.index_of(p).is_none()
        || !board.covers(a, p).any(|q| board.off_at(a, q))
}

/// The first reason `a` can't start here, or None when it can.
pub fn blocked_by(st: &mut WeekState, a: Act, g: Group, p: Period) -> Option<&'static str> {
    check(st, a, g, p, false).err()
}

/// Whether `a` can start here, bending nothing.
pub fn can_place(st: &mut WeekState, a: Act, g: Group, p: Period) -> bool {
    check(st, a, g, p, false).is_ok()
}

/// Whether placing `a` here would bend its weekly max, the one preference there is; None when a
/// limit forbids it (GEN-7.x).
pub fn allowed(st: &mut WeekState, a: Act, g: Group, p: Period) -> Option<bool> {
    check(st, a, g, p, true).ok()
}

/// Whether the group holds anything at a time overlapping this cell.
pub fn busy_at(st: &WeekState, g: Group, p: Period) -> bool {
    st.board.peers(p).iter().any(|&q| {
        let k = st.board.cell(g, q);
        st.assigned.has(k) || st.kept_keys.has(k)
    })
}

/// The head cell of the placement covering k (k itself unless it is a tail).
pub fn head_of(st: &WeekState, k: Cell) -> Cell {
    if !st.span_tails.has(k) {
        return k;
    }
    let board = &st.board;
    let cut = board.cut(k);
    let Some(d) = cut.day else {
        return k;
    };
    let before = board.index_of(cut.period).unwrap_or(0);
    board
        .periods_of(d)
        .iter()
        .take(before)
        .rev()
        .map(|&p| board.cell(cut.group, p))
        .find(|head| !st.span_tails.has(*head))
        .unwrap_or(k)
}

/// How far some groups are from their weekly minimums.
#[derive(Debug, Clone)]
pub struct Shortfall {
    /// Pairs of a group and an activity short.
    pub pairs: u32,
    /// Sessions short.
    pub sessions: f64,
    /// The pairs short, in the build's order.
    order: Vec<GroupAct>,
    /// The sessions each pair is short (always more than 0; 0 for one that isn't short).
    missing: Table<GroupAct, f64>,
}

impl Shortfall {
    /// Pairs short, then sessions short: what a move is weighed by.
    pub fn counts(&self) -> [f64; 2] {
        [f64::from(self.pairs), self.sessions]
    }

    /// The sessions a pair is short, 0 when it isn't.
    pub fn of(&self, k: GroupAct) -> f64 {
        *self.missing.get(k)
    }

    /// Each pair short and its sessions short, in the build's order.
    pub fn iter(&self) -> impl Iterator<Item = (GroupAct, f64)> {
        self.order.iter().map(|&k| (k, self.of(k)))
    }
}

/// How far these groups are from their weekly minimums.
pub fn shortfall(st: &WeekState, groups: impl IntoIterator<Item = Group>) -> Shortfall {
    let board = &st.board;
    let mut short = Shortfall {
        pairs: 0,
        sessions: 0.0,
        order: Vec::new(),
        missing: Table::filled(board.group_act_count(), 0.0),
    };
    for g in groups {
        for a in board.acts() {
            let missing = board.act(a).min - f64::from(st.count(g, a));
            if missing > 0.0 && board.is_for(a, g) {
                short.pairs += 1;
                short.sessions += missing;
                let k = board.group_act(g, a);
                if let Some(row) = short.missing.get_mut(k) {
                    if *row == 0.0 {
                        short.order.push(k);
                    }
                    *row = missing;
                }
            }
        }
    }
    short
}

/// GEN-3.12: for each early-week goal and group, the days that count: the first N days of this
/// week's run that the group is in (`setup.js` earlyDates).
pub fn read_early_goals(st: &mut WeekState) {
    let board = &st.board;
    let mut early = Ledger::default();
    for a in board.acts() {
        let Some((_, by_day)) = board.act(a).early else {
            continue;
        };
        for g in board.grid_groups() {
            let own: Vec<(Day, String)> = board
                .week_days()
                .zip(&st.model.days)
                .filter(|(_, day)| day.cells.has(board.group_id(g)))
                .map(|(d, day)| (d, text(Some(&day.date))))
                .collect();
            let dates: Vec<String> = own.iter().map(|(_, date)| date.clone()).collect();
            let counts = early_dates(&dates, by_day, &st.model.first_day);
            let days: Vec<Day> = own
                .into_iter()
                .filter(|(_, date)| counts.contains(date))
                .map(|(d, _)| d)
                .collect();
            early.set(board.act_group(a, g), days);
        }
    }
    st.early_days = early;
}

/// How many sessions of an early-week goal's activity the group has on the days that count, and
/// those days; none when it has no goal, or no day that counts.
pub fn early_sessions(st: &WeekState, a: Act, g: Group) -> Option<(u32, &[Day])> {
    let days = st.early_days.list(st.board.act_group(a, g));
    if days.is_empty() {
        return None;
    }
    Some((days.iter().map(|&d| st.count_on(g, d, a)).sum(), days))
}

/// GEN-3.13: -1 while a group still needs it early and this day counts, 1 once that day has
/// passed, 0 when met or no goal. Only sessions on the days that count meet it.
pub fn early_score(st: &WeekState, a: Act, g: Group, d: Day) -> i8 {
    let Some((goal, _)) = st.board.act(a).early else {
        return 0;
    };
    match early_sessions(st, a, g) {
        Some((had, days)) if f64::from(had) < goal => {
            if days.contains(&d) {
                -1
            } else {
                1
            }
        }
        _ => 0,
    }
}

/// The area of camp of what is in a group's cell: an activity's own, a fixed or recurring
/// activity's place's.
fn area_at(st: &WeekState, g: Group, p: Period) -> Option<&str> {
    let k = st.board.cell(g, p);
    let area = if let Some(a) = st.assigned.get(k) {
        st.board.act(*a).area.as_ref()
    } else {
        let item = &st.kept_cells.get(k)?.item;
        let kind = text(item.get("kind"));
        if kind != "F" && kind != "R" {
            return None;
        }
        let loc = st
            .model
            .set_time_location
            .get(item.get("id").unwrap_or(&Value::Null))?;
        st.model.areas.get(loc)
    };
    area.map(String::as_str).filter(|a| !a.is_empty())
}

/// How many more times the group would change area of camp that day with `a` placed at this period
/// (GEN-4.6): 0, 1 or 2, counted between the nearest placements before and after with an area.
pub fn walks_added(st: &WeekState, a: Act, g: Group, p: Period) -> i8 {
    let board = &st.board;
    // A blank area is no area, as JavaScript's `if (!here)` reads it.
    let here = board.act(a).area.as_deref().filter(|x| !x.is_empty());
    if here.is_none() {
        return 0;
    }
    let day = board.periods_of(board.day_of(p));
    let before = day
        .iter()
        .take(board.index_of(p).unwrap_or(0))
        .rev()
        .find_map(|&q| area_at(st, g, q));
    let last = board.covers(a, p).last().and_then(|q| board.index_of(q));
    let after = last
        .and_then(|last| day.get(last + 1..))
        .and_then(|rest| rest.iter().find_map(|&q| area_at(st, g, q)));
    let change =
        |x: Option<&str>, y: Option<&str>| i8::from(matches!((x, y), (Some(x), Some(y)) if x != y));
    change(before, here) + change(here, after) - change(before, after)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::read_setup;
    use crate::week_fixed::read_grid;
    use crate::week_rules::why;
    use serde_json::json;

    fn camp(blocks: Value, rows: &str) -> Value {
        json!({
            "programId": "p", "weekId": "w",
            "groups": [{ "id": "g1", "name": "Bunk 1", "division": "jr" }],
            "activities": [
                { "id": "hike", "name": "Hike", "length": 2, "location": "trail", "groupsAtOnce": 2 },
                { "id": "swim", "name": "Swim", "location": "lake", "groupsAtOnce": 1, "timesPerWeekMax": 1,
                  "offTimes": [{ "timeBlock": "b2", "day": "Monday" }] }
            ],
            "locations": [{ "id": "lake", "groupsThatFit": 1 }, { "id": "trail", "groupsThatFit": 2 }],
            "days": [{ "dateValue": "2026-07-06", "blocks": blocks,
                "groups": [{ "id": "g1" }],
                "items": [{ "kind": "A", "id": "swim", "name": "Swim" }],
                "rows": [rows] }]
        })
    }

    fn three() -> Value {
        json!([
            { "id": "b0", "startTime": "09:00", "endTime": "10:00" },
            { "id": "b1", "startTime": "10:00", "endTime": "11:00" },
            { "id": "b2", "startTime": "11:00", "endTime": "12:00" }
        ])
    }

    fn built(c: &Value) -> WeekState {
        let mut st = WeekState::new(&read_setup(c).unwrap());
        read_grid(&mut st);
        st
    }

    /// GEN-3.10: of overlapping blocks, the cells to fill are the choice holding the most activity
    /// time: two short blocks beat the one long block they overlap.
    #[test]
    fn gen_3_10_fills_two_short_blocks_over_one_long() {
        let blocks = json!([
            { "id": "long", "startTime": "09:00", "endTime": "11:00" },
            { "id": "s1", "startTime": "09:00", "endTime": "10:00" },
            { "id": "s2", "startTime": "10:00", "endTime": "11:00" }
        ]);
        let st = built(&camp(blocks, ",,"));
        assert_eq!(st.texts_of(&st.open_slots), ["g1|0|s1", "g1|0|s2"]);
        assert!(st.busy_then.has(st.cell_id("g1", 0, "long")));
    }

    /// GEN-3.2, 3.3, 3.8, 3.14: the first reason an activity can't start in a cell.
    #[test]
    fn gen_3_reasons_an_activity_cannot_start() {
        // Fill the open cells keeps the swim already in b0 (GEN-2.4).
        let mut c = camp(three(), "1,,");
        c["mode"] = json!("fillOpen");
        let mut st = built(&c);
        let (swim, hike, g) = (st.act_id("swim"), st.act_id("hike"), st.group_id("g1"));
        let [b1, b2] = ["b1", "b2"].map(|b| st.period_id(0, b));
        assert_eq!(blocked_by(&mut st, swim, g, b1), Some(rule::WEEKLY_MAX));
        assert_eq!(blocked_by(&mut st, swim, g, b2), Some(why::OFF_TIME));
        assert_eq!(blocked_by(&mut st, hike, g, b2), Some(why::LENGTH));
        assert!(can_place(&mut st, hike, g, b1));
        assert_eq!(st.rule_checks, 4);
        // The weekly max, a preference, gives way; once a day (GEN-3.3), a limit, doesn't, so
        // never-blank may not put it there.
        assert_eq!(check(&mut st, swim, g, b1, true), Err(rule::ONCE_A_DAY));
        assert_eq!(allowed(&mut st, swim, g, b1), None);
        assert_eq!(allowed(&mut st, swim, g, b2), None);
        st.daily_usage = Ledger::default();
        assert_eq!(allowed(&mut st, swim, g, b1), Some(true));
        assert_eq!(allowed(&mut st, hike, g, b1), Some(false));
        assert_eq!(st.rule_checks, 9);
    }

    /// GEN-3.11: the same camp draws the same tie-break keys, one per cell and activity.
    #[test]
    fn gen_3_11_tie_keys_are_drawn_from_the_seed() {
        let c = camp(three(), ",,");
        let mut a = built(&c);
        let mut b = built(&c);
        draw_tie_keys(&mut a);
        draw_tie_keys(&mut b);
        assert_eq!(a.tie_keys.rows().len(), 6);
        assert_eq!(a.tie_keys.rows(), b.tie_keys.rows());
        let mut want = stream_for(&format!("{}|2026-07-06|g1|b0", a.model.seed));
        let first = a.board.acts().next().unwrap();
        assert_eq!(tie_of(&a, &a.free_slots[0], first), Some(want.next_draw()));
    }
}
