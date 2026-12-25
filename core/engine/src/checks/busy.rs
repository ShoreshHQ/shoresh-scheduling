//! A group with something in two time blocks whose times overlap (blocks that only touch
//! don't): each activity of the two is marked in its block.

use std::collections::HashMap;

use crate::week_rules::Rule;

use super::context::{Ctx, Mark, Placed};

/// A group busy twice at once, day by day, group by group in the grid's order, then by pairs
/// of blocks.
pub fn busy<'c>(cx: &Ctx<'c>) -> Vec<Mark<'c>> {
    // Who holds each group's cell in each block: the first placement met there.
    let mut holder: HashMap<(usize, &str), HashMap<usize, &'c Placed<'c>>> = HashMap::new();
    for s in &cx.slots {
        let (d, b) = s.at;
        for x in &s.here {
            holder
                .entry((d, x.p.group_id.as_str()))
                .or_default()
                .entry(b)
                .or_insert(x);
        }
    }
    let mut out = Vec::new();
    for (d, day) in cx.days.iter().enumerate().filter(|(_, d)| !d.problem) {
        let pairs: Vec<(usize, usize)> = day
            .blocks
            .iter()
            .enumerate()
            .flat_map(|(b1, x)| {
                day.blocks
                    .iter()
                    .enumerate()
                    .skip(b1 + 1)
                    .filter(move |(_, y)| x.overlaps(y))
                    .map(move |(b2, _)| (b1, b2))
            })
            .collect();
        if pairs.is_empty() {
            continue;
        }
        for g in &day.groups {
            let Some(held) = holder.get(&(d, g.id.as_str())) else {
                continue;
            };
            for &(b1, b2) in &pairs {
                let (Some(&p1), Some(&p2)) = (held.get(&b1), held.get(&b2)) else {
                    continue;
                };
                if p1 == p2 {
                    continue;
                }
                for (p, b) in [(p1, b1), (p2, b2)] {
                    if p.is_activity() {
                        out.push(cx.mark(p, Rule::Busy, Some(b)));
                    }
                }
            }
        }
    }
    out
}
