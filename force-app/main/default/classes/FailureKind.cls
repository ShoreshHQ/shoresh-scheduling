/**
 * What kind of failure an exception is, kept when it is said again in other words (API-1.177),
 * so an AI hears one status for it from every door and through every screen controller.
 */
public with sharing class FailureKind {
  // How many AI requests are being answered now (AgentRequest): a screen's controller run by one
  // keeps a failure's kind, as a web address's must (it allows no AuraHandledException).
  private static Integer answering = 0;
  // How Salesforce words a record held by another save, read for a save (FOR UPDATE).
  private static final String HELD_READ = 'Record Currently Unavailable';

  /** The AI's runner starts answering a request. */
  public static void answerStarted() {
    answering++;
  }

  /** The AI's runner has answered it. */
  public static void answerEnded() {
    answering--;
  }

  /**
   * e's words for a screen (ScreenErrors.of); while the AI's runner answers, thrown as e's kind
   * instead, so the runner tells it.
   */
  public static String keptOverWeb(Exception e, String message) {
    if (answering > 0) {
      throw of(e, message);
    }
    return message;
  }

  /**
   * Someone else's change since the person looked, in a screen's words: a conflict (409) while
   * the AI's runner answers, the screen's refusal otherwise (ScreenErrors.of).
   */
  public static Exception conflict(String message) {
    return answering > 0
      ? (Exception) new ChangedSinceException(message)
      : (Exception) ScreenErrors.of(message);
  }

  /**
   * e said in these words (made from e once), keeping its kind for an AI's answer (API-1.177):
   * someone else's change since stays a ChangedSinceException (409), a failure Shoresh can't
   * explain an UnexplainedException (500, its one support code in the words), and anything else
   * Shoresh's or the screen's refusal (400). Each is a SchedulingException, so whatever catches one
   * still does.
   */
  public static SchedulingException of(Exception e, String message) {
    if (e instanceof ChangedSinceException || isClash(e)) {
      return new ChangedSinceException(message);
    }
    Boolean ours =
      e instanceof SchedulingException || e instanceof AuraHandledException;
    if (
      e instanceof UnexplainedException ||
      (!ours && message.contains(ScreenErrors.NOT_TOLD))
    ) {
      return new UnexplainedException(message);
    }
    return new SchedulingException(message);
  }

  /**
   * Two saves meeting at the same moment, which the platform refuses for the later one: a record
   * held by another save ("Another save in this season is still going. Try again in a moment.")
   * or a remembered answer saved twice at once ("Someone else saved at the same time."). Said to
   * an AI as a conflict, to try again, never as a final refusal (API-1.177).
   */
  private static Boolean isClash(Exception e) {
    if (e instanceof QueryException) {
      return e.getMessage()?.startsWith(HELD_READ) == true;
    }
    UserModeWrites.SaveException failed = e instanceof UserModeWrites.SaveException
      ? (UserModeWrites.SaveException) e
      : null;
    DmlException dml = failed != null
      ? failed.failure
      : (e instanceof DmlException ? (DmlException) e : null);
    if (dml == null || dml.getNumDml() == 0) {
      return false;
    }
    StatusCode code = dml.getDmlType(0);
    return code == StatusCode.UNABLE_TO_LOCK_ROW ||
      (code == StatusCode.DUPLICATE_VALUE &&
      failed?.record?.getSObjectType() == ImportAnswer__c.SObjectType);
  }
}
