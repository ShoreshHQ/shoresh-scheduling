/**
 * Schedule days: before a save or delete, published history stays as it is (PublishedGuard);
 * after one, a special event's days follow the drafts that hold it (SpecialEventDays, ADR 0014
 * slice 4). Every day deleted, whatever deletes it, is told to NotPlacedUnsaid, so none takes what
 * it had no room for with it unsaid.
 */
public with sharing class ScheduleDayTriggerHandler {
  public static void handle(
    System.TriggerOperation operation,
    List<ScheduleDay__c> news,
    List<ScheduleDay__c> olds
  ) {
    switch on operation {
      when BEFORE_INSERT, BEFORE_UPDATE {
        PublishedGuard.checkDays(news);
      }
      when BEFORE_DELETE {
        PublishedGuard.checkDays(olds);
        for (ScheduleDay__c day : olds) {
          NotPlacedUnsaid.isGone(day.Schedule__c, day.Date__c);
        }
      }
      when else {
        SpecialEventDays.afterDays(news, olds);
      }
    }
  }
}
