//! Min-cost max-flow assignment of rows (campers) to columns (offerings), as `electiveEngine`'s
//! `minCostAssign.js` does it, step for step, so ties break the same way (ADR 0016; the
//! desktop's D11: optimal, not greedy).
//!
//! Successive shortest paths with Bellman-Ford. Each pass seats the unseated row with the
//! cheapest path (the lowest row on a tie), found by one search backwards from the columns with
//! room. Every sum and comparison is a double's, in JavaScript's order. A sweep goes on only from
//! what the sweep before changed: from anything else it would find nothing new, so the answers
//! and the ties are those of sweeping it all.
//!
//! That search always settles, so there is no second way to find the row. A seating made by
//! cheapest paths from no seats has no cycle of negative cost: seating one more row along a
//! cheapest path leaves the seating cheapest for its size, and a cycle that saved anything would
//! be a cheaper seating of the same size. The backwards search settles when there is none (it
//! needs at most one sweep for each row and column, and the last finds nothing new). Whole
//! numbers add without rounding (a rank a camp can store is a whole number a 32-bit integer
//! holds, so any sum of them is exact in a double), so none is made by rounding either, whatever
//! the seat counts: a column is only open or full. Only a fractional cost can make one, by rounding
//! (sums taken in another order differ in their last digit, and a cycle that costs nothing reads as
//! below 0); no camp can save one (register 209). If the search ever does not settle, the pass
//! stops there and the rows still waiting stay unseated: it always finishes and never circles,
//! where the JavaScript on such a table loops for ever. The path walk's step bound is Rust's own
//! for the same reason. The unit tests below pin such a table. Counted on 100,000 random camps and
//! 1,000,000 random whole-number tables, the search always settled.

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

// How many sweeps the forward searches made, for the test that holds them to a few.
#[cfg(test)]
thread_local! {
    static SWEEPS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// The cheapest way found to seat a row: its moves, last one first.
struct Path {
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

    /// The path that seats one more row the cheapest.
    fn next_path(&self) -> Option<Path> {
        let to_open = self.costs_to_open()?;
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
            #[cfg(test)]
            SWEEPS.with(|n| n.set(n.get() + 1));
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
        let (mut col, _) = best?;
        let mut moves = Vec::new();
        // A path never repeats a column; the bound only keeps a broken one from looping.
        for _ in 0..self.room.len() {
            let from = to_col.get(col)?.1?;
            moves.push((from, col));
            if from == row {
                return Some(Path { moves });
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

    /// The pass stops where the search does not settle, and what waits stays unseated.
    #[test]
    fn a_pass_stops_when_the_backwards_search_does_not_settle() {
        assert!(cycle().next_path().is_none());
    }

    #[test]
    fn the_forward_search_stops_on_a_negative_cycle() {
        // Its walk back along the path meets the cycle: it gives up rather than loop. Rust only:
        // the JavaScript's walk has no step bound and would never return here.
        assert!(cycle().cheapest_path(2).is_none());
    }

    /// One row, one column: the backwards search needs a sweep that finds nothing new to know it
    /// is done, so a bound on its sweeps that is one short would seat nobody.
    #[test]
    fn one_row_one_column() {
        assert_eq!(min_cost_assign(&[5.0], &[1]), vec![Some(0)]);
        assert_eq!(min_cost_assign(&[0.0], &[1]), vec![Some(0)]);
    }

    /// Everything costs the same: the lowest row takes the lowest column, and so on, and a tie
    /// never keeps a search going (it would never settle and nobody would be seated).
    #[test]
    fn a_table_of_ties_seats_each_row_in_order() {
        assert_eq!(
            min_cost_assign(&[1.0; 9], &[1, 1, 1]),
            vec![Some(0), Some(1), Some(2)]
        );
        assert_eq!(
            min_cost_assign(&[0.0; 6], &[1, 1]),
            vec![Some(0), Some(1), None]
        );
    }

    /// Two ways to make room cost the same: row 2 takes column 0 (moving row 0, the lower row, to
    /// column 2), not column 1 (moving row 1). A tie keeps the first path found.
    #[test]
    fn a_tie_between_two_ways_to_make_room_moves_the_lower_row() {
        #[rustfmt::skip]
        let cost = [
            1.0, NO,  1.0,
            NO,  1.0, 1.0,
            1.0, 1.0, NO,
        ];
        let seating = Seating {
            cost: &cost,
            room: vec![0, 0, 1],
            seat: vec![Some(0), Some(1), None],
        };
        let moves = seating.cheapest_path(2).map(|path| path.moves);
        assert_eq!(moves, Some(vec![(0, 2), (2, 0)]));
    }

    /// A camp-sized table (300 rows, 20 columns, every seat taken): the forward search settles in
    /// a few sweeps. One that ran to its bound every time (rows + columns, 320) was 20 times
    /// slower and gave the same seats, so only the count of sweeps shows it.
    #[test]
    fn a_camp_sized_table_settles_in_a_few_sweeps() {
        let (rows, cols) = (300, 20);
        let mut state = 12_345_u32;
        let mut draw = |n: u32| {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (state >> 8) % n
        };
        let cost: Vec<f64> = (0..rows * cols)
            .map(|_| match draw(10) {
                0..=4 => f64::from(1 + draw(3)),
                5..=7 => 1000.0,
                _ => FORBIDDEN,
            })
            .collect();
        super::SWEEPS.with(|n| n.set(0));
        let seats = min_cost_assign(&cost, &[15; 20]);
        let sweeps = super::SWEEPS.with(std::cell::Cell::get);
        let seated = seats.iter().flatten().count();
        assert!(seated > 250, "{seated} seated");
        println!("{sweeps} sweeps, {seated} seated");
        assert!(
            sweeps < rows * 8,
            "{sweeps} sweeps for {seated} rows seated"
        );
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
