//! What the screen is told of a kept chain (GEN-8.28, 8.31): one of the cells it changed.

use crate::progress::{Named, Now};
use crate::week_search::SearchMove;
use crate::week_state::{Act, Day, Group, WeekState};

/// Says one of a kept chain's changes, then pauses: the cell the last resort left Open for the
/// group (`trade`); else one of the group's activities moved from one day to another, so it gets
/// `need` once more (`across`); else the cell `need` went into (`place`, `move`).
pub(super) fn tell(
    st: &mut WeekState,
    group: Group,
    need: Act,
    moves: &[SearchMove],
    last_resort: bool,
) {
    if !st.watched() {
        return;
    }
    if let Some(now) = change_to_say(st, group, need, moves, last_resort) {
        st.tell(now);
        st.pause();
    }
}

fn change_to_say(
    st: &WeekState,
    group: Group,
    need: Act,
    moves: &[SearchMove],
    last_resort: bool,
) -> Option<Now> {
    let board = &st.board;
    let cell = |code, m: &SearchMove| {
        let cut = board.cut(m.cell);
        Now {
            day: Some(m.day(board)),
            group: Some(Named::Text(cut.group)),
            block: Some(cut.period),
            ..Now::of(code, 8)
        }
    };
    let opened = |m: &&SearchMove| m.from.is_some() && m.to.is_none();
    if last_resort && let Some(left) = moves.iter().find(opened) {
        return Some(Now {
            to_activity: Some(need),
            for_group: Some(group),
            ..cell("trade", left)
        });
    }
    let named = board.named_group(group);
    let own = |m: &&SearchMove| board.named_group(board.cut(m.cell).group) == named;
    let mine = || moves.iter().filter(own);
    let needed = Some(board.named_act(need));
    let put = mine().find(|m| m.to == needed).or(moves.first())?;
    let day: Day = put.day(board);
    // An activity it had on that day, now on another.
    let moved = mine().find(|m| {
        let made_way = || mine().any(|x| x.day(board) == day && x.from == m.to);
        m.to.is_some() && m.to != needed && m.day(board) != day && made_way()
    });
    Some(if let Some(m) = moved {
        Now {
            day: Some(day),
            group: Some(Named::Id(group)),
            block: Some(board.cut(m.cell).period),
            activity: m.to,
            to_activity: Some(need),
            to_day: Some(m.day(board)),
            times: Some(st.count(group, need)),
            ..Now::of("across", 8)
        }
    } else if put.from.is_none() {
        Now {
            activity: put.to,
            ..cell("place", put)
        }
    } else {
        Now {
            activity: put.from,
            to_activity: put.to,
            ..cell("move", put)
        }
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::tests::{moved, week};
    use super::*;

    /// What is said of these changes, made for g's Swim: the code, the day, the group, the
    /// activity and the one after it.
    fn said(last_resort: bool, moves: &[(&str, usize, &str, &str, &str)]) -> String {
        let acts = json!([{ "id": "swim", "name": "Swim" }, { "id": "arts", "name": "Arts" },
                          { "id": "games", "name": "Games" }]);
        let st = week(2, &["g", "h"], &acts, &json!([]));
        let moves: Vec<SearchMove> = moves.iter().map(|&m| moved(&st, m)).collect();
        let (g, swim) = (st.group_id("g"), st.act_id("swim"));
        let now = change_to_say(&st, g, swim, &moves, last_resort).unwrap();
        let act = |a: Option<Act>| a.map_or("-", |a| st.board.act_text(a));
        let group = match now.group {
            None => "-".to_owned(),
            Some(Named::Id(g) | Named::Text(g)) => st.board.group_text(g),
        };
        let day = |d| st.board.day_number(d);
        let to_day = now
            .to_day
            .map_or(String::new(), |d| format!(" to day {}", day(d)));
        format!(
            "{} day {}{to_day}: {} {} {}",
            now.code,
            day(now.day.unwrap()),
            group,
            act(now.activity),
            act(now.to_activity)
        )
    }

    /// GEN-8.28: the group's activity that moved from the day the needed one went in to another is
    /// said; only a real move between days, made to make way.
    #[test]
    fn gen_8_28_says_a_move_between_days() {
        let swim_in = ("g", 0, "b0", "arts", "swim");
        let says = |other| said(false, &[swim_in, other]);
        let move_in = "move day 0: g arts swim";
        assert_eq!(
            says(("g", 1, "b0", "", "arts")),
            "across day 0 to day 1: g arts swim"
        );
        assert_eq!(says(("g", 0, "b1", "", "arts")), move_in);
        assert_eq!(says(("g", 1, "b0", "", "games")), move_in);
        assert_eq!(says(("h", 1, "b0", "", "arts")), move_in);
        let swim_twice = [
            swim_in,
            ("g", 0, "b1", "swim", "games"),
            ("g", 1, "b0", "", "swim"),
        ];
        assert_eq!(said(false, &swim_twice), move_in);
    }

    /// GEN-8.28, 8.31: else the group's own cell the activity went into; the cell left Open first,
    /// in the last resort only.
    #[test]
    fn gen_8_31_says_the_cell_left_open_in_the_last_resort() {
        let other_group = ("h", 0, "b1", "arts", "swim");
        let left = ("h", 0, "b0", "arts", "");
        let moves = [other_group, left, ("g", 0, "b0", "", "swim")];
        assert_eq!(said(false, &moves), "place day 0: g swim -");
        assert_eq!(said(true, &moves), "trade day 0: h - swim");
    }
}
