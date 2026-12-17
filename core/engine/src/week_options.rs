//! Protocol step 3, each cell's options (`weekOptions.js`; GEN-3.1 to GEN-3.14). Which of a
//! group's overlapping cells are the ones to fill, whether an activity may start in a cell (and,
//! for never-blank, every rule it would bend there), the early-in-the-week goal, and the stable
//! tie-break draws. Nothing here changes the week except the work counted and the draws and early
//! days read once at the start; it only answers questions about it.

use std::collections::BTreeSet;

use serde_json::Value;

use crate::js::{Ledger, text};
use crate::random::stream_for;
use crate::setup::{Activity, early_dates, off_key};
use crate::week_rules::why::{LENGTH, OFF_TIME, OVERLAP};
use crate::week_rules::{PREFERENCES, lex_less, rule};
use crate::week_state::{Slot, WeekState, block_text, cell_key};

/// Overlapping Open cells in one group's day beyond which every choice isn't weighed.
const MAX_CONTESTED: usize = 12;

/// GEN-3.10: of a group's Open cells on a day (block indexes, in order), the ones to fill. Cells
/// overlapping a kept cell are left out; among the rest, of every choice of cells that don't
/// overlap, the one that holds the most activity time given the activities' lengths, then the
/// most room for this group's multi-block activities, then the earliest ends; past 12 overlapping
/// cells, earliest end first. The same cells whatever order anything is filled in.
pub fn fillable(
    st: &WeekState,
    d: usize,
    open: &[usize],
    covered: &BTreeSet<usize>,
    eligible: &[usize],
) -> BTreeSet<usize> {
    let blocks = st.blocks_of(d);
    let peer_indexes = |b: usize| -> Vec<Option<usize>> {
        blocks.get(b).map_or_else(Vec::new, |block| {
            st.peers(d, &block_text(block))
                .iter()
                .map(|id| st.block_idx(d, id))
                .collect()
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
    for a in &st.acts {
        if !lengths.contains(&a.span) {
            lengths.push(a.span);
        }
    }
    let own_long: Vec<f64> = eligible
        .iter()
        .filter_map(|&i| st.acts.get(i))
        .filter(|a| a.span > 1.0)
        .map(|a| a.span)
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

/// Where there are too many overlapping cells to weigh every choice: earliest end first.
fn earliest_ends(
    st: &WeekState,
    d: usize,
    free: &[usize],
    settled: &[usize],
    peer_indexes: &dyn Fn(usize) -> Vec<Option<usize>>,
) -> BTreeSet<usize> {
    let blocks = st.blocks_of(d);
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
    let mut ties = Ledger::new();
    for s in &st.free_slots {
        let date = st
            .days()
            .get(s.day)
            .map_or_else(|| "undefined".to_owned(), |d| text(Some(&d.date)));
        let mut next = stream_for(&format!("{}|{date}|{}|{}", st.model.seed, s.g, s.block));
        for a in &st.acts {
            ties.set(
                format!("{}|{}", WeekState::key_of(s), text(Some(&a.id))),
                next.next_draw(),
            );
        }
    }
    st.tie_keys = ties;
}

/// A cell's tie-break draw for an activity.
pub fn tie_of(st: &WeekState, s: &Slot, act: &Activity) -> Option<f64> {
    st.tie_keys
        .get(&format!("{}|{}", WeekState::key_of(s), text(Some(&act.id))))
        .copied()
}

fn division_of_group(st: &WeekState, g: &Value) -> Value {
    st.model
        .groups
        .get(g)
        .map_or(Value::Null, |grp| grp.division.clone())
}

/// GEN-3.4, 3.5, 3.7: why the place can't take `act` for this group at this block.
fn place_problems(
    st: &WeekState,
    act: &Activity,
    division: &Value,
    d: usize,
    b: &str,
) -> Vec<&'static str> {
    let loc = &act.location_id;
    let Some(fit) = (!loc.is_null()).then(|| st.model.fit.get(loc)).flatten() else {
        return Vec::new();
    };
    let k = format!("{}|{d}|{b}", text(Some(loc)));
    let occupants = st.place_usage.get(&k).map_or(&[][..], Vec::as_slice);
    let others = st
        .model
        .other_place
        .get(&Value::from(k.clone()))
        .copied()
        .unwrap_or(0.0);
    let mut found = Vec::new();
    #[allow(clippy::cast_precision_loss)]
    if occupants.len() as f64 + others >= *fit {
        found.push(rule::PLACE_CAPACITY);
    }
    // Same division only holds whoever arrived first, so the result can't depend on order.
    let electives = st.elective_divisions.get(&k);
    if (act.same_division
        && (others > 0.0
            || occupants.iter().any(|o| o.division != *division)
            || electives.is_some_and(|e| e.iter().any(|x| x != division))))
        || occupants
            .iter()
            .any(|o| o.same_division && o.division != *division)
    {
        found.push(rule::SAME_DIVISION);
    }
    found
}

/// GEN-3.6, 3.7: why the activity itself can't take one more group at this block.
fn activity_problems(
    st: &WeekState,
    act: &Activity,
    division: &Value,
    d: usize,
    b: &str,
) -> Vec<&'static str> {
    let k = format!("{}|{d}|{b}", text(Some(&act.id)));
    let users = st.activity_users.get(&k).map_or(&[][..], Vec::as_slice);
    let others = st
        .model
        .other_activity
        .get(&Value::from(k.clone()))
        .copied()
        .unwrap_or(0.0);
    let mut found = Vec::new();
    #[allow(clippy::cast_precision_loss)]
    if act
        .at_once
        .is_some_and(|n| users.len() as f64 + others >= n)
    {
        found.push(rule::GROUPS_AT_ONCE);
    }
    if act.same_division && (others > 0.0 || users.iter().any(|u| u.division != *division)) {
        found.push(rule::SAME_DIVISION);
    }
    found
}

/// What [`check`] found: the activity can't go here at all (with the first reason), or it can,
/// bending these rules (none when it fits cleanly).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Checked {
    /// It can't go here: the first reason, in the desktop's blockedBy order.
    No(&'static str),
    /// It can, bending these rules (with `all`; always empty without).
    Bends(Vec<&'static str>),
}

/// GEN-3.2 to 3.9, 3.14: whether `act` can start at this cell. Without `all`, the first reason
/// it can't; with `all`, every rule it would bend, or No when a length, overlap or When it runs
/// forbids it outright. Counts one rule check (GEN-8.8).
pub fn check(
    st: &mut WeekState,
    act: &Activity,
    g: &Value,
    d: usize,
    b: &str,
    all: bool,
) -> Checked {
    st.rule_checks += 1;
    let gs = text(Some(g));
    let id = text(Some(&act.id));
    if !act.off.is_empty() && !runs_through(st, act, d, b) {
        return Checked::No(OFF_TIME);
    }
    let mut found: Vec<&'static str> = Vec::new();
    let note = |found: &mut Vec<&'static str>, code| {
        if !found.contains(&code) {
            found.push(code);
        }
    };
    let division = division_of_group(st, g);
    if let Some(max) = act.max
        && f64::from(st.count(&gs, &id)) >= max
    {
        // At most 0 times a week is a limit, not a preference: a build never spreads it.
        if max == 0.0 || !all {
            return Checked::No(rule::WEEKLY_MAX);
        }
        note(&mut found, rule::WEEKLY_MAX);
    }
    if st.on_day(&gs, d, &id) {
        if !all {
            return Checked::No(rule::ONCE_A_DAY);
        }
        note(&mut found, rule::ONCE_A_DAY);
    }
    let problems = place_problems(st, act, &division, d, b);
    if let Some(first) = problems.first() {
        if !all {
            return Checked::No(first);
        }
        problems.into_iter().for_each(|p| note(&mut found, p));
    }
    let mut own = vec![b.to_owned()];
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let span = act.span as usize;
    if span > 1 {
        let idx = st.block_idx(d, b);
        for i in 1..span {
            let next = idx.and_then(|x| st.blocks_of(d).get(x + i)).map(block_text);
            let fits = next.as_ref().is_some_and(|next| {
                let nk = cell_key(&gs, d, next);
                st.open_slot_by_key.as_ref().is_some_and(|o| o.has(&nk))
                    && !st.assigned.has(&nk)
                    && !own.iter().any(|o| st.peers(d, o).contains(next))
            });
            // GEN-3.8: a multi-block activity needs its whole length in consecutive Open,
            // at-camp cells whose times don't overlap each other.
            let (true, Some(next)) = (fits, next) else {
                return Checked::No(LENGTH);
            };
            let problems = place_problems(st, act, &division, d, &next);
            if let Some(first) = problems.first() {
                if !all {
                    return Checked::No(first);
                }
                problems.into_iter().for_each(|p| note(&mut found, p));
            }
            own.push(next);
        }
    }
    // GEN-3.9: one placement per group across time-overlapping blocks.
    for o in &own {
        for peer in st.peers(d, o) {
            let pk = cell_key(&gs, d, peer);
            if st.assigned.has(&pk) || st.kept_keys.has(&pk) {
                return Checked::No(OVERLAP);
            }
        }
    }
    for o in &own {
        let problems = activity_problems(st, act, &division, d, o);
        if let Some(first) = problems.first() {
            if !all {
                return Checked::No(first);
            }
            problems.into_iter().for_each(|p| note(&mut found, p));
        }
    }
    if all && !st.eligible(act, g) {
        note(&mut found, rule::ELIGIBILITY);
    }
    Checked::Bends(found)
}

/// GEN-3.14: whether `act` can run in block b and each block of its length after it on day d.
fn runs_through(st: &WeekState, act: &Activity, d: usize, b: &str) -> bool {
    let blocks = st.blocks_of(d);
    let Some(idx) = st.block_idx(d, b) else {
        return true;
    };
    let weekday = st.days().get(d).and_then(|day| day.weekday);
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let span = act.span as usize;
    (0..span).all(|i| {
        blocks.get(idx + i).is_none_or(|block| {
            let b = block_text(block);
            let key = weekday.map_or_else(|| format!("{b}|null"), |w| off_key(&b, w));
            !act.off.contains(&key)
        })
    })
}

/// Whether `act` can start a placement at this cell as far as When it runs goes.
pub fn runs_here(st: &WeekState, act: &Activity, d: usize, b: &str) -> bool {
    act.off.is_empty() || runs_through(st, act, d, b)
}

/// The first reason `act` can't start here, or None when it can.
pub fn blocked_by(
    st: &mut WeekState,
    act: &Activity,
    g: &Value,
    d: usize,
    b: &str,
) -> Option<&'static str> {
    match check(st, act, g, d, b, false) {
        Checked::No(why) => Some(why),
        Checked::Bends(_) => None,
    }
}

/// Whether `act` can start here, bending nothing.
pub fn can_place(st: &mut WeekState, act: &Activity, g: &Value, d: usize, b: &str) -> bool {
    blocked_by(st, act, g, d, b).is_none()
}

/// The bends placing `act` here would need: None when a limit forbids it (only the preferences
/// bend, GEN-7.x).
pub fn allowed(
    st: &mut WeekState,
    act: &Activity,
    g: &Value,
    d: usize,
    b: &str,
) -> Option<Vec<&'static str>> {
    match check(st, act, g, d, b, true) {
        Checked::Bends(bends) if bends.iter().all(|r| PREFERENCES.contains(r)) => Some(bends),
        _ => None,
    }
}

