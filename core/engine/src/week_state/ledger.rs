//! What a build keeps by id: a [`Ledger`] remembers the order its keys went in, a [`Table`] has a
//! row for every id there is, and an [`IdSet`] only says whether an id is in it.

use std::marker::PhantomData;

use super::ids::Id;
use crate::order::sort_by_key;

/// A ledger in the order its keys went in, as a JavaScript `Map` keeps them: setting a key it has
/// keeps the key's place, and a key taken out and put back goes last.
#[derive(Debug, Clone)]
pub struct Ledger<K, V> {
    /// By id: when the key went in, and its value.
    rows: Vec<Option<(u64, V)>>,
    next: u64,
    key: PhantomData<K>,
}

impl<K, V> Default for Ledger<K, V> {
    fn default() -> Self {
        Self {
            rows: Vec::new(),
            next: 0,
            key: PhantomData,
        }
    }
}

impl<K: Id, V> Ledger<K, V> {
    /// Sets the key's value, keeping its place if it has one.
    pub fn set(&mut self, key: K, value: V) {
        if self.rows.len() <= key.at() {
            self.rows.resize_with(key.at() + 1, || None);
        }
        match self.rows.get_mut(key.at()) {
            Some(Some((_, v))) => *v = value,
            Some(row) => {
                *row = Some((self.next, value));
                self.next += 1;
            }
            None => {}
        }
    }

    /// The key's value.
    pub fn get(&self, key: K) -> Option<&V> {
        self.rows.get(key.at())?.as_ref().map(|(_, v)| v)
    }

    /// The key's value, to change.
    pub fn get_mut(&mut self, key: K) -> Option<&mut V> {
        self.rows.get_mut(key.at())?.as_mut().map(|(_, v)| v)
    }

    /// Whether it has the key.
    pub fn has(&self, key: K) -> bool {
        self.get(key).is_some()
    }

    /// Takes the key out.
    pub fn delete(&mut self, key: K) {
        if let Some(row) = self.rows.get_mut(key.at()) {
            *row = None;
        }
    }

    /// The entries, in the order their keys went in.
    pub fn iter(&self) -> impl Iterator<Item = (K, &V)> {
        let mut entries: Vec<(u64, K, &V)> = self
            .rows
            .iter()
            .enumerate()
            .filter_map(|(at, row)| row.as_ref().map(|(n, v)| (*n, K::new(at), v)))
            .collect();
        sort_by_key(&mut entries, |(n, _, _)| *n);
        entries.into_iter().map(|(_, k, v)| (k, v))
    }

    /// The keys, in the order they went in.
    pub fn keys(&self) -> impl Iterator<Item = K> {
        self.iter().map(|(k, _)| k)
    }
}

/// What the tests ask of one.
#[cfg(test)]
impl<K: Id, V> Ledger<K, V> {
    /// How many keys.
    pub fn len(&self) -> usize {
        self.iter().count()
    }

    /// Whether it has no keys.
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

impl<K: Id, T> Ledger<K, Vec<T>> {
    /// Adds to the key's list, starting one if it has none.
    pub fn push(&mut self, key: K, item: T) {
        match self.get_mut(key) {
            Some(list) => list.push(item),
            None => self.set(key, vec![item]),
        }
    }

    /// The key's list (empty when it has none).
    pub fn list(&self, key: K) -> &[T] {
        self.get(key).map_or(&[], Vec::as_slice)
    }
}

impl<K: Id> Ledger<K, u32> {
    /// Adds one to the key's count.
    pub fn add_one(&mut self, key: K) {
        self.set(key, self.count(key) + 1);
    }

    /// Takes one from the key's count, and the key out at 0.
    pub fn take_one(&mut self, key: K) {
        match self.count(key) {
            0 | 1 => self.delete(key),
            n => self.set(key, n - 1),
        }
    }

    /// The key's count, 0 when it has none.
    pub fn count(&self, key: K) -> u32 {
        self.get(key).copied().unwrap_or(0)
    }
}

/// One row for every id of a kind. An id is only ever given for a row that is there, so `none`
/// (what a row that isn't would read as) is never seen; it is here so nothing can panic, and a test
/// or debug build stops there.
#[derive(Debug, Clone)]
pub struct Table<K, V> {
    rows: Vec<V>,
    none: V,
    key: PhantomData<K>,
}

impl<K, V: Default> Default for Table<K, V> {
    fn default() -> Self {
        Self {
            rows: Vec::new(),
            none: V::default(),
            key: PhantomData,
        }
    }
}

impl<K: Id, V> Table<K, V> {
    /// The rows, by id.
    pub fn new(rows: Vec<V>, none: V) -> Self {
        Self {
            rows,
            none,
            key: PhantomData,
        }
    }

