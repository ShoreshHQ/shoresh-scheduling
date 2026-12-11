/**
 * Setup's names now for a draft's days (ManualBuildNamesNow), Manual Build's and Generated
 * Schedule's alike (WEEK-6.21): for the answer to a save (SlotSaves) and a Lock (GeneratedLocks),
 * for Publish (SchedulePublish, asShown), on the program's time blocks and groups as already
 * read, and for the special days and events beside them (nameSpecials, SpecialsNow). What the
 * days place is read by Id, one query for each kind they place (none for a kind they don't); a
 * time block or group the program no longer has is looked up only when there is one, so what is still there is what ScheduleRefs would find. Runs in user mode.
 */
public with sharing class ManualBuildSetupNow {
  /**
   * A draft's days by the names its screen shows (setup's now), for Publish, so what is
   * published is what the director saw.
   */
  public static void asShown(
    Schedule__c draft,
    List<ScheduleDays.DayGrid> days
  ) {
    ofProgram(draft.Program__c, days).applyTo(days);
  }

  /**
   * The names of a program's days with nothing read yet: three queries on most weeks, the
   * program with its time blocks and fixed and recurring activities, its groups, and the
   * activities placed.
   */
  public static ManualBuildNamesNow ofProgram(
    Id programId,
    List<ScheduleDays.DayGrid> days
  ) {
    List<TimeBlock__c> blocks = new List<TimeBlock__c>();
    List<SObject> setTimes = new List<SObject>();
    for (Program__c program : [
      SELECT
        Id,
        (SELECT Id, Name, StartTime__c, EndTime__c FROM TimeBlocks__r),
        (SELECT Id, Name FROM FixedActivities__r),
        (SELECT Id, Name FROM RecurringActivities__r)
      FROM Program__c
      WHERE Id = :programId
      WITH USER_MODE
    ]) {
      // For loops over the child rows, so a program with many still reads.
      for (TimeBlock__c block : program.TimeBlocks__r) {
        blocks.add(block);
      }
      for (FixedActivity__c item : program.FixedActivities__r) {
        setTimes.add(item);
      }
      for (RecurringActivity__c item : program.RecurringActivities__r) {
        setTimes.add(item);
      }
    }
    return of(days, blocks, ProgramReads.groupsOf(programId), setTimes);
  }

  public static ManualBuildNamesNow of(
    List<ScheduleDays.DayGrid> days,
    List<TimeBlock__c> blocks,
    List<Group__c> groups
  ) {
    return of(days, blocks, groups, new List<SObject>());
  }

  /** The same, on activities and fixed and recurring activities already read: not read again. */
  public static ManualBuildNamesNow of(
    List<ScheduleDays.DayGrid> days,
    List<TimeBlock__c> blocks,
    List<Group__c> groups,
    List<SObject> known
  ) {
    Map<String, Set<Id>> placed = placedIn(days);
    List<SObject> records = new List<SObject>(known);
    records.addAll(blocks);
    records.addAll(groups);
    records.addAll(placedRecords(withoutKnown(placed, known)));
    placed.get('block').removeAll(new Map<Id, TimeBlock__c>(blocks).keySet());
    placed.get('group').removeAll(new Map<Id, Group__c>(groups).keySet());
    return new ManualBuildNamesNow(records, blocks)
      .alsoThere(elsewhere(placed.get('block'), placed.get('group')));
  }

  /**
   * Special days' and events' own schedules by setup's names now (SPECIAL-1.8): the names the
   * week's days beside them already show, and what only they hold looked up by Id. Their time
   * blocks and an event's stations are their own, with no record in setup. In place: read for
   * showing, never saved from.
   */
  public static void nameSpecials(
    List<ScheduleGrid> plans,
    List<ScheduleDays.DayGrid> days
  ) {
    Map<Id, String> shown = new Map<Id, String>();
    for (ScheduleDays.DayGrid day : days) {
      if (day.grid != null) {
        for (ScheduleGrid.GroupRef grp : day.grid.groups) {
          putName(shown, grp.id, grp.name);
        }
        for (ScheduleGrid.Item item : day.grid.items) {
          putName(shown, item.id, item.name);
        }
      }
    }
    nameWith(plans, shown);
  }

  /**
   * The same, by groups already read. Returns what was found still there, so it isn't looked
   * for again (SpecialPlanDay).
   */
  public static Set<String> nameSpecials(
    List<ScheduleGrid> plans,
    List<Group__c> groups
  ) {
    Map<Id, String> shown = new Map<Id, String>();
    for (Group__c grp : groups) {
      shown.put(grp.Id, grp.Name);
    }
    nameWith(plans, shown);
    Set<String> there = new Set<String>();
    for (Id recordId : shown.keySet()) {
      there.add(String.valueOf(recordId));
    }
    return there;
  }

  private static void nameWith(
    List<ScheduleGrid> plans,
    Map<Id, String> shown
  ) {
    Map<String, Set<Id>> placed = nothingPlaced();
    for (ScheduleGrid plan : plans) {
      if (plan != null) {
        collect(plan, placed);
      }
    }
    for (Set<Id> ids : placed.values()) {
      ids.removeAll(shown.keySet());
    }
    List<SObject> found = placedRecords(placed);
    if (!placed.get('group').isEmpty()) {
      found.addAll(
        [
          SELECT Id, Name
          FROM Group__c
          WHERE Id IN :placed.get('group')
          WITH USER_MODE
        ]
      );
    }
    for (SObject record : found) {
      shown.put(record.Id, (String) record.get('Name'));
    }
    for (ScheduleGrid plan : plans) {
      if (plan != null) {
        rename(plan, shown);
      }
    }
  }

  private static void rename(ScheduleGrid plan, Map<Id, String> names) {
    for (ScheduleGrid.GroupRef grp : plan.groups) {
      grp.name = named(names, grp.id, grp.name);
    }
    for (ScheduleGrid.Item item : plan.items) {
      item.name = named(names, item.id, item.name);
    }
  }

  private static String named(
    Map<Id, String> names,
    String savedId,
    String saved
  ) {
    Id recordId = ManualBuildNamesNow.idOf(savedId);
    return recordId != null && names.containsKey(recordId)
      ? names.get(recordId)
      : saved;
  }

  private static void putName(
    Map<Id, String> names,
    String savedId,
    String name
  ) {
    Id recordId = ManualBuildNamesNow.idOf(savedId);
    if (recordId != null) {
      names.put(recordId, name);
    }
  }

  /** The records the days point at, by kind ('block', 'group' and each item's own). */
  private static Map<String, Set<Id>> placedIn(
    List<ScheduleDays.DayGrid> days
  ) {
    Map<String, Set<Id>> placed = nothingPlaced();
    for (ScheduleDays.DayGrid day : days) {
      if (day.grid != null) {
        collect(day.grid, placed);
      }
    }
    return placed;
  }

  private static Map<String, Set<Id>> nothingPlaced() {
    return new Map<String, Set<Id>>{
      'block' => new Set<Id>(),
      'group' => new Set<Id>()
    };
  }

  /** placed, less the records already read. */
  private static Map<String, Set<Id>> withoutKnown(
    Map<String, Set<Id>> placed,
    List<SObject> known
  ) {
    for (Set<Id> ids : placed.values()) {
      for (SObject record : known) {
        ids.remove(record.Id);
      }
    }
    return placed;
  }

  private static void collect(ScheduleGrid grid, Map<String, Set<Id>> placed) {
    for (ScheduleGrid.Block block : grid.blocks) {
      add(placed, 'block', block.id);
    }
    for (ScheduleGrid.GroupRef grp : grid.groups) {
      add(placed, 'group', grp.id);
    }
    for (ScheduleGrid.Item item : grid.items) {
      add(placed, item.kind, item.id);
    }
  }

  private static void add(
    Map<String, Set<Id>> placed,
    String kind,
    String savedId
  ) {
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
  private static List<SObject> placedRecords(Map<String, Set<Id>> placed) {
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

  /** Time blocks and groups not the program's now that are still there (a bunk moved away). */
  private static Set<String> elsewhere(Set<Id> blockIds, Set<Id> groupIds) {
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
