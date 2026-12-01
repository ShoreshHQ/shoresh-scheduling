/**
 * "Looks right" on something an import guessed (ADR 0006 §21): the camp forgets that this field
 * of this record was guessed (SetupGuesses), so the setup screen no longer marks it, and no other
 * record's guess, however alike its name (MEMO-8.1). Only someone who can edit the record may say
 * so (MEMO-8.2): the forget itself is written without sharing (SetupGuessForget). Three queries:
 * the record, the person's access to it, then its guess.
 */
public with sharing class SetupGuessConfirm {
  // As the screens refuse a save without access (ScreenErrors).
  private static final String NO_ACCESS = 'You don\'t have access to change this. Ask the person who set it up, or a Salesforce admin.';

  public static void confirm(Id recordId, String field) {
    if (!SetupGuessValues.fieldsFor(recordId).contains(field)) {
      throw new ShoreshException('That can\'t be marked as looked at.');
    }
    if (!found(recordId)) {
      throw new ShoreshException(
        'That was not found. It may have been deleted.'
      );
    }
    if (!canEdit(recordId)) {
      throw new ShoreshException(NO_ACCESS);
    }
    SetupGuessForget.lookedAt(recordId, field);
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

  /** The platform's answer: the person may edit the record (register row 4). */
  private static Boolean canEdit(Id recordId) {
    List<UserRecordAccess> access = [
      SELECT RecordId, HasEditAccess
      FROM UserRecordAccess
      WHERE UserId = :UserInfo.getUserId() AND RecordId = :recordId
      WITH SYSTEM_MODE
    ];
    return !access.isEmpty() && access[0].HasEditAccess;
  }
}
