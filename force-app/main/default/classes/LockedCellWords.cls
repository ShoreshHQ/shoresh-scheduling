/**
 * What LockGate refuses with, the cell named as the screen names it now: "Locked: Bunk 1
 * (Juniors) · Monday · Period 2" (lockedWords; WEEK-6.21, DIV-1.4), or that a
 * build would change a cell changed by hand (byHandWords). Names are read
 * here, only once something is refused; a cell whose program can't be found keeps its saved names.
 * Runs in user mode.
 */
public with sharing class LockedCellWords {
  /** The locked cell of a change: its row, and its time block's position. */
  public static String of(LockGate.RowChange change, Integer b) {
    ScheduleDays.DayGrid day = copyOf(change.day, change.locked);
    ScheduleGrid.GroupRef grp = day.grid.groups[change.g];
    String groupName = grp.name;
    Id programId = programOf(grp.id);
    if (programId != null) {
      groupName = new AgentLockNames(
          programId,
          weekOf(change, day),
          day.grid.blocks[b].name
        )
        .nameOf(grp);
    }
    String weekday = DayWords.say(day.day);
    String blockName = day.grid.blocks[b].name;
    return ScheduleGridLocks.isLocked(change.locked, change.g, b)
      ? lockedWords(groupName, weekday, blockName)
      : byHandWords(groupName, weekday, blockName);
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
  private static String byHandWords(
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

  /** The refused day with the week's others, as the screen counts same-named groups over them. */
  private static List<ScheduleDays.DayGrid> weekOf(
    LockGate.RowChange change,
    ScheduleDays.DayGrid day
  ) {
    List<ScheduleDays.DayGrid> week = new List<ScheduleDays.DayGrid>{ day };
    for (ScheduleDays.DayGrid other : change.week) {
      if (other.grid != null && other.day != day.day) {
        week.add(copyOf(other.day, other.grid));
      }
    }
    return week;
  }

  /** A copy to put names on: the days given are never changed. */
  private static ScheduleDays.DayGrid copyOf(Date onDay, ScheduleGrid grid) {
    ScheduleDays.DayGrid copy = new ScheduleDays.DayGrid();
    copy.day = onDay;
    copy.grid = ScheduleGrid.fromText(grid.toText());
    return copy;
  }

  /** The program a saved group is in now, or null. */
  private static Id programOf(String savedId) {
    Id groupId = ManualBuildNamesNow.idOf(savedId);
    List<Group__c> found = groupId == null
      ? new List<Group__c>()
      : [
          SELECT Division__r.Program__c
          FROM Group__c
          WHERE Id = :groupId
          WITH USER_MODE
        ];
    return found.isEmpty() ? null : found[0].Division__r.Program__c;
  }
}
