//! The rules a placement breaks on its own, said once for the whole placement: over its weekly
//! limit (GEN-9.2), twice in a day, not set up for its group, and outside When it runs
//! (GEN-3.16).

use std::cmp::Ordering;

use crate::js::compare_text;
use crate::order::sort_by;
use crate::setup::off_key;
use crate::week_rules::Rule;
use crate::words::Named;

use super::context::{Ctx, Mark, Placed, grouped};

/// Where `list.slice(start)` starts in JavaScript: the start truncated, from the end when
/// negative, within the list.
fn slice_start(len: usize, start: f64) -> usize {
    let s = start.trunc();
    #[allow(clippy::cast_precision_loss)]
    let len = len as f64;
    let at = if s < 0.0 {
        (len + s).max(0.0)
    } else {
        s.min(len)
    };
    // A whole number from 0 to the list's length.
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let at = at as usize;
    at
}

/// Placements in the order they happen: by day, start time (a block without one last), place
/// in the day, block id.
fn in_week_order<'c>(list: &[&'c Placed<'c>]) -> Vec<&'c Placed<'c>> {
    let start = |x: &Placed<'_>| x.day.blocks.get(x.p.first).and_then(|b| b.start);
    let mut out = list.to_vec();
    sort_by(&mut out, |a, b| {
        compare_text(&a.day.date, &b.day.date)
            .then_with(|| match (start(a), start(b)) {
                (Some(x), Some(y)) => x.cmp(&y),
                (Some(_), None) => Ordering::Less,
                (None, Some(_)) => Ordering::Greater,
                (None, None) => Ordering::Equal,
            })
            .then(a.p.first.cmp(&b.p.first))
            .then_with(|| compare_text(a.day.block_id(a.p.first), b.day.block_id(b.p.first)))
    });
    out
}

/// GEN-9.2: over its weekly limit dots only the sessions past it, the latest first, an unlocked
/// one before a locked one.
pub fn weekly_max<'c>(cx: &Ctx<'c>) -> Vec<Mark<'c>> {
    let mut out = Vec::new();
    let by_group = grouped(cx.activities(), |x| {
        Some(format!("{}|{}", x.p.group_id, x.p.id))
    });
    for (_, list) in by_group {
        let Some(act) = list.first().and_then(|x| x.act) else {
            continue;
        };
        let dotted: Vec<&Placed<'_>> = match act.raw.max {
            Some(0.0) => list.into_iter().filter(|x| !x.locked).collect(),
            #[allow(clippy::cast_precision_loss)]
            Some(max) if list.len() as f64 > max => {
                let (unlocked, kept): (Vec<_>, Vec<_>) =
                    in_week_order(&list).into_iter().partition(|x| !x.locked);
                #[allow(clippy::cast_precision_loss)]
                let (extra, u, l) = (
                    list.len() as f64 - max,
                    unlocked.len() as f64,
                    kept.len() as f64,
                );
                let from_locked = (extra - u).max(0.0);
                let a = slice_start(unlocked.len(), u - extra.min(u));
                let b = slice_start(kept.len(), l - from_locked);
                unlocked
                    .into_iter()
                    .skip(a)
                    .chain(kept.into_iter().skip(b))
                    .collect()
            }
            _ => Vec::new(),
        };
        out.extend(
            dotted
                .into_iter()
                .map(|x| cx.mark(x, Rule::WeeklyMax, None)),
        );
    }
    out
}

/// An activity twice in a group's day: every session of it that day.
pub fn once_a_day<'c>(cx: &Ctx<'c>) -> Vec<Mark<'c>> {
    grouped(cx.activities(), |x| {
        Some(format!("{}|{}|{}", x.p.group_id, x.p.d, x.p.id))
    })
    .into_iter()
    .filter(|(_, list)| list.len() > 1)
    .flat_map(|(_, list)| list)
    .map(|x| cx.mark(x, Rule::OnceADay, None))
    .collect()
}

/// An activity placed for a group it isn't set up for.
pub fn eligibility<'c>(cx: &Ctx<'c>) -> Vec<Mark<'c>> {
    cx.activities()
        .filter(|x| cx.m.not_for(&x.p.id, &x.p.group_id))
        .map(|x| {
            let n = Named {
                group: x.p.group_name.clone(),
                ..Named::default()
            };
            cx.mark_with(x, Rule::Eligibility, &n, None)
        })
        .collect()
}

/// GEN-3.16: an activity placed where When it runs leaves it out is shown, never refused.
pub fn off_time<'c>(cx: &Ctx<'c>) -> Vec<Mark<'c>> {
    cx.activities()
        .filter(|x| {
            let (Some(act), Some(weekday)) = (x.act, x.day.weekday) else {
                return false;
            };
            x.day
                .blocks
                .iter()
                .skip(x.p.first)
                .take(x.p.length)
                .any(|b| act.raw.off.contains(&off_key(&b.id, weekday)))
        })
        .map(|x| cx.mark(x, Rule::OffTime, None))
        .collect()
}
