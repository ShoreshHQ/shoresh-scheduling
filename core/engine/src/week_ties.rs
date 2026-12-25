//! GEN-8.33, 8.34: the last tie-breaks (`weekTies.js`). The week is built, and nothing a goal, a
//! limit, a lock or a hand edit decides is still open. Two of a group's own one-block sessions trade
//! cells when that leaves everything else as it is and the group has the same activity on
//! back-to-back days less often, or as often with fewer changes of area.
//!
//! What a trade can't change: how many times a group has each activity, so its weekly minimums and
//! limits; which cells are filled; an early-week goal. What it is refused for: someone would lead
//! two activities at once, or a cell left Open would need another reason ([`Rest`]). Left alone: a
//! cell the build tells the director it changed.

use std::rc::Rc;

use crate::week_options::{allowed, area_at, can_place};
use crate::week_search::days_proven_as_they_are;
use crate::week_state::{Act, Board, Cell, Day, Group, IdSet, Period, Table, WeekState};

/// Times each two of a group's cells are tried: a trade can make room for another.
const MOST_TIMES: u32 = 8;

/// What a trade must leave as it is, read once.
struct Rest {
    /// The cells left Open, and whether something set up for the group could go in each.
    open: Vec<(Group, Period, bool)>,
    /// The days whose Open cells' reasons hold only while each group keeps its day's activities.
    as_they_are: IdSet<Day>,
    /// The other activities someone who leads this one leads too.
    led_with: Table<Act, Vec<Act>>,
}

impl Rest {
    fn read(st: &mut WeekState) -> Self {
        let board = Rc::clone(&st.board);
        let cells = st.search.open_cells.iter().map(|c| board.sides(c.cell));
        let open: Vec<(Group, Period)> = cells.collect();
        let with = open.into_iter().map(|(g, p)| (g, p, takes_one(st, g, p)));
        let open = with.collect();
        let shares = |a: Act, o: Act| {
            let led = &board.act(o).leaders;
            let mut own = board.act(a).leaders.iter();
            a != o && own.any(|(id, _)| led.iter().any(|(other, _)| other == id))
        };
        let led_with = board
            .acts()
            .map(|a| board.acts().filter(|&o| shares(a, o)).collect())
            .collect();
        Self {
            open,
            as_they_are: days_proven_as_they_are(st),
            led_with: Table::new(led_with, Vec::new()),
        }
    }

    /// Whether the rest of the week is as it was, now that the group's two cells have traded.
    fn is_as_it_was(&self, st: &mut WeekState, g: Group, x: Period, y: Period) -> bool {
        let board = Rc::clone(&st.board);
        let days = [board.day_of(x), board.day_of(y)];
        !self.leads_two(st, g, x)
            && !self.leads_two(st, g, y)
            && self
                .open
                .iter()
                .filter(|(_, p, _)| days.contains(&board.day_of(*p)))
                .all(|&(g, p, took)| takes_one(st, g, p) == took)
    }

    /// Whether someone who leads the activity in this cell leads another one then (CORE-6.20).
    fn leads_two(&self, st: &WeekState, g: Group, p: Period) -> bool {
        let board = &st.board;
        let here = st.assigned.get(board.cell(g, p));
        here.is_some_and(|&a| {
            self.led_with.get(a).iter().any(|&o| {
                let users = st.activity_users.get(board.act_time(o, p));
                users.is_some_and(|list| !list.is_empty())
            })
        })
    }
}

/// Whether something set up for an Open cell's group could go in it as the week stands.
fn takes_one(st: &mut WeekState, g: Group, p: Period) -> bool {
    let board = Rc::clone(&st.board);
    let mut acts = board.eligible(g).iter();
    acts.any(|&a| allowed(st, a, g, p).is_some())
}

/// Breaks the week's last ties; whether anything moved.
pub(crate) fn break_last_ties(st: &mut WeekState) -> bool {
    let board = Rc::clone(&st.board);
    let rest = Rest::read(st);
    let mut said: IdSet<Cell> = IdSet::default();
    said.extend(st.search.moves.iter().map(|m| m.cell));
    let mut moved = false;
    for g in board.grid_groups() {
        let slots = st.open_slots_by_group.get(g).iter();
        let own: Vec<Period> = slots
            .filter_map(|&i| st.open_slots.get(i))
            .filter(|s| !said.has(s.cell))
            .filter(|s| {
                let held = st.assigned.get(s.cell);
                held.is_some_and(|&a| board.length(a) == 1)
            })
            .map(|s| s.period)
            .collect();
        let areas = |d| board.periods_of(d).iter().map(|&p| area_at(st, g, p));
        let areas = |d| areas(d).map(|area| area.map(str::to_owned)).collect();
        let mut areas = Table::new(board.week_days().map(areas).collect(), Vec::new());
        for _ in 0..MOST_TIMES {
            if !trade_each(st, &rest, &mut areas, g, &own) {
                break;
            }
            moved = true;
        }
    }
    moved
}

