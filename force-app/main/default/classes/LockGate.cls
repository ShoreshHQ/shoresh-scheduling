/**
 * The one gate for "locks beat anything generated" (LOCK-4.13): what a person locked keeps what
 * it holds through every save of a generated week, whoever or whatever sends it (a build, a hand
 * edit, a tool such as paste or rainy day, Apply to other weeks, an AI's cell change). A person
 * changes a locked cell by unlocking it first (the screen's Lock menu, an AI's unlock_cells);
 * only Undo and Redo, which take back or make again the person's own step and name the locks
 * they leave, are not asked (the caller leaves them out). The week editor asks the same before it
 * sends anything (locks.js lockedChange), on the same cases (GeneratedEditLocksTest GATE_CASES).
 * Deliberately outside it, each a whole action the director chooses and sees: Update to match
 * setup (LOCK-5.6), Restore of a version and Undo of a build (the week kept as a version first),
 * Set it up (a named cell bound to its record, what it holds unchanged) and undo_last_change (an
 * AI's Undo of its own change). A product rule, not a permission boundary: the Undo door trusts
 * the runs a direct caller holds, an accepted limit, since the same user may unlock through
 * setLocks anyway. A build may not change a cell the person changed by hand either (byBuild); the
 * person and their AI may, as any other cell. No records and no queries,
 * but to name the cell it refuses (LockedCellWords).
 */
public with sharing class LockGate {
  /** A change to one group's row of a day: what it held (was) and will hold (now), as SlotIds.ofRow writes them. */
  public class RowChange {
    // The day's grid as it stood before the change: its frame and its locks.
    public ScheduleGrid locked;
    public Date day;
    public Integer g;
    public List<String> was;
    public List<String> now;
    // The week's days as read, when known: a refusal counts same-named groups over them.
    public List<ScheduleDays.DayGrid> week = new List<ScheduleDays.DayGrid>();
    // A build's change: it keeps what the person changed by hand as it keeps what they locked.
    public Boolean byBuild = false;

    public RowChange(ScheduleGrid locked, Date day, Integer g) {
      this.locked = locked;
      this.day = day;
      this.g = g;
    }

    /** Whether the time block's cell may not change. */
    private Boolean keeps(Integer b) {
      for (Integer each : over(b)) {
        if (byBuild && ScheduleGridLocks.isKept(locked, g, each)) {
          return true;
        }
      }
      return isLockedAt(b);
    }

    /** Whether the time block's cell is locked, not only changed by hand. */
    public Boolean isLockedAt(Integer b) {
      for (Integer each : over(b)) {
        if (ScheduleGridLocks.isLocked(locked, g, each)) {
          return true;
        }
      }
      return false;
    }

    /** The time blocks whose marks a cell answers to: its own, and for a build its whole placement's (LOCK-4.1). */
    private List<Integer> over(Integer b) {
      List<Integer> blocks = new List<Integer>{ b };
      if (byBuild) {
        for (Integer i = b; i > 0 && SlotIds.isCarryOn(was[i]); i--) {
          blocks.add(i - 1);
        }
        for (
          Integer i = b + 1; i < was.size() && SlotIds.isCarryOn(was[i]); i++
        ) {
          blocks.add(i);
        }
      }
      return blocks;
    }
  }

  /**
   * The first cell the gate keeps (its time block's position) that the change would alter, or -1:
   * locked before the change and holding anything else after it, or the last block of a locked
   * placement the change would make longer or shorter (the block after it carrying on into it,
   * or no longer).
   */
  public static Integer firstKept(RowChange change) {
    for (Integer b = 0; b < change.now.size(); b++) {
      if (change.now[b].equals(change.was[b])) {
        continue;
      }
      if (change.keeps(b)) {
        return b;
      }
      Boolean carries =
        SlotIds.isCarryOn(change.now[b]) || SlotIds.isCarryOn(change.was[b]);
      if (carries && b > 0 && change.keeps(b - 1)) {
        return b - 1;
      }
    }
    return -1;
  }

  /**
   * Refuses a change a lock keeps, in the screen's words ("Locked: Bunk 1 · Monday · Period 2",
   * LockedCellWords).
   */
  public static void refuseKept(RowChange change) {
    Integer b = firstKept(change);
    if (b >= 0) {
      throw new SchedulingException(LockedCellWords.of(change, b));
    }
  }
}
