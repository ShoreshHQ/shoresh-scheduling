/**
 * Slots read a cell at a time, for a large week's saves (CORE-6.22: 40 groups x 10 time blocks x 5
 * days): one cell's slot exactly as SlotIds.ofRow gives it, without reading its whole row; a set-up
 * item's slot read once a request; and what a run leaves after its last cell.
 */
public with sharing class SlotCells {
  // A set-up item's slot by its kind and Id as stored: a week's few items, read for every cell.
  private static Map<String, String> slotByStored = new Map<String, String>();

  /** One cell's slot, exactly as SlotIds.ofRow gives it. */
  public static String ofCell(ScheduleGrid grid, Integer g, Integer b) {
    ScheduleGrid.Item held = ScheduleGridCells.itemAt(grid, g, b);
    String carries = ScheduleGridCells.carriesOn(grid, g, b)
      ? ScheduleGrid.CARRIES_ON
      : '';
    return carries + (held == null ? SlotIds.OPEN : SlotIds.of(held));
  }

  /** A set-up item's slot: its kind and its record Id, as 18 characters when it is one. */
  public static String ofSetUp(ScheduleGrid.Item item) {
    String stored = item.kind + ':' + item.id;
    String known = slotByStored.get(stored);
    if (known == null) {
      try {
        known = item.kind + ':' + String.valueOf(Id.valueOf(item.id));
      } catch (StringException e) {
        known = stored;
      }
      slotByStored.put(stored, known);
    }
    return known;
  }

  /**
   * Whether every cell outside a run still belongs to what it did before (was: the row before;
   * after: the group and the first block after the run), SlotRunChecks.neighboursKept's question
   * without reading the row again: a cell before the run, or after it that starts its own
   * placement, is as it was; only one carrying on past the run's end can belong to something else.
   */
  public static Boolean trailingKept(
    ScheduleGrid grid,
    List<Integer> after,
    List<String> was
  ) {
    Integer g = after[0];
    for (
      Integer b = after[1];
      b < was.size() && ScheduleGridCells.carriesOn(grid, g, b);
      b++
    ) {
      if (!SlotIds.owner(ofCell(grid, g, b)).equals(SlotIds.owner(was[b]))) {
        return false;
      }
    }
    return true;
  }
}
