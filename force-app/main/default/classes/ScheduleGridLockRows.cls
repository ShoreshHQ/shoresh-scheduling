/**
 * The rows a day's marks are stored in ("l" in its grid's text; ScheduleGridLocks says what a mark
 * means): written, read back, and checked against the day's groups and time blocks.
 */
public with sharing class ScheduleGridLockRows {
  /** Writes the lock rows ("l"), only when a cell has a mark. */
  public static void write(JSONGenerator out, ScheduleGrid grid) {
    if (!ScheduleGridLocks.hasAny(grid)) {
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
      if (!ScheduleGridLocks.isMark(cell)) {
        throw new ScheduleGridRules.GridException('it has an unclear lock');
      }
    }
  }
}
