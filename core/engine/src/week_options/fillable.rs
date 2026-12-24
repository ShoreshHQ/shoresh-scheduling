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
    use super::super::tests::{blocks, built, camp};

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
}
