/**
 * Groups: a move to another division is checked first; a saved group is checked for clashes; an
 * empty holding record of a group with no division is removed (DIV-1.1).
 */
public with sharing class GroupTriggerHandler {
  public static void handle(
    System.TriggerOperation operation,
    List<Group__c> groups,
    Map<Id, Group__c> before
  ) {
    // A new group before it is saved: only an archived season is checked here (ArchivedSeasons).
    if (operation == System.TriggerOperation.BEFORE_INSERT) {
      return;
    }
    if (operation == System.TriggerOperation.BEFORE_DELETE) {
      // Its own week-off marks go with it, however it is deleted (WeekExceptions.goWith).
      WeekExceptions.goWith(before.keySet());
      // MEMO-8.3: what an import guessed about it is forgotten with it.
      SetupGuessForget.records(before.keySet());
      return;
    }
    if (operation == System.TriggerOperation.BEFORE_UPDATE) {
      GroupMoves.refuseOtherPrograms(groups, before);
      FormerNames.note(groups, before, Group__c.FormerNames__c);
      // MEMO-8.2: a group moved is in the division a person chose, not a guessed one.
      SetupGuessForget.groupsSaved(groups, before);
    } else if (operation == System.TriggerOperation.AFTER_DELETE) {
      // DIV-1.1: a holding record whose group is gone goes too.
      NoDivisions.removeEmpty(NoDivisions.left(null, before));
    } else {
      SetTimeTriggers.groupsSaved(groups, before);
      if (operation == System.TriggerOperation.AFTER_UPDATE) {
        // DIV-1.1: a group moved out of its holding record leaves none behind.
        NoDivisions.removeEmpty(NoDivisions.left(groups, before));
      }
    }
  }
}
