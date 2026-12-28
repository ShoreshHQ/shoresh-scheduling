/**
 * The one question "Update to match setup" (SetupMatchDay) asks of every draft cell a change
 * takes (LOCK-5.6): does it hold a director's choice, and of what kind? A placement the director
 * made, anything but Open or a fixed or recurring activity (PLACED); one they locked (LOCKED) or
 * changed by hand (BY_HAND); an Open cell kept empty by a Lock (LOCKED_EMPTY) or by hand, a fixed
 * activity cleared (CLEARED). A change that takes any keeps the week as a version first, and its
 * line names the locks and hand edits it takes (SetupMatchLines.withLock). Manual Build's draft has
 * no marks, so only PLACED is asked there.
 * Generated Schedule can't tell an unlocked placement the director left from one a build made, so
 * both are asked of alike, but only a mark shows it was chosen by hand (byHand): what is said of
 * the others never claims it.
 */
public with sharing class SetupMatchChoices {
  public static final String PLACED = 'placed';
  public static final String LOCKED = 'locked';
  public static final String LOCKED_EMPTY = 'locked empty';
  public static final String BY_HAND = 'by hand';
  public static final String CLEARED = 'cleared';
  // The kinds a mark shows, each the director's own choice.
  private static final Set<String> MARKED = new Set<String>{
    LOCKED,
    LOCKED_EMPTY,
    BY_HAND,
    CLEARED
  };

  private SetupMatchCells before;
  private SetupMatchLocks locks;
  private SetupMatchRules rules;

  /** before: the draft's day; locks: its locks; rules: whose draft it is (built). */
  public SetupMatchChoices(
    SetupMatchCells before,
    SetupMatchLocks locks,
    SetupMatchRules rules
  ) {
    this.before = before;
    this.locks = locks;
    this.rules = rules;
  }

  /** The kind of choice a draft cell ("groupId|blockId") holds, or null when none. */
  public String at(String cell) {
    String owner = SlotIds.owner(before.at(cell));
    if (locks.has(cell)) {
      return owner == SlotIds.OPEN ? LOCKED_EMPTY : LOCKED;
    }
    if (locks.onlyByHand(cell)) {
      return owner == SlotIds.OPEN ? CLEARED : BY_HAND;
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

  /**
   * Whether the draft shows one of the cells was chosen by hand: a mark, or on Manual Build any
   * placement but an elective set, which a new week puts at its own time (BlankWeek).
   */
  public Boolean byHand(List<String> cells) {
    for (String cell : cells) {
      String choice = at(cell);
      if (
        MARKED.contains(choice) ||
        (choice == PLACED &&
        !rules.built &&
        SlotIds.electiveIn(SlotIds.owner(before.at(cell))) == null)
      ) {
        return true;
      }
    }
    return false;
  }

  /** The kinds of mark the cells hold (LOCKED, LOCKED_EMPTY, BY_HAND, CLEARED). */
  public Set<String> locksIn(List<String> cells) {
    Set<String> kinds = new Set<String>();
    for (String cell : cells) {
      String choice = at(cell);
      if (MARKED.contains(choice)) {
        kinds.add(choice);
      }
    }
    return kinds;
  }
}
