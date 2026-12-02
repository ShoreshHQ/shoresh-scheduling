/**
 * The guesses still standing on the records a setup screen shows (SetupGuesses, ADR 0006 §21):
 * each field of a record that the camp remembers as guessed (ImportAnswer__c.Guess__c, by the
 * record's Id). A guess is forgotten when a person says it looks right or the field changes
 * (SetupGuessForget), so a guess remembered is a guess standing (MEMO-8.1, MEMO-8.2). One query,
 * for exactly the records and fields the screen shows, however many answers the camp has
 * (MEMO-8.4).
 */
public with sharing class SetupGuessStanding {
  public final List<SetupGuesses.Guess> result = new List<SetupGuesses.Guess>();
  // The fields a screen shows, by what a guess about each would be: "<record Id>|<field>".
  private final Map<String, Shown> shown = new Map<String, Shown>();
  private final List<String> order = new List<String>();

  private class Shown {
    Id recordId;
    String field;
    String value;
  }

  /**
   * One field of a record the screen shows, with the value said beside the mark (a group's
   * division), or null.
   */
  public void add(Id recordId, String field, String value) {
    Shown one = new Shown();
    one.recordId = recordId;
    one.field = field;
    one.value = value;
    String key = SetupGuessValues.guessOf(recordId, field);
    if (!shown.containsKey(key)) {
      order.add(key);
    }
    shown.put(key, one);
  }

  /** The fields added that the camp remembers as guessed, in the order added. One query. */
  public List<SetupGuesses.Guess> read(Id campId) {
    if (shown.isEmpty()) {
      return result;
    }
    Set<String> wanted = shown.keySet();
    Set<String> guessed = new Set<String>();
    for (ImportAnswer__c row : [
      SELECT Guess__c
      FROM ImportAnswer__c
      WHERE Camp__c = :campId AND Guess__c IN :wanted
      WITH USER_MODE
    ]) {
      guessed.add(row.Guess__c);
    }
    for (String key : order) {
      if (!guessed.contains(key)) {
        continue;
      }
      Shown one = shown.get(key);
      SetupGuesses.Guess guess = new SetupGuesses.Guess();
      guess.recordId = one.recordId;
      guess.field = one.field;
      guess.value = one.value;
      result.add(guess);
    }
    return result;
  }
}
