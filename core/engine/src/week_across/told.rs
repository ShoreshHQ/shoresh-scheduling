//! What the screen is told of a kept chain (GEN-8.28, 8.31): one of the cells it changed.

use serde_json::Value;

use crate::progress::Now;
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
        st.tell(|_| now);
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
    let (group_id, need_id) = (board.group_id(group), &board.act(need).id);
    let block = |m: &SearchMove| Value::from(board.block(board.cut(m.cell).period));
    let cell = |code, m: &SearchMove| {
        let of = Value::from(board.group_text(board.cut(m.cell).group));
        Now::in_day(code, board.day_number(m.day(board)), of, block(m))
    };
    let opened = |m: &&SearchMove| m.from.is_some() && m.to.is_none();
    if last_resort && let Some(left) = moves.iter().find(opened) {
        return Some(Now {
            to_activity: need_id.clone(),
            for_group: Some(group_id.clone()),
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
            group: group_id.clone(),
            block: block(m),
            activity: board.text_of(m.to),
            to_activity: need_id.clone(),
            to_day: Some(board.day_number(m.day(board))),
            times: Some(st.count(group, need)),
            ..Now::of("across", 8)
        }
        .on(board.day_number(day))
    } else if put.from.is_none() {
        Now {
            activity: board.text_of(put.to),
            ..cell("place", put)
        }
    } else {
        Now {
            activity: board.text_of(put.from),
            to_activity: board.text_of(put.to),
            ..cell("move", put)
        }
    })
}
