//! One chain of placements as it is tried (GEN-8.24, 8.28): the steps it has taken, what it still
//! has to do, the work it has spent, and the way back.

use super::needs;
use super::weigh::{Before, Rank};
use crate::week_search::out_of_work;
use crate::week_state::{Act, Board, Cell, Group, IdSet, Period, WeekState};

/// GEN-8.28: moves tried between pauses, so the screen keeps the tab responsive.
const PAUSE_EVERY: i64 = 200;

/// An activity in a group's cells, from its first period.
#[derive(Debug, Clone, Copy)]
pub(super) struct Placement {
    pub act: Act,
    pub group: Group,
    pub period: Period,
}

impl Placement {
    /// The cells it takes, in order.
    pub fn cells(self, board: &Board) -> impl DoubleEndedIterator<Item = Cell> {
        let periods = board.covers(self.act, self.period);
        periods.map(move |p| board.cell(self.group, p))
    }
}

/// A step a chain took.
#[derive(Debug, Clone, Copy)]
pub(super) enum Step {
    Placed(Placement),
    Lifted(Placement),
}

impl Step {
    /// What it placed or lifted.
    pub fn placement(self) -> Placement {
        match self {
            Self::Placed(x) | Self::Lifted(x) => x,
        }
    }

    /// Takes the step on the week.
    pub fn take(self, st: &mut WeekState) {
        match self {
            Self::Placed(x) => st.place(x.act, x.group, x.period),
            Self::Lifted(x) => st.unplace(x.act, x.group, x.period),
        }
    }

    fn undo(self, st: &mut WeekState) {
        match self {
            Self::Placed(x) => st.unplace(x.act, x.group, x.period),
            Self::Lifted(x) => st.place(x.act, x.group, x.period),
        }
    }
}

/// How far a chain is, to come back to.
#[derive(Debug, Clone, Copy)]
pub(super) struct Mark {
    steps: usize,
    owed: usize,
    emptied: usize,
}

/// The chain being tried for a group short of an activity, and the best one so far.
pub(super) struct Chain<'a> {
    pub st: &'a mut WeekState,
    pub board: &'a Board,
    /// The group short of the activity.
    pub short: Group,
    /// GEN-8.29: whether it may leave another group's cell Open.
    pub last_resort: bool,
    /// The week as it was.
    pub before: Before,
    /// The groups it has moved a session of.
    pub groups: Vec<Group>,
    /// Every step so far, to undo.
    pub steps: Vec<Step>,
    /// Sessions it must still place, the next one last.
    pub owed: Vec<(Act, Group)>,
    /// Cells it must still refill, the next one last.
    pub emptied: Vec<Cell>,
    /// The heads of the sessions looked at to make room, kept to be used again.
    pub seen: IdSet<Cell>,
    /// Moves tried, over every chain.
    pub work: i64,
    budget: i64,
    pub best: Option<(Rank, Vec<Step>)>,
}

impl<'a> Chain<'a> {
    /// No step taken yet, and a session of the activity to place for the group.
    pub fn new(
        st: &'a mut WeekState,
        board: &'a Board,
        (short, act): (Group, Act),
        budget: i64,
        last_resort: bool,
    ) -> Self {
        let before = Before::new(st);
        Self {
            st,
            board,
            short,
            last_resort,
            before,
            groups: vec![short],
            steps: Vec::new(),
            owed: vec![(act, short)],
            emptied: Vec::new(),
            seen: IdSet::default(),
            work: 0,
            budget,
            best: None,
        }
    }

    // ── Work ──

    /// GEN-8.28: whether its budget, or the search's or the run's work, is spent.
    pub fn spent(&self) -> bool {
        self.work >= self.budget || out_of_work(self.st)
    }

    /// One move tried: charged to the search's budget at once, and every [`PAUSE_EVERY`] a pause
    /// for the screen (the week is mid-chain then; only what it is doing now is read).
    pub fn tried(&mut self) {
        self.work += 1;
        self.st.search.work_left -= 1;
        if self.work % PAUSE_EVERY == 0 {
            self.st.pause();
        }
    }

    // ── Steps, and the way back ──

    pub fn take(&mut self, step: Step) {
        step.take(self.st);
        self.steps.push(step);
    }

    /// Before anything it already had to do, in order: refill the cells of these lifted placements
    /// but the group's `taken` again, and put back each session the group is short without.
    pub fn owe(&mut self, lifted: &[Placement], group: Group, taken: &[Period]) {
        let board = self.board;
        let again = |k: &Cell| !taken.iter().any(|&p| board.cell(group, p) == *k);
        for x in lifted.iter().rev() {
            self.emptied.extend(x.cells(board).filter(again).rev());
            if needs(self.st, group, x.act) {
                self.owed.push((x.act, group));
            }
        }
    }

    /// How far it is, to come back to.
    pub fn mark(&self) -> Mark {
        Mark {
            steps: self.steps.len(),
            owed: self.owed.len(),
            emptied: self.emptied.len(),
        }
    }

    /// Undoes every step since `mark`, last first, and forgets what they left to do.
    pub fn undo_to(&mut self, mark: Mark) {
        for step in self.steps.drain(mark.steps..).rev() {
            step.undo(self.st);
        }
        self.owed.truncate(mark.owed);
        self.emptied.truncate(mark.emptied);
    }
}
