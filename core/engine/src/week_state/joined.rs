//! Two ids joined into one key. JavaScript keys a build's ledgers by text joined with "|"
//! (`group|day|block`), so two pairs that read the same are one key there: a group with no id and
//! one whose id is "null", or ids that hold a "|" themselves. [`Joined`] numbers the pairs and
//! gives every pair that reads the same one number, so a ledger keyed by it holds what
//! JavaScript's holds, without making or comparing text while the week is built.

use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::marker::PhantomData;

use super::ids::Id;

/// The keys `K` that an `L` and an `R` make, joined by "|".
#[derive(Debug, Clone)]
pub struct Joined<L, R, K> {
    left: usize,
    right: usize,
    /// Each pair's key, when some pairs read the same; else each pair is its own key.
    same: Option<Vec<K>>,
    ids: PhantomData<(L, R)>,
}

/// Whether two of these texts are the same.
fn repeats(texts: &[String]) -> bool {
    let mut seen = std::collections::HashSet::new();
    !texts.iter().all(|t| seen.insert(t))
}

impl<L: Id, R: Id, K: Id> Joined<L, R, K> {
    /// The keys of every pair, given how each side reads.
    pub fn new(left: &[String], right: &[String]) -> Self {
        // With no "|" in one side, a key splits back into its two sides only one way.
        let bars = |side: &[String]| side.iter().any(|t| t.contains('|'));
        let alike = repeats(left) || repeats(right) || (bars(left) && bars(right));
        Self {
            left: left.len(),
            right: right.len(),
            same: alike.then(|| Self::by_text(left, right)),
            ids: PhantomData,
        }
    }

    fn by_text(left: &[String], right: &[String]) -> Vec<K> {
        let mut first: HashMap<String, K> = HashMap::new();
        let mut keys = Vec::with_capacity(left.len() * right.len());
        for l in left {
            for r in right {
                let here = K::new(keys.len());
                keys.push(match first.entry(format!("{l}|{r}")) {
                    Entry::Occupied(e) => *e.get(),
                    Entry::Vacant(e) => *e.insert(here),
                });
            }
        }
        keys
    }

    /// The key of a pair.
    pub fn of(&self, l: L, r: R) -> K {
        let pair = K::new(l.at() * self.right + r.at());
        match &self.same {
            None => pair,
            Some(same) => same.get(pair.at()).copied().unwrap_or(pair),
        }
    }

    /// The first pair a key is made of.
    pub fn sides(&self, key: K) -> (L, R) {
        let wide = self.right.max(1);
        (L::new(key.at() / wide), R::new(key.at() % wide))
    }

    /// Every pair, the ones that read the same included.
    pub fn len(&self) -> usize {
        self.left * self.right
    }

    /// Whether there are no pairs.
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

#[cfg(test)]
mod tests {
    use super::super::ids::{Cell, Group, Period};
    use super::*;

    fn cells(groups: &[&str], periods: &[&str]) -> Joined<Group, Period, Cell> {
        let own = |list: &[&str]| -> Vec<String> { list.iter().map(ToString::to_string).collect() };
        Joined::new(&own(groups), &own(periods))
    }

    fn key(j: &Joined<Group, Period, Cell>, g: usize, p: usize) -> Cell {
        j.of(Group::new(g), Period::new(p))
    }

    #[test]
    fn pairs_that_read_apart_are_their_own_keys() {
        let j = cells(&["g1", "g2"], &["0|b0", "0|b|1", "1|b0"]);
        assert!(j.same.is_none());
        let k = key(&j, 1, 2);
        assert_eq!(j.sides(k), (Group::new(1), Period::new(2)));
    }

    /// `a|0|0|b` is group `a|0` on day 0, or group `a` on day 0 at block `0|b`.
    #[test]
    fn pairs_that_read_the_same_are_one_key() {
        let j = cells(&["a", "a|0", "a"], &["0|b", "0|0|b"]);
        assert_eq!(key(&j, 1, 0), key(&j, 0, 1));
        assert_eq!(key(&j, 0, 0), key(&j, 2, 0));
        assert_ne!(key(&j, 0, 0), key(&j, 0, 1));
    }
}
