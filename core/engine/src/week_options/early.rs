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

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::super::tests::{built, camp, three};
    use super::*;
    use crate::week_state::Id;

    /// GEN-3.12, 3.13: the first days the group is in count; a session on one meets the goal, one
    /// later doesn't.
    #[test]
    fn gen_3_12_and_3_13_the_groups_first_days_count() {
        let mut c = camp(&three(), ",,");
        c["activities"][1]["earlyWeekCount"] = json!(1);
        c["activities"][1]["earlyWeekByDay"] = json!("Tuesday");
        let day = c["days"][0].clone();
        let days = (6..11).map(|n| {
            let mut day = day.clone();
            day["dateValue"] = json!(format!("2026-07-{n:02}"));
            if n == 7 {
                day["groups"] = json!([]);
                day["rows"] = json!([]);
            }
            day
        });
        c["days"] = days.collect();
        let mut st = built(&c);
        read_early_goals(&mut st);
        let (swim, hike, g) = (st.act_id("swim"), st.act_id("hike"), st.group_id("g1"));
        let [mon, tue, wed, thu] = [0, 1, 2, 3].map(Day::new);
        assert_eq!(early_sessions(&st, swim, g), Some((0, &[mon, wed][..])));
        assert_eq!(early_sessions(&st, hike, g), None);
        let scores = |st: &WeekState| [mon, tue, wed, thu].map(|d| early_score(st, swim, g, d));
        assert_eq!(scores(&st), [-1, 1, -1, 1]);
        assert_eq!(early_score(&st, hike, g, mon), 0);
        st.place(swim, g, st.period_id(3, "b0"));
        assert_eq!(scores(&st), [-1, 1, -1, 1]);
        st.place(swim, g, st.period_id(2, "b0"));
        assert_eq!(scores(&st), [0; 4]);
    }
}
