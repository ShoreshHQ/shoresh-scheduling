/**
 * "Looks right" on something an import guessed (ADR 0006 §21): the camp forgets that this field
 * of this record was guessed (SetupGuesses), so the setup screen no longer marks it, and no other
 * record's guess, however alike its name (MEMO-8.1). Two queries: the record, then its guess.
 */
public with sharing class SetupGuessConfirm {
  public static void confirm(Id recordId, String field) {
    if (!SetupGuessValues.fieldsFor(recordId).contains(field)) {
      throw new ShoreshException('That can\'t be marked as looked at.');
    }
    if (!found(recordId)) {
      throw new ShoreshException(
        'That was not found. It may have been deleted.'
      );
    }
    SetupGuessForget.fields(
      new Map<Id, Set<String>>{ recordId => new Set<String>{ field } }
    );
  }

  /** The record is there and the person can see it. */
  private static Boolean found(Id recordId) {
    return !Database.queryWithBinds(
        'SELECT Id FROM ' +
          ShoreshSchema.queryName(recordId.getSObjectType()) +
          ' WHERE Id = :recordId',
        new Map<String, Object>{ 'recordId' => recordId },
        AccessLevel.USER_MODE
      )
      .isEmpty();
  }
}
