/**
 * The "What Shoresh has learned" screen's server side (c/learned, repo ADR 0021): read
 * the camp's remembered answers, and change, forget or (Undo) remember again one at a time;
 * forget a pattern.
 */
public with sharing class LearnedController {
  @AuraEnabled
  public static List<LearnedAnswers.Learned> getLearned(Id campId) {
    TermsGate.require();
    try {
      return LearnedAnswers.forCamp(campId);
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
  }

  /** What happened to what the camp remembers, newest first (repo ADR 0023). */
  @AuraEnabled
  public static List<LearnedEvents.Event> getLearnedHistory(Id campId) {
    TermsGate.require();
    try {
      return LearnedEvents.forCamp(campId);
    } catch (Exception e) {
      throw ScreenErrors.ofLoading(e);
    }
  }

  /** The new record's Id, or null when the answer is no longer there (the screen shows the latest). */
  @AuraEnabled
  public static Id changeLearned(Id campId, Id answerId, String answer) {
    TermsGate.require();
    try {
      return LearnedAnswers.change(campId, answerId, answer);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }

  /**
   * The same, for the season the screen has open: its names tell a pair of similar names with one
   * the camp's (MEMO-4.4, LearnedChoices). The camp is the season's own.
   */
  @AuraEnabled
  public static Id changeLearnedIn(Id seasonId, Id answerId, String answer) {
    TermsGate.require();
    try {
      return LearnedAnswers.changeIn(seasonId, answerId, answer);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }

  /** False when it was already gone. */
  @AuraEnabled
  public static Boolean forgetLearned(Id campId, Id answerId) {
    TermsGate.require();
    try {
      return LearnedAnswers.forget(campId, answerId);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }

  /** Undo of a Forget. False when it can't come back: the screen shows the latest. */
  @AuraEnabled
  public static Boolean restoreLearned(Id campId, Id answerId) {
    TermsGate.require();
    try {
      return LearnedUndo.forget(campId, answerId);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }

  /** Undo of a Change: newId is what the Change saved, oldId what it replaced. */
  @AuraEnabled
  public static Boolean undoChangeLearned(Id campId, Id newId, Id oldId) {
    TermsGate.require();
    try {
      return LearnedUndo.change(campId, newId, oldId);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }

  /**
   * Forget a pattern: its answers stay. The new marker's Id, then the one it replaced if any
   * (Undo: forgetLearned on the new one, or undoChangeLearned with both).
   */
  @AuraEnabled
  public static List<Id> forgetLearnedPattern(
    Id campId,
    String template,
    String antecedent
  ) {
    TermsGate.require();
    try {
      return LearnedAnswers.forgetPattern(campId, template, antecedent);
    } catch (Exception e) {
      throw ScreenErrors.of(e);
    }
  }
}
