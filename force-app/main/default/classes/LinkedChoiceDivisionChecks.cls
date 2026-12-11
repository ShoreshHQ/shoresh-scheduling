/**
 * ELECT-4.12: the divisions one gesture on a linked choice ticks, as the editor's chips offer
 * them (LinkedChoiceChecks for the rest): one of the season's where the set sits (every one of
 * the season when it sits nowhere), or one it already names; none ticked or unticked while it
 * applies to All (the editor shows no divisions then). Otherwise unticking is never refused. In
 * user mode.
 */
public with sharing class LinkedChoiceDivisionChecks {
  private LinkedChoiceChecks checks;
  private ElectiveSet__c electiveSet;
  private LinkedChoice__c choice;

  /** As LinkedChoiceChecks has them; checks reads where the set sits and the camp's words. */
  public LinkedChoiceDivisionChecks(
    LinkedChoiceChecks checks,
    ElectiveSet__c electiveSet,
    LinkedChoice__c choice
  ) {
    this.checks = checks;
    this.electiveSet = electiveSet;
    this.choice = choice;
  }

  /** While it applies to All (as changed, or as it is), it names no division. */
  public void refuseWhileAll(LinkedChoiceSaves.Edit edit) {
    String appliesTo = edit.appliesTo ??
      (choice == null ? 'All' : choice.AppliesTo__c);
    if (
      appliesTo == 'All' &&
      !(idsOf(edit.divisionsOn).isEmpty() && idsOf(edit.divisionsOff).isEmpty())
    ) {
      throw new SchedulingException(
        (choice == null ? 'It' : '"' + choice.Name + '"') +
          ' applies to All, so it names no ' +
          checks.labels().pluralInSentence('Division') +
          '.' +
          LinkedChoiceChecks.NOTHING
      );
    }
  }

  /** A division ticked is one the chips offer, or one it names already. */
  public void refuseNotThere(LinkedChoiceSaves.Edit edit) {
    Set<Id> asked = new Set<Id>(idsOf(edit.divisionsOn));
    asked.remove(null);
    if (choice != null) {
      for (Coverage__c row : choice.Coverages__r) {
        asked.remove(row.Division__c);
      }
    }
    if (asked.isEmpty()) {
      return;
    }
    Set<Id> there = new Set<Id>();
    for (LinkedChoicePlaces.Cell cell : checks.places().cells) {
      there.addAll(cell.divisionIds);
    }
    Map<Id, Division__c> found = new Map<Id, Division__c>(
      [
        SELECT Id, Name, NoDivision__c, Program__r.Season__c
        FROM Division__c
        WHERE Id IN :asked
        WITH USER_MODE
      ]
    );
    for (Id divisionId : asked) {
      Division__c division = found.get(divisionId);
      Boolean offered =
        division != null &&
        division.Program__r.Season__c == electiveSet.Season__c &&
        // DIV-1.1: a holding record is no division.
        division.NoDivision__c != true &&
        (there.isEmpty() || there.contains(divisionId));
      if (!offered) {
        throw new SchedulingException(
          electiveSet.Name +
            ' has no ' +
            checks.labels().singularInSentence('Division') +
            (division == null ? '' : ' "' + division.Name + '"') +
            ' to choose here.' +
            checks.missing() +
            LinkedChoiceChecks.NOTHING
        );
      }
    }
  }

  private static List<Id> idsOf(List<Id> ids) {
    return ids == null ? new List<Id>() : ids;
  }
}
