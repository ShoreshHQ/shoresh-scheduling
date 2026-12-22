//! The placements of a finished week, and the cells its filled count counts (`checks.js`
//! placements, countedCells).

use crate::cell::{CARRIES_ON, owner, set_time};

use super::day::ShownDay;
use super::model::CheckModel;

/// What a placement holds, by the kind in its cell's identity.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kind {
    /// An activity ("A").
    Activity,
    /// A fixed activity ("F").
    Fixed,
    /// A recurring activity ("R").
    Recurring,
    /// Anything else (a special event or day, a trip, an elective set), by its kind as written.
    Other(String),
}

impl Kind {
    fn read(kind: &str) -> Self {
        match kind {
            "A" => Self::Activity,
            "F" => Self::Fixed,
            "R" => Self::Recurring,
            other => Self::Other(other.to_owned()),
        }
    }

    /// The kind as a cell's identity writes it.
    pub fn as_str(&self) -> &str {
        match self {
            Self::Activity => "A",
            Self::Fixed => "F",
            Self::Recurring => "R",
            Self::Other(k) => k,
        }
    }
}

/// A placement: where it starts, how long it runs, what it is.
#[derive(Debug, Clone)]
pub struct Placement {
    /// Its day's index.
    pub d: usize,
    /// Its group.
    pub group_id: String,
    /// Its group's name.
    pub group_name: String,
    /// Its first block.
    pub first: usize,
    /// How many blocks it runs.
    pub length: usize,
    /// Its kind.
    pub kind: Kind,
    /// Its id (or name, for one noted by name).
    pub id: String,
    /// "date|groupId|firstBlockId".
    pub key: String,
}

impl Placement {
    /// Whether it is an activity.
    pub fn is_activity(&self) -> bool {
        self.kind == Kind::Activity
    }

    /// Its cell's identity, "kind:id".
    pub fn identity(&self) -> String {
        format!("{}:{}", self.kind.as_str(), self.id)
    }

    /// The time blocks it covers.
    pub fn blocks(&self) -> std::ops::Range<usize> {
        self.first..self.first + self.length
    }
}

/// Every placement in the days, day by day, group by group, block by block; a day with a
/// problem has none.
pub fn placements_of(days: &[ShownDay]) -> Vec<Placement> {
    let mut list = Vec::new();
    for (d, day) in days.iter().enumerate().filter(|(_, d)| !d.problem) {
        for (group, row) in day.groups.iter().zip(&day.slots) {
            for (b, s) in row.iter().enumerate() {
                if s.is_empty() || s.starts_with(CARRIES_ON) {
                    continue;
                }
                let tail = format!("{CARRIES_ON}{s}");
                let length = 1 + row.iter().skip(b + 1).take_while(|x| **x == tail).count();
                // As `slot.slice(0, colon)` and `slot.slice(colon + 1)`: with no colon (-1), the
                // kind is all but the last character and the id the whole cell.
                let (kind, id) = s.split_once(':').unwrap_or_else(|| {
                    let mut chars = s.chars();
                    chars.next_back();
                    (chars.as_str(), s.as_str())
                });
                list.push(Placement {
                    d,
                    group_id: group.id.clone(),
                    group_name: group.name.clone(),
                    first: b,
                    length,
                    kind: Kind::read(kind),
                    id: id.into(),
                    key: format!("{}|{}|{}", day.date, group.id, day.block_id(b)),
                });
            }
        }
    }
    list
}

/// A cell the week's filled count counts: its day's index, group, time block and what it holds
/// ("" Open).
pub struct Counted {
    /// Its day's index.
    pub d: usize,
    /// Its group's id.
    pub group_id: String,
    /// Its time block's index.
    pub b: usize,
    /// What it holds.
    pub item: String,
}

/// Each cell the week counts, in order (`checks.js` countedCells): at camp, not a fixed or
/// recurring activity, special event or day, trip, placed elective, or a cell locked empty.
pub fn counted_cells(days: &[ShownDay], m: &CheckModel<'_>) -> Vec<Counted> {
    let mut out = Vec::new();
    for (d, day) in days.iter().enumerate().filter(|(_, d)| !d.problem) {
        for (group, row) in day.groups.iter().zip(&day.slots) {
            for (b, s) in row.iter().enumerate() {
                let item = owner(s);
                let block = day.block_id(b);
                if m.is_away(&group.id, block)
                    || set_time(item)
                    || ["S:", "D:", "T:"].iter().any(|k| item.starts_with(k))
                    || day.placed_elective(item)
                    || (item.is_empty() && m.is_locked_open(&group.id, &day.date, block))
                {
                    continue;
                }
                out.push(Counted {
                    d,
                    group_id: group.id.clone(),
                    b,
                    item: item.to_owned(),
                });
            }
        }
    }
    out
}
