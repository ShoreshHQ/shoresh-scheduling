//! Every list the engine puts in order is sorted here. Rust's own `sort_by` is compiled again for
//! each kind of item and each comparison, about 6,000 bytes of WebAssembly a time, which was a
//! fifth of the file; here a long list is ordered by its places, by one sort whatever it holds.
//! `clippy.toml` refuses Rust's own in the WebAssembly.
//!
//! The order is Rust's: least first, equal items as they were. As there, a comparison must be a
//! total order (no NaN compared by `partial_cmp`).

use std::cmp::Ordering;

/// The longest list sorted where it stands, each item moved back past the greater ones: most of a
/// week's lists, and quicker for them than working out the places first.
const SHORT: usize = 20;

/// Sorts by a comparison of two items; equal items stay as they were.
pub fn sort_by<T>(items: &mut [T], mut compare: impl FnMut(&T, &T) -> Ordering) {
    if items.len() <= SHORT {
        for end in 1..items.len() {
            for place in (1..=end).rev() {
                match items.get(place - 1..=place) {
                    Some([a, b]) if compare(b, a).is_lt() => items.swap(place - 1, place),
                    _ => break,
                }
            }
        }
        return;
    }
    let swaps = swaps_to_order(
        items.len(),
        &mut |a, b| match (items.get(a), items.get(b)) {
            (Some(a), Some(b)) => compare(a, b),
            // Every place is one of the list's.
            _ => Ordering::Equal,
        },
    );
    for (a, b) in swaps {
        items.swap(a, b);
    }
}

/// Sorts by a key of each item; items of equal keys stay as they were.
pub fn sort_by_key<T, K: Ord>(items: &mut [T], mut key: impl FnMut(&T) -> K) {
    sort_by(items, |a, b| key(a).cmp(&key(b)));
}

/// The swaps, in turn, that put a list of `len` items in order, its items compared by place.
fn swaps_to_order(
    len: usize,
    compare: &mut dyn FnMut(usize, usize) -> Ordering,
) -> Vec<(usize, usize)> {
    // Which item goes to each place.
    let mut goes: Vec<usize> = (0..len).collect();
    #[allow(clippy::disallowed_methods, reason = "the one sort the others share")]
    goes.sort_by(|&a, &b| compare(a, b));
    // Each swap settles one place for good. What it held moves to where the item came from, whose
    // own item is fetched next, until the round comes back to where it began.
    let mut swaps = Vec::new();
    for start in 0..len {
        let mut place = start;
        while let Some(settled) = goes.get_mut(place) {
            let from = std::mem::replace(settled, place);
            if from == start {
                break;
            }
            swaps.push((place, from));
            place = from;
        }
    }
    swaps
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::random::Mulberry32;

    /// Lists of every length to 70 and some long ones, with few and many equal keys, already in
    /// order, backwards and shuffled: the same as Rust's own stable sort.
    #[test]
    fn puts_lists_in_the_order_rust_does() {
        let mut r = Mulberry32::new(7);
        for len in (0..70).chain([200, 1_000]) {
            for kinds in [1.0, 3.0, 40.0, 1e9] {
                let shuffled: Vec<(u32, usize)> = (0..len)
                    .map(|i| ((r.next_draw() * kinds) as u32, i))
                    .collect();
                let mut sorted = shuffled.clone();
                sorted.sort_by_key(|x| x.0);
                let mut backwards = sorted.clone();
                backwards.reverse();
                for list in [shuffled, sorted, backwards] {
                    let mut expected = list.clone();
                    expected.sort_by_key(|x| x.0);
                    let mut by_key = list.clone();
                    sort_by_key(&mut by_key, |x| x.0);
                    assert_eq!(by_key, expected);
                    let mut by = list;
                    sort_by(&mut by, |a, b| a.0.cmp(&b.0));
                    assert_eq!(by, expected);
                }
            }
        }
    }

    /// A comparison that is no order at all (each item before every other, a round, drawn at
    /// random): it ends, and every item is still there. On a long list Rust's sort may panic over
    /// one, as it always could; that is before anything has moved.
    #[test]
    fn a_comparison_that_is_no_order_loses_nothing() {
        let mut r = Mulberry32::new(11);
        for len in [2, 3, SHORT, SHORT + 1, 50, 500] {
            for kind in 0..3 {
                let mut list: Vec<usize> = (0..len).collect();
                let sorting = std::panic::AssertUnwindSafe(|| {
                    sort_by(&mut list, |a, b| match kind {
                        0 => Ordering::Less,
                        1 => ((a + 1) % 3).cmp(&(b % 3)),
                        _ => r.next_draw().total_cmp(&0.5),
                    });
                });
                let ended = std::panic::catch_unwind(sorting).is_ok();
                assert!(ended || len > SHORT);
                assert!(ended || list.is_sorted(), "moved, then panicked");
                list.sort_unstable();
                assert!(list.into_iter().eq(0..len));
            }
        }
    }
}
