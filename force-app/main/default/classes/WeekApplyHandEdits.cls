/**
 * What a person changed by hand on a week Apply to other weeks replaces (WEEK-6.2): a placement
 * taken off (WeekApplyClear), or a cell they cleared, which counts only when something goes in it.
 * Each is named before the yes, so nobody's work goes unsaid (Greg, 2026-12-27).
 */
public with sharing class WeekApplyHandEdits {
  private List<Found> found = new List<Found>();

  private class Found {
    private String line;
    // The cell left Open (cellOf), replaced only if the copy fills it; null for a placement taken off.
    private String cell;

    private Found(String line, String cell) {
      this.line = line;
      this.cell = cell;
    }
  }

  /** A placement about to come off, named as line: any cell of it by hand makes all of it theirs (LOCK-4.1). */
  public void takenOff(
    ManualWeekPlacements.Placement p,
    Integer g,
    String line
  ) {
    for (Integer i = 0; i < p.length; i++) {
      if (ScheduleGridLocks.isByHand(p.grid, g, p.first + i)) {
        found.add(new Found(line, null));
        return;
      }
    }
  }

  /** An Open cell of the target (at: its group and time block), at this place. */
  public void leftOpen(
    ScheduleDays.DayGrid target,
    List<Integer> at,
    String place
  ) {
    ScheduleGrid grid = target.grid;
    if (ScheduleGridLocks.isByHand(grid, at[0], at[1])) {
      found.add(
        new Found(
          'Cleared by hand · ' + place,
          cellOf(target.day, grid.groups[at[0]].id, grid.blocks[at[1]].id)
        )
      );
    }
  }

  /** The names of those these edits (WeekApplyClear.thenFill) replace. */
  public List<String> replacedBy(List<SlotEdits.Edit> edits) {
    Set<String> filled = filledIn(edits);
    List<String> lines = new List<String>();
    for (Found each : found) {
      if (each.cell == null || filled.contains(each.cell)) {
        lines.add(each.line);
      }
    }
    return lines;
  }

  private static Set<String> filledIn(List<SlotEdits.Edit> edits) {
    Set<String> filled = new Set<String>();
    for (SlotEdits.Edit edit : edits) {
      for (SlotEdits.Run run : edit.runs) {
        for (Integer i = 0; i < run.blockIds.size(); i++) {
          if (run.after[i] != SlotIds.OPEN) {
            filled.add(cellOf(run.day, run.groupId, run.blockIds[i]));
          }
        }
      }
    }
    return filled;
  }

  /** One cell, for telling which of the edits' runs reach it. */
  private static String cellOf(Date day, String groupId, String blockId) {
    return String.valueOf(day) + '|' + groupId + '|' + blockId;
  }
}
