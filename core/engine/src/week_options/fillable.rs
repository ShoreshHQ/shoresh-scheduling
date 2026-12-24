//! GEN-3.10: where a group's blocks overlap in time, which of its Open cells are the ones to fill.
//! A cell is named here by its block's place in the day.

use std::collections::BTreeSet;

use crate::setup::Block;
use crate::week_state::{Act, Board, Day, Period, WeekState};

/// Overlapping Open cells in one group's day beyond which every choice isn't weighed.
const MAX_CONTESTED: usize = 12;

/// GEN-3.10: of a group's Open cells on a day (in order), the ones to fill. Cells overlapping a
/// kept cell are left out; among the rest, of every choice of cells that don't overlap, the one
/// that holds the most activity time given the activities' lengths, then the most room for this
/// group's multi-block activities, then the earliest ends; past 12 overlapping cells, earliest end
/// first. The same cells whatever order anything is filled in.
pub fn fillable(
    st: &WeekState,
    d: Day,
    open: &[usize],
    covered: &BTreeSet<usize>,
    eligible: &[Act],
) -> BTreeSet<usize> {
    let day = DayBlocks::new(st, d);
    let open = open.iter().copied();
    let free: Vec<usize> = open
        .filter(|&b| !day.overlaps(b, |x| covered.contains(&x)))
        .collect();
    let (contested, settled): (Vec<usize>, Vec<usize>) = free
        .iter()
        .partition(|&&b| day.overlaps(b, |x| free.contains(&x)));
    let picked = if contested.is_empty() {
        Vec::new()
    } else if contested.len() > MAX_CONTESTED {
        earliest_ends(&day, contested, &settled)
    } else {
        most_held(&day, &contested, &settled, eligible)
    };
    settled.into_iter().chain(picked).collect()
}

/// A day's blocks.
struct DayBlocks<'a> {
    board: &'a Board,
    periods: &'a [Period],
    blocks: &'a [Block],
}

impl<'a> DayBlocks<'a> {
    fn new(st: &'a WeekState, d: Day) -> Self {
        let day = st.model.days.get(st.board.day_number(d));
        Self {
            board: &st.board,
            periods: st.board.periods_of(d),
            blocks: day.map_or(&[], |day| &day.blocks),
        }
    }

    /// Whether the block overlaps one of these in time. Of a day's blocks that share an id, only
    /// the last is ever the one overlapped, so this can hold one way round and not the other.
    fn overlaps(&self, b: usize, these: impl Fn(usize) -> bool) -> bool {
        let peers = self
            .periods
            .get(b)
            .map_or(&[][..], |&p| self.board.peers(p));
        let mut peers = peers.iter().filter_map(|&q| self.board.index_of(q));
        peers.any(these)
    }

    /// When the block ends, then when it starts.
    fn end_and_start(&self, b: usize) -> (f64, f64) {
        self.blocks.get(b).map_or((0.0, 0.0), |x| {
            (x.end.unwrap_or(0.0), x.start.unwrap_or(0.0))
        })
    }
}

/// Where there are too many overlapping cells to weigh every choice: earliest end first, then
/// earliest start, each that overlaps none already chosen.
fn earliest_ends(day: &DayBlocks, mut contested: Vec<usize>, settled: &[usize]) -> Vec<usize> {
    contested.sort_by(|&x, &y| {
        let ((x_end, x_start), (y_end, y_start)) = (day.end_and_start(x), day.end_and_start(y));
        x_end.total_cmp(&y_end).then(x_start.total_cmp(&y_start))
    });
    let mut picked: Vec<usize> = Vec::new();
    for b in contested {
        if !day.overlaps(b, |x| settled.contains(&x) || picked.contains(&x)) {
            picked.push(b);
        }
    }
    picked
}