    /// The id's row.
    pub fn get(&self, key: K) -> &V {
        debug_assert!(key.at() < self.rows.len(), "no row {}", key.at());
        self.rows.get(key.at()).unwrap_or(&self.none)
    }

    /// The id's row, to change.
    pub fn get_mut(&mut self, key: K) -> Option<&mut V> {
        self.rows.get_mut(key.at())
    }

    /// Every row, to change.
    pub fn rows_mut(&mut self) -> &mut [V] {
        &mut self.rows
    }

    /// Every id, in order.
    pub fn ids(&self) -> impl Iterator<Item = K> + use<K, V> {
        (0..self.rows.len()).map(K::new)
    }

    /// Every row, in the ids' order.
    pub fn rows(&self) -> &[V] {
        &self.rows
    }
}

impl<K: Id, V: Clone> Table<K, V> {
    /// The same in each of `len` rows.
    pub fn filled(len: usize, value: V) -> Self {
        Self::new(vec![value.clone(); len], value)
    }
}

/// A set of ids. Nothing walks it, so it has no order.
#[derive(Debug, Clone)]
pub struct IdSet<K> {
    words: Vec<u64>,
    key: PhantomData<K>,
}

impl<K> Default for IdSet<K> {
    fn default() -> Self {
        Self {
            words: Vec::new(),
            key: PhantomData,
        }
    }
}

impl<K: Id> IdSet<K> {
    fn bit(id: K) -> (usize, u64) {
        (id.at() / 64, 1 << (id.at() % 64))
    }

    /// Puts the id in.
    pub fn insert(&mut self, id: K) {
        let (word, bit) = Self::bit(id);
        if self.words.len() <= word {
            self.words.resize(word + 1, 0);
        }
        if let Some(w) = self.words.get_mut(word) {
            *w |= bit;
        }
    }

    /// Takes the id out.
    pub fn remove(&mut self, id: K) {
        let (word, bit) = Self::bit(id);
        if let Some(w) = self.words.get_mut(word) {
            *w &= !bit;
        }
    }

    /// Takes every id out.
    pub fn clear(&mut self) {
        self.words.fill(0);
    }

    /// Whether the id is in it.
    pub fn has(&self, id: K) -> bool {
        let (word, bit) = Self::bit(id);
        self.words.get(word).is_some_and(|w| w & bit != 0)
    }
}

impl<K: Id> Extend<K> for IdSet<K> {
    fn extend<I: IntoIterator<Item = K>>(&mut self, ids: I) {
        ids.into_iter().for_each(|id| self.insert(id));
    }
}

impl<K: Id> FromIterator<K> for IdSet<K> {
    fn from_iter<I: IntoIterator<Item = K>>(ids: I) -> Self {
        let mut set = Self::default();
        set.extend(ids);
        set
    }
}

#[cfg(test)]
mod tests {
    use super::super::ids::Group;
    use super::*;

    fn entries(l: &Ledger<Group, u32>) -> Vec<(usize, u32)> {
        l.iter().map(|(k, v)| (k.at(), *v)).collect()
    }

    /// As a JavaScript `Map`: a key set again keeps its place, one taken out and put back is last.
    #[test]
    fn a_ledger_keeps_the_order_of_a_javascript_map() {
        let [a, b, c] = [2, 0, 1].map(Group::new);
        let mut l = Ledger::default();
        for (n, k) in (1..).zip([a, b, c]) {
            l.set(k, n);
        }
        l.set(a, 9);
        assert_eq!(entries(&l), [(2, 9), (0, 2), (1, 3)]);
        l.delete(a);
        l.delete(a);
        assert_eq!(l.len(), 2);
        l.set(a, 7);
        assert_eq!(entries(&l), [(0, 2), (1, 3), (2, 7)]);
    }

    /// A count that comes back to 0 takes its key out, so the next one goes last.
    #[test]
    fn a_count_at_0_loses_its_place() {
        let [a, b] = [0, 1].map(Group::new);
        let mut l: Ledger<Group, u32> = Ledger::default();
        l.add_one(a);
        l.add_one(a);
        l.add_one(b);
        l.take_one(a);
        assert_eq!(entries(&l), [(0, 1), (1, 1)]);
        l.take_one(a);
        l.take_one(a);
        assert_eq!((l.count(a), l.len()), (0, 1));
        l.add_one(a);
        assert_eq!(entries(&l), [(1, 1), (0, 1)]);
    }

    #[test]
    fn a_set_holds_ids_past_one_word() {
        let mut s: IdSet<Group> = [0, 63, 64, 200].map(Group::new).into_iter().collect();
        s.remove(Group::new(64));
        s.remove(Group::new(999));
        let has: Vec<usize> = (0..300).filter(|&i| s.has(Group::new(i))).collect();
        assert_eq!(has, [0, 63, 200]);
        s.clear();
        assert!((0..300).all(|i| !s.has(Group::new(i))));
    }
}
