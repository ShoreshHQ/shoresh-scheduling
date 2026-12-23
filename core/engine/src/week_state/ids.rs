//! The ids a build works with. Each is a small number given once, when [`super::board::Board`]
//! reads the model; the camp's own ids stay on the board, for what is written, ordered or drawn
//! from a seed. One type per thing named, so a group can't be passed where an activity goes.

use std::hash::Hash;

/// A number naming one thing of a list.
pub trait Id: Copy + Eq + Hash {
    /// The id of the thing at this place in its list.
    fn new(at: usize) -> Self;
    /// Its place in its list.
    fn at(self) -> usize;
}

macro_rules! ids {
    ($($(#[$about:meta])+ $name:ident;)+) => {$(
        $(#[$about])+
        #[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
        pub struct $name(u32);

        impl Id for $name {
            fn new(at: usize) -> Self {
                debug_assert!(u32::try_from(at).is_ok(), "no id for place {at}");
                Self(u32::try_from(at).unwrap_or(u32::MAX))
            }
            fn at(self) -> usize {
                self.0 as usize
            }
        }
    )+};
}

ids! {
    /// A group, in the build's order.
    Group;
    /// A division, or no division.
    Division;
    /// A day, in date order.
    Day;
    /// A time block of one day. A day's blocks that share an id are one period.
    Period;
    /// An activity as built, in settings order (GEN-9.10).
    Act;
    /// A place.
    Place;
    /// A group's cell in a period: `group|day|block`.
    Cell;
    /// A group and an activity: `group|activity`.
    GroupAct;
    /// A day and an activity: `day|activity`.
    DayAct;
    /// A group's day and an activity: `group|day|activity`.
    GroupDayAct;
    /// A place in a period: `place|day|block`.
    PlaceTime;
    /// An activity in a period: `activity|day|block`.
    ActTime;
    /// A cell and an activity that could go there: `group|day|block|activity`.
    CellAct;
    /// An activity's early-week goal for a group: `activity|group`.
    ActGroup;
}
