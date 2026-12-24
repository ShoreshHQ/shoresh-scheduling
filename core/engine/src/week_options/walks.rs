//! GEN-4.6: walks between areas of camp, the last thing weighed before the tie-break draw.

use serde_json::Value;

use crate::js::text;
use crate::week_state::{Act, Group, Period, WeekState};

/// How many more times the group would change area of camp that day with `a` placed at this period
/// (GEN-4.6): 0, 1 or 2, counted between the nearest placements before and after with an area.
pub fn walks_added(st: &WeekState, a: Act, g: Group, p: Period) -> i8 {
    let board = &st.board;
    let here = board.act(a).area.as_deref();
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
/// activity's place's. A blank area was read as none (`setup::area_key`).
fn area_at(st: &WeekState, g: Group, p: Period) -> Option<&str> {
    let k = st.board.cell(g, p);
    if let Some(&a) = st.assigned.get(k) {
        return st.board.act(a).area.as_deref();
    }
    let item = &st.kept_cells.get(k)?.item;
    if !matches!(text(item.get("kind")).as_str(), "F" | "R") {
        return None;
    }
    let id = item.get("id").unwrap_or(&Value::Null);
    let place = st.model.set_time_location.get(id)?;
    st.model.areas.get(place).map(String::as_str)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::tests::{built, camp, three};
    use super::*;

    /// GEN-4.6: changes of area are counted between the nearest placements with one; what has no
    /// area, or a blank one, is walked past.
    #[test]
    fn gen_4_6_walks_between_the_nearest_areas() {
        let mut c = camp(&three(), "1,,2");
        c["mode"] = json!("fillOpen");
        let at = |id: &str| json!({ "id": id, "name": id, "location": id, "noGroupLimit": true });
        c["activities"] = json!([
            at("lake"),
            at("field"),
            at("hut"),
            at("nowhere"),
            at("hike")
        ]);
        c["activities"][4]["location"] = json!("hut");
        c["activities"][4]["length"] = json!(2);
        c["recurringActivities"] = json!([{ "id": "lunch", "name": "Lunch", "location": "field" }]);
        c["fixedActivities"] = json!([{ "id": "flag", "name": "Flag", "location": "field" }]);
        c["locations"] = json!([
            { "id": "lake", "area": "North" }, { "id": "field", "area": "South" },
            { "id": "hut", "area": "East" }, { "id": "nowhere", "area": "" }
        ]);
        c["days"][0]["items"] = json!([
            { "kind": "A", "id": "lake", "name": "Lake" },
            { "kind": "R", "id": "lunch", "name": "Lunch" },
            { "kind": "A", "id": "nowhere", "name": "Nowhere" },
            { "kind": "F", "id": "flag", "name": "Flag" }
        ]);
        let mut walks = |rows: &str, act: &str, block: &str| {
            c["days"][0]["rows"] = json!([rows]);
            let st = built(&c);
            walks_added(
                &st,
                st.act_id(act),
                st.group_id("g1"),
                st.period_id(0, block),
            )
        };
        // Between north and south already one walk: either adds none, a third area one more.
        assert_eq!(walks("1,,2", "lake", "b1"), 0);
        assert_eq!(walks("1,,2", "field", "b1"), 0);
        assert_eq!(walks("1,,2", "hut", "b1"), 1);
        assert_eq!(walks("1,,1", "field", "b1"), 2);
        assert_eq!(walks("1,3,", "field", "b2"), 1);
        assert_eq!(walks(",3,2", "lake", "b0"), 1);
        assert_eq!(walks("1,,2", "nowhere", "b1"), 0);
        assert_eq!(walks(",,", "lake", "b1"), 0);
        assert_eq!(walks("1,2,", "field", "b2"), 0);
        assert_eq!(walks(",4,", "lake", "b0"), 1);
        // After a multi-block activity is after all of it.
        assert_eq!(walks(",1,", "hike", "b0"), 0);
    }
}
