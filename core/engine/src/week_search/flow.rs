//! The most that can go from groups to activities to places at once: a flow, the bound behind the
//! day search and the time-block proof (GEN-8.15).

use crate::week_state::{Act, Board, Group, Id, Place};

/// What a flow runs between.
#[derive(Debug, Clone, Copy)]
pub(super) enum Node {
    /// Where it all comes from.
    Source,
    /// Where it all goes.
    Sink,
    Group(Group),
    Act(Act),
    Place(Place),
}

/// A way from one node to the next. Ways come in pairs, each the other's way back, so a way's
/// other half is at its own place with the last bit flipped.
#[derive(Debug, Clone, Copy)]
struct Way {
    to: usize,
    /// How much more can go this way.
    room: f64,
    /// The next way out of the same node.
    next: Option<usize>,
}

/// A flow over a board's groups, activities and places, each being whoever its id's text names.
#[derive(Debug)]
pub(super) struct Flow<'a> {
    board: &'a Board,
    /// How many activities the board has.
    acts: usize,
    /// The first way out of each node.
    first: Vec<Option<usize>>,
    ways: Vec<Way>,
    seen: Vec<bool>,
}

const SINK: usize = 1;

impl<'a> Flow<'a> {
    pub fn new(board: &'a Board) -> Self {
        Self {
            board,
            acts: board.acts().count(),
            first: Vec::new(),
            ways: Vec::new(),
            seen: Vec::new(),
        }
    }

    fn number(&self, n: Node) -> usize {
        let groups = SINK + 1;
        let acts = groups + self.board.group_count();
        match n {
            Node::Source => 0,
            Node::Sink => SINK,
            Node::Group(g) => groups + self.board.named_group(g).at(),
            Node::Act(a) => acts + self.board.named_act(a).at(),
            Node::Place(l) => acts + self.acts + l.at(),
        }
    }

    /// Lets this much go from one node to another.
    pub fn join(&mut self, from: Node, to: Node, room: f64) {
        if room <= 0.0 {
            return;
        }
        let (from, to) = (self.number(from), self.number(to));
        self.add(from, to, room);
        self.add(to, from, 0.0);
    }

    fn add(&mut self, from: usize, to: usize, room: f64) {
        if self.first.len() <= from {
            self.first.resize(from + 1, None);
        }
        if let Some(first) = self.first.get_mut(from) {
            let next = first.replace(self.ways.len());
            self.ways.push(Way { to, room, next });
        }
    }

    /// The most that can go from the source to the sink, looking no further than `enough`.
    pub fn most(&mut self, enough: f64) -> f64 {
        self.seen.resize(self.first.len(), false);
        let mut total = 0.0;
        loop {
            // Within a round, a node that led nowhere is not tried again. Taking other ways may
            // open it, so only a round that starts afresh and finds nothing is the end.
            self.seen.fill(false);
            let before = total;
            while total < enough && self.push(0) {
                total += 1.0;
            }
            if total == before || total >= enough {
                return total;
            }
        }
    }

    /// Sends one more from here to the sink, if it can go.
    fn push(&mut self, from: usize) -> bool {
        if from == SINK {
            return true;
        }
        if let Some(seen) = self.seen.get_mut(from) {
            *seen = true;
        }
        let mut next = self.first.get(from).copied().flatten();
        while let Some(at) = next {
            let Some(&way) = self.ways.get(at) else {
                return false;
            };
            if way.room > 0.0 && self.seen.get(way.to) == Some(&false) && self.push(way.to) {
                if let Some(there) = self.ways.get_mut(at) {
                    there.room -= 1.0;
                }
                if let Some(back) = self.ways.get_mut(at ^ 1) {
                    back.room += 1.0;
                }
                if let Some(seen) = self.seen.get_mut(from) {
                    *seen = false;
                }
                return true;
            }
            next = way.next;
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{camp, ready, swim, two_blocks};
    use super::*;
    use crate::random::Mulberry32;
    use serde_json::json;

    /// The most a flow can hold is the least any cut lets through: every cut of small random flows
    /// tried, and `enough` never changing what is found below it.
    #[test]
    fn gen_8_15_the_most_is_the_least_cut() {
        let st = ready(&camp(&two_blocks(), &swim(), ",", &json!([])));
        let mut dice = Mulberry32::new(815);
        let mut draw = |n: f64| (dice.next_draw() * n).floor();
        // Any numbers do for nodes; places stand for all of them here.
        let inner = 6;
        let node = |i: usize| match i {
            0 => Node::Source,
            1 => Node::Sink,
            i => Node::Place(Place::new(i - 2)),
        };
        for round in 0..400 {
            let mut flow = Flow::new(&st.board);
            let mut ways = Vec::new();
            for from in 0..inner + 2 {
                for to in 0..inner + 2 {
                    let room = draw(9.0) - 4.0;
                    if from != to && to != 0 && from != 1 && room > 0.0 {
                        flow.join(node(from), node(to), room);
                        ways.push((from, to, room));
                    }
                }
            }
            let cut = |side: usize| -> f64 {
                let near = |i: usize| i == 0 || (i > 1 && side >> (i - 2) & 1 == 1);
                let across = ways
                    .iter()
                    .filter(|(from, to, _)| near(*from) && !near(*to));
                across.map(|(_, _, room)| room).sum()
            };
            let least = (0..1 << inner).map(cut).fold(f64::INFINITY, f64::min);
            let enough = if round % 2 == 0 {
                f64::INFINITY
            } else {
                draw(12.0)
            };
            assert_eq!(flow.most(enough), least.min(enough), "round {round}");
        }
    }
}
