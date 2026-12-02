/**
 * What Shoresh guessed, for "What Shoresh has learned" (LearnedAnswers; ADR 0006 §21): read
 * through the camp's records (SetupGuessRecords.readCamp), each named as its record is called now
 * (MEMO-8.1), so a guess about a record that is gone is never read and never takes the place of
 * a live answer, however many there are (MEMO-8.3). One kept before guesses named their record is
 * not listed either.
 */
public with sharing class LearnedGuesses {
  /** The most answers the screen lists, newest first. */
  public static final Integer MAX_ROWS = 5000;

  /**
   * The camp's answers (no guesses among them, newest first) with its guesses, newest first, at
   * most MAX_ROWS. One query when Shoresh guessed nothing; six when it did.
   */
  public static List<ImportAnswer__c> withGuesses(
    List<ImportAnswer__c> answers,
    Id campId
  ) {
    List<ImportAnswer__c> kept = new List<ImportAnswer__c>();
    for (ImportAnswer__c row : answers) {
      // A guess kept before guesses named their record: about nothing Shoresh can find now.
      if (row.QuestionKey__c?.startsWith(SetupGuessValues.PREFIX) != true) {
        kept.add(row);
      }
    }
    return newestFirst(kept, guessesOf(campId));
  }

  /** The camp's guesses about records it has now, newest first, named as they are called now. */
  private static List<ImportAnswer__c> guessesOf(Id campId) {
    if (
      [
        SELECT COUNT()
        FROM ImportAnswer__c
        WHERE Camp__c = :campId AND Guess__c != NULL
        WITH USER_MODE
        LIMIT 1
      ] == 0
    ) {
      return new List<ImportAnswer__c>();
    }
    Map<String, SetupGuessRecords.Now> about = new Map<String, SetupGuessRecords.Now>();
    for (
      SetupGuessRecords.Now record : SetupGuessRecords.readCamp(campId).values()
    ) {
      for (String field : SetupGuessValues.fieldsFor(record.recordId)) {
        about.put(SetupGuessValues.guessOf(record.recordId, field), record);
      }
    }
    Set<String> live = about.keySet();
    List<ImportAnswer__c> rows = [
      SELECT
        Id,
        Guess__c,
        QuestionKey__c,
        Answer__c,
        Shape__c,
        FromSuggestion__c,
        FromLearned__c,
        CreatedDate,
        CreatedById,
        CreatedBy.FirstName,
        CreatedBy.Name,
        CreatedBy.IsActive,
        Camp__r.TimeZone__c
      FROM ImportAnswer__c
      WHERE Camp__c = :campId AND Guess__c IN :live
      WITH USER_MODE
      ORDER BY CreatedDate DESC, Id DESC
      LIMIT :MAX_ROWS
    ];
    for (ImportAnswer__c row : rows) {
      // Named as the record is called now; only in what is read, never saved.
      row.QuestionKey__c = about.get(row.Guess__c)
        .question(row.Guess__c.substringAfter('|'));
    }
    return rows;
  }

  /** Two lists, each newest first, as one, newest first, at most MAX_ROWS. */
  private static List<ImportAnswer__c> newestFirst(
    List<ImportAnswer__c> answers,
    List<ImportAnswer__c> guesses
  ) {
    List<ImportAnswer__c> result = new List<ImportAnswer__c>();
    Integer g = 0;
    for (ImportAnswer__c answer : answers) {
      while (g < guesses.size() && newer(guesses[g], answer)) {
        result.add(guesses[g++]);
      }
      result.add(answer);
    }
    while (g < guesses.size()) {
      result.add(guesses[g++]);
    }
    while (result.size() > MAX_ROWS) {
      result.remove(result.size() - 1);
    }
    return result;
  }

  private static Boolean newer(ImportAnswer__c one, ImportAnswer__c other) {
    return one.CreatedDate > other.CreatedDate ||
      (one.CreatedDate == other.CreatedDate &&
      String.valueOf(one.Id) > String.valueOf(other.Id));
  }
}
