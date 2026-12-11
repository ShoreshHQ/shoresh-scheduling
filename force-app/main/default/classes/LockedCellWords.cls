/**
 * What LockGate refuses with, the cell named as the screen names it now: "Bunk 1 (Juniors) ·
 * Monday · Period 2 is locked." (ScheduleGridLocks.lockedWords; WEEK-6.21, DIV-1.4). Names are read
 * here, only once something is refused; a cell whose program can't be found keeps its saved names.
 * Runs in user mode.
 */
public with sharing class LockedCellWords {
  /** The locked cell of a change: its row, and its time block's position. */
  public static String of(LockGate.RowChange change, Integer b) {
    ScheduleDays.DayGrid day = new ScheduleDays.DayGrid();
    day.day = change.day;
    day.grid = ScheduleGrid.fromText(change.locked.toText());
    ScheduleGrid.GroupRef grp = day.grid.groups[change.g];
    String groupName = grp.name;
    Id programId = programOf(grp.id);
    if (programId != null) {
      groupName = new AgentLockNames(
          programId,
          new List<ScheduleDays.DayGrid>{ day },
          day.grid.blocks[b].name
        )
        .nameOf(grp);
    }
    return ScheduleGridLocks.lockedWords(
      groupName,
      DayWords.say(day.day),
      day.grid.blocks[b].name
    );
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