/// A group's areas each day, block by block.
type Areas = Table<Day, Vec<Option<String>>>;

/// Tries each two of a group's cells once, in order; whether any traded.
fn trade_each(
    st: &mut WeekState,
    rest: &Rest,
    areas: &mut Areas,
    g: Group,
    own: &[Period],
) -> bool {
    let mut any = false;
    for (i, &x) in own.iter().enumerate() {
        for &y in own.iter().skip(i + 1) {
            any |= trade(st, rest, areas, g, x, y).is_some();
        }
    }
    any
}

/// Trades what is in two of a group's cells, when that is better. What it would gain is counted
/// first, from the two cells alone, so the limits are only asked about a trade worth having.
fn trade(
    st: &mut WeekState,
    rest: &Rest,
    areas: &mut Areas,
    g: Group,
    x: Period,
    y: Period,
) -> Option<()> {
    let board = Rc::clone(&st.board);
    let a = *st.assigned.get(board.cell(g, x))?;
    let b = *st.assigned.get(board.cell(g, y))?;
    let (dx, dy) = (board.day_of(x), board.day_of(y));
    if a == b || !counts_alike(st, a, g, dx, dy) || !counts_alike(st, b, g, dx, dy) {
        return None;
    }
    if dx != dy && (rest.as_they_are.has(dx) || rest.as_they_are.has(dy)) {
        return None;
    }
    let days = if dx == dy {
        0
    } else {
        next_to(st, a, g, dy, dx) + next_to(st, b, g, dx, dy)
            - next_to(st, a, g, dx, dy)
            - next_to(st, b, g, dy, dx)
    };
    if days > 0 || days == 0 && !fewer_changes(&board, areas, [(x, a), (y, b)]) {
        return None;
    }
    st.unplace(a, g, x);
    st.unplace(b, g, y);
    if can_place(st, b, g, x) {
        st.place(b, g, x);
        if can_place(st, a, g, y) {
            st.place(a, g, y);
            if rest.is_as_it_was(st, g, x, y) {
                write_areas(&board, areas, [(x, b), (y, a)]);
                return Some(());
            }
            st.unplace(a, g, y);
        }
        st.unplace(b, g, x);
    }
    st.place(a, g, x);
    st.place(b, g, y);
    None
}

/// Whether trading what these two cells hold leaves fewer changes of area on their days.
fn fewer_changes(board: &Board, areas: &mut Areas, held: [(Period, Act); 2]) -> bool {
    let [(x, a), (y, b)] = held;
    if board.act(a).area == board.act(b).area {
        return false;
    }
    let (dx, dy) = (board.day_of(x), board.day_of(y));
    // One day's twice, when they share it: more or fewer all the same.
    let both = |areas: &Areas| changes(areas.get(dx)) + changes(areas.get(dy));
    let before = both(areas);
    write_areas(board, areas, [(x, b), (y, a)]);
    let after = both(areas);
    write_areas(board, areas, held);
    after < before
}

/// Writes the areas of these activities in these cells.
fn write_areas(board: &Board, areas: &mut Areas, held: [(Period, Act); 2]) {
    for (p, a) in held {
        let day = areas.get_mut(board.day_of(p));
        if let Some(at) = day.and_then(|day| day.get_mut(board.index_of(p))) {
            at.clone_from(&board.act(a).area);
        }
    }
}

/// How often the area changes in a day's areas, block by block (GEN-4.6): none is passed over.
fn changes(areas: &[Option<String>]) -> usize {
    let named = areas.iter().flatten();
    named
        .clone()
        .zip(named.skip(1))
        .filter(|(x, y)| x != y)
        .count()
}

/// Whether both days count toward the activity's early-week goal, or neither does.
fn counts_alike(st: &WeekState, a: Act, g: Group, x: Day, y: Day) -> bool {
    let days = st.early_days.list(st.board.act_group(a, g));
    days.contains(&x) == days.contains(&y)
}

