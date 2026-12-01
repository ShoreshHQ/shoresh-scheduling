/**
 * What kind of failure an exception is, kept when it is said again in other words (API-1.177),
 * so an AI hears one status for it from every door and through every screen controller.
 */
public with sharing class FailureKind {
  /**
   * e's words for a screen (ScreenErrors.of); over a web address, where Salesforce allows no
   * AuraHandledException, thrown as e's kind instead, so an AI's runner still tells it.
   */
  public static String keptOverWeb(Exception e, String message) {
    if (ScreenErrors.overWeb) {
      throw of(e, message);
    }
    return message;
  }

  /**
   * e said in these words (made from e once), keeping its kind for an AI's answer (API-1.177):
   * someone else's change since stays a ChangedSinceException (409), a failure Shoresh can't
   * explain an UnexplainedException (500, its one support code in the words), and anything else
   * Shoresh's or the screen's refusal (400). Each is a ShoreshException, so whatever catches one
   * still does.
   */
  public static ShoreshException of(Exception e, String message) {
    if (e instanceof ChangedSinceException) {
      return new ChangedSinceException(message);
    }
    Boolean ours =
      e instanceof ShoreshException || e instanceof AuraHandledException;
    if (
      e instanceof UnexplainedException ||
      (!ours && message.contains(ScreenErrors.NOT_TOLD))
    ) {
      return new UnexplainedException(message);
    }
    return new ShoreshException(message);
  }
}
