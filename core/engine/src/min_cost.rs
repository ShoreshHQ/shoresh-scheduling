//! Min-cost max-flow assignment of rows (campers) to columns (offerings), as `electiveEngine`'s
//! `minCostAssign.js` does it, step for step, so ties break the same way (ADR 0016; the
//! desktop's D11: optimal, not greedy).
//!
//! Successive shortest paths with Bellman-Ford. Each pass seats the unseated row with the
//! cheapest path (the lowest row on a tie), found by one search backwards from the columns with
//! room; if that search doesn't settle, the pass falls back to searching from every unseated
//! row. Every sum and comparison is a double's, in JavaScript's order. A sweep goes on only from
//! what the sweep before changed: from anything else it would find nothing new, so the answers
//! and the ties are those of sweeping it all.
//!
//! That fallback, and the path walk's exits for a missing or looping path, are reachable only
//! from a seating with a negative-cost cycle in it. Successive shortest paths from no seats never
//! makes one with whole ranks, all a camp can store: each pass seats along a cheapest path, so the
//! seating stays cheapest for its size. Fractional ranks can reach it by rounding: sums taken in
//! another order differ in their last digit, and a cycle that costs nothing reads as below 0. The
//! walk's bound is Rust's own: the JavaScript's walk has none, and on such a table loops for ever
//! where this one gives up and leaves the rows still waiting unseated. The unit tests below pin
//! such a table, and reach each search directly from a seating with a cycle.

/// What a row costs in a column it may not take.
pub const FORBIDDEN: f64 = f64::INFINITY;

/// Not reached yet by a search.
const INF: f64 = f64::INFINITY;

/// Each row's column, or `None` where it couldn't be seated. `cost` is the table row after row,
/// one number per column ([`FORBIDDEN`] where the pairing isn't allowed); `room` how many rows
/// each column takes.
pub fn min_cost_assign(cost: &[f64], room: &[u32]) -> Vec<Option<usize>> {
    if room.is_empty() {
        return Vec::new();
    }
    let rows = cost.len() / room.len();
    let mut seating = Seating {
        cost,
        room: room.to_vec(),
        seat: vec![None; rows],
    };
    for _ in 0..rows {
        let Some(path) = seating.next_path() else {
            break;
        };
        seating.take(&path);
    }
    seating.seat
}

/// The cheapest way found to seat a row: what it costs, and the moves, last one first.
struct Path {
    cost: f64,
    moves: Vec<(usize, usize)>,
}

/// The rows seated so far.
struct Seating<'a> {
    cost: &'a [f64],
    /// Seats left in each column.
    room: Vec<u32>,
    /// Each row's column.
    seat: Vec<Option<usize>>,
}

