//! A chain of moves that ends whole or is undone (GEN-8.7), as repairs 2 and 3 make them: what it
//! may move, what it places and lifts, and the way back.

use super::{Cells, fits};
use crate::week_state::{Act, Cell, Group, IdSet, Period, Slot, WeekState};

/// GEN-8.3: the steps one chain may take.
const CHAIN_BUDGET: i64 = 1500;

/// What a chain may do beyond moving single-block placements; repair 3's may do neither.
#[derive(Debug, Clone, Copy, Default)]
pub(super) struct May {
    /// GEN-8.3: lift a whole multi-block placement.
    pub lift_spans: bool,
    /// GEN-8.4: leave a cell it empties Open for never-blank.
    pub leave_open: bool,
}

/// A step a chain took.
#[derive(Debug, Clone, Copy)]
enum Step {
    Placed(Act, Group, Period),
    Lifted(Act, Group, Period),
    /// It left this cell Open for never-blank.
    LeftOpen(Cell),
}

/// A chain of moves on the week.
pub(super) struct Chain<'a> {
    pub st: &'a mut WeekState,
    pub cells: &'a Cells,
    may: May,
    /// Every step so far, to undo.
    steps: Vec<Step>,
}

impl<'a> Chain<'a> {
    /// A chain with no steps yet, on a budget of its own.
    pub fn new(st: &'a mut WeekState, cells: &'a Cells, may: May) -> Self {
        st.repairs.min_budget = CHAIN_BUDGET;
        Self {
            st,
            cells,
            may,
            steps: Vec::new(),
        }
    }

    /// GEN-8.8: takes one from the chain's budget and, while that lasts, one from the pass's work.
    /// Whether either had run out.
    pub fn spent(&mut self) -> bool {
        let left = &mut self.st.repairs;
        left.min_budget -= 1;
        if left.min_budget < 0 {
            return true;
        }
        left.work_left -= 1;
        left.work_left < 0
    }

    // ── Steps, and the way back ──

    pub fn place(&mut self, a: Act, g: Group, p: Period) {
        self.st.place(a, g, p);
        self.steps.push(Step::Placed(a, g, p));
    }

    pub fn unplace(&mut self, a: Act, g: Group, p: Period) {
        self.st.unplace(a, g, p);
        self.steps.push(Step::Lifted(a, g, p));
    }

    /// Lifts the placement whose head this is, and says what it was.
    pub fn lift(&mut self, head: Cell) -> Option<Act> {
        let act = *self.st.assigned.get(head)?;
        let s = (*self.cells.at.get(head))?;
        self.unplace(act, s.group, s.period);
        Some(act)
    }

    /// Fills a cell the chain emptied with what fits best, or leaves it Open if it may; false when
    /// neither.
    pub fn refill(&mut self, k: Cell, slot: Option<Slot>) -> bool {
        if self.st.assigned.has(k) {
            return true;
        }
        let best = slot.and_then(|s| Some((s, *fits(self.st, self.cells, &s).first()?)));
        if let Some((s, act)) = best {
            self.place(act, s.group, s.period);
            return true;
        }
        if self.may.leave_open {
            self.st.left_for_never_blank = true;
            self.steps.push(Step::LeftOpen(k));
        }
        self.may.leave_open
    }

    /// How far the chain is, to come back to.
    pub fn mark(&self) -> usize {
        self.steps.len()
    }

    /// GEN-8.7: undoes every step since `mark`, last first.
    pub fn undo_to(&mut self, mark: usize) {
        while self.steps.len() > mark {
            match self.steps.pop() {
                Some(Step::Placed(a, g, p)) => self.st.unplace(a, g, p),
                Some(Step::Lifted(a, g, p)) => self.st.place(a, g, p),
                Some(Step::LeftOpen(_)) | None => {}
            }
        }
    }

