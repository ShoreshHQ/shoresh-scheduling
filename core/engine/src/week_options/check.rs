//! GEN-3.2 to 3.9 and 3.14: whether an activity may start in a cell, and the first thing that
//! keeps it out.

use crate::week_state::{Act, Division, Group, Period, WeekState};

use super::busy_at;

/// What keeps an activity out of a cell.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Blocker {
    /// GEN-3.14: it doesn't run then.
    OffTime,
    /// GEN-3.2: the group has its weekly maximum.
    WeeklyMax,
    /// GEN-3.3: the group has it that day.
    OnceADay,
    /// GEN-3.4: its place is full.
    PlaceCapacity,
    /// GEN-3.7: another division holds it or its place.
    SameDivision,
    /// GEN-3.8: there is no room for its full length.
    Length,
    /// GEN-3.9: the group is somewhere at an overlapping time.
    Overlap,
    /// GEN-3.6: no more groups can do it at once.
    GroupsAtOnce,
    /// GEN-3.1: it isn't set up for the group.
    Eligibility,
}

/// What keeps `a` from starting here, or None when nothing does.
pub fn blocked_by(st: &mut WeekState, a: Act, g: Group, p: Period) -> Option<Blocker> {
    check(st, a, g, p, Max::Kept).err()
}

/// Whether `a` can start here, bending nothing.
pub fn can_place(st: &mut WeekState, a: Act, g: Group, p: Period) -> bool {
    check(st, a, g, p, Max::Kept).is_ok()
}

/// Whether placing `a` here would bend its weekly max, the one rule that may give way; None when
/// another forbids it (GEN-7.1, 7.3).
pub fn allowed(st: &mut WeekState, a: Act, g: Group, p: Period) -> Option<bool> {
    check(st, a, g, p, Max::MayBend).ok()
}

/// Whether the weekly maximum may give way.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Max {
    Kept,
    MayBend,
}

/// Whether `a` can start at this cell and goes over its weekly max there, or the first thing that
/// keeps it out, in the desktop's blockedBy order. Counts one rule check (GEN-8.8).
fn check(st: &mut WeekState, a: Act, g: Group, p: Period, max: Max) -> Result<bool, Blocker> {
    st.rule_checks += 1;
    let st: &WeekState = st;
    let board = &st.board;
    if !runs_here(st, a, p) {
        return Err(Blocker::OffTime);
    }
    let reached = board.act(a).max.filter(|&most| st.sessions(g, a) >= most);
    // At most 0 times a week is a limit, not a preference: a build never spreads it (GEN-7.3).
    if reached.is_some_and(|most| max == Max::Kept || most == 0.0) {
        return Err(Blocker::WeeklyMax);
    }
    if st.on_day(g, board.day_of(p), a) {
        return Err(Blocker::OnceADay);
    }
    let division = board.division(g);
    for (i, (q, clear)) in board.covers_clear(a, p).enumerate() {
        // GEN-3.8: a multi-block activity needs its whole length in consecutive Open, at-camp
        // cells whose times don't overlap each other.
        let k = board.cell(g, q);
        if i > 0 && (!clear || !st.to_fill.has(k) || st.assigned.has(k)) {
            return Err(Blocker::Length);
        }
        place_takes(st, a, division, q)?;
    }
    if !board.fits_day(a, p) {
        return Err(Blocker::Length);
    }
    // GEN-3.9: one placement per group across time-overlapping blocks.
    if board.covers(a, p).any(|q| busy_at(st, g, q)) {
        return Err(Blocker::Overlap);
    }
    for q in board.covers(a, p) {
        activity_takes(st, a, division, q)?;
    }
    // GEN-3.1: every step tries only a group's own activities, but a week imported or moved about
    // can name another's; only the question that may bend the max refuses it.
    if max == Max::MayBend && !board.is_for(a, g) {
        return Err(Blocker::Eligibility);
    }
    Ok(reached.is_some())
}