impl Seating<'_> {
    /// A row's cost in each column.
    fn costs(&self, row: usize) -> &[f64] {
        let cols = self.room.len();
        self.cost.get(row * cols..(row + 1) * cols).unwrap_or(&[])
    }

    fn cost_at(&self, row: usize, col: usize) -> f64 {
        self.costs(row).get(col).copied().unwrap_or(FORBIDDEN)
    }

    fn has_room(&self, col: usize) -> bool {
        self.room.get(col).is_some_and(|r| *r > 0)
    }

    fn unseated(&self) -> impl Iterator<Item = usize> {
        let rows = self.seat.iter().enumerate();
        rows.filter(|(_, seat)| seat.is_none()).map(|(row, _)| row)
    }

    /// The path that seats one more row the cheapest.
    fn next_path(&self) -> Option<Path> {
        let Some(to_open) = self.costs_to_open() else {
            let mut best: Option<Path> = None;
            for path in self.unseated().filter_map(|row| self.cheapest_path(row)) {
                if best.as_ref().is_none_or(|b| path.cost < b.cost) {
                    best = Some(path);
                }
            }
            return best;
        };
        let mut best: Option<(usize, f64)> = None;
        for (row, (seat, &cost)) in self.seat.iter().zip(&to_open).enumerate() {
            if seat.is_none() && cost < best.map_or(INF, |b| b.1) {
                best = Some((row, cost));
            }
        }
        self.cheapest_path(best?.0)
    }

    /// Every row's cheapest path to a column with room, searched backwards from those columns
    /// over the same edges [`Seating::cheapest_path`] uses. `None` if it doesn't settle.
    fn costs_to_open(&self) -> Option<Vec<f64>> {
        let mut to_row = vec![INF; self.seat.len()];
        let mut to_col = vec![INF; self.room.len()];
        // The columns the last sweep changed, with what each costs now.
        let mut moved: Vec<(usize, f64)> = Vec::new();
        for (col, to) in to_col.iter_mut().enumerate() {
            if self.has_room(col) {
                *to = 0.0;
                moved.push((col, 0.0));
            }
        }
        for _ in 0..self.seat.len() + self.room.len() {
            let mut changed = false;
            // A row reaches a column it isn't in. Its own is left out by name: with fractional
            // ranks, rounding can make stepping back into it look cheaper, and move a seat.
            for (row, (seat, to)) in self.seat.iter().zip(&mut to_row).enumerate() {
                let costs = self.costs(row);
                for &(col, from) in &moved {
                    let cost = costs.get(col).map_or(INF, |c| c + from);
                    if cost < *to && *seat != Some(col) {
                        *to = cost;
                        changed = true;
                    }
                }
            }
            moved.clear();
            // A full column is left by moving a row seated in it.
            for (row, (seat, from)) in self.seat.iter().zip(&to_row).enumerate() {
                let Some(col) = seat.filter(|c| !self.has_room(*c)) else {
                    continue;
                };
                let cost = from - self.cost_at(row, col);
                if let Some(to) = to_col.get_mut(col).filter(|to| cost < **to) {
                    *to = cost;
                    moved.push((col, cost));
                    changed = true;
                }
            }
            if !changed {
                return Some(to_row);
            }
        }
        None
    }

    /// The cheapest way to seat `row`, possibly by moving rows already seated to other columns.
    fn cheapest_path(&self, row: usize) -> Option<Path> {
        let mut to_row = vec![INF; self.seat.len()];
        // What each column costs to reach, and the row that steps into it.
        let mut to_col: Vec<(f64, Option<usize>)> = vec![(INF, None); self.room.len()];
        // The rows the last sweep changed, with what each costs now.
        let mut moved = vec![(row, 0.0)];
        for _ in 0..self.seat.len() + self.room.len() {
            for &(row, from) in &moved {
                let seat = self.seat.get(row).copied().flatten();
                for (col, (cost, to)) in self.costs(row).iter().zip(&mut to_col).enumerate() {
                    let cost = from + cost;
                    if cost < to.0 && seat != Some(col) {
                        *to = (cost, Some(row));
                    }
                }
            }
            moved.clear();
            // Leaving a full column means moving whoever sits in it, refunding their cost: the
            // residual edge that makes the result optimal rather than greedy.
            for (row, (seat, to)) in self.seat.iter().zip(&mut to_row).enumerate() {
                let Some(col) = seat.filter(|c| !self.has_room(*c)) else {
                    continue;
                };
                let from = to_col.get(col).map_or(INF, |c| c.0);
                let cost = from - self.cost_at(row, col);
                if cost < *to {
                    *to = cost;
                    moved.push((row, cost));
                }
            }
            if moved.is_empty() {
                break;
            }
        }

        let mut best: Option<(usize, f64)> = None;
        for (col, (cost, _)) in to_col.iter().enumerate() {
            if self.has_room(col) && *cost < best.map_or(INF, |b| b.1) {
                best = Some((col, *cost));
            }
        }
        let (mut col, cost) = best?;
        let mut moves = Vec::new();
        // A path never repeats a column; the bound only keeps a broken one from looping.
        for _ in 0..self.room.len() {
            let from = to_col.get(col)?.1?;
            moves.push((from, col));
            if from == row {
                return Some(Path { cost, moves });
            }
            col = self.seat.get(from).copied().flatten()?;
        }
        None
    }

    /// Makes a path's moves. Only the column it ends in loses a seat: each one on the way was
    /// full, and is again once the next row steps into it.
    fn take(&mut self, path: &Path) {
        for &(row, col) in &path.moves {
            if let Some(seat) = self.seat.get_mut(row) {
                *seat = Some(col);
            }
        }
        let end = path.moves.first().map(|(_, col)| *col);
        if let Some(room) = end.and_then(|col| self.room.get_mut(col)) {
            *room = room.saturating_sub(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{FORBIDDEN, Seating, min_cost_assign};

    /// A seating no pass makes: rows 0 and 1 seated in full columns 0 and 1, where swapping them
    /// would save 18 (a negative-cost cycle), and column 2 open; row 2 unseated.
    const CYCLE: [f64; 9] = [10.0, 1.0, 5.0, 1.0, 10.0, 5.0, 3.0, 3.0, 3.0];

    fn cycle() -> Seating<'static> {
        Seating {
            cost: &CYCLE,
            room: vec![0, 0, 1],
            seat: vec![Some(0), Some(1), None],
        }
    }

    #[test]
    fn the_backwards_search_never_settles_on_a_negative_cycle() {
        assert!(cycle().costs_to_open().is_none());
    }

    #[test]
    fn the_forward_search_stops_on_a_negative_cycle() {
        // Its walk back along the path meets the cycle: it gives up rather than loop. Rust only:
        // the JavaScript's walk has no step bound and would never return here.
        assert!(cycle().cheapest_path(2).is_none());
    }

    #[test]
    fn no_path_when_no_column_has_room() {
        let seating = Seating {
            cost: &[1.0, 1.0],
            room: vec![0],
            seat: vec![Some(0), None],
        };
        assert!(seating.cheapest_path(1).is_none());
    }

    #[test]
    fn moves_an_earlier_row_to_make_room() {
        // Row 0 is happy in either; row 1 only fits column 0: optimal moves row 0 to column 1.
        let cost = [1.0, 2.0, 1.0, FORBIDDEN];
        assert_eq!(min_cost_assign(&cost, &[1, 1]), vec![Some(1), Some(0)]);
    }

    #[test]
    fn leaves_a_row_out_when_nothing_has_room() {
        assert_eq!(min_cost_assign(&[1.0, 1.0], &[1]), vec![Some(0), None]);
    }

    const NO: f64 = FORBIDDEN;

    /// Rounding makes a cycle here: the JavaScript never returns, so nothing compares the two.
    #[test]
    fn a_cycle_made_by_rounding_ends_with_the_last_row_unseated() {
        #[rustfmt::skip]
        let cost = [
            0.1, 0.7, NO,
            0.1, 0.7, 2.2,
            0.7, NO, NO,
        ];
        assert_eq!(
            min_cost_assign(&cost, &[1, 1, 1]),
            vec![Some(0), Some(1), None]
        );
        // The same choices in whole ranks seat everyone.
        let whole = cost.map(|c| (c * 10.0).round());
        assert_eq!(
            min_cost_assign(&whole, &[1, 1, 1]),
            vec![Some(1), Some(2), Some(0)]
        );
    }

    /// The backwards search never steps a row back into its own column: here rounding would make
    /// that look cheaper, and row 1 would be seated in row 0's place.
    #[test]
    fn a_row_never_steps_back_into_its_own_column() {
        #[rustfmt::skip]
        let cost = [
            0.7, 1.1,
            0.6, NO,
            NO, 2.2,
            0.2, 1.1,
            0.1, 0.6,
        ];
        let want = vec![Some(1), None, None, Some(0), Some(0)];
        assert_eq!(min_cost_assign(&cost, &[2, 1]), want);
    }
}