/// Whether the group holds anything at a time overlapping this cell.
pub fn busy_at(st: &WeekState, g: &str, d: usize, b: &str) -> bool {
    st.peers(d, b).iter().any(|p| {
        let pk = cell_key(g, d, p);
        st.assigned.has(&pk) || st.kept_keys.has(&pk)
    })
}

/// The head cell of the placement covering k (k itself unless it is a tail).
pub fn head_of(st: &WeekState, k: &str) -> String {
    if !st.span_tails.has(k) {
        return k.to_owned();
    }
    let mut parts = k.split('|');
    let (Some(g), Some(d), Some(b)) = (parts.next(), parts.next(), parts.next()) else {
        return k.to_owned();
    };
    let Ok(d) = d.parse::<usize>() else {
        return k.to_owned();
    };
    let blocks = st.blocks_of(d);
    for i in (0..st.block_idx(d, b).unwrap_or(0)).rev() {
        if let Some(block) = blocks.get(i) {
            let hk = cell_key(g, d, &block_text(block));
            if !st.span_tails.has(&hk) {
                return hk;
            }
        }
    }
    k.to_owned()
}

/// How far these groups are from their weekly minimums: (pairs short, sessions short), and the
/// sessions short per `group|activity` pair.
pub fn shortfall(st: &WeekState, groups: &[Value]) -> ((u32, f64), Ledger<f64>) {
    let (mut pairs, mut sessions) = (0, 0.0);
    let mut short = Ledger::new();
    for g in groups {
        let gs = text(Some(g));
        for act in &st.acts {
            let id = text(Some(&act.id));
            let missing = act.min - f64::from(st.count(&gs, &id));
            if missing > 0.0 && st.eligible(act, g) {
                pairs += 1;
                sessions += missing;
                short.set(format!("{gs}|{id}"), missing);
            }
        }
    }
    ((pairs, sessions), short)
}

