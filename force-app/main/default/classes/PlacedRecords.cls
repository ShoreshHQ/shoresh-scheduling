/**
 * The setup records a week's days, or special days' and events' own schedules, point at, by kind
 * (time block, group, and each item's own), and their names now: for showing them by setup's
 * names now (ManualBuildSetupNow, SpecialNamesNow). Reads by Id in user mode, one query for each
 * kind there is (none for a kind there isn't).
 */
public with sharing class PlacedRecords {
  private static final String BLOCK_KIND = 'block';
  private static final String GROUP_KIND = 'group';

  private Map<String, Set<Id>> placed = new Map<String, Set<Id>>{
    BLOCK_KIND => new Set<Id>(),
    GROUP_KIND => new Set<Id>()
  };

  /** grids: those readable; one that isn't (null) is passed over. */
  public PlacedRecords(List<ScheduleGrid> grids) {
    for (ScheduleGrid grid : grids) {
      if (grid != null) {
        collect(grid);
      }
    }
  }

  /** Less the records already read: not read again. */
  public PlacedRecords without(Set<Id> known) {
    for (Set<Id> ids : placed.values()) {
      ids.removeAll(known);
    }
    return this;
  }

  private void collect(ScheduleGrid grid) {
    for (ScheduleGrid.Block block : grid.blocks) {
      add(BLOCK_KIND, block.id);
    }
    for (ScheduleGrid.GroupRef grp : grid.groups) {
      add(GROUP_KIND, grp.id);
    }
    for (ScheduleGrid.Item item : grid.items) {
      add(item.kind, item.id);
    }
  }

  private void add(String kind, String savedId) {
    Id recordId = ManualBuildNamesNow.idOf(savedId);
    if (recordId == null) {
      return;
    }
    if (!placed.containsKey(kind)) {
      placed.put(kind, new Set<Id>());
    }
    placed.get(kind).add(recordId);
  }

  /** The activities and fixed and recurring activities placed, with their names now. */
  public List<SObject> named() {
    List<SObject> records = new List<SObject>();
    Set<Id> activityIds = placed.get('A');
    Set<Id> fixedIds = placed.get('F');
    Set<Id> recurringIds = placed.get('R');
    if (activityIds != null && !activityIds.isEmpty()) {
      records.addAll(
        [
          SELECT Id, Name
          FROM Activity__c
          WHERE Id IN :activityIds
          WITH USER_MODE
        ]
      );
    }
    if (fixedIds != null && !fixedIds.isEmpty()) {
      records.addAll(
        [
          SELECT Id, Name
          FROM FixedActivity__c
          WHERE Id IN :fixedIds
          WITH USER_MODE
        ]
      );
    }
    if (recurringIds != null && !recurringIds.isEmpty()) {
      records.addAll(
        [
          SELECT Id, Name
          FROM RecurringActivity__c
          WHERE Id IN :recurringIds
          WITH USER_MODE
        ]
      );
    }
    return records;
  }

  /** The groups placed, with their names now. */
  public List<Group__c> groups() {
    Set<Id> groupIds = placed.get(GROUP_KIND);
    return groupIds.isEmpty()
      ? new List<Group__c>()
      : [SELECT Id, Name FROM Group__c WHERE Id IN :groupIds WITH USER_MODE];
  }

  /** The time blocks and groups left (not already read) that are still there (a bunk moved away). */
  public Set<String> elsewhere() {
    Set<Id> blockIds = placed.get(BLOCK_KIND);
    Set<Id> groupIds = placed.get(GROUP_KIND);
    Set<String> found = new Set<String>();
    if (!blockIds.isEmpty()) {
      for (TimeBlock__c row : [
        SELECT Id
        FROM TimeBlock__c
        WHERE Id IN :blockIds
        WITH USER_MODE
      ]) {
        found.add(String.valueOf(row.Id));
      }
    }
    if (!groupIds.isEmpty()) {
      for (Group__c row : [
        SELECT Id
        FROM Group__c
        WHERE Id IN :groupIds
        WITH USER_MODE
      ]) {
        found.add(String.valueOf(row.Id));
      }
    }
    return found;
  }
}
