/**
 * What a hand edit on Generated Schedule adds to Manual Build's slot saves (SlotSaves.RunLocks,
 * for GeneratedHandEdit and for Apply to other weeks on a Generated draft): a run is
 * made only if its cells' locks are still as the screen saw them (locksBefore), so nobody's Lock
 * is removed or covered unseen (the block just before a run that makes the placement there longer
 * or shorter too, previousLock); a run that would change what a lock keeps is refused whatever the
 * screen saw (LockGate, LOCK-4.13: a tool, an AI or anything else sending one), except an Undo or
 * Redo (locksAfter), the person's own step taken back or made again; and every cell an edit changes is locked when it holds something
 * (its whole placement), unlocked when it is left Open (Greg, 2026-10-17: hand edits are locks),
 * except a cell a fixed or recurring activity is cleared from, which is locked empty (Greg,
 * 2026-10-26: a set time the director cleared by hand is never filled by a build);
 * an Undo or Redo leaves the locks its run names instead (the screen works them out: the step's
 * own locks taken back or made again, a Lock set or removed since kept; Greg, 2026-10-18).
 */
public with sharing class GeneratedEdits implements SlotSaves.RunLocks {
  /**
   * Whether the run's cells, and the block just before it when the run makes the placement there
   * longer or shorter (previousLock), are locked now exactly as the screen saw them; refused when,
   * as seen, the run would change what a lock keeps (LockGate), unless it is an Undo or Redo.
   */
  public Boolean asSeen(SlotSaves.RunAt made, ScheduleGrid grid) {
    SlotEdits.Run run = made.run;
    List<Integer> at = made.at;
    for (Integer i = 0; i < run.after.size(); i++) {
      String saw = run.locksBefore != null &&
        i < run.locksBefore.size()
        ? run.locksBefore[i] ?? ''
        : '';
      if (!sameAsSeen(saw, markAt(grid, at, i), run.locksAfter != null)) {
        return false;
      }
    }
    if (run.locksAfter == null) {
      LockGate.RowChange change = new LockGate.RowChange(
        made.start ?? grid,
        run.day,
        at[0]
      );
      change.was = made.was;
      change.week = made.week;
      change.now = rowAfter(made);
      // The block just before the run (a placement it makes longer or shorter): locked there and
      // not seen locked (previousLock), it was locked since the screen looked, a conflict; seen
      // locked, the run is refused below, as any change a lock keeps.
      Integer kept = LockGate.firstKept(change);
      if (
        kept >= 0 &&
        kept < at[1] &&
        !ScheduleGridLocks.saysLocked(run.previousLock)
      ) {
        return false;
      }
      LockGate.refuseKept(change);
    }
    return true;
  }

  /**
   * Whether a cell's mark (now) is as the screen saw it. An edit asks only whether it is locked: a
   * cell changed by hand is anyone's to change, and says so again after. An Undo or Redo names the
   * marks it leaves, so it asks for the whole mark: a page that can't read "changed by hand" would
   * otherwise take the mark off unseen, and the next build the person's change with it.
   */
  private static Boolean sameAsSeen(String saw, String now, Boolean isUndo) {
    return isUndo
      ? saw.equals(now)
      : ScheduleGridLocks.saysLocked(saw) == ScheduleGridLocks.saysLocked(now);
  }

  private static String markAt(ScheduleGrid grid, List<Integer> at, Integer i) {
    return ScheduleGridLocks.markAt(grid, at[0], at[1] + i);
  }

  /** The run's group's row once the run is made (as SlotSaves writes it). */
  private static List<String> rowAfter(SlotSaves.RunAt made) {
    List<String> row = new List<String>(made.was);
    for (Integer i = 0; i < made.run.after.size(); i++) {
      row[made.at[1] + i] = SlotIds.normal(made.run.after[i]);
    }
    return row;
  }

  /**
   * The locks after the run. An Undo or Redo names them (locksAfter),
   * and they are left exactly: the locks its step made taken back (or made again, for a Redo),
   * and a Lock the director set or removed after the step kept as they left it. Otherwise each changed cell's placement is locked when it
   * holds something and unlocked when Open, and a placement made shorter by hand is locked too,
   * so the next build keeps it as the director left it.
   */
  public void lock(SlotSaves.RunAt made, ScheduleGrid grid) {
    if (made.run.locksAfter != null) {
      restore(made, grid);
      return;
    }
    List<Integer> at = made.at;
    for (Integer b = at[1]; b < at[1] + made.run.after.size(); b++) {
      if (!SlotCells.ofCell(grid, at[0], b).equals(made.was[b])) {
        lockChanged(made.was, grid, new List<Integer>{ at[0], b });
      }
    }
  }

  /**
   * One changed cell's locks (cell: group, block), as lock() says; was: the row before the run.
   */
  private static void lockChanged(
    List<String> was,
    ScheduleGrid grid,
    List<Integer> cell
  ) {
    Integer b = cell[1];
    // Locks never change what a row holds, so the row after the run is read as it is.
    if (
      SlotCells.ofCell(grid, cell[0], b) == SlotIds.OPEN &&
      SlotIds.isSetTime(was[b])
    ) {
      // A fixed or recurring activity cleared or moved away by hand: locked empty, so no build
      // fills it (Greg, 2026-10-26: the director's choice beats anything generated).
      ScheduleGridLocks.put(grid, cell, ScheduleGridLocks.LOCKED);
      return;
    }
    GeneratedLockCells.lockIfFilled(grid, cell);
    if (SlotIds.isCarryOn(was[b])) {
      // What is left of the placement this cell carried on from (made shorter by hand).
      GeneratedLockCells.lockIfFilled(
        grid,
        new List<Integer>{ cell[0], b - 1 }
      );
    }
  }

  private static void restore(SlotSaves.RunAt made, ScheduleGrid grid) {
    SlotEdits.Run run = made.run;
    List<Integer> at = made.at;
    if (run.locksAfter.size() != run.after.size()) {
      throw GeneratedFrames.unreadable();
    }
    List<String> now = SlotIds.ofRow(grid, at[0]);
    for (Integer i = 0; i < run.locksAfter.size(); i++) {
      List<Integer> cell = new List<Integer>{ at[0], at[1] + i };
      String lock = run.locksAfter[i] ?? '';
      if (
        !ScheduleGridLocks.isMark(lock) ||
        (ScheduleGridLocks.saysByHand(lock) &&
        !ScheduleGridLocks.isByHand(grid, cell[0], cell[1]))
      ) {
        // Nothing marks a cell changed by hand yet, so an Undo has none to put back: one that
        // names it where the cell doesn't have it was made up, not sent by a screen.
        throw GeneratedFrames.unreadable();
      }
      ScheduleGridLocks.put(
        grid,
        cell,
        SlotIds.isSetTime(now[cell[1]]) ? '' : lock
      );
    }
  }
}