    /// The cells it left Open for never-blank, in order.
    pub fn left_open(self) -> Vec<Cell> {
        let left = self.steps.into_iter().filter_map(|step| match step {
            Step::LeftOpen(k) => Some(k),
            Step::Placed(..) | Step::Lifted(..) => None,
        });
        left.collect()
    }

    // ── What may move ──

    /// Whether the cell holds this activity.
    pub fn holds(&self, k: Cell, a: Act) -> bool {
        self.st.assigned.get(k) == Some(&self.st.board.named_act(a))
    }

    /// GEN-8.7: whether this cell to fill (never a kept one) holds a single-block placement.
    pub fn is_single(&self, k: Cell) -> bool {
        let held = self.st.assigned.get(k);
        !self.st.span_tails.has(k) && held.is_some_and(|&a| self.st.board.length(a) == 1)
    }

    /// Whether this cell to fill holds a session of the activity that may move.
    pub fn may_move(&self, k: Cell, a: Act, held: &IdSet<Cell>) -> bool {
        !held.has(k) && self.holds(k, a) && self.is_single(k)
    }

    /// GEN-8.3: the head of the generated multi-block placement covering the cell, when the chain
    /// may lift it.
    pub fn span_over(&self, k: Cell) -> Option<Cell> {
        if !self.may.lift_spans {
            return None;
        }
        let st = &self.st;
        let head = span_head(st, k)?;
        let act = *st.assigned.get(head)?;
        (st.to_fill.has(head) && st.board.length(act) > 1).then_some(head)
    }

    /// Every cell of the placement whose head this is; none when its key names no day (a "|" in an
    /// id).
    pub fn span_cells(&self, head: Cell) -> Vec<Cell> {
        let board = &self.st.board;
        match self.st.assigned.get(head) {
            Some(&a) if board.cut(head).day.is_some() => board.placement(a, head),
            _ => Vec::new(),
        }
    }
}

/// The head of the placement covering the cell (the cell itself when it isn't a tail): back through
/// the day while the cells hold the same activity. None when another comes first, as it can where
/// keys with a "|" in an id lay one placement over another. (`week_options::head_of` passes over
/// it, and would give a placement that doesn't cover the cell.)
fn span_head(st: &WeekState, k: Cell) -> Option<Cell> {
    if !st.span_tails.has(k) {
        return Some(k);
    }
    let (board, act) = (&st.board, st.assigned.get(k));
    let cut = board.cut(k);
    let before = board.index_of(cut.period)?;
    let day = board.periods_of(cut.day?).iter().take(before).rev();
    day.map(|&p| board.cell(cut.group, p))
        .take_while(|&back| st.assigned.get(back) == act)
        .find(|&back| !st.span_tails.has(back))
}

#[cfg(test)]
mod tests {
    use super::super::tests::ready;
    use super::*;
    use serde_json::json;

    /// GEN-8.3: what a chain may lift as a multi-block placement is one, from any of its cells, and
    /// only when lifting them is allowed; a one-block session is moved, not lifted.
    #[test]
    fn gen_8_3_only_a_multi_block_placement_is_lifted_whole() {
        let acts = json!([{ "id": "hike", "name": "Hike", "length": 2 },
                          { "id": "swim", "name": "Swim" }]);
        let mut st = ready(&["g1"], 1, 3, &acts);
        let g1 = st.group_id("g1");
        st.place(st.act_id("hike"), g1, st.period_id(0, "b0"));
        st.place(st.act_id("swim"), g1, st.period_id(0, "b2"));
        let at = ["b0", "b1", "b2"].map(|b| st.cell_id("g1", 0, b));
        let cells = Cells::new(&st);
        for lift_spans in [false, true] {
            let may = May {
                lift_spans,
                ..May::default()
            };
            let chain = Chain::new(&mut st, &cells, may);
            let hike = lift_spans.then_some(at[0]);
            assert_eq!(at.map(|k| chain.span_over(k)), [hike, hike, None]);
        }
    }
}
