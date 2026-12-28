/**
 * A day saved with one time block or group in it twice (an import before INGEST-4.20 kept two of
 * the file's as one of the camp's), joined as it is read: each is there once, and nothing stored is
 * changed. Where two cells become one, the filled one is kept, a locked one before one changed by
 * hand before any other (LOCK-4.3), else the first; what it doesn't keep is named, once a cell,
 * never dropped unseen (CORE-6.1).
 * staticresources/JoinExamples.json holds the cases every reader of a saved day must pass.
 */
public with sharing class ScheduleGridJoins {
  /** Something a joined cell had no room for. */
  public class LeftOut {
    public String name;
    public String slot;
    public String groupId;
    public String groupName;
    public String blockName;

    private LeftOut(
      ScheduleGrid.Item item,
      ScheduleGrid.GroupRef grp,
      ScheduleGrid.Block block
    ) {
      this.name = item.name;
      this.slot = SlotIds.of(item);
      this.groupId = grp.id;
      this.groupName = grp.name;
      this.blockName = block.name;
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

  /** Each of them said, for the day they are on. */
  public static List<String> said(List<LeftOut> leftOut, Date day) {
    List<String> lines = new List<String>();
    for (LeftOut each : leftOut) {
      lines.add(each.said(day));
    }
    return lines;
  }

  /**
   * One saved cell: its item's number ('' when Open), whether it carries on, its mark, and,
   * once joined, the items it had no room for.
   */
  private class Cell {
    private String item = '';
    private Boolean carriesOn = false;
    private String mark = '';
    private List<String> lost = new List<String>();

    private Boolean isFree() {
      return item == '' && mark == '';
    }

    /** Which of two that clash stays: the one locked, else the one changed by hand. */
    private Integer rank() {
      return ScheduleGridLocks.saysLocked(mark) ? 2 : (mark == '' ? 0 : 1);
    }

    /** Two cells holding the same become one, with what either's mark says. */
    private void addMark(String other) {
      if (mark == '' || other == ScheduleGridLocks.LOCKED_BY_HAND) {
        mark = other;
      } else if (other != '' && other != mark) {
        mark = ScheduleGridLocks.LOCKED_BY_HAND;
      }
    }
  }

  /** Whether a time block or a group is in the day twice. */
  public static Boolean hasRepeats(ScheduleGrid grid) {
    return new Set<String>(grid.blockIds()).size() < grid.blocks.size() ||
      new Set<String>(grid.groupIds()).size() < grid.groups.size();
  }

  /**
   * Refuses to store a day with a time block or a group in it twice: only a page opened before the
   * day was read joined can still send one, and opening it again mends that.
   */
  public static void check(ScheduleGrid grid) {
    if (hasRepeats(grid)) {
      throw new SchedulingException(
        AgentRefusal.reload('This schedule can\'t be saved as it is here.')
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
        added.mark = ScheduleGridLocks.markAt(grid, g, b);
        cells[groupAt[g]][blockAt[b]] = kept(
          cells[groupAt[g]][blockAt[b]],
          added
        );
      }
    }

    /** Which of two cells the joined one is; it remembers what the other held. */
    private Cell kept(Cell first, Cell second) {
      if (first.isFree()) {
        return second;
      }
      if (second.isFree()) {
        return first;
      }
      if (isSame(first.item, second.item)) {
        first.addMark(second.mark);
        return first;
      }
      if (first.rank() >= second.rank()) {
        first.lost.add(second.item);
        return first;
      }
      // The first gives way, and with it all it had already kept out.
      second.lost.add(first.item);
      second.lost.addAll(first.lost);
      return second;
    }

    /** Names what a joined cell had no room for: each once, and never what stayed. */
    private void nameLost(Integer g, Integer b) {
      Set<String> known = new Set<String>{ '', slotOf(cells[g][b].item) };
      for (String item : cells[g][b].lost) {
        if (known.add(slotOf(item))) {
          leftOut.add(new LeftOut(itemOf(item), groups[g], blocks[b]));
        }
      }
    }

    private Boolean isSame(String one, String other) {
      return slotOf(one).equals(slotOf(other));
    }

    /** What a cell's item number stands for, as its slot; '' when Open. */
    private String slotOf(String item) {
      return item == '' ? '' : SlotIds.of(itemOf(item));
    }

    private ScheduleGrid.Item itemOf(String item) {
      return grid.items[Integer.valueOf(item) - 1];
    }

    /** Writes the joined day, naming what each of its cells had no room for. */
    private void write() {
      Boolean hasLocks = !grid.locks.isEmpty();
      grid.blocks = blocks;
      grid.groups = groups;
      grid.rows = new List<List<String>>();
      grid.locks = new List<List<String>>();
      for (Integer g = 0; g < cells.size(); g++) {
        List<Cell> row = cells[g];
        List<String> held = new List<String>();
        List<String> marks = new List<String>();
        for (Integer b = 0; b < row.size(); b++) {
          nameLost(g, b);
          // It still carries on only where the cell before it holds the same.
          Boolean carriesOn =
            row[b].carriesOn &&
            b > 0 &&
            row[b].item != '' &&
            isSame(row[b - 1].item, row[b].item);
          held.add(carriesOn ? ScheduleGrid.CARRIES_ON : row[b].item);
          marks.add(row[b].mark);
        }
        grid.rows.add(held);
        if (hasLocks) {
          grid.locks.add(marks);
        }
      }
      grid.dropUnusedItems();
    }
  }
}