/// How many of the days next to `at` the group has the activity on, but for the day it leaves.
fn next_to(st: &WeekState, a: Act, g: Group, at: Day, leaves: Day) -> i32 {
    let weekday = |d: Day| {
        let day = st.model.days.get(st.board.day_number(d));
        day.and_then(|day| day.weekday)
    };
    let here = st.board.day_number(at);
    let beside = |&d: &Day| {
        let there = st.board.day_number(d);
        let (one, next) = if there + 1 == here {
            (d, at)
        } else if here + 1 == there {
            (at, d)
        } else {
            return false;
        };
        // One day of the week is the day before the other: Friday and Monday aren't.
        let back_to_back = weekday(one).zip(weekday(next));
        back_to_back.is_some_and(|(one, next)| next == one % 7 + 1)
    };
    let days = st.board.week_days().filter(|&d| d != leaves).filter(beside);
    days.map(|d| i32::from(st.on_day(g, d, a))).sum()
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use crate::week::generate;

    /// A week of one time block a day for one group, Swim and Arts twice each, as built: 12 camps,
    /// each with its own tie keys.
    fn weeks(dates: [&str; 4], change: impl Fn(&mut Value)) -> Vec<String> {
        let act = |id: &str| {
            json!({ "id": id, "name": id, "noGroupLimit": true,
                                     "timesPerWeekMin": 2, "timesPerWeekMax": 2 })
        };
        let day = |date: &str| {
            json!({ "dateValue": date, "groups": [{ "id": "g" }],
            "blocks": [{ "id": "b", "startTime": "09:00", "endTime": "10:00" }],
            "items": [], "rows": [""] })
        };
        let mut camp = json!({ "weekId": "w", "groups": [{ "id": "g", "name": "G" }],
            "activities": [act("S"), act("A")], "days": dates.map(day) });
        change(&mut camp);
        (0..12)
            .map(|n| {
                camp["programId"] = json!(format!("p{n}"));
                let week = generate(&camp);
                let days = week["days"].as_array().unwrap().iter();
                days.map(|d| {
                    let held = d["rows"][0].as_str().unwrap().parse::<usize>().unwrap();
                    d["items"][held - 1]["id"].as_str().unwrap()
                })
                .collect()
            })
            .collect()
    }

    const MON_TO_THU: [&str; 4] = ["2026-07-06", "2026-07-07", "2026-07-08", "2026-07-09"];

    /// GEN-8.33: the same activity isn't on back-to-back days when two cells can trade.
    #[test]
    fn gen_8_33_not_on_back_to_back_days() {
        let weeks = weeks(MON_TO_THU, |_| {});
        assert!(
            weeks.iter().all(|w| w == "SASA" || w == "ASAS"),
            "{weeks:?}"
        );
    }

    /// GEN-8.33: Friday and the Monday after aren't back-to-back; a day of the week with no date
    /// that reads isn't next to any.
    #[test]
    fn gen_8_33_a_weekend_is_between() {
        let dates = ["2026-07-09", "2026-07-10", "2026-07-13", "2026-07-14"];
        let weeks = weeks(dates, |_| {});
        assert!(weeks.iter().all(|w| {
            !["SS", "AA"]
                .iter()
                .any(|two| w.starts_with(two) || w.ends_with(two))
        }));
        assert!(
            weeks.iter().any(|w| w == "SAAS" || w == "ASSA"),
            "{weeks:?}"
        );
    }

    /// GEN-8.33, CORE-6.20: a trade never has someone lead two activities at once. Dana leads Swim,
    /// and Archery, which another group has on the middle two days.
    #[test]
    fn gen_8_33_nobody_leads_two_at_once() {
        let led_by = |leaders: Value| {
            weeks(MON_TO_THU, move |camp| {
                camp["mode"] = json!("fillOpen");
                camp["activities"][0]["leaders"] = leaders.clone();
                let archery = json!({ "id": "R", "name": "R", "noGroupLimit": true,
                    "timesPerWeekMax": 0, "eligibleGroups": ["h"], "leaders": leaders.clone() });
                camp["activities"].as_array_mut().unwrap().push(archery);
                camp["groups"] = json!([{ "id": "g", "name": "G" }, { "id": "h", "name": "H" }]);
                for (d, day) in camp["days"].as_array_mut().unwrap().iter_mut().enumerate() {
                    day["groups"] = json!([{ "id": "g" }, { "id": "h" }]);
                    day["items"] = json!([{ "kind": "A", "id": "R", "name": "R" }]);
                    day["rows"] = json!(["", if d == 1 || d == 2 { "1" } else { "" }]);
                }
            })
        };
        let dana = json!([{ "staffMember": { "id": "s1", "name": "Dana" } }]);
        assert!(!led_by(json!([])).contains(&"SAAS".to_owned()));
        assert!(led_by(dana).contains(&"SAAS".to_owned()));
    }

    /// GEN-8.33: an early-week goal keeps its days.
    #[test]
    fn gen_8_33_an_early_goal_comes_first() {
        let weeks = weeks(MON_TO_THU, |camp| {
            camp["activities"][0]["earlyWeekCount"] = json!(2);
            camp["activities"][0]["earlyWeekByDay"] = json!("Tuesday");
        });
        assert!(weeks.iter().all(|w| w == "SSAA"), "{weeks:?}");
    }
}
