/**
 * Reading a schedule day's grid for "Start from another week" (ManualWeekCopy): a group's
 * placements (where each starts, how long it runs, what it is) and the names the grid gives them.
 */
public with sharing class ManualWeekPlacements {
  /** One placement of the source day: where it starts, how long it runs, what it is. */
  public class Placement {
    public ScheduleGrid grid;
    public Integer first;
    public Integer length = 1;
    public String slot;
  }

  /** A group's placements on a source day, set-time items aside (this week has its own). */
  public static List<Placement> of(ScheduleGrid grid, Integer g) {
    List<Placement> result = new List<Placement>();
    List<String> row = SlotIds.ofRow(grid, g);
    for (Integer b = 0; b < row.size(); b++) {
      String slot = row[b];
      if (
        slot == SlotIds.OPEN ||
        SlotIds.isCarryOn(slot) ||
        SlotIds.isSetTime(slot)
      ) {
        continue;
      }
      Placement p = new Placement();
      p.grid = grid;
      p.first = b;
      p.slot = slot;
      while (
        b + p.length < row.size() &&
        row[b + p.length] == ScheduleGrid.CARRIES_ON + slot
      ) {
        p.length++;
      }
      result.add(p);
    }
    return result;
  }

  /**
   * What a group's joined cells on a source day had no room for (ScheduleGridJoins), as the copy's
   * left-out lines, set-time items aside as in of(): "Soccer · Bunk 3 · Monday: Period 2 was
   * taken". The group by the name it has now, as its placements' lines say it.
   */
  public static List<String> noRoomSaid(
    ScheduleDays.DayGrid source,
    Integer g,
    String day
  ) {
    ScheduleGrid.GroupRef grp = source.grid.groups[g];
    List<String> lines = new List<String>();
    for (ScheduleGridJoins.LeftOut each : source.leftOut) {
      if (each.groupId == grp.id && !SlotIds.isSetTime(each.slot)) {
        lines.add(
          each.name +
            ' · ' +
            grp.name +
            ' · ' +
            day +
            ': ' +
            each.blockName +
            ' was taken'
        );
      }
    }
    return lines;
  }

  /** Where a placement's blocks start on a day, or -1 if it lacks any of them in a row. */
  public static Integer firstBlockOn(Placement p, List<String> blockIds) {
    Integer first = SlotIds.indexOf(blockIds, p.grid.blocks[p.first].id);
    for (Integer i = 1; first >= 0 && i < p.length; i++) {
      if (
        blockIds.size() <= first + i ||
        blockIds[first + i] != p.grid.blocks[p.first + i].id
      ) {
        return -1;
      }
    }
    return first;
  }

  /** Whether a row of a grid holds this very placement: the same blocks, no shorter or longer. */
  public static Boolean holds(
    Placement p,
    ScheduleGrid grid,
    List<String> row
  ) {
    Integer first = firstBlockOn(p, grid.blockIds());
    if (first < 0 || row[first] != p.slot) {
      return false;
    }
    for (Integer i = 1; i < p.length; i++) {
      if (row[first + i] != ScheduleGrid.CARRIES_ON + p.slot) {
        return false;
      }
    }
    Integer next = first + p.length;
    return next == row.size() || row[next] != ScheduleGrid.CARRIES_ON + p.slot;
  }

  /** Whether a day has any activity, set-time items aside, one with no room for it included. */
  public static Boolean hasActivities(ScheduleDays.DayGrid day) {
    for (Integer g = 0; g < day.grid.groups.size(); g++) {
      if (!of(day.grid, g).isEmpty() || !noRoomSaid(day, g, '').isEmpty()) {
        return true;
      }
    }
    return false;
  }

  /** The name a grid gives what a slot holds. */
  public static String nameOf(ScheduleGrid grid, String slot) {
    String item = SlotIds.owner(slot);
    for (ScheduleGrid.Item candidate : grid.items) {
      if (SlotIds.of(candidate) == item) {
        return candidate.name;
      }
    }
    return item;
  }
}