/// GEN-3.12: for each early-week goal and group, the day indexes that count: the first N days of
/// this week's run that the group is in (`setup.js` earlyDates).
pub fn read_early_goals(st: &mut WeekState) {
    let mut early = Ledger::new();
    let first_day = &st.model.first_day;
    for act in &st.acts {
        let Some((_, by_day)) = act.early else {
            continue;
        };
        for g in &st.model.group_ids {
            let own: Vec<_> = st.days().iter().filter(|day| day.cells.has(g)).collect();
            let dates: Vec<String> = own.iter().map(|day| text(Some(&day.date))).collect();
            let counts = early_dates(&dates, by_day, first_day);
            early.set(
                format!("{}|{}", text(Some(&act.id)), text(Some(g))),
                own.iter()
                    .filter(|day| counts.contains(&text(Some(&day.date))))
                    .map(|day| day.index)
                    .collect::<Vec<_>>(),
            );
        }
    }
    st.early_days = early;
}

/// GEN-3.13: -1 while a group still needs it early and this day counts, 1 once that day has
/// passed, 0 when met or no goal. Only sessions on the days that count meet it.
pub fn early_score(st: &WeekState, act: &Activity, g: &str, d: usize) -> i8 {
    let Some((count, _)) = act.early else {
        return 0;
    };
    let id = text(Some(&act.id));
    let Some(days) = st
        .early_days
        .get(&format!("{id}|{g}"))
        .filter(|x| !x.is_empty())
    else {
        return 0;
    };
    let early: u32 = days
        .iter()
        .map(|day| {
            st.daily_usage
                .get(&format!("{g}|{day}|{id}"))
                .copied()
                .unwrap_or(0)
        })
        .sum();
    if f64::from(early) >= count {
        0
    } else if days.contains(&d) {
        -1
    } else {
        1
    }
}

