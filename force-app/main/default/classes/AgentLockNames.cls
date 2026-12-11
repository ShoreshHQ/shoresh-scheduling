/**
 * The names the screen shows a week's groups and time blocks by, for an AI's lock and unlock
 * (AgentLockScope): setup's now (WEEK-6.21), two groups of one name with their division
 * (DIV-1.4). Names the days given in place. Runs in user mode.
 */
public with sharing class AgentLockNames {
  private GroupNamesShown shown;

  /** timeAsked: the time block's names are read only when one is asked for. */
  public AgentLockNames(
    AgentWeeks.Week week,
    List<ScheduleDays.DayGrid> days,
    String timeAsked
  ) {
    List<TimeBlock__c> blocks = String.isNotBlank(timeAsked)
      ? ProgramReads.blocksOf(week.program.Id)
      : new List<TimeBlock__c>();
    List<Group__c> groups = ProgramReads.groupsOf(week.program.Id);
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

  /** Each of the grid's groups by its name alone, in order. */
  public List<String> plainIn(ScheduleGrid grid) {
    List<String> result = new List<String>();
    for (ScheduleGrid.GroupRef grp : grid.groups) {
      result.add(grp.name);
    }
    return result;
  }
}
