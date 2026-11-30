/**
 * Refuses deleting a program with published history; reports changed days to the clash check;
 * a program deleted or restored takes its drafts' special events off their days or puts them back
 * (DeletedDrafts).
 */
public with sharing class ProgramTriggerHandler {
  /**
   * Before delete: published history. After update: its days (SetTimeTriggers). After delete or
   * undelete: its drafts' event days (DeletedDrafts).
   */
  public static void handle(
    System.TriggerOperation operation,
    List<Program__c> programs,
    Map<Id, Program__c> before
  ) {
    // Before a save: only an archived season is checked here (ArchivedSeasons).
    if (
      operation == System.TriggerOperation.BEFORE_INSERT ||
      operation == System.TriggerOperation.BEFORE_UPDATE
    ) {
      return;
    }
    if (operation == System.TriggerOperation.BEFORE_DELETE) {
      beforeDelete(before);
      DeletedDrafts.beforeDelete(before.keySet());
    } else if (operation == System.TriggerOperation.AFTER_DELETE) {
      DeletedDrafts.afterDelete();
    } else if (operation == System.TriggerOperation.AFTER_UNDELETE) {
      SetTimeTriggers.programsRestored(programs);
      DeletedDrafts.afterUndelete(new Map<Id, Program__c>(programs).keySet());
    } else {
      SetTimeTriggers.programsSaved(programs, before);
    }
  }

  public static void beforeDelete(Map<Id, Program__c> oldPrograms) {
    PublishedHistory.refuseDeletes(oldPrograms.values());
    // CLOSE-1.2: the week-off marks inside it go with it, however it is deleted.
    WeekExceptions.goWith(deletable(oldPrograms.values()));
  }

  /** The records no check refused. */
  private static Set<Id> deletable(List<SObject> records) {
    Set<Id> result = new Set<Id>();
    for (SObject record : records) {
      if (!record.hasErrors()) {
        result.add(record.Id);
      }
    }
    return result;
  }
}
