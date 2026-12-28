/**
 * The cells a lock change names, and the placements they belong to (GeneratedLocks), and what a
 * hand edit marks (GeneratedEdits). A lock always covers a whole placement, the blocks a
 * multi-block activity carries on into, as the engine keeps it; fixed and recurring activities
 * are never locked.
 */
public with sharing class GeneratedLockCells {
  /** Locks or unlocks every cell the change names; returns how many cells it named. */
  public static Integer apply(
    List<ScheduleDays.DayGrid> days,
    GeneratedWeek.LockChange change
  ) {
    Integer named = 0;
    for (ScheduleDays.DayGrid day : days) {
      if (change.dateValue == null || change.dateValue == day.day) {
        named += cellsIn(day.grid, change);
      }
    }
    return named;
  }

  private static Integer cellsIn(
    ScheduleGrid grid,
    GeneratedWeek.LockChange change
  ) {
    Integer named = 0;
    for (Integer g = 0; g < grid.groups.size(); g++) {
      if (matches(grid.groups[g].id, change.groupId)) {
        named += cellsInRow(grid, g, change);
      }
    }
    return named;
  }

  private static Integer cellsInRow(
    ScheduleGrid grid,
    Integer g,
    GeneratedWeek.LockChange change
  ) {
    Integer named = 0;
    List<String> slots = SlotIds.ofRow(grid, g);
    for (Integer b = 0; b < grid.blocks.size(); b++) {
      if (matches(grid.blocks[b].id, change.blockId)) {
        named++;
        if (changes(slots[b], change)) {
          setPlacement(grid, new List<Integer>{ g, b }, change);
        }
      }
    }
    return named;
  }

  /**
   * Whether the change reaches this cell. Never a fixed or recurring activity. The shortcuts (a
   * day, a group, a group's day) lock only cells that hold something: locking an Open or
   * not-at-camp cell would keep it empty through every build, unseen, so keeping a cell empty is
   * always a Lock on that one cell. Unlock reaches every cell.
   */
  private static Boolean changes(String slot, GeneratedWeek.LockChange change) {
    Boolean oneCell = String.isNotBlank(change.blockId);
    return !SlotIds.isSetTime(slot) &&
      (oneCell ||
      !change.locks() ||
      slot != SlotIds.OPEN);
  }

  /** Whether a record Id is the one named (any, when none is named). */
  private static Boolean matches(String recordId, String named) {
    return String.isBlank(named) ||
      SlotIds.indexOf(new List<String>{ recordId }, named) == 0;
  }

  /** The cell and the rest of its placement: the blocks it carries on from and into. */
  private static void setPlacement(
    ScheduleGrid grid,
    List<Integer> cell,
    GeneratedWeek.LockChange change
  ) {
    for (Integer b : placementOf(grid, cell)) {
      List<Integer> each = new List<Integer>{ cell[0], b };
      if (change.locks()) {
        ScheduleGridLocks.lock(grid, each);
      } else {
        ScheduleGridLocks.unlock(grid, each);
      }
    }
  }

  /**
   * A hand edit on Generated Schedule changed this cell (cell: group and block): the placement it
   * now belongs to is changed by hand when it holds something, unmarked when Open. A hand edit
   * locks nothing; a block of it the edit didn't touch (changed: the blocks it did) keeps the lock
   * a person put there. Fixed and recurring activities always stay where setup puts them, so they
   * are never marked.
   */
  public static void markIfFilled(
    ScheduleGrid grid,
    List<Integer> cell,
    Set<Integer> changed
  ) {
    String slot = SlotCells.ofCell(grid, cell[0], cell[1]);
    if (SlotIds.isSetTime(slot)) {
      return;
    }
    for (Integer b : placementOf(grid, cell)) {
      List<Integer> each = new List<Integer>{ cell[0], b };
      Boolean staysLocked =
        ScheduleGridLocks.isLocked(grid, cell[0], b) && !changed.contains(b);
      String filled = staysLocked
        ? ScheduleGridLocks.LOCKED_BY_HAND
        : ScheduleGridLocks.BY_HAND;
      ScheduleGridLocks.put(grid, each, slot == SlotIds.OPEN ? '' : filled);
    }
  }

  /**
   * Every placed cell of these days changed by hand, as a hand edit marks it; fixed and recurring
   * activities are never marked. Open cells are left as they are: unmarked ones stay so, and a
   * Rebuild fills them, and one locked to keep it empty stays locked. A version Generated Schedule
   * didn't build, restored there (ManualVersions).
   */
  public static void markPlaced(List<ScheduleDays.DayGrid> days) {
    for (ScheduleDays.DayGrid day : days) {
      for (Integer g = 0; g < day.grid.rows.size(); g++) {
        List<String> slots = SlotIds.ofRow(day.grid, g);
        for (Integer b = 0; b < slots.size(); b++) {
          if (slots[b] != SlotIds.OPEN) {
            // Nothing is changed in it, so a lock it came with stays one.
            markIfFilled(
              day.grid,
              new List<Integer>{ g, b },
              new Set<Integer>()
            );
          }
        }
      }
      ScheduleGridLocks.tidy(day.grid);
    }
  }

  /** The time block positions of the cell's placement: the blocks it carries on from and into. */
  public static List<Integer> placementOf(
    ScheduleGrid grid,
    List<Integer> cell
  ) {
    Integer g = cell[0];
    Integer first = cell[1];
    while (first > 0 && ScheduleGridCells.carriesOn(grid, g, first)) {
      first--;
    }
    List<Integer> result = new List<Integer>{ first };
    for (Integer b = first + 1; ScheduleGridCells.carriesOn(grid, g, b); b++) {
      result.add(b);
    }
    return result;
  }

  /** The cells builds keep, each with its mark, of grids saved for these days (in the days' order). */
  public static List<GeneratedWeek.Cell> lockedIn(
    List<ScheduleDays.DayGrid> days,
    List<ScheduleGrid> grids
  ) {
    List<GeneratedWeek.Cell> cells = new List<GeneratedWeek.Cell>();
    for (Integer d = 0; d < days.size(); d++) {
      ScheduleGrid grid = grids[d];
      for (Integer g = 0; g < grid.locks.size(); g++) {
        for (Integer b = 0; b < grid.locks[g].size(); b++) {
          if (ScheduleGridLocks.isKept(grid, g, b)) {
            GeneratedWeek.Cell cell = new GeneratedWeek.Cell();
            cell.dateValue = days[d].day;
            cell.groupId = grid.groups[g].id;
            cell.blockId = grid.blocks[b].id;
            cell.mark = ScheduleGridLocks.markAt(grid, g, b);
            cells.add(cell);
          }
        }
      }
    }
    return cells;
  }
}