/// Of every choice of the overlapping cells, the one that with the settled ones holds the most
/// activity time, then the most of this group's multi-block activities, then ends earliest; the
/// first such choice, counting them as binary numbers.
fn most_held(
    day: &DayBlocks,
    contested: &[usize],
    settled: &[usize],
    eligible: &[Act],
) -> Vec<usize> {
    let room = room_by_run(day.board, eligible, contested.len() + settled.len());
    let chosen = |choice: u32| {
        let cells = contested.iter().enumerate();
        cells.filter_map(move |(i, &b)| (choice & (1 << i) != 0).then_some(b))
    };
    let clear = |&choice: &u32| {
        let picked: Vec<usize> = chosen(choice).collect();
        !picked
            .iter()
            .any(|&b| day.overlaps(b, |x| picked.contains(&x)))
    };
    let weigh = |choice: u32| {
        let mut cells: Vec<usize> = chosen(choice).chain(settled.iter().copied()).collect();
        cells.sort_unstable();
        let runs = cells.chunk_by(|x, y| x + 1 == *y);
        let held = runs
            .filter_map(|run| room.get(run.len()))
            .fold(Room::default(), |sum, run| Room {
                held: sum.held + run.held,
                long: sum.long + run.long,
            });
        let ends: f64 = chosen(choice).map(|b| day.end_and_start(b).0).sum();
        (held, ends, choice)
    };
    let best = (0..1 << contested.len())
        .filter(clear)
        .map(weigh)
        .min_by(|(x, x_ends, _), (y, y_ends, _)| y.cmp(x).then(x_ends.total_cmp(y_ends)));
    best.map_or_else(Vec::new, |(_, _, choice)| chosen(choice).collect())
}

/// What activities can hold of some cells: more held first, then more by the group's own
/// multi-block activities.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
struct Room {
    held: usize,
    long: usize,
}

