/**
 * DIV-1.4 for the lines Apex writes: two groups of one name are named with their division,
 * "Bunk 1 (Juniors)", as the screens name them (scheduleViews.js shownNames): each group counted
 * once over the week's readable days, names compared exactly. A group in no division (DIV-1.1,
 * its holding record) or no longer in the program keeps its plain name.
 */
public with sharing class GroupNamesShown {
  private Map<Id, Group__c> groups;
  // Each group the week has, by its Id (or its name, when it has none), and its name.
  private Map<String, String> nameByKey = new Map<String, String>();
  private Map<String, Integer> countByName = new Map<String, Integer>();

  /** grids: the week's readable days; groups: the program's (ProgramReads.groupsOf). */
  public GroupNamesShown(List<ScheduleGrid> grids, List<Group__c> groups) {
    this.groups = new Map<Id, Group__c>(groups);
    for (ScheduleGrid grid : grids) {
      for (ScheduleGrid.GroupRef grp : grid.groups) {
        add(grp);
      }
    }
  }

  /** The same by the names the grids hold, not setup's now (a published schedule's, as it was). */
  public static GroupNamesShown asSaved(
    List<ScheduleGrid> grids,
    List<Group__c> groups
  ) {
    Map<Id, Group__c> named = new Map<Id, Group__c>();
    for (Group__c grp : groups) {
      named.put(grp.Id, grp.clone(true, false));
    }
    Set<Id> seen = new Set<Id>();
    for (ScheduleGrid grid : grids) {
      for (ScheduleGrid.GroupRef grp : grid.groups) {
        Id groupId = ManualBuildNamesNow.idOf(grp.id);
        // A day's first name for it, as a rename's line says it (PublishedRenames).
        if (named.containsKey(groupId) && seen.add(groupId)) {
          named.get(groupId).Name = grp.name;
        }
      }
    }
    return new GroupNamesShown(grids, named.values());
  }

  /** The readable days' grids. */
  public static List<ScheduleGrid> gridsOf(List<ScheduleDays.DayGrid> days) {
    List<ScheduleGrid> grids = new List<ScheduleGrid>();
    for (ScheduleDays.DayGrid day : days) {
      if (day.grid != null) {
        grids.add(day.grid);
      }
    }
    return grids;
  }

  private void add(ScheduleGrid.GroupRef grp) {
    Id groupId = ManualBuildNamesNow.idOf(grp.id);
    String key = groupId == null ? grp.name : String.valueOf(groupId);
    if (nameByKey.containsKey(key)) {
      return;
    }
    String name = groups.containsKey(groupId)
      ? groups.get(groupId).Name
      : grp.name;
    nameByKey.put(key, name);
    Integer count = countByName.get(name);
    countByName.put(name, count == null ? 1 : count + 1);
  }

  /** The group as a line names it: its name (now, when setup has it), with its division if shared. */
  public String nameOf(String groupId, String saved) {
    Id recordId = ManualBuildNamesNow.idOf(groupId);
    Group__c grp = recordId == null ? null : groups.get(recordId);
    if (grp == null) {
      return saved;
    }
    Division__c division = grp.Division__r;
    Integer count = countByName.get(grp.Name);
    return count != null &&
      count > 1 &&
      division != null &&
      division.NoDivision__c != true
      ? grp.Name + ' (' + division.Name + ')'
      : grp.Name;
  }
}
