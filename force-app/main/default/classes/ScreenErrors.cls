/**
 * Turns anything that went wrong into a plain message the scheduler sees on screen: the why.
 * The screen puts what didn't happen in front of it, in the desktop's shape (writeErrorMessage.js:
 * what failed, then the cause; c/shoreshErrors failed()). Shoresh's own messages
 * (ShoreshException, trigger and validation messages) are shown as they are; the platform's own
 * wording never is: it names objects and fields. Unknown problems say Shoresh couldn't tell why,
 * rather than guess, with a support code whose detail is kept in the camp's org (ErrorCodes,
 * CORE-6.15).
 */
public with sharing class ScreenErrors {
  private static final String COULD_NOT_SAVE = 'Shoresh couldn\'t tell why. Try again.';
  private static final String COULD_NOT_OPEN = 'Shoresh couldn\'t tell why. Reload the page to try again.';
  // What every unexplained failure's words start with, whichever fallback says it.
  public static final String NOT_TOLD = 'Shoresh couldn\'t tell why.';
  // Two saves at once: a record of the season was held by another save past Salesforce's wait.
  private static final String BUSY = 'Another save in this season is still going. Try again in a moment.';
  // How Salesforce words a held record when a read for a save (FOR UPDATE) waits too long.
  private static final String HELD_READ = 'Record Currently Unavailable';
  // Plain words for the platform's refusals that are not Shoresh's own.
  private static final Map<StatusCode, String> PLAIN = new Map<StatusCode, String>{
    StatusCode.DELETE_FAILED => 'This can\'t be deleted while something else still uses it.',
    StatusCode.INSUFFICIENT_ACCESS_OR_READONLY => 'You don\'t have access to change this. Ask the person who set it up, or a Salesforce admin.',
    StatusCode.INSUFFICIENT_ACCESS_ON_CROSS_REFERENCE_ENTITY => 'You don\'t have access to change this. Ask the person who set it up, or a Salesforce admin.',
    StatusCode.INVALID_FIELD_FOR_INSERT_UPDATE => 'You don\'t have access to change that.',
    StatusCode.ENTITY_IS_DELETED => 'That was removed.',
    StatusCode.REQUIRED_FIELD_MISSING => 'Something required is blank. Fill it in and save again.',
    StatusCode.STRING_TOO_LONG => 'Something typed is too long.',
    StatusCode.UNABLE_TO_LOCK_ROW => BUSY
  };
  // Whether this request came through a web address; a test sets it, since a test can't be one,
  // and the AI's runner sets it for its request (AgentRequest), as Salesforce does for a real one.
  public static Boolean overWeb =
    Request.getCurrent().getQuiddity() == Quiddity.REST;

  /** The plain words; a screen also says what to do next (API-1.105: an AI doesn't). */
  private static String plain(StatusCode code) {
    if (code == StatusCode.DELETE_FAILED) {
      return AgentRefusal.withFix(PLAIN.get(code), 'Change that first.');
    }
    if (code == StatusCode.ENTITY_IS_DELETED) {
      return AgentRefusal.withFix(PLAIN.get(code), 'Reload the page.');
    }
    return code == StatusCode.STRING_TOO_LONG
      ? AgentRefusal.withFix(PLAIN.get(code), 'Shorten it and save again.')
      : PLAIN.get(code);
  }

  /** For a save or delete that went wrong. */
  public static AuraHandledException of(Exception e) {
    return of(FailureKind.keptOverWeb(e, messageFor(e, COULD_NOT_SAVE)));
  }

  /**
   * The words of(e) would carry, for a web address's answer (it can't make one): a read's too,
   * since an AI or the command line has no page to reload (API-1.105).
   */
  public static String words(Exception e) {
    return messageFor(e, COULD_NOT_SAVE);
  }

  /**
   * For a screen that could not load what it shows; an AI reading through it has no page to
   * reload, so it hears "Try again" (API-1.105).
   */
  public static AuraHandledException ofLoading(Exception e) {
    return of(
      FailureKind.keptOverWeb(
        e,
        messageFor(e, AgentRefusal.say(COULD_NOT_OPEN, COULD_NOT_SAVE))
      )
    );
  }

  /**
   * Outside a screen (a web address: an AI or the command line, docs/protocol/api.md API-1.9)
   * Salesforce allows no AuraHandledException, so the same words come as Shoresh's own refusal.
   */
  public static AuraHandledException of(String message) {
    if (overWeb) {
      throw new ShoreshException(message);
    }
    AuraHandledException e = new AuraHandledException(message);
    e.setMessage(message);
    return e;
  }

  private static String messageFor(Exception e, String fallback) {
    if (e instanceof AuraHandledException || e instanceof ShoreshException) {
      return e.getMessage();
    }
    if (e instanceof UserModeWrites.SaveException) {
      UserModeWrites.SaveException failed = (UserModeWrites.SaveException) e;
      return withName(
        failed.recordName,
        dmlMessage(failed.failure, failed.record, fallback)
      );
    }
    if (e instanceof DmlException) {
      return dmlMessage((DmlException) e, null, fallback);
    }
    if (e instanceof QueryException && isHeldRead(e.getMessage())) {
      return BUSY;
    }
    return ErrorCodes.said(fallback, ErrorCodes.detailOf(e));
  }

  private static Boolean isHeldRead(String message) {
    return message != null && message.startsWith(HELD_READ);
  }

  /** The plain words for a platform refusal, or null when it has none. */
  @TestVisible
  private static String plainOrNull(StatusCode code) {
    return PLAIN.containsKey(code) ? plain(code) : null;
  }

  /** '"Archery": Must be 1 or more.' unless the message already names the row. */
  private static String withName(String name, String message) {
    if (String.isBlank(name) || message.contains('"' + name + '"')) {
      return message;
    }
    return '"' + name + '": ' + message;
  }

  private static String dmlMessage(
    DmlException e,
    SObject record,
    String fallback
  ) {
    StatusCode code = e.getDmlType(0);
    // Shoresh's own words: trigger checks (addError) and validation rules.
    if (code == StatusCode.FIELD_CUSTOM_VALIDATION_EXCEPTION) {
      return e.getDmlMessage(0);
    }
    if (code == StatusCode.DUPLICATE_VALUE) {
      return duplicateMessage(record);
    }
    if (PLAIN.containsKey(code)) {
      return plain(code);
    }
    return ErrorCodes.said(fallback, ErrorCodes.detailOf(e));
  }

  /** Something Shoresh can't explain: "Shoresh couldn't tell why. Try again.", with a code. */
  public static ShoreshException unexplained(String detail) {
    return new UnexplainedException(ErrorCodes.said(COULD_NOT_SAVE, detail));
  }

  /**
   * One record's refusal from a partial save or delete (Undo last import), in the same words as
   * a screen save: Shoresh's own messages as they are, the platform's never.
   */
  public static String messageOf(Database.Error error) {
    StatusCode code = error.getStatusCode();
    if (code == StatusCode.FIELD_CUSTOM_VALIDATION_EXCEPTION) {
      return error.getMessage();
    }
    if (code == StatusCode.DUPLICATE_VALUE) {
      return duplicateMessage(null);
    }
    if (PLAIN.containsKey(code)) {
      return plain(code);
    }
    return ErrorCodes.said(
      COULD_NOT_SAVE,
      String.valueOf(code) +
        ': ' +
        error.getMessage() +
        ' ' +
        String.valueOf(error.getFields())
    );
  }

  /** Shoresh's own checks catch duplicates first; this is for two saves at the same moment. */
  private static String duplicateMessage(SObject record) {
    Schema.SObjectType kind = record == null ? null : record.getSObjectType();
    if (kind == Week__c.SObjectType) {
      return 'Another ' +
        ScreenErrorWords.forWeek((Week__c) record).singularInSentence('Week') +
        ' already starts on that date.';
    }
    if (kind == CampLabel__c.SObjectType) {
      return 'That word is already set.';
    }
    if (kind == ImportAnswer__c.SObjectType) {
      return 'Someone else saved at the same time. Try again.';
    }
    return 'That name is already used. Pick another.';
  }
}
