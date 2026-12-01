/**
 * The one question "Update to match setup" (SetupMatchDay) asks of every draft cell a change
 * takes (LOCK-5.6): does it hold a director's choice, and of what kind? A placement the director
 * made, anything but Open or a fixed or recurring activity (PLACED); one they locked (LOCKED); an
 * Open cell kept empty by a Lock, a fixed activity cleared by hand among them (LOCKED_EMPTY). A
 * change that takes any keeps the week as a version first, and its line names the locks it takes
 * (SetupMatchLines.withLock). Manual Build's draft has no locks, so only PLACED is asked there.
 */
public with sharing class SetupMatchChoices {
  public static final String PLACED = 'placed';
  public static final String LOCKED = 'locked';
  public static final String LOCKED_EMPTY = 'locked empty';

  private SetupMatchCells before;
  private SetupMatchLocks locks;

  /** before: the draft's day; locks: its locks. */
  public SetupMatchChoices(SetupMatchCells before, SetupMatchLocks locks) {
    this.before = before;
    this.locks = locks;
  }

  /** The kind of choice a draft cell ("groupId|blockId") holds, or null when none. */
  public String at(String cell) {
    String owner = SlotIds.owner(before.at(cell));
    if (locks.has(cell)) {
      return owner == SlotIds.OPEN ? LOCKED_EMPTY : LOCKED;
    }
    return owner != SlotIds.OPEN && !SlotIds.isSetTime(owner) ? PLACED : null;
  }

  /** Whether any of the cells holds a director's choice. */
  public Boolean takesAny(List<String> cells) {
    for (String cell : cells) {
      if (at(cell) != null) {
        return true;
      }
    }
    return false;
  }

  /** The kinds of lock the cells hold (LOCKED, LOCKED_EMPTY). */
  public Set<String> locksIn(List<String> cells) {
    Set<String> kinds = new Set<String>();
    for (String cell : cells) {
      String choice = at(cell);
      if (choice == LOCKED || choice == LOCKED_EMPTY) {
        kinds.add(choice);
      }
    }
    return kinds;
  }
}
