/**
 * Refuses deleting a program with published history; reports changed days to the clash check and
 * to SetupWrite, whose save the weeks then follow (rule 5);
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
      daysSaved(programs, before);
    }
  }

  /** A program's days changed: its season's weeks follow them once the save is done (SetupWrite rule 5). */
  private static void daysSaved(
    List<Program__c> programs,
    Map<Id, Program__c> before
  ) {
    Set<Id> seasonIds = new Set<Id>();
    for (Program__c program : programs) {
      if (SetTimeTriggers.daysChanged(program, before.get(program.Id))) {
        seasonIds.add(program.Season__c);
      }
    }
    SetupWrite.programDaysChanged(seasonIds);
  }

  public static void beforeDelete(Map<Id, Program__c> oldPrograms) {
    PublishedHistory.refuseDeletes(oldPrograms.values());
  }
}
