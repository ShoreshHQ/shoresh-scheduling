//! GEN-3.12, 3.13: goals to have an activity early in the week.

use crate::js::text;
use crate::setup::early_dates;
use crate::week_state::{Act, Day, Group, Ledger, WeekState};

/// GEN-3.12: reads, for each early-week goal and group, the days that count.
pub fn read_early_goals(st: &mut WeekState) {
    let board = &st.board;
    let mut early = Ledger::default();
    for a in board.acts() {
        if let Some((_, by_day)) = board.act(a).early {
            for g in board.grid_groups() {
                early.set(board.act_group(a, g), days_that_count(st, g, by_day));
            }
        }
    }
    st.early_days = early;
}

/// The first days of this week's run that the group is in, up to the goal's (`setup.js`
/// earlyDates).
fn days_that_count(st: &WeekState, g: Group, by_day: u32) -> Vec<Day> {
    let board = &st.board;
    let days = board.week_days().zip(&st.model.days);
    let (own, dates): (Vec<Day>, Vec<String>) = days
        .filter(|(_, day)| day.cells.has(board.group_id(g)))
        .map(|(d, day)| (d, text(Some(&day.date))))
        .unzip();
    let counts = early_dates(&dates, by_day, &st.model.first_day);
    let own = own.into_iter().zip(&dates);
    own.filter(|(_, date)| counts.contains(date))
        .map(|(d, _)| d)
        .collect()
}

/// How many sessions of an early-week goal's activity the group has on the days that count, and
/// those days; none when it has no goal, or no day that counts.
pub fn early_sessions(st: &WeekState, a: Act, g: Group) -> Option<(u32, &[Day])> {
    let days = st.early_days.list(st.board.act_group(a, g));
    let had = days.iter().map(|&d| st.count_on(g, d, a)).sum();
    (!days.is_empty()).then_some((had, days))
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
