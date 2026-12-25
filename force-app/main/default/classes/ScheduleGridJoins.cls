/**
 * A day saved with one time block or group in it twice (an import before INGEST-4.20 kept two of
 * the file's as one of the camp's), joined as it is read: each is there once, and nothing stored is
 * changed. Where two cells become one, the filled one is kept, a locked one before an unlocked one
 * (LOCK-4.3), else the first; what it doesn't keep is named, never dropped unseen (CORE-6.1).
 * staticresources/JoinExamples.json holds the cases every reader of a saved day must pass.
 */
public with sharing class ScheduleGridJoins {
  /** Something a joined cell had no room for. */
  public class LeftOut {
    public String name;
    public String groupName;
    public String blockName;

    private LeftOut(String name, String groupName, String blockName) {
      this.name = name;
      this.groupName = groupName;
      this.blockName = blockName;
    }

    /** "Art · Bunk 3 · Monday · Morning"; a special day's own schedule has no day to say (null). */
    public String said(Date day) {
      List<String> words = new List<String>{ name, groupName };
      if (day != null) {
        words.add(DayWords.say(day));
      }
      words.add(blockName);
      return String.join(words, ' · ');
    }
  }

  /** One saved cell: its item's number ('' when Open), and whether it carries on or is locked. */
  private class Cell {
    private String item = '';
    private Boolean carriesOn = false;
    private Boolean isLocked = false;

    private Boolean isFree() {
      return item == '' && !isLocked;
    }
  }

  /** Whether a time block or a group is in the day twice. */
  public static Boolean hasRepeats(ScheduleGrid grid) {
    return new Set<String>(grid.blockIds()).size() < grid.blocks.size() ||
      new Set<String>(grid.groupIds()).size() < grid.groups.size();
  }

  /** Refuses to store a day with a time block or a group in it twice. */
  public static void check(ScheduleGrid grid) {
    if (hasRepeats(grid)) {
      throw new ScheduleGridRules.GridException(
        'it has a time block or a group twice'
      );
    }
  }

  /** Joins the day's repeated time blocks and groups. Returns what a joined cell didn't keep. */
  public static List<LeftOut> join(ScheduleGrid grid) {
    return hasRepeats(grid) ? new Joining(grid).run() : new List<LeftOut>();
  }

  private class Joining {
    private ScheduleGrid grid;
    // Where each saved time block and group is in the joined day.
    private List<Integer> blockAt;
    private List<Integer> groupAt;
    private List<ScheduleGrid.Block> blocks = new List<ScheduleGrid.Block>();
    private List<ScheduleGrid.GroupRef> groups = new List<ScheduleGrid.GroupRef>();
    private List<List<Cell>> cells = new List<List<Cell>>();
    private List<LeftOut> leftOut = new List<LeftOut>();

    private Joining(ScheduleGrid grid) {
      this.grid = grid;
      this.blockAt = placesOf(grid.blockIds());
      this.groupAt = placesOf(grid.groupIds());
    }

    private List<LeftOut> run() {
      for (Integer b = 0; b < blockAt.size(); b++) {
        if (blockAt[b] == blocks.size()) {
          blocks.add(grid.blocks[b]);
        }
      }
      for (Integer g = 0; g < groupAt.size(); g++) {
        if (groupAt[g] == groups.size()) {
          groups.add(grid.groups[g]);
          cells.add(new List<Cell>());
          for (Integer b = 0; b < blocks.size(); b++) {
            cells[groupAt[g]].add(new Cell());
          }
        }
        addRow(g);
      }
      write();
      return leftOut;
    }

    /** Each id's place among the different ones, in order. */
    private List<Integer> placesOf(List<String> ids) {
      Map<String, Integer> places = new Map<String, Integer>();
      List<Integer> result = new List<Integer>();
      for (String each : ids) {
        if (!places.containsKey(each)) {
          places.put(each, places.size());
        }
        result.add(places.get(each));
      }
      return result;
    }

    private void addRow(Integer g) {
      String carrying = '';
      for (Integer b = 0; b < blockAt.size(); b++) {
        Cell added = new Cell();
        added.carriesOn = ScheduleGridCells.carriesOn(grid, g, b);
        carrying = added.carriesOn ? carrying : grid.rows[g][b];
        added.item = carrying;
        added.isLocked = ScheduleGridLocks.isLocked(grid, g, b);
        cells[groupAt[g]][blockAt[b]] = kept(
          cells[groupAt[g]][blockAt[b]],
          added,
          groups[groupAt[g]].name,
          blocks[blockAt[b]].name
        );
      }
    }

    /** Which of two cells the joined one is; the other's item is named. */
    private Cell kept(
      Cell first,
      Cell second,
      String groupName,
      String blockName
    ) {
      if (first.isFree()) {
        return second;
      }
      if (second.isFree()) {
        return first;
      }
      if (isSame(first.item, second.item)) {
        first.isLocked = first.isLocked || second.isLocked;
        return first;
      }
      Boolean isSecond = second.isLocked && !first.isLocked;
      String lost = isSecond ? first.item : second.item;
      if (lost != '') {
        leftOut.add(new LeftOut(itemOf(lost).name, groupName, blockName));
      }
      return isSecond ? second : first;
    }

    private Boolean isSame(String one, String other) {
      return one == other ||
        (one != '' &&
        other != '' &&
        SlotIds.of(itemOf(one)).equals(SlotIds.of(itemOf(other))));
    }

    private ScheduleGrid.Item itemOf(String item) {
      return grid.items[Integer.valueOf(item) - 1];
    }

    private void write() {
      Boolean hasLocks = !grid.locks.isEmpty();
      grid.blocks = blocks;
      grid.groups = groups;
      grid.rows = new List<List<String>>();
      grid.locks = new List<List<String>>();
      for (List<Cell> row : cells) {
        List<String> held = new List<String>();
        List<String> locked = new List<String>();
        for (Integer b = 0; b < row.size(); b++) {
          // It still carries on only where the cell before it holds the same.
          Boolean carriesOn =
            row[b].carriesOn &&
            b > 0 &&
            row[b].item != '' &&
            isSame(row[b - 1].item, row[b].item);
          held.add(carriesOn ? ScheduleGrid.CARRIES_ON : row[b].item);
          locked.add(row[b].isLocked ? ScheduleGridLocks.LOCKED : '');
        }
        grid.rows.add(held);
        if (hasLocks) {
          grid.locks.add(locked);
        }
      }
      grid.dropUnusedItems();
    }
  }
}