/// GEN-3.14: whether `a` can start a placement in this period as far as When it runs goes: it runs
/// then, and in each block of its length after it. A block the day doesn't have is never left out.
pub fn runs_here(st: &WeekState, a: Act, p: Period) -> bool {
    let board = &st.board;
    // Most activities run whenever, and this is asked at every check.
    board.act(a).off.is_empty()
        || board.index_of(p).is_none()
        || !board.covers(a, p).any(|q| board.off_at(a, q))
}

/// GEN-3.4, 3.5, 3.7: whether `a`'s place takes one more group, of this division, then.
fn place_takes(st: &WeekState, a: Act, division: Division, p: Period) -> Result<(), Blocker> {
    let board = &st.board;
    let Some((l, fit)) = board.shared_place(a) else {
        return Ok(());
    };
    let there = board.place_time(l, p);
    let occupants = st.place_usage.list(there);
    let others = board.others_there(there);
    if full(occupants.len(), others, fit) {
        return Err(Blocker::PlaceCapacity);
    }
    // Same division only holds whoever arrived first, so the result can't depend on order.
    let theirs_kept = occupants
        .iter()
        .all(|o| !o.same_division || o.division == division);
    let own_kept = || {
        let mut electives = st.elective_divisions.list(there).iter();
        others <= 0.0
            && occupants.iter().all(|o| o.division == division)
            && electives.all(|x| *x == division)
    };
    if theirs_kept && (!board.act(a).same_division || own_kept()) {
        Ok(())
    } else {
        Err(Blocker::SameDivision)
    }
}

/// GEN-3.6, 3.7: whether the activity itself takes one more group, of this division, then.
fn activity_takes(st: &WeekState, a: Act, division: Division, p: Period) -> Result<(), Blocker> {
    let act = st.board.act(a);
    let then = st.board.act_time(a, p);
    let users = st.activity_users.list(then);
    let others = st.board.others_doing(then);
    if act.at_once.is_some_and(|n| full(users.len(), others, n)) {
        return Err(Blocker::GroupsAtOnce);
    }
    if act.same_division && (others > 0.0 || users.iter().any(|u| u.division != division)) {
        return Err(Blocker::SameDivision);
    }
    Ok(())
}

