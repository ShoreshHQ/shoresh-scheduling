/**
 * A Generated Schedule draft's locks through "Update to match setup" (SetupMatchDay; ADR 0010
 * §56): a mark is the director's own choice (a hand edit or a Lock, §33), so it stays on every
 * cell an update leaves holding what it held (a placement carried over, an Open cell kept
 * empty), and goes only with the placement it kept. A fixed or recurring activity is never
 * locked (§34). Manual Build's draft has no locks, so nothing changes there.
 */
public with sharing class SetupMatchLocks {
  // The mark of each draft cell that has one, by "groupId|blockId".
  private Map<String, String> marks = new Map<String, String>();

  public SetupMatchLocks(ScheduleGrid was) {
    if (was == null || was.locks.isEmpty()) {
      return;
    }
    for (Integer g = 0; g < was.groups.size(); g++) {
      for (Integer b = 0; b < was.blocks.size(); b++) {
        if (ScheduleGridLocks.isKept(was, g, b)) {
          marks.put(
            SetupMatchCells.cellOf(was.groups[g].id, was.blocks[b].id),
            ScheduleGridLocks.markAt(was, g, b)
          );
        }
      }
    }
  }

  /** Whether the draft has the cell ("groupId|blockId") locked. */
  public Boolean has(String cell) {
    return ScheduleGridLocks.saysLocked(marks.get(cell));
  }

  /** Whether the draft has the cell changed by hand and not locked. */
  public Boolean onlyByHand(String cell) {
    return marks.containsKey(cell) && !has(cell);
  }

  /** The grid, with the draft's marks on the cells that still hold what they held (before). */
  public ScheduleGrid onto(ScheduleGrid grid, SetupMatchCells before) {
    if (marks.isEmpty() || grid == null) {
      return grid;
    }
    SetupMatchCells made = new SetupMatchCells(grid);
    for (Integer g = 0; g < grid.groups.size(); g++) {
      for (Integer b = 0; b < grid.blocks.size(); b++) {
        String cell = SetupMatchCells.cellOf(
          grid.groups[g].id,
          grid.blocks[b].id
        );
        if (keeps(cell, made.at(cell), before)) {
          ScheduleGridLocks.put(
            grid,
            new List<Integer>{ g, b },
            marks.get(cell)
          );
        }
      }
    }
    return grid;
  }

  private Boolean keeps(String cell, String held, SetupMatchCells before) {
    return marks.containsKey(cell) &&
      held == before.at(cell) &&
      !SlotIds.isSetTime(held);
  }
}
