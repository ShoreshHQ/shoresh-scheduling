//! One day's cells while set times go in (`BlankDay`, `SpecialDayStart`, `ElectiveSetPlacing`,
//! which each had its own copy of this).

use std::collections::HashSet;
use std::ops::Range;

use serde_json::{Map, Value, json};

use super::season::{Block, Group, Item};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Cell {
    Open,
    /// An item starts here: its place in the day's items, from 1.
    Starts(usize),
    CarriesOn,
}

/// The day's items, in the order they first took a cell, and a row of cells for each group.
pub(super) struct Grid {
    items: Vec<Item>,
    rows: Vec<Vec<Cell>>,
}

impl Grid {
    /// Every cell Open.
    pub(super) fn open(groups: usize, blocks: usize) -> Self {
        Self {
            items: Vec::new(),
            rows: vec![vec![Cell::Open; blocks]; groups],
        }
    }

    /// Puts one item in each row's run of blocks, as one placement a row. A run with any cell taken
    /// stays as it is, whole, and its row is answered so a person can be told; an empty run is
    /// skipped. An item that took no cell is not listed on the day.
    pub(super) fn place(
        &mut self,
        item: &Item,
        runs: impl IntoIterator<Item = (usize, Range<usize>)>,
    ) -> Vec<usize> {
        let position = self.items.len() + 1;
        let mut placed = false;
        let mut taken = Vec::new();
        for (row, run) in runs.into_iter().filter(|(_, run)| !run.is_empty()) {
            match self.rows.get_mut(row).and_then(|cells| cells.get_mut(run)) {
                Some(cells) if cells.iter().all(|cell| *cell == Cell::Open) => {
                    cells.fill(Cell::CarriesOn);
                    if let Some(first) = cells.first_mut() {
                        *first = Cell::Starts(position);
                    }
                    placed = true;
                }
                _ => taken.push(row),
            }
        }
        if placed {
            self.items.push(item.clone());
        }
        taken
    }

    pub(super) fn items(&self) -> &[Item] {
        &self.items
    }

    /// The day as a record keeps it: its blocks, groups, items and rows (`rulebook/README.md`, "A
    /// week case").
    pub(super) fn day(&self, blocks: &[Block], groups: &[&Group]) -> Map<String, Value> {
        let blocks: Vec<Value> = blocks
            .iter()
            .map(|b| {
                json!({ "id": b.id, "name": b.name, "startTime": b.start.text(), "endTime": b.end.text() })
            })
            .collect();
        let groups: Vec<Value> = groups
            .iter()
            .map(|g| json!({ "id": g.id, "name": g.name }))
            .collect();
        let items: Vec<Value> = self
            .items
            .iter()
            .map(|i| json!({ "kind": i.kind.letter(), "id": i.id, "name": i.name }))
            .collect();
        let rows: Vec<String> = self.rows.iter().map(|row| written(row)).collect();
        [
            ("blocks", Value::from(blocks)),
            ("groups", Value::from(groups)),
            ("items", Value::from(items)),
            ("rows", Value::from(rows)),
        ]
        .into_iter()
        .map(|(field, value)| (field.to_owned(), value))
        .collect()
    }
}

/// "1,^,": a row's cells, by comma.
fn written(row: &[Cell]) -> String {
    let cells: Vec<String> = row
        .iter()
        .map(|cell| match cell {
            Cell::Open => String::new(),
            Cell::Starts(item) => item.to_string(),
            Cell::CarriesOn => crate::cell::CARRIES_ON.to_owned(),
        })
        .collect();
    cells.join(",")
}

/// An item as a line about it names it: the screen says its name.
pub(super) fn named(item: &Item) -> Value {
    json!({ "kind": item.kind.letter(), "id": item.id })
}

/// Items as one line lists them: each name once, the first item of that name.
pub(super) fn named_once<'a>(items: impl IntoIterator<Item = &'a Item>) -> Vec<Value> {
    let mut names = HashSet::new();
    items
        .into_iter()
        .filter(|item| names.insert(&item.name))
        .map(named)
        .collect()
}
