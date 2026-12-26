//! Two ids joined into one key, for a ledger kept by pair (`group|day|block`). A camp's records and
//! cells can always be told apart (GEN-1.14), so each pair is a key of its own.

use std::marker::PhantomData;

use super::ids::Id;

/// The keys `K` that an `L` and an `R` make.
#[derive(Debug, Clone)]
pub struct Joined<L, R, K> {
    left: usize,
    right: usize,
    ids: PhantomData<(L, R, K)>,
}

impl<L: Id, R: Id, K: Id> Joined<L, R, K> {
    /// The keys of every pair, given how many there are on each side.
    pub fn new(left: usize, right: usize) -> Self {
        Self {
            left,
            right,
            ids: PhantomData,
        }
    }

    /// The key of a pair.
    pub fn of(&self, l: L, r: R) -> K {
        K::new(l.at() * self.right + r.at())
    }

    /// The pair a key is made of.
    pub fn sides(&self, key: K) -> (L, R) {
        let wide = self.right.max(1);
        (L::new(key.at() / wide), R::new(key.at() % wide))
    }

    /// How many pairs there are.
    pub(super) fn len(&self) -> usize {
        self.left * self.right
    }
}

#[cfg(test)]
mod tests {
    use super::super::ids::{Cell, Group, Period};
    use super::*;

    #[test]
    fn each_pair_is_a_key_of_its_own() {
        let cells: Joined<Group, Period, Cell> = Joined::new(2, 3);
        let pairs = (0..2).flat_map(|g| (0..3).map(move |p| (Group::new(g), Period::new(p))));
        for (i, (g, p)) in pairs.enumerate() {
            let k = cells.of(g, p);
            assert_eq!((k.at(), cells.sides(k)), (i, (g, p)));
        }
        assert_eq!(cells.len(), 6);
    }
}
