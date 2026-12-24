//! The old min-cost matching, word for word (`min_cost.rs` before it was made faster). Tests only.

const INF: f64 = f64::INFINITY;

fn cost_at(cost: &[Vec<Option<f64>>], i: usize, j: usize) -> Option<f64> {
    cost.get(i).and_then(|r| r.get(j)).copied().flatten()
}

fn at(v: &[f64], i: usize) -> f64 {
    v.get(i).copied().unwrap_or(INF)
}

fn put<T>(v: &mut [T], i: usize, x: T) {
    if let Some(slot) = v.get_mut(i) {
        *slot = x;
    }
}

fn seated(result: &[Option<usize>], i: usize) -> Option<usize> {
    result.get(i).copied().flatten()
}

/// The cheapest way found to seat a row: what it costs, the moves, in path order.
struct Path {
    cost: f64,
    moves: Vec<(usize, usize)>,
}

/// Each row's column, or `None` where it couldn't be seated.
pub fn min_cost_assign(cost: &[Vec<Option<f64>>], capacity: &[f64]) -> Vec<Option<usize>> {
    let rows = cost.len();
    let cols = capacity.len();
    let mut result: Vec<Option<usize>> = vec![None; rows];
    let mut remaining = capacity.to_vec();

    for _ in 0..rows {
        let mut best: Option<Path> = None;
        if let Some(to_open) = costs_to_open(cost, &remaining, &result, rows, cols) {
            let mut row: Option<usize> = None;
            for i in 0..rows {
                if seated(&result, i).is_none()
                    && at(&to_open, i) != INF
                    && row.is_none_or(|r| at(&to_open, i) < at(&to_open, r))
                {
                    row = Some(i);
                }
            }
            best = row.and_then(|r| shortest_augmenting(r, cost, &remaining, &result, rows, cols));
        } else {
            for i in 0..rows {
                if seated(&result, i).is_some() {
                    continue;
                }
                if let Some(path) = shortest_augmenting(i, cost, &remaining, &result, rows, cols)
                    && best.as_ref().is_none_or(|b| path.cost < b.cost)
                {
                    best = Some(path);
                }
            }
        }
        let Some(best) = best else {
            break;
        };
        for (row, col) in best.moves {
            if let Some(from) = seated(&result, row)
                && let Some(r) = remaining.get_mut(from)
            {
                *r += 1.0;
            }
            put(&mut result, row, Some(col));
            if let Some(r) = remaining.get_mut(col) {
                *r -= 1.0;
            }
        }
    }
    result
}

/// Every row's cheapest path to a column with room, searched backwards from those columns over
/// the same edges `shortest_augmenting` uses. `None` if it doesn't settle.
fn costs_to_open(
    cost: &[Vec<Option<f64>>],
    remaining: &[f64],
    result: &[Option<usize>],
    rows: usize,
    cols: usize,
) -> Option<Vec<f64>> {
    let n = rows + cols;
    let mut dist = vec![INF; n];
    for j in 0..cols {
        if at(remaining, j) > 0.0 {
            put(&mut dist, rows + j, 0.0);
        }
    }
    for _ in 0..n {
        let mut changed = false;
        // A row reaches a column it isn't in.
        for i in 0..rows {
            for j in 0..cols {
                let Some(c) = cost_at(cost, i, j) else {
                    continue;
                };
                if seated(result, i) == Some(j) || at(&dist, rows + j) == INF {
                    continue;
                }
                let nd = c + at(&dist, rows + j);
                if nd < at(&dist, i) {
                    put(&mut dist, i, nd);
                    changed = true;
                }
            }
        }
        // A full column is left by moving a row seated in it.
        for i in 0..rows {
            let Some(j) = seated(result, i) else {
                continue;
            };
            if at(remaining, j) > 0.0 || at(&dist, i) == INF {
                continue;
            }
            // A seated row's column is never a forbidden one; as JavaScript, null counts as 0.
            let nd = at(&dist, i) - cost_at(cost, i, j).unwrap_or(0.0);
            if nd < at(&dist, rows + j) {
                put(&mut dist, rows + j, nd);
                changed = true;
            }
        }
        if !changed {
            return Some(dist);
        }
    }
    None
}

/// The cheapest way to seat `row`, possibly by moving rows already seated to other columns.
fn shortest_augmenting(
    row: usize,
    cost: &[Vec<Option<f64>>],
    remaining: &[f64],
    result: &[Option<usize>],
    rows: usize,
    cols: usize,
) -> Option<Path> {
    // Nodes: rows 0..rows, then columns rows..rows+cols.
    let n = rows + cols;
    let mut dist = vec![INF; n];
    let mut prev: Vec<Option<usize>> = vec![None; n];
    put(&mut dist, row, 0.0);

    for _ in 0..n {
        let mut changed = false;
        for i in 0..rows {
            if at(&dist, i) == INF {
                continue;
            }
            for j in 0..cols {
                let Some(c) = cost_at(cost, i, j) else {
                    continue;
                };
                if seated(result, i) == Some(j) {
                    continue;
                }
                let nd = at(&dist, i) + c;
                if nd < at(&dist, rows + j) {
                    put(&mut dist, rows + j, nd);
                    put(&mut prev, rows + j, Some(i));
                    changed = true;
                }
            }
        }
        // Leaving a full column means moving whoever sits in it, refunding their cost: the
        // residual edge that makes the result optimal rather than greedy.
        for j in 0..cols {
            if at(&dist, rows + j) == INF || at(remaining, j) > 0.0 {
                continue;
            }
            for i in 0..rows {
                if seated(result, i) != Some(j) {
                    continue;
                }
                let nd = at(&dist, rows + j) - cost_at(cost, i, j).unwrap_or(0.0);
                if nd < at(&dist, i) {
                    put(&mut dist, i, nd);
                    put(&mut prev, i, Some(rows + j));
                    changed = true;
                }
            }
        }
        if !changed {
            break;
        }
    }

    let mut best_col: Option<usize> = None;
    for j in 0..cols {
        if at(remaining, j) <= 0.0 || at(&dist, rows + j) == INF {
            continue;
        }
        if best_col.is_none_or(|b| at(&dist, rows + j) < at(&dist, rows + b)) {
            best_col = Some(j);
        }
    }
    let best_col = best_col?;

    let mut moves = Vec::new();
    let mut node = rows + best_col;
    // A path never repeats a node; the bound (Rust's own: the JavaScript has none) only keeps a
    // broken one from looping.
    let mut steps = 0;
    while node != row {
        let p = prev.get(node).copied().flatten()?;
        if node >= rows {
            moves.push((p, node - rows));
        }
        node = p;
        steps += 1;
        if steps > n {
            return None;
        }
    }
    Some(Path {
        cost: at(&dist, rows + best_col),
        moves,
    })
}
