/**
 * What Apply to other weeks takes off a target week's day before the other week's cells go in
 * (WEEK-6.2, ADR 0025 choice 5), so the copying stays ManualWeekCopy's, into Open cells. Taken off,
 * as runs of the same slot saves as any edit: what the other week's day doesn't have there. Kept:
 * a locked placement or locked empty cell (each listed), fixed and recurring activities (this week
 * has its own, ManualWeekPlacements) and a special event (put on each day by hand, listed); and,
 * each said by WeekApplyKeep, a group away in either week, a group the other week's day has no row
 * for, and a placement on a time block that day doesn't have. What a person changed by hand and
 * didn't lock comes off as anything else does, and is named (handEditsReplaced), so nobody's work
 * goes unsaid.
 */
public with sharing class WeekApplyClear {
  private ManualWeekStart rules;
  // What stays and is said so: groups away, a group or time block the source day lacks.
  private WeekApplyKeep keep;
  private Set<Id> away;
  // The target day being worked on, and how it is said.
  private ScheduleDays.DayGrid target;
  private String dayName;
  // The source day's grid and the group's row there, for the placements being worked on.
  private ScheduleGrid sourceGrid;
  private List<String> sourceRow;
  public List<String> kept = new List<String>();
  public List<String> leftOut = new List<String>();
  // Generated Schedule (WEEK-6.20): a placement already the same as the source's, not locked, is
  // taken off here and put back by the copy, so it is marked changed by hand as what the copy fills
  // is, and a Rebuild keeps the whole repeated week; taken off and put back counts as no change.
  public Boolean marksSame = false;
  private List<HandEdit> handEdits = new List<HandEdit>();
  private Map<Date, SlotEdits.Edit> editByDay = new Map<Date, SlotEdits.Edit>();

  /** What a person changed by hand on the target: a placement taken off, or a cell left Open. */
  private class HandEdit {
    private String line;
    // The Open cell (cellOf), replaced only if the copy fills it; null for a placement taken off.
    private String cell;
  }

  public WeekApplyClear(ManualWeekStart rules, WeekApplyKeep keep) {
    this.rules = rules;
    this.keep = keep;
    away = keep.awayGroups();
  }

  /** The groups whose rows stay: away in either week. */
  public Set<Id> away() {
    return away;
  }

  /** Takes off the target day's working grid what the source day doesn't have. */
  public void clearDay(
    ScheduleGrid source,
    ScheduleDays.DayGrid target,
    String dayName
  ) {
    this.target = target;
    this.dayName = dayName;
    List<String> sourceGroups = source.groupIds();
    for (Integer g = 0; g < target.grid.groups.size(); g++) {
      ScheduleGrid.GroupRef grp = target.grid.groups[g];
      Integer sg = SlotIds.indexOf(sourceGroups, grp.id);
      if (away.contains(Id.valueOf(grp.id))) {
        continue;
      }
      if (sg < 0) {
        keep.groupMissing(grp.name, dayName);
      } else {
        clearGroup(source, sg, g);
      }
    }
  }

  private void clearGroup(ScheduleGrid source, Integer sg, Integer g) {
    String said = target.grid.groups[g].name + ' · ' + dayName;
    noteEmpty(g, said);
    sourceGrid = source;
    sourceRow = SlotIds.ofRow(source, sg);
    for (
      ManualWeekPlacements.Placement p : ManualWeekPlacements.of(target.grid, g)
    ) {
      placementOff(p, g, said);
    }
  }

  /** One target placement: kept (locked), left (the same), said, or taken off. */
  private void placementOff(
    ManualWeekPlacements.Placement p,
    Integer g,
    String said
  ) {
    String name = ManualWeekPlacements.nameOf(target.grid, p.slot);
    if (isLocked(p, g)) {
      kept.add(name + ' · ' + said + ' · ' + target.grid.blocks[p.first].name);
      return;
    }
    if (ManualWeekPlacements.holds(p, sourceGrid, sourceRow)) {
      if (marksSame && canGoBack(p, g)) {
        clear(p, g);
      }
      return;
    }
    String lacking = blockLacking(p, sourceGrid);
    if (lacking != null) {
      keep.blockMissing(name + ' · ' + said, lacking);
    } else if (p.slot.startsWith('S:')) {
      leftOut.add(name + ' · ' + said + ': ' + rules.whyNotItem(p.slot));
    } else {
      if (isByHand(p, g)) {
        note(
          name + ' · ' + said + ' · ' + target.grid.blocks[p.first].name,
          null
        );
      }
      clear(p, g);
    }
  }

  /** The row's Open cells that are a person's own: locked ones are kept, cleared ones can be filled. */
  private void noteEmpty(Integer g, String said) {
    ScheduleGrid grid = target.grid;
    List<String> row = SlotIds.ofRow(grid, g);
    for (Integer b = 0; b < row.size(); b++) {
      if (row[b] != SlotIds.OPEN) {
        continue;
      }
      String place = said + ' · ' + grid.blocks[b].name;
      if (ScheduleGridLocks.isLocked(grid, g, b)) {
        kept.add('Locked empty · ' + place);
      } else if (ScheduleGridLocks.isByHand(grid, g, b)) {
        note(
          'Cleared by hand · ' + place,
          cellOf(target.day, grid.groups[g].id, grid.blocks[b].id)
        );
      }
    }
  }

  private void note(String line, String cell) {
    HandEdit edit = new HandEdit();
    edit.line = line;
    edit.cell = cell;
    handEdits.add(edit);
  }

  /** One cell, for telling which of the edits' runs reach it. */
  private static String cellOf(Date day, String groupId, String blockId) {
    return String.valueOf(day) + '|' + groupId + '|' + blockId;
  }

  /** The hand edits these edits (thenFill) replace, named as the locked cells kept are. */
  public List<String> handEditsReplaced(List<SlotEdits.Edit> edits) {
    Set<String> filled = new Set<String>();
    for (SlotEdits.Edit edit : edits) {
      for (SlotEdits.Run run : edit.runs) {
        for (Integer i = 0; i < run.blockIds.size(); i++) {
          if (run.after[i] != SlotIds.OPEN) {
            filled.add(cellOf(run.day, run.groupId, run.blockIds[i]));
          }
        }
      }
    }
    List<String> lines = new List<String>();
    for (HandEdit edit : handEdits) {
      if (edit.cell == null || filled.contains(edit.cell)) {
        lines.add(edit.line);
      }
    }
    return lines;
  }

  /** The first of a placement's time blocks the source day doesn't have, or null. */
  private static String blockLacking(
    ManualWeekPlacements.Placement p,
    ScheduleGrid source
  ) {
    List<String> sourceBlocks = source.blockIds();
    for (Integer i = 0; i < p.length; i++) {
      ScheduleGrid.Block block = p.grid.blocks[p.first + i];
      if (SlotIds.indexOf(sourceBlocks, block.id) < 0) {
        return block.name;
      }
    }
    return null;
  }

  /**
   * Whether a placement taken off would go back exactly (ManualWeekCopy's checks): still in setup
   * and running, its group at camp in each of its blocks. Otherwise it is left as it is.
   */
  private Boolean canGoBack(ManualWeekPlacements.Placement p, Integer g) {
    if (rules.whyNotItem(p.slot) != null) {
      return false;
    }
    String groupId = target.grid.groups[g].id;
    for (Integer i = 0; i < p.length; i++) {
      if (!rules.atCamp(groupId, target.grid.blocks[p.first + i].id)) {
        return false;
      }
    }
    return true;
  }

  /** A lock on any cell of a placement keeps all of it (LOCK-4.1). */
  private static Boolean isLocked(ManualWeekPlacements.Placement p, Integer g) {
    for (Integer i = 0; i < p.length; i++) {
      if (ScheduleGridLocks.isLocked(p.grid, g, p.first + i)) {
        return true;
      }
    }
    return false;
  }

  /** Whether any cell of a placement was changed by hand: all of it is the person's (LOCK-4.1). */
  private static Boolean isByHand(ManualWeekPlacements.Placement p, Integer g) {
    for (Integer i = 0; i < p.length; i++) {
      if (ScheduleGridLocks.isByHand(p.grid, g, p.first + i)) {
        return true;
      }
    }
    return false;
  }

  /** The run that takes a whole placement off; the working grid goes on without it. */
  private void clear(ManualWeekPlacements.Placement p, Integer g) {
    SlotEdits.Run run = new SlotEdits.Run();
    run.day = target.day;
    run.groupId = target.grid.groups[g].id;
    run.firstBlockId = target.grid.blocks[p.first].id;
    run.blockIds = new List<String>();
    run.before = new List<String>();
    run.after = new List<String>();
    for (Integer i = 0; i < p.length; i++) {
      run.blockIds.add(target.grid.blocks[p.first + i].id);
      run.before.add(i == 0 ? p.slot : ScheduleGrid.CARRIES_ON + p.slot);
      run.after.add(SlotIds.OPEN);
      target.grid.rows[g][p.first + i] = SlotIds.OPEN;
    }
    if (!editByDay.containsKey(target.day)) {
      SlotEdits.Edit edit = new SlotEdits.Edit();
      edit.runs = new List<SlotEdits.Run>();
      editByDay.put(target.day, edit);
    }
    editByDay.get(target.day).runs.add(run);
  }

  /** One edit per day: on each, what comes off first, then what goes in (fills). */
  public List<SlotEdits.Edit> thenFill(List<SlotEdits.Edit> fills) {
    List<SlotEdits.Edit> edits = new List<SlotEdits.Edit>();
    for (SlotEdits.Edit fill : fills) {
      SlotEdits.Edit clears = editByDay.remove(fill.runs[0].day);
      if (clears == null) {
        edits.add(fill);
      } else {
        clears.runs.addAll(fill.runs);
        edits.add(clears);
      }
    }
    edits.addAll(editByDay.values());
    return edits;
  }
}