/// Whether this many groups, and other programs' (any number above 0, not always whole), leave no
/// room for another.
#[allow(clippy::cast_precision_loss)]
fn full(groups: usize, others: f64, most: f64) -> bool {
    groups as f64 + others >= most
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::tests::{built, camp, three};
    use super::*;
    use crate::week_state::Ledger;

    /// GEN-3.2, 3.3, 3.8, 3.14: the first reason an activity can't start in a cell.
    #[test]
    fn gen_3_reasons_an_activity_cannot_start() {
        // Fill the open cells keeps the swim already in b0 (GEN-2.4).
        let mut c = camp(&three(), "1,,");
        c["mode"] = json!("fillOpen");
        let mut st = built(&c);
        let (swim, hike, g) = (st.act_id("swim"), st.act_id("hike"), st.group_id("g1"));
        let [b1, b2] = ["b1", "b2"].map(|b| st.period_id(0, b));
        assert_eq!(blocked_by(&mut st, swim, g, b1), Some(Blocker::WeeklyMax));
        assert_eq!(blocked_by(&mut st, swim, g, b2), Some(Blocker::OffTime));
        assert_eq!(blocked_by(&mut st, hike, g, b2), Some(Blocker::Length));
        assert!(can_place(&mut st, hike, g, b1));
        assert_eq!(st.rule_checks, 4);
        // The weekly max, a preference, gives way; once a day (GEN-3.3), a limit, doesn't, so
        // never-blank may not put it there.
        let bent = check(&mut st, swim, g, b1, Max::MayBend);
        assert_eq!(bent, Err(Blocker::OnceADay));
        assert_eq!(allowed(&mut st, swim, g, b1), None);
        assert_eq!(allowed(&mut st, swim, g, b2), None);
        st.daily_usage = Ledger::default();
        assert_eq!(allowed(&mut st, swim, g, b1), Some(true));
        assert_eq!(allowed(&mut st, hike, g, b1), Some(false));
        assert_eq!(st.rule_checks, 9);
    }

    /// GEN-3.14: When it runs leaves out the boxes of blocks a day has. A camp with a "|" in an id
    /// can ask about a block the day doesn't have, and then nothing is left out.
    #[test]
    fn gen_3_14_a_block_the_day_does_not_have_is_never_left_out() {
        let mut c = camp(&three(), ",,");
        let mut tuesday = c["days"][0].clone();
        tuesday["dateValue"] = json!("2026-07-07");
        tuesday["blocks"][0]["id"] = json!("b0|x");
        tuesday["blocks"][2]["id"] = json!("b3");
        c["days"] = json!([c["days"][0], tuesday]);
        c["activities"][1]["offTimes"] = json!([
            { "timeBlock": "b2", "day": "Monday" }, { "timeBlock": "b2", "day": "Tuesday" }
        ]);
        let st = built(&c);
        let swim = st.act_id("swim");
        assert!(!runs_here(&st, swim, st.period_id(0, "b2")));
        let missing = st.period_id(1, "b2");
        assert_eq!(st.board.index_of(missing), None);
        assert!(runs_here(&st, swim, missing));
    }

    /// Where two things keep an activity out, the first in the desktop's order is the one told: a
    /// full place before its division, and before a length that doesn't fit further on.
    #[test]
    fn the_first_reason_is_told() {
        let mut c = camp(&three(), ",,");
        let hut = json!({ "id": "hut", "name": "Hut", "groupsThatFit": 1 });
        c["locations"].as_array_mut().unwrap().push(hut);
        for (act, same) in [(0, true), (1, false)] {
            c["activities"][act]["location"] = json!("hut");
            c["activities"][act]["sameDivisionOnly"] = json!(same);
        }
        c["groups"] = json!([
            { "id": "g1", "name": "Bunk 1", "division": "jr" },
            { "id": "g2", "name": "Bunk 2", "division": "sr" }
        ]);
        c["days"][0]["groups"] = json!([{ "id": "g1" }, { "id": "g2" }]);
        c["days"][0]["rows"] = json!([",,", ",,"]);
        let mut st = built(&c);
        let (swim, hike, g1, g2) = (
            st.act_id("swim"),
            st.act_id("hike"),
            st.group_id("g1"),
            st.group_id("g2"),
        );
        let [b1, b2] = ["b1", "b2"].map(|b| st.period_id(0, b));
        st.place(swim, g2, b1);
        let full = Some(Blocker::PlaceCapacity);
        assert_eq!(blocked_by(&mut st, hike, g1, b1), full);
        st.unplace(swim, g2, b1);
        // Only the tail is in a filled cell now, and at a full place: no room comes first.
        st.place(swim, g2, b2);
        st.place(swim, g1, b2);
        assert_eq!(blocked_by(&mut st, hike, g1, b1), Some(Blocker::Length));
        // The day ends before the hike does, and its place is full: the place comes first.
        assert_eq!(blocked_by(&mut st, hike, g1, b2), full);
    }

    /// GEN-3.1: an activity not set up for the group is refused where the max may bend, as each
    /// step that asks so may ask about any. Where it can't, only the group's own are asked about.
    #[test]
    fn gen_3_1_only_the_question_that_may_bend_refuses_another_groups_activity() {
        let mut c = camp(&three(), ",,");
        c["eligibilities"] = json!([{ "id": "e", "activity": "hike", "group": "another" }]);
        let mut st = built(&c);
        let (hike, g, b0) = (st.act_id("hike"), st.group_id("g1"), st.period_id(0, "b0"));
        assert_eq!(allowed(&mut st, hike, g, b0), None);
        assert!(can_place(&mut st, hike, g, b0));
    }

    /// GEN-3.4, 3.6: groups there and other programs', added up as they are, against the most.
    #[test]
    fn gen_3_6_a_part_of_a_group_counts_as_sent() {
        assert!(full(1, 0.5, 1.5) && full(1, 1.0, 2.0));
        assert!(!full(1, 0.5, 2.0) && !full(0, 0.5, 1.0));
    }
}
