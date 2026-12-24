//! GEN-4.6: walks between areas of camp, the last thing weighed before the tie-break draw.

use serde_json::Value;

use crate::js::text;
use crate::week_state::{Act, Group, Period, WeekState};

/// How many more times the group would change area of camp that day with `a` placed at this period
/// (GEN-4.6): 0, 1 or 2, counted between the nearest placements before and after with an area.
pub fn walks_added(st: &WeekState, a: Act, g: Group, p: Period) -> i8 {
    let board = &st.board;
    let here = named(board.act(a).area.as_ref());
    if here.is_none() {
        return 0;
    }
    let day = board.periods_of(board.day_of(p));
    let area = |&q: &Period| area_at(st, g, q);
    let first = board.index_of(p).unwrap_or(0);
    let before = day.iter().take(first).rev().find_map(area);
    let last = board.covers(a, p).last().and_then(|q| board.index_of(q));
    let after = last.and_then(|last| day.iter().skip(last + 1).find_map(area));
    let walk = |x: Option<&str>, y| i8::from(x.zip(y).is_some_and(|(x, y)| x != y));
    walk(before, here) + walk(here, after) - walk(before, after)
}

/// The area of camp of what is in a group's cell: an activity's own, a fixed or recurring
/// activity's place's.
fn area_at(st: &WeekState, g: Group, p: Period) -> Option<&str> {
    let k = st.board.cell(g, p);
    if let Some(&a) = st.assigned.get(k) {
        return named(st.board.act(a).area.as_ref());
    }
    let item = &st.kept_cells.get(k)?.item;
    if !matches!(text(item.get("kind")).as_str(), "F" | "R") {
        return None;
    }
    let id = item.get("id").unwrap_or(&Value::Null);
    named(st.model.areas.get(st.model.set_time_location.get(id)?))
}

/// An area, unless it is blank: a blank area is no area.
fn named(area: Option<&String>) -> Option<&str> {
    area.map(String::as_str).filter(|x| !x.is_empty())
}
