//! One elective time solved: everyone here seated as cheaply as their ranks allow, then the
//! offerings short of their minimum dropped one a round and their campers placed again, then why
//! a camper sits in something they didn't ask for.

use crate::js::compare_text;
use crate::min_cost::{FORBIDDEN, min_cost_assign};

use super::camp::{Camper, ElectiveTime};
use super::choices::{Choices, Held};
use super::linked::SetSeat;
use super::output::{Dropped, How, Reason, Seat};
use super::read::Offering;

/// ELECT-5.4: a seat not asked for costs more than any real rank (a 25-choice form tops out at
/// 25) and less than no seat, so everyone is placed if a seat exists.
const UNRANKED_COST: f64 = 1000.0;

/// An offering as the time fills up.
struct Column<'a> {
    offering: &'a Offering<'a>,
    /// Its seats, less those taken before the time was solved.
    room: u32,
    /// Whether any was. It is then never dropped: a taken seat can't be moved.
    held: bool,
    seated: u32,
    dropped: bool,
}

impl Column<'_> {
    fn left(&self) -> u32 {
        self.room.saturating_sub(self.seated)
    }

    /// How far it is below its minimum to run, if it is and may be dropped.
    fn short_by(&self) -> Option<f64> {
        let short = self.offering.minimum? - f64::from(self.seated);
        (short > 0.0 && !self.held && !self.dropped).then_some(short)
    }
}

/// A camper to place: what they gave each offering, and the one they sit in.
struct Row<'a> {
    camper: Camper<'a>,
    gave: Vec<Option<Held>>,
    seat: Option<usize>,
}

/// The time's seats, those taken before it was solved first, and what was dropped, in order.
pub fn solve<'a>(
    at: usize,
    time: &ElectiveTime<'a>,
    linked: &[SetSeat<'a>],
    choices: &Choices<'a>,
) -> (Vec<Seat<'a>>, Vec<Dropped<'a>>) {
    let mut seats = taken(at, time, linked, choices);
    // "Nobody here" is answered from who attends, not from who is left to place.
    if time.offered.is_empty() || time.here.is_empty() {
        return (seats, Vec::new());
    }
    let mut columns: Vec<Column> = time
        .offered
        .iter()
        .map(|offering| {
            let here = seats.iter().filter(|s| s.activity == offering.activity);
            let taken = u32::try_from(here.count()).unwrap_or(u32::MAX);
            Column {
                offering,
                room: offering.seats.saturating_sub(taken),
                held: taken > 0,
                seated: 0,
                dropped: false,
            }
        })
        .collect();
    let mut taken_by = seats.iter().map(|s| s.camper).peekable();
    let mut rows: Vec<Row> = Vec::new();
    for camper in &time.here {
        while taken_by.next_if(|c| c < camper).is_some() {}
        if taken_by.peek() != Some(camper) {
            let keys = time.offered.iter().map(|o| o.key.name());
            rows.push(Row {
                camper: *camper,
                gave: keys.map(|key| choices.at(*camper, key, at)).collect(),
                seat: None,
            });
        }
    }

    fill(&mut columns, &mut rows.iter_mut().collect::<Vec<_>>());
    let mut dropped = Vec::new();
    while let Some(worst) = furthest_below(&columns) {
        let Some(column) = columns.get_mut(worst) else {
            break;
        };
        dropped.push(Dropped {
            activity: column.offering.activity,
            enrolled: column.seated,
            minimum: column.offering.minimum,
        });
        column.dropped = true;
        let sat_there = rows.iter_mut().filter(|r| r.seat == Some(worst));
        let mut displaced: Vec<&mut Row> = sat_there.collect();
        fill(&mut columns, &mut displaced);
    }

    for row in &rows {
        // Unplaced: the seats screen counts who couldn't be placed.
        let Some((place, column)) = row.seat.and_then(|p| Some((p, columns.get(p)?))) else {
            continue;
        };
        let held = row.gave.get(place).copied().flatten();
        seats.push(Seat {
            camper: row.camper,
            activity: column.offering.activity,
            how: How::Placed {
                key: column.offering.key,
                asked: held.ok_or_else(|| why_not_asked(row, &columns)),
            },
        });
    }
    (seats, dropped)
}

/// Seats taken before the time is solved: the locked ones, then the linked choices'. They stand
/// even where the time has lost its offerings (ELECT-5.2).
fn taken<'a>(
    at: usize,
    time: &ElectiveTime<'a>,
    linked: &[SetSeat<'a>],
    choices: &Choices<'a>,
) -> Vec<Seat<'a>> {
    let locked = time.locked.iter().map(|l| {
        let mut offered = time.offered.iter();
        let offering = offered.find(|o| o.activity == l.activity);
        let key = offering.and_then(|o| o.key.name());
        Seat {
            camper: l.camper,
            activity: l.activity,
            how: How::Locked {
                key,
                rank: choices.at(l.camper, key, at).map(|h| h.rank),
            },
        }
    });
    let linked = linked.iter().map(|s| Seat {
        camper: s.camper,
        activity: s.activity,
        how: How::Linked {
            set_id: s.set_id,
            key: s.key,
            held: s.held,
        },
    });
    let mut seats: Vec<Seat> = locked.chain(linked).collect();
    seats.sort_by_key(|s| s.camper.at);
    seats
}

/// Places the rows in the seats left, as one matching. A row that finds none has no seat.
fn fill(columns: &mut [Column], rows: &mut [&mut Row]) {
    let cost: Vec<f64> = rows
        .iter()
        .flat_map(|row| row.gave.iter().zip(&*columns))
        .map(|(gave, column)| match gave {
            _ if column.dropped => FORBIDDEN,
            Some(held) => held.rank,
            None => UNRANKED_COST,
        })
        .collect();
    let left: Vec<u32> = columns.iter().map(Column::left).collect();
    for (row, seat) in rows.iter_mut().zip(min_cost_assign(&cost, &left)) {
        row.seat = seat;
        if let Some(column) = seat.and_then(|p| columns.get_mut(p)) {
            column.seated += 1;
        }
    }
}

/// The offering to drop next: the one furthest below its minimum, the first by activity on a tie.
fn furthest_below(columns: &[Column]) -> Option<usize> {
    let columns = columns.iter().enumerate();
    let short = columns.filter_map(|(at, c)| Some((at, c.short_by()?, c.offering.activity)));
    short
        .min_by(|a, b| b.1.total_cmp(&a.1).then_with(|| compare_text(a.2, b.2)))
        .map(|(at, ..)| at)
}

/// Why a camper sits in something they didn't ask for, read off the settled time: each offering
/// they asked for either didn't run or is full. Anything else gets no reason rather than a guess.
fn why_not_asked(row: &Row, columns: &[Column]) -> Option<Reason> {
    let asked = row
        .gave
        .iter()
        .zip(columns)
        .filter(|(gave, _)| gave.is_some());
    let (mut did_not_run, mut full) = (false, false);
    for (_, column) in asked {
        match column {
            c if c.dropped => did_not_run = true,
            c if c.left() == 0 => full = true,
            _ => return None,
        }
    }
    Some(match (did_not_run, full) {
        (false, false) => Reason::NoChoiceOffered,
        (true, false) => Reason::DidNotRun,
        (false, true) => Reason::Full,
        (true, true) => Reason::FullOrDidNotRun,
    })
}
