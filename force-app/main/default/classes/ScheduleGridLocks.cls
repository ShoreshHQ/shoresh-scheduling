/**
 * A person's marks in a day's grid (grid format versions 2 and 3, ADR 0010 G4). A cell's mark says
 * two things: whether the person locked it, so nothing changes it, and whether they changed it by
 * hand. Every build keeps a cell with either (Rebuild, Try another, Fill the open cells); Start
 * over clears both. Stored as ScheduleGrid.locks, one row per group in the order of its rows, one
 * cell per time block: '1' locked, '2' changed by hand, '3' both, '' neither. A grid with no mark
 * is stored as version 1, and one with only locks as version 2, exactly as before, so the same day
 * always gives the same text.
 */
public with sharing class ScheduleGridLocks {
  public static final String LOCKED = '1';
  public static final String BY_HAND = '2';
  public static final String LOCKED_BY_HAND = '3';
  // The format a grid is stored in: 2 only when it has a lock, 3 when a cell was changed by hand.
  public static final Integer WITH_LOCKS = 2;
  public static final Integer WITH_HAND_EDITS = 3;
  public static final Set<Integer> READABLE = new Set<Integer>{
    ScheduleGrid.FORMAT_VERSION,
    WITH_LOCKS,
    WITH_HAND_EDITS
  };
  private static final Set<String> MARKS = new Set<String>{
    '',
    LOCKED,
    BY_HAND,
    LOCKED_BY_HAND
  };

  /** A cell's mark, '' when it has none. */
  public static String markAt(ScheduleGrid grid, Integer g, Integer b) {
    return grid.locks.isEmpty() ? '' : grid.locks[g][b];
  }

  /** Whether the person locked the cell: only Unlock lets it change. */
  public static Boolean isLocked(ScheduleGrid grid, Integer g, Integer b) {
    return saysLocked(markAt(grid, g, b));
  }

  /** Whether the person changed the cell by hand. */
  public static Boolean isByHand(ScheduleGrid grid, Integer g, Integer b) {
    return saysByHand(markAt(grid, g, b));
  }

  /** Whether every build keeps the cell: locked, or changed by hand. */
  public static Boolean isKept(ScheduleGrid grid, Integer g, Integer b) {
    return markAt(grid, g, b) != '';
  }

  /** Whether a mark (null: none) says locked. */
  public static Boolean saysLocked(String mark) {
    return mark == LOCKED || mark == LOCKED_BY_HAND;
  }

  /** Whether a mark says changed by hand. */
  public static Boolean saysByHand(String mark) {
    return mark == BY_HAND || mark == LOCKED_BY_HAND;
  }

  /** Whether it is one of the marks a cell can have. */
  public static Boolean isMark(String mark) {
    return MARKS.contains(mark);
  }

  /**
   * A locked cell asked to change, in the screen's own words (weekEditor lockedWords):
   * "Locked: Bunk 1 · Monday · Period 2". Both pass staticresources/CellExamples.json.
   */
  public static String lockedWords(
    String groupName,
    String weekday,
    String blockName
  ) {
    return 'Locked: ' + placeOf(groupName, weekday, blockName);
  }

  /**
   * A build that would change a cell changed by hand. No Shoresh as it is now sends one: only a page
   * or an AI's connector from before builds kept these cells.
   */
  public static String byHandWords(
    String groupName,
    String weekday,
    String blockName
  ) {
    return AgentRefusal.reloadOr(
      'Changed by hand: ' + placeOf(groupName, weekday, blockName) + '.',
      'and try again',
      'Update the Shoresh connector and try again.'
    );
  }

  private static String placeOf(
    String groupName,
    String weekday,
    String blockName
  ) {
    return String.join(
      new List<String>{ groupName, weekday, blockName },
      ' · '
    );
  }

  /** Gives one cell (cell: group and time block positions) exactly this mark. */
  public static void put(ScheduleGrid grid, List<Integer> cell, String mark) {
    if (mark != '') {
      withRows(grid);
    }
    if (!grid.locks.isEmpty()) {
      grid.locks[cell[0]][cell[1]] = mark;
    }
  }

  /** Locks one cell; one changed by hand stays so. */
  public static void lock(ScheduleGrid grid, List<Integer> cell) {
    put(grid, cell, isByHand(grid, cell[0], cell[1]) ? LOCKED_BY_HAND : LOCKED);
  }

  /** Unlocks one cell; one changed by hand stays so, and builds go on keeping it. */
  public static void unlock(ScheduleGrid grid, List<Integer> cell) {
    put(grid, cell, isByHand(grid, cell[0], cell[1]) ? BY_HAND : '');
  }

  /** Gives a grid with no lock rows an empty one per group (nothing marked). */
  public static void withRows(ScheduleGrid grid) {
    if (!grid.locks.isEmpty()) {
      return;
    }
    for (List<String> row : grid.rows) {
      grid.locks.add(emptyRow(row.size()));
    }
  }

  private static List<String> emptyRow(Integer size) {
    List<String> none = new List<String>();
    for (Integer b = 0; b < size; b++) {
      none.add('');
    }
    return none;
  }

  /** Writes the lock rows ("l"), only when a cell has a mark. */
  public static void write(JSONGenerator out, ScheduleGrid grid) {
    if (!hasAny(grid)) {
      return;
    }
    out.writeFieldName('l');
    out.writeStartArray();
    for (List<String> row : grid.locks) {
      out.writeString(String.join(row, ','));
    }
    out.writeEndArray();
  }

  /** Reads the lock rows, if the stored text has them. */
  public static void read(Object raw, ScheduleGrid grid) {
    if (raw == null) {
      return;
    }
    if (!(raw instanceof List<Object>)) {
      throw new ScheduleGridRules.GridException('its locks can\'t be read');
    }
    for (Object row : (List<Object>) raw) {
      grid.locks.add(String.valueOf(row).split(',', -1));
    }
  }

  /** Whether any cell has a mark. */
  public static Boolean hasAny(ScheduleGrid grid) {
    return formatOf(grid) != ScheduleGrid.FORMAT_VERSION;
  }

  /** The format version the grid is stored in. */
  public static Integer formatOf(ScheduleGrid grid) {
    Integer format = ScheduleGrid.FORMAT_VERSION;
    for (List<String> row : grid.locks) {
      if (row.contains(BY_HAND) || row.contains(LOCKED_BY_HAND)) {
        return WITH_HAND_EDITS;
      }
      if (row.contains(LOCKED)) {
        format = WITH_LOCKS;
      }
    }
    return format;
  }

  /** No lock rows when nothing is marked, so an unmarked day is stored as version 1. */
  public static void tidy(ScheduleGrid grid) {
    if (!hasAny(grid)) {
      grid.locks.clear();
    }
  }

  /** The lock rows, when there are any: one per group, one mark per time block. */
  public static void check(ScheduleGrid grid) {
    if (grid.locks.isEmpty()) {
      return;
    }
    if (grid.locks.size() != grid.rows.size()) {
      throw new ScheduleGridRules.GridException(
        'its locks do not match its groups'
      );
    }
    for (List<String> row : grid.locks) {
      checkRow(row, grid.blocks.size());
    }
  }

  private static void checkRow(List<String> row, Integer blockCount) {
    if (row.size() != blockCount) {
      throw new ScheduleGridRules.GridException(
        'its locks do not match its time blocks'
      );
    }
    for (String cell : row) {
      if (!isMark(cell)) {
        throw new ScheduleGridRules.GridException('it has an unclear lock');
      }
    }
  }
}
