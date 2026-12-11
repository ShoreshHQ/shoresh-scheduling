/**
 * The names the screen shows a week's groups and time blocks by, for an AI's lock and unlock
 * (AgentLockScope) and a refusal naming a locked cell (LockedCellWords): setup's now (WEEK-6.21),
 * two groups of one name with their division (DIV-1.4). Names the days given in place. Runs in
 * user mode.
 */
public with sharing class AgentLockNames {
  private GroupNamesShown shown;

  /** timeNamed: the time blocks' names are read only when one is named. */
  public AgentLockNames(
    Id programId,
    List<ScheduleDays.DayGrid> days,
    String timeNamed
  ) {
    List<TimeBlock__c> blocks = String.isNotBlank(timeNamed)
      ? ProgramReads.blocksOf(programId)
      : new List<TimeBlock__c>();
    List<Group__c> groups = ProgramReads.groupsOf(programId);
    List<SObject> named = new List<SObject>();
    named.addAll(blocks);
    named.addAll(groups);
    new ManualBuildNamesNow(named, blocks).applyTo(days);
    shown = new GroupNamesShown(GroupNamesShown.gridsOf(days), groups);
  }

  /** What the screen calls the group. */
  public String nameOf(ScheduleGrid.GroupRef grp) {
    return shown.nameOf(grp.id, grp.name);
  }

  /** What the screen calls each of the grid's groups, in order. */
  public List<String> shownIn(ScheduleGrid grid) {
    List<String> result = new List<String>();
    for (ScheduleGrid.GroupRef grp : grid.groups) {
      result.add(nameOf(grp));
    }
    return result;
  }

  /**
   * Where in the grid's groups the ones a name is for are (FoundByName), by the name alone and
   * the name shown, looked for together: each place once, so more than one is never picked from.
   */
  public List<Integer> called(ScheduleGrid grid, String asked) {
    List<String> names = shownIn(grid);
    for (ScheduleGrid.GroupRef grp : grid.groups) {
      names.add(grp.name);
    }
    Set<Integer> places = new Set<Integer>();
    for (Integer i : FoundByName.called(names, asked)) {
      places.add(Math.mod(i, grid.groups.size()));
    }
    return new List<Integer>(places);
  }
}
