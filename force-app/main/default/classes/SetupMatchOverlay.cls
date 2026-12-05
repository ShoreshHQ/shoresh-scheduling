/**
 * "Update to match setup" (SetupMatchCarry) with a trip or special event in the draft, noted from a
 * file or placed: an overlay of exactly its cells (SPECIAL-1.7, Greg 2026-12-05: "it replaces part
 * of day, or a whole day"). It goes before anything else and wins its cells when its group and
 * blocks are still there and at camp (and a placed event is still in setup); whatever the day as
 * setup makes it has there (a fixed or recurring activity, a timed elective set) gives way in that
 * group's row in those cells only: what is left of its run stays, starting again after the trip,
 * as an imported week has it (INGEST-3.18).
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
    Set<String> covered = new Set<String>(placement);
    for (String cell : placement) {
      giveWay(cell, covered);
    }
    for (String cell : placement) {
      carry.cells.put(cell, before.at(cell));
    }
  }

  /**
   * What setup has in a cell gives way there: the rest of its run in that row stays, each piece
   * starting where the trip leaves off.
   */
  private void giveWay(String cell, Set<String> covered) {
    String under = carry.cells.get(cell);
    if (String.isEmpty(under) || isOverlay(under)) {
      return;
    }
    String item = SlotIds.owner(under);
    Boolean kept = keepRest(item, carry.setUp.cellsWith(cell), covered);
    // A timed set the trip takes all of, for this group: its own placement elsewhere may stay.
    Id setId = SlotIds.electiveIn(item);
    if (setId != null && !kept) {
      carry.timedSets.remove(setId + '|' + SetupMatchCells.groupOf(cell));
    }
  }

  /**
   * The run's cells the trip covers go Open; the others still holding the item keep it, each piece
   * starting where a trip (this one's or another's) leaves off. Whether any of it is left.
   */
  private Boolean keepRest(String item, List<String> run, Set<String> covered) {
    Boolean starts = true;
    Boolean kept = false;
    for (String cell : run) {
      String now = carry.cells.get(cell);
      Boolean holds = !String.isEmpty(now) && SlotIds.owner(now).equals(item);
      Boolean stays = holds && !covered.contains(cell);
      if (stays) {
        carry.cells.put(cell, (starts ? '' : ScheduleGrid.CARRIES_ON) + item);
        kept = true;
      } else if (holds) {
        carry.cells.put(cell, SlotIds.OPEN);
      }
      starts = !stays;
    }
    return kept;
  }
}