/// The most that activities, laid end to end, can hold of a run of cells next to each other, for
/// each length of run up to `longest`.
fn room_by_run(board: &Board, eligible: &[Act], longest: usize) -> Vec<Room> {
    let lengths: BTreeSet<usize> = board.acts().map(|a| board.length(a)).collect();
    let own_long = |n: usize| n > 1 && eligible.iter().any(|&a| board.length(a) == n);
    let lengths: Vec<(usize, usize)> = lengths
        .into_iter()
        .map(|n| (n, if own_long(n) { n } else { 0 }))
        .collect();
    let mut room = vec![Room::default()];
    for cells in 1..=longest {
        // The last cell held by nothing, or by the end of an activity of some length.
        let ending = lengths.iter().filter_map(|&(n, long)| {
            let before = room.get(cells.checked_sub(n)?)?;
            Some(Room {
                held: before.held + n,
                long: before.long + long,
            })
        });
        let most = ending.chain(room.last().copied()).max();
        room.push(most.unwrap_or_default());
    }
    room
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::super::tests::{blocks, built, camp};

    /// The blocks to fill of a day of these, by id.
    fn filled(of: &[(&str, &str, &str)], hike_is_for: &str) -> Vec<String> {
        let mut c = camp(&blocks(of), &",".repeat(of.len() - 1));
        c["eligibilities"] = json!([{ "id": "e", "activity": "hike", "group": hike_is_for }]);
        let st = built(&c);
        let cells = st.open_slots.iter();
        cells.map(|s| st.board.block(s.period).to_owned()).collect()
    }

    /// GEN-3.10: of overlapping blocks, the cells to fill are the choice holding the most activity
    /// time: two short blocks beat the one long block they overlap.
    #[test]
    fn gen_3_10_fills_two_short_blocks_over_one_long() {
        let blocks = blocks(&[
            ("long", "09:00", "11:00"),
            ("s1", "09:00", "10:00"),
            ("s2", "10:00", "11:00"),
        ]);
        let st = built(&camp(&blocks, ",,"));
        assert_eq!(st.texts_of(&st.open_slots), ["g1|0|s1", "g1|0|s2"]);
        assert!(st.busy_then.has(st.cell_id("g1", 0, "long")));
    }

    /// GEN-3.10: of choices holding as much, the one with room for the group's own multi-block
    /// activity; for a group that has none, the one that ends earliest.
    #[test]
    fn gen_3_10_then_multi_block_room_then_the_earliest_ends() {
        let day = [
            ("a", "10:00", "11:00"),
            ("beside", "11:30", "12:30"),
            ("sooner", "11:15", "12:15"),
        ];
        assert_eq!(filled(&day, "g1"), ["a", "beside"]);
        assert_eq!(filled(&day, "another"), ["a", "sooner"]);
    }

    /// GEN-3.10: up to 12 overlapping cells every choice is weighed; past that, earliest end first,
    /// which leaves no room for two blocks in a row here.
    #[test]
    fn gen_3_10_past_12_overlapping_cells_earliest_end_first() {
        let hours: Vec<[String; 3]> = (8..14)
            .map(|h| ["00", "40", "50"].map(|m| format!("{h:02}:{m}")))
            .collect();
        let ids: Vec<[String; 2]> = (0..6)
            .map(|i| [format!("late{i}"), format!("early{i}")])
            .collect();
        let mut day: Vec<(&str, &str, &str)> = Vec::new();
        for ([start, early, late], [late_id, early_id]) in hours.iter().zip(&ids) {
            day.push((late_id, start, late));
            day.push((early_id, start, early));
        }
        let twelve = filled(&day, "g1");
        assert_eq!(twelve.len(), 6);
        assert!(twelve.iter().any(|id| id.starts_with("late")));
        day.insert(0, ("latest", "08:00", "08:55"));
        let thirteen = filled(&day, "g1");
        let early: Vec<&String> = ids.iter().map(|[_, early]| early).collect();
        assert_eq!(thirteen.iter().collect::<Vec<_>>(), early);
    }

    /// GEN-3.10: past 12, of two that end together the one that starts first, and none over a cell
    /// already settled. That takes two blocks whose ids read the same, one with no id and one
    /// called "null", the later at a time the group isn't at camp: it is the one the settled cell
    /// overlaps, so only the earlier has a choice to lose.
    #[test]
    fn gen_3_10_past_12_the_earlier_start_and_nothing_over_a_settled_cell() {
        let ids: Vec<String> = (0..13).map(|i| format!("m{i}")).collect();
        let starts: Vec<String> = (0..13).map(|i| format!("09:{:02}", 30 - i)).collect();
        let mut day: Vec<(&str, &str, &str)> = ids
            .iter()
            .zip(&starts)
            .map(|(id, start)| (id.as_str(), start.as_str(), "10:00"))
            .collect();
        assert_eq!(filled(&day, "g1"), ["m12"]);
        day.extend([
            ("null", "11:00", "12:00"),
            ("settled", "11:30", "12:30"),
            ("no id", "14:00", "15:00"),
        ]);
        let mut c = camp(&blocks(&day), &",".repeat(day.len() - 1));
        c["days"][0]["blocks"][15]["id"] = json!(null);
        let morning = |b: &Value| json!({ "id": b["id"], "partOfDay": "Morning" });
        let own = c["days"][0]["blocks"].as_array().unwrap();
        c["timeBlocks"] = own[..15].iter().map(morning).collect();
        c["groups"][0]["availability"] = json!("MorningOnly");
        c["activities"] = json!([{ "id": "swim", "name": "Swim" }]);
        let st = built(&c);
        assert_eq!(st.texts_of(&st.open_slots), ["g1|0|m12", "g1|0|settled"]);
        // Up to 12, the settled cell isn't in the way: the two are weighed as one run, as the old
        // build weighed them (no placement can then take both, GEN-3.9).
        let blocks = c["days"][0]["blocks"].as_array_mut().unwrap();
        blocks.drain(..13);
        c["activities"] = json!([{ "id": "hike", "name": "Hike", "length": 2 }]);
        let st = built(&c);
        assert_eq!(st.texts_of(&st.open_slots), ["g1|0|null", "g1|0|settled"]);
    }

    /// GEN-3.10: a run of cells holds what activities laid end to end can, a cell left over: with
    /// only a two-block hike, three in a row hold as much as two, so the earlier end decides.
    #[test]
    fn gen_3_10_a_run_may_have_a_cell_left_over() {
        let day = [
            ("a", "09:00", "10:00"),
            ("sooner", "10:00", "10:45"),
            ("b", "11:00", "12:00"),
            ("later", "10:00", "10:50"),
        ];
        let mut c = camp(&blocks(&day), ",,,");
        c["activities"] = json!([{ "id": "hike", "name": "Hike", "length": 2 }]);
        let st = built(&c);
        let filled = st.texts_of(&st.open_slots);
        assert_eq!(filled, ["g1|0|a", "g1|0|sooner", "g1|0|b"]);
    }
}
