/**
 * The locks confirm_guess (AgentConfirmGuess) takes so no one else's save of the record comes
 * between its read of the guesses and Looks right: the season's records of that kind spelled as
 * asked (capitals aside, as SOQL compares names), before the read; and the record found, when it
 * was a look-alike those didn't include (FoundByName). In user mode.
 */
public with sharing class AgentGuessLocks {
  /** The season's records of that kind and name, locked; their Ids. */
  public static Set<Id> named(String term, Id seasonId, String name) {
    String given = name.normalizeSpace();
    List<SObject> rows;
    if (term == 'Activity') {
      rows = [
        SELECT Id
        FROM Activity__c
        WHERE Season__c = :seasonId AND Name = :given
        WITH USER_MODE
        FOR UPDATE
      ];
    } else if (term == 'Location') {
      rows = [
        SELECT Id
        FROM Location__c
        WHERE Season__c = :seasonId AND Name = :given
        WITH USER_MODE
        FOR UPDATE
      ];
    } else if (term == 'Group') {
      rows = [
        SELECT Id
        FROM Group__c
        WHERE Division__r.Program__r.Season__c = :seasonId AND Name = :given
        WITH USER_MODE
        FOR UPDATE
      ];
    } else {
      rows = [
        SELECT Id
        FROM LinkedChoice__c
        WHERE ElectiveSet__r.Season__c = :seasonId AND Name = :given
        WITH USER_MODE
        FOR UPDATE
      ];
    }
    return new Map<Id, SObject>(rows).keySet();
  }

  /** The record found, locked (its own kind, whichever of the four it is). */
  public static void record(Id recordId) {
    Database.queryWithBinds(
      'SELECT Id FROM ' +
        PackageSchema.queryName(recordId.getSObjectType()) +
        ' WHERE Id = :recordId FOR UPDATE',
      new Map<String, Object>{ 'recordId' => recordId },
      AccessLevel.USER_MODE
    );
  }
}