/// The area of camp of what is in a group's cell: an activity's own, a fixed or recurring
/// activity's place's.
fn area_at(st: &WeekState, g: &str, d: usize, b: &str) -> Option<String> {
    let k = cell_key(g, d, b);
    if let Some(id) = st.assigned.get(&k) {
        return st
            .act_by_id(id)
            .and_then(|i| st.acts.get(i))
            .and_then(|a| a.area.clone())
            .filter(|a| !a.is_empty());
    }
    let (item, _) = st.kept_cells.get(&k)?;
    let kind = text(item.get("kind"));
    if kind != "F" && kind != "R" {
        return None;
    }
    let loc = st
        .model
        .set_time_location
        .get(item.get("id").unwrap_or(&Value::Null))?;
    st.model.areas.get(loc).cloned().filter(|a| !a.is_empty())
}

/// How many more times the group would change area of camp that day with act placed at block b
/// (GEN-4.6): 0, 1 or 2, counted between the nearest placements before and after with an area.
pub fn walks_added(st: &WeekState, act: &Activity, g: &str, d: usize, b: &str) -> i8 {
    // A blank area is no area, as JavaScript's `if (!here)` reads it.
    let Some(here) = act.area.clone().filter(|a| !a.is_empty()) else {
        return 0;
    };
    let own = st.own_blocks(act, d, b);
    let blocks = st.blocks_of(d);
    let first = own.first().and_then(|o| st.block_idx(d, o)).unwrap_or(0);
    let before = (0..first).rev().find_map(|i| {
        blocks
            .get(i)
            .and_then(|x| area_at(st, g, d, &block_text(x)))
    });
    let last = own.last().and_then(|o| st.block_idx(d, o));
    let after = last
        .map_or(0..0, |last| last + 1..blocks.len())
        .find_map(|i| {
            blocks
                .get(i)
                .and_then(|x| area_at(st, g, d, &block_text(x)))
        });
    let change = |x: Option<&String>, y: Option<&String>| {
        i8::from(matches!((x, y), (Some(x), Some(y)) if x != y))
    };
    change(before.as_ref(), Some(&here)) + change(Some(&here), after.as_ref())
        - change(before.as_ref(), after.as_ref())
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

    fn act(st: &WeekState, id: &str) -> Activity {
        st.acts[st.act_by_id(id).unwrap()].clone()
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
        let open: Vec<_> = st.open_slots.iter().map(|s| s.block.clone()).collect();
        assert_eq!(open, vec!["s1", "s2"]);
        assert!(st.busy_then.has("g1|0|long"));
    }

    /// GEN-3.2, 3.3, 3.8, 3.14: the first reason an activity can't start in a cell.
    #[test]
    fn gen_3_reasons_an_activity_cannot_start() {
        // Fill the open cells keeps the swim already in b0 (GEN-2.4).
        let mut c = camp(three(), "1,,");
        c["mode"] = json!("fillOpen");
        let mut st = built(&c);
        let (swim, hike, g) = (act(&st, "swim"), act(&st, "hike"), json!("g1"));
        assert_eq!(
            blocked_by(&mut st, &swim, &g, 0, "b1"),
            Some(rule::WEEKLY_MAX)
        );
        assert_eq!(blocked_by(&mut st, &swim, &g, 0, "b2"), Some(why::OFF_TIME));
        assert_eq!(blocked_by(&mut st, &hike, &g, 0, "b2"), Some(why::LENGTH));
        assert!(can_place(&mut st, &hike, &g, 0, "b1"));
        assert_eq!(st.rule_checks, 4);
        // Every rule it would bend: the weekly max, a preference, and once a day (GEN-3.3), a
        // limit, so never-blank may not put it there.
        assert_eq!(
            check(&mut st, &swim, &g, 0, "b1", true),
            Checked::Bends(vec![rule::WEEKLY_MAX, rule::ONCE_A_DAY])
        );
        assert_eq!(allowed(&mut st, &swim, &g, 0, "b1"), None);
        assert_eq!(allowed(&mut st, &swim, &g, 0, "b2"), None);
    }

    /// GEN-3.11: the same camp draws the same tie-break keys, one per cell and activity.
    #[test]
    fn gen_3_11_tie_keys_are_drawn_from_the_seed() {
        let c = camp(three(), ",,");
        let mut a = built(&c);
        let mut b = built(&c);
        draw_tie_keys(&mut a);
        draw_tie_keys(&mut b);
        assert_eq!(a.tie_keys.len(), 6);
        assert_eq!(a.tie_keys, b.tie_keys);
        let s = a.free_slots[0].clone();
        let mut want = stream_for(&format!("{}|2026-07-06|g1|b0", a.model.seed));
        let first = act(&a, &text(Some(&a.acts[0].id)));
        assert_eq!(tie_of(&a, &s, &first), Some(want.next_draw()));
    }
}
