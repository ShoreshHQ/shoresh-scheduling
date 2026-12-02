/**
 * The records' triggers' side of SetupGuessForget (ADR 0006 §21, MEMO-8.2): which fields a save
 * changed that an import may have guessed. Times a week (activities), groups that fit (places),
 * a group's division, who can do an activity, and a linked choice's periods. Each hands the
 * records the save is changing, and those fields, to SetupGuessForget.fromTrigger, which refuses
 * outside a trigger.
 */
public with sharing class SetupGuessTriggers {
  /** Activities saved (before update): times a week changed. */
  public static void activitiesSaved(
    List<Activity__c> rows,
    Map<Id, Activity__c> before
  ) {
    Map<Id, Set<String>> changed = new Map<Id, Set<String>>();
    for (Activity__c row : rows) {
      if (
        SetupGuessValues.often(row) !=
        SetupGuessValues.often(before.get(row.Id))
      ) {
        changed.put(row.Id, new Set<String>{ SetupGuessValues.OFTEN });
      }
    }
    SetupGuessForget.fromTrigger(before.keySet(), changed);
  }

  /** Places saved (before update): how many groups fit changed. */
  public static void locationsSaved(
    List<Location__c> rows,
    Map<Id, Location__c> before
  ) {
    Map<Id, Set<String>> changed = new Map<Id, Set<String>>();
    for (Location__c row : rows) {
      if (row.GroupsThatFit__c != before.get(row.Id).GroupsThatFit__c) {
        changed.put(row.Id, new Set<String>{ SetupGuessValues.FITS });
      }
    }
    SetupGuessForget.fromTrigger(before.keySet(), changed);
  }

  /** Groups saved (before update): moved to another division. */
  public static void groupsSaved(
    List<Group__c> rows,
    Map<Id, Group__c> before
  ) {
    Map<Id, Set<String>> changed = new Map<Id, Set<String>>();
    for (Group__c row : rows) {
      if (row.Division__c != before.get(row.Id).Division__c) {
        changed.put(row.Id, new Set<String>{ SetupGuessValues.DIVISION });
      }
    }
    SetupGuessForget.fromTrigger(before.keySet(), changed);
  }

  /** Who can do an activity added, changed or taken away (rows as saved, and as they were). */
  public static void eligibilitiesSaved(
    List<ActivityEligibility__c> rows,
    List<ActivityEligibility__c> before
  ) {
    Map<Id, Set<String>> changed = new Map<Id, Set<String>>();
    for (
      List<ActivityEligibility__c> side : new List<List<ActivityEligibility__c>>{
        rows,
        before
      }
    ) {
      for (
        ActivityEligibility__c row : side == null
          ? new List<ActivityEligibility__c>()
          : side
      ) {
        if (row.Activity__c != null) {
          changed.put(row.Activity__c, new Set<String>{ SetupGuessValues.WHO });
        }
      }
    }
    SetupGuessForget.fromTrigger(changed.keySet(), changed);
  }

  /** A linked choice's periods added, changed or taken away (rows as saved, and as they were). */
  public static void linkedChoiceTimesSaved(
    List<LinkedChoiceTime__c> rows,
    List<LinkedChoiceTime__c> before
  ) {
    Map<Id, Set<String>> changed = new Map<Id, Set<String>>();
    for (
      List<LinkedChoiceTime__c> side : new List<List<LinkedChoiceTime__c>>{
        rows,
        before
      }
    ) {
      for (
        LinkedChoiceTime__c row : side == null
          ? new List<LinkedChoiceTime__c>()
          : side
      ) {
        if (row.LinkedChoice__c != null) {
          changed.put(
            row.LinkedChoice__c,
            new Set<String>{ SetupGuessValues.PERIODS }
          );
        }
      }
    }
    SetupGuessForget.fromTrigger(changed.keySet(), changed);
  }
}
