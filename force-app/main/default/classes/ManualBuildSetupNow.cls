/**
 * Setup's names now for a draft's days (ManualBuildNamesNow), Manual Build's and Generated
 * Schedule's alike (WEEK-6.21): for the answer to a save (SlotSaves) and a Lock (GeneratedLocks),
 * for Publish (SchedulePublish, asShown), on the program's time blocks and groups as already
 * read. What the days place is read by Id (PlacedRecords); a time block or group the program no
 * longer has is looked up only when there is one, so what is still there is what ScheduleRefs would find. Runs in user mode.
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
    List<SObject> others = new List<SObject>();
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
        others.add(item);
      }
      for (RecurringActivity__c item : program.RecurringActivities__r) {
        others.add(item);
      }
    }
    others.addAll(ProgramReads.groupsOf(programId));
    return of(days, blocks, others);
  }

  /**
   * On what is already read: the program's time blocks, and its groups with any activities and
   * fixed and recurring activities, not read again.
   */
  public static ManualBuildNamesNow of(
    List<ScheduleDays.DayGrid> days,
    List<TimeBlock__c> blocks,
    List<SObject> others
  ) {
    List<SObject> records = new List<SObject>();
    records.addAll(blocks);
    records.addAll(others);
    Set<Id> known = new Set<Id>();
    for (SObject record : records) {
      known.add(record.Id);
    }
    PlacedRecords placed = new PlacedRecords(GroupNamesShown.gridsOf(days))
      .without(known);
    records.addAll(placed.named());
    return new ManualBuildNamesNow(records, blocks)
      .alsoThere(placed.elsewhere());
  }
}
