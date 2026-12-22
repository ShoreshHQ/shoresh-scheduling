//! A day of the finished week, read once from Manual Build's DayView into typed parts: its time
//! blocks with their times in minutes, its groups, its items and each group's cells. The raw
//! values an answer writes back (the date, a block's or group's id as the day has it) are kept
//! beside the typed ones.

use serde_json::Value;

use crate::grid::{identity, read_row, slot};
use crate::js::{text, truthy};
use crate::setup::{minutes, weekday_of};

/// A time of day, in minutes after midnight: `"09:30"` is 570.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Time(u16);

impl Time {
    /// A block's start or end as step 1 reads it (`setup.js` minutes): none when blank or not a
    /// time.
    fn read(value: Option<&Value>) -> Option<Self> {
        // `minutes` reads one or two digits of hours and two of minutes, so a whole number
        // from 0 to 6,039: it fits, exactly.
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
        minutes(value).map(|m| Self(m as u16))
    }
}

/// A time block of a finished day.
#[derive(Debug, Clone)]
pub struct ShownBlock {
    /// Its id, as text.
    pub id: String,
    /// Its id as the day has it.
    pub id_value: Value,
    /// Its name, as text.
    pub name: String,
    /// Its start.
    pub start: Option<Time>,
    /// Its end.
    pub end: Option<Time>,
}

impl ShownBlock {
    /// Whether its time overlaps another's (blocks that only touch don't; a block without both
    /// times overlaps nothing).
    pub fn overlaps(&self, other: &Self) -> bool {
        match (self.start, self.end, other.start, other.end) {
            (Some(s1), Some(e1), Some(s2), Some(e2)) => s1 < e2 && s2 < e1,
            _ => false,
        }
    }
}

/// A group of a finished day.
#[derive(Debug, Clone)]
pub struct ShownGroup {
    /// Its id, as text.
    pub id: String,
    /// Its name, as text.
    pub name: String,
    /// Its id as the day has it.
    pub id_value: Value,
}

/// An item of a day's list, as a line naming it compares it: its kind and id only when text.
#[derive(Debug, Clone)]
struct Item {
    kind: Option<String>,
    id: Option<String>,
    name: String,
}

/// A day of the finished week, as Manual Build's DayView has it.
#[derive(Debug, Clone)]
pub struct ShownDay {
    /// "YYYY-MM-DD", as text.
    pub date: String,
    /// Its date as the day has it.
    pub date_value: Value,
    /// Its weekday (1 Monday ... 7 Sunday), when its date is one.
    pub weekday: Option<u32>,
    /// The day can't be read (it says it has a problem): it keeps its place, but nothing in it
    /// is checked or counted.
    pub problem: bool,
    /// Its time blocks.
    pub blocks: Vec<ShownBlock>,
    /// Its groups, in the grid's order.
    pub groups: Vec<ShownGroup>,
    /// The identities of the elective sets placed on its grid (an item marked `placed`).
    placed: Vec<String>,
    /// Its items.
    items: Vec<Item>,
    /// Each group's cells as the engine names them: "" Open, "kind:id", "^kind:id".
    pub slots: Vec<Vec<String>>,
}

impl ShownDay {
    /// A day read from DayView JSON. One that says it has a problem keeps its place but is
    /// never checked.
    pub fn read(day: &Value) -> Self {
        let arr = |k: &str| {
            day.get(k)
                .and_then(Value::as_array)
                .map_or(&[][..], Vec::as_slice)
        };
        let blocks = arr("blocks")
            .iter()
            .map(|b| ShownBlock {
                id: text(b.get("id")),
                id_value: b.get("id").cloned().unwrap_or(Value::Null),
                name: text(b.get("name")),
                start: Time::read(b.get("startTime")),
                end: Time::read(b.get("endTime")),
            })
            .collect();
        let groups: Vec<ShownGroup> = arr("groups")
            .iter()
            .map(|g| ShownGroup {
                id: text(g.get("id")),
                name: text(g.get("name")),
                id_value: g.get("id").cloned().unwrap_or(Value::Null),
            })
            .collect();
        let rows = day.get("rows").and_then(Value::as_array);
        let slots = (0..groups.len())
            .map(|g| {
                read_row(rows.and_then(|r| r.get(g)), day.get("items"))
                    .iter()
                    .map(|c| slot(c.as_ref()))
                    .collect()
            })
            .collect();
        let as_text = |v: Option<&Value>| v.and_then(Value::as_str).map(str::to_owned);
        let items = arr("items")
            .iter()
            .map(|i| Item {
                kind: as_text(i.get("kind")),
                id: as_text(i.get("id")),
                name: text(i.get("name")),
            })
            .collect();
        let placed = arr("items")
            .iter()
            .filter(|i| {
                i.get("kind").and_then(Value::as_str) == Some("E")
                    && i.get("placed") == Some(&Value::Bool(true))
            })
            .map(identity)
            .collect();
        let date = text(day.get("dateValue"));
        Self {
            weekday: weekday_of(Some(&Value::from(date.as_str()))),
            date,
            date_value: day.get("dateValue").cloned().unwrap_or(Value::Null),
            problem: truthy(day.get("problem")),
            blocks,
            groups,
            placed,
            items,
            slots,
        }
    }

    /// GEN-2.2: whether an item (its identity) is an elective set placed on the grid by its
    /// record, not one noted by name: its item is marked `placed` (`docs/conversion/core-shape.md`:
    /// never read from an id's shape; register 64).
    pub fn placed_elective(&self, identity: &str) -> bool {
        self.placed.iter().any(|p| p == identity)
    }

    /// A time block's id ("undefined" past the day's blocks, as JavaScript writes it).
    pub fn block_id(&self, b: usize) -> &str {
        self.blocks.get(b).map_or("undefined", |x| x.id.as_str())
    }

    /// A time block's name ("undefined" past the day's blocks).
    pub fn block_name(&self, b: usize) -> &str {
        self.blocks.get(b).map_or("undefined", |x| x.name.as_str())
    }

    /// A time block's id as the day has it (null past the day's blocks).
    pub fn block_value(&self, b: usize) -> Value {
        self.blocks
            .get(b)
            .map_or(Value::Null, |x| x.id_value.clone())
    }

    /// A group's id as the day has it (null when it isn't there).
    pub fn group_value(&self, g: &str) -> Value {
        self.groups
            .iter()
            .find(|x| x.id == g)
            .map_or(Value::Null, |x| x.id_value.clone())
    }

    /// A group's row in the grid (the first with its id); none, which sorts before every row,
    /// when it isn't there.
    pub fn row_of(&self, group_id: &str) -> Option<usize> {
        self.groups.iter().position(|x| x.id == group_id)
    }

    /// The name of the item a cell holds, by its kind and id as text ("undefined" when the
    /// day's list has no such item: `===`, never another type read as text).
    pub fn item_name(&self, kind: &str, id: &str) -> String {
        self.items
            .iter()
            .find(|i| i.kind.as_deref() == Some(kind) && i.id.as_deref() == Some(id))
            .map_or_else(|| "undefined".into(), |i| i.name.clone())
    }
}
