/**
 * The one question "Update to match setup" (SetupMatchDay) asks of every draft cell a change
 * takes (LOCK-5.6): does it hold a director's choice, and of what kind? A placement the director
 * made, anything but Open or a fixed or recurring activity (PLACED); one they locked (LOCKED); an
 * Open cell kept empty by a Lock, a fixed activity cleared by hand among them (LOCKED_EMPTY). On
 * Generated Schedule a hand edit locks its cell (LOCK-1.1), so an unlocked activity is one the
 * build placed, or one the director gave back to it by unlocking: not their choice (BUILT). A
 * change that takes any of these keeps the week as a version first, and its line names the locks
 * it takes (SetupMatchLines.withLock). Manual Build's draft has no locks, so only PLACED is
 * asked there.
 */
public with sharing class SetupMatchChoices {
  public static final String PLACED = 'placed';
  public static final String BUILT = 'built';
  public static final String LOCKED = 'locked';
  public static final String LOCKED_EMPTY = 'locked empty';

  private SetupMatchCells before;
  private SetupMatchLocks locks;
  private Boolean generated;

  /** before: the draft's day; locks: its locks; generated: it is Generated Schedule's. */
  public SetupMatchChoices(
    SetupMatchCells before,
    SetupMatchLocks locks,
    Boolean generated
  ) {
    this.before = before;
    this.locks = locks;
    this.generated = generated;
  }

  /** What a draft cell ("groupId|blockId") holds: a kind of choice, BUILT, or null for neither. */
  public String at(String cell) {
    String owner = SlotIds.owner(before.at(cell));
    if (locks.has(cell)) {
      return owner == SlotIds.OPEN ? LOCKED_EMPTY : LOCKED;
    }
    if (owner == SlotIds.OPEN || SlotIds.isSetTime(owner)) {
      return null;
    }
    // A build places only the season's activities: anything else was put there by hand.
    return generated && SlotIds.activityIn(owner) != null ? BUILT : PLACED;
  }

  /** Whether any of the cells holds a director's choice. */
  public Boolean takesAny(List<String> cells) {
    for (String cell : cells) {
      String held = at(cell);
      if (held != null && held != BUILT) {
        return true;
      }
    }
    return false;
  }

  /** Whether any of the cells holds a director's choice or an activity a build placed. */
  public Boolean takesPlacements(List<String> cells) {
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
