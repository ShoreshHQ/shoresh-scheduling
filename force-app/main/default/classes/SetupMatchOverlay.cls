/**
 * "Update to match setup" (SetupMatchCarry) with a trip or special event in the draft, noted from a
 * file or placed: an overlay of exactly its cells (SPECIAL-1.7, Greg 2026-12-05: "it replaces part
 * of day, or a whole day"). It goes before anything else and wins its cells when its group and
 * blocks are still there and at camp (and a placed event is still in setup); whatever the day as
 * setup makes it has there (a fixed or recurring activity, a timed elective set) gives way in that
 * group's row, its whole run taken out, never left half there.
 */
public with sharing class SetupMatchOverlay {
  private SetupMatchCarry carry;

  public SetupMatchOverlay(SetupMatchCarry carry) {
    this.carry = carry;
  }

  /** Places every trip and event; gives back the other placements, in order, to carry. */
  public List<String> rest(SetupMatchCells before) {
    List<String> others = new List<String>();
    for (String first : before.placements) {
      if (isOverlay(before.at(first))) {
        place(before.cellsOf.get(first), before);
      } else {
        others.add(first);
      }
    }
    return others;
  }

  /** A trip ('T') or special event ('S'), noted by name or placed. */
  public static Boolean isOverlay(String owner) {
    return owner.startsWith('T:') || owner.startsWith('S:');
  }

  private void place(List<String> placement, SetupMatchCells before) {
    String why = carry.whyNotOverlay(before.at(placement[0]), placement);
    if (why != null) {
      carry.leaveOut(placement, why);
      return;
    }
    for (String cell : placement) {
      giveWay(cell);
    }
    for (String cell : placement) {
      carry.cells.put(cell, before.at(cell));
    }
  }

  /** What setup has in a cell gives way: its whole run in that row, a timed set's place too. */
  private void giveWay(String cell) {
    String under = carry.cells.get(cell);
    if (String.isEmpty(under) || isOverlay(under)) {
      return;
    }
    Id setId = SlotIds.electiveIn(SlotIds.owner(under));
    if (setId != null) {
      carry.timedSets.remove(setId + '|' + SetupMatchCells.groupOf(cell));
    }
    for (String run : carry.setUp.cellsWith(cell)) {
      if (carry.setUp.at(run).equals(carry.cells.get(run))) {
        carry.cells.put(run, SlotIds.OPEN);
      }
    }
  }
}
