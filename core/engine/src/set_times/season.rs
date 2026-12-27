//! A season's set times as the cells they take: which groups, in which time blocks, on which days,
//! in which weeks (`SetTimePlan`, `ElectiveSetWho`).

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use crate::at_camp::at_camp;

use super::calendar::{Clock, Date, Days, Weekday};
use crate::order::sort_by_key;

/// A season's setup, as far as set times go. Every list is in setup's own order (`read.rs`).
pub(super) struct Season {
    pub(super) programs: Vec<Program>,
    pub(super) weeks: Vec<Week>,
    /// Fixed activities, then recurring ones: the order they are placed in.
    pub(super) set_times: Vec<SetTime>,
    /// The elective sets with a time, by block and then name: the order they are placed in.
    pub(super) elective_sets: Vec<ElectiveSet>,
    /// The groups that fit at each location, by its id.
    pub(super) locations: HashMap<String, usize>,
    pub(super) special_dates: Vec<SpecialDate>,
    pub(super) has_activities: bool,
}

impl Season {
    /// Every group of the camp, program by program, in the order a special day and the screens list
    /// them: each division's groups together, even when two divisions tie on order and name
    /// (`SpecialDaySeed.groupsOf`, `ORDER BY` with `Division__c` before the group's own order).
    pub(super) fn camp_groups(&self) -> Vec<&Group> {
        let by_program = self.programs.iter().map(|program| {
            let mut groups: Vec<&Group> = program.groups.iter().collect();
            // Stable: within a division they are already in their own order.
            sort_by_key(&mut groups, |group| group.division_place);
            groups
        });
        by_program.flatten().collect()
    }
}

pub(super) struct Program {
    pub(super) id: String,
    pub(super) days: Days,
    /// In the order of the day.
    pub(super) blocks: Vec<Block>,
    /// In a week's order, where two divisions that tie on order and name mix their groups. Set times
    /// go into groups in this order everywhere; only the rows of a special day have another
    /// ([`Season::camp_groups`]).
    pub(super) groups: Vec<Group>,
}

#[derive(Clone)]
pub(super) struct Block {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) start: Clock,
    pub(super) end: Clock,
    pub(super) part_of_day: PartOfDay,
}

pub(super) struct Group {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) division: String,
    /// Its division's place in setup's own order, where the id settles a tie, so no two share one.
    pub(super) division_place: usize,
    pub(super) availability: Availability,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum PartOfDay {
    Morning,
    Afternoon,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Availability {
    AllDay,
    MorningOnly,
    AfternoonOnly,
}

pub(super) struct Week {
    pub(super) id: String,
    pub(super) start: Date,
    pub(super) end: Date,
    pub(super) off: Off,
}

/// What is off in a week, by id (CLOSE-4.1 to 4.4). Each kind apart: ids are opaque, so nothing
/// says two kinds never share one.
#[derive(Default)]
pub(super) struct Off {
    /// Groups away.
    pub(super) groups: HashSet<String>,
    /// Locations closed.
    pub(super) locations: HashSet<String>,
    pub(super) fixed: HashSet<String>,
    pub(super) recurring: HashSet<String>,
}

impl Week {
    pub(super) fn runs(&self, set_time: &SetTime) -> bool {
        let id = &set_time.item.id;
        !match set_time.item.kind {
            Kind::Fixed => self.off.fixed.contains(id),
            Kind::Recurring => self.off.recurring.contains(id),
            Kind::Electives => false,
        }
    }

    pub(super) fn has_group(&self, group: &str) -> bool {
        !self.off.groups.contains(group)
    }
}

/// A special day put on a weekday of a week: it takes that date's place (SPECIAL-1.1).
pub(super) struct SpecialDate {
    pub(super) week: String,
    pub(super) day: Weekday,
    pub(super) special_day: String,
}

/// What a grid's item is, by the letter its cells carry (`cell.rs`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(super) enum Kind {
    Fixed,
    Recurring,
    Electives,
}

impl Kind {
    pub(super) fn letter(self) -> &'static str {
        match self {
            Self::Fixed => "F",
            Self::Recurring => "R",
            Self::Electives => "E",
        }
    }
}

/// What a grid names an item by.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Item {
    pub(super) kind: Kind,
    pub(super) id: String,
    pub(super) name: String,
}

/// Who a recurring activity or an elective set's time is for.
#[derive(Clone)]
pub(super) enum Target {
    Division(String),
    Group(String),
}

/// No rows is every group (CORE-3.5, ELECT-7.4).
pub(super) struct Who(pub(super) Vec<Target>);

impl Who {
    pub(super) fn covers(&self, group: &Group) -> bool {
        self.0.is_empty()
            || self.0.iter().any(|target| match target {
                Target::Division(id) => *id == group.division,
                Target::Group(id) => *id == group.id,
            })
    }
}

/// One fixed or recurring activity.
pub(super) struct SetTime {
    pub(super) item: Item,
    /// Its program's place in [`Season::programs`].
    pub(super) program: usize,
    /// Its first block's place in the program's day; none when the block is another program's.
    pub(super) start: Option<usize>,
    pub(super) length: usize,
    /// The days ticked; a fixed activity's are its program's.
    pub(super) days: Days,
    pub(super) who: Who,
    pub(super) location: Option<String>,
    /// CORE-3.7: the one day it starts earlier, and by how many blocks.
    pub(super) early: Option<(Weekday, usize)>,
}

impl SetTime {
    /// Whether it happens on a day: ticked, and its program runs then.
    pub(super) fn runs_on(&self, program: &Program, day: Weekday) -> bool {
        self.days.has(day) && program.days.has(day)
    }

    /// The blocks it takes every day it runs, cut short at the end of the day.
    pub(super) fn span(&self, program: &Program) -> Range<usize> {
        let blocks = program.blocks.len();
        match self.start {
            Some(start) if start < blocks => start..start.saturating_add(self.length).min(blocks),
            _ => 0..0,
        }
    }

    /// The blocks it takes on a day: on its early day from earlier, still ending where it always
    /// does (CORE-3.7).
    pub(super) fn span_on(&self, program: &Program, day: Weekday) -> Range<usize> {
        let span = self.span(program);
        match self.early {
            Some((early_day, blocks)) if early_day == day && !span.is_empty() => {
                span.start.saturating_sub(blocks)..span.end
            }
            _ => span,
        }
    }
}

/// An elective set's time (ELECT-7.1, 7.5).
pub(super) struct ElectiveSet {
    pub(super) item: Item,
    pub(super) program: usize,
    pub(super) span: Range<usize>,
    pub(super) days: Days,
    pub(super) who: Who,
}

impl Group {
    /// GEN-2.6, by the one rule.
    pub(super) fn at_camp_in(&self, block: &Block) -> bool {
        at_camp(
            Some(match self.availability {
                Availability::AllDay => "AllDay",
                Availability::MorningOnly => "MorningOnly",
                Availability::AfternoonOnly => "AfternoonOnly",
            }),
            Some(match block.part_of_day {
                PartOfDay::Morning => "Morning",
                PartOfDay::Afternoon => "Afternoon",
            }),
        )
    }

    /// The part of a span this group is at camp for: from the first such block, unbroken.
    pub(super) fn part_of(&self, blocks: &[Block], span: Range<usize>) -> Range<usize> {
        let here = |b: &usize| blocks.get(*b).is_some_and(|block| self.at_camp_in(block));
        let Some(first) = span.clone().find(here) else {
            return 0..0;
        };
        let last = (first..span.end).take_while(here).last().unwrap_or(first);
        first..last + 1
    }
}
