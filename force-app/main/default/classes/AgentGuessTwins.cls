/**
 * Two guesses the AI names alike (mark_looks_right, AgentConfirmGuess; API-1.60): told apart by
 * the value it read when they sit in one place, never picked between places.
 */
public with sharing class AgentGuessTwins {
  /**
   * Of several guesses one name names, all in one place, the one holding the value the AI read
   * (two groups of one name in a program, each in its own division: MEMO-8.1); else all of them,
   * to be asked about (in two places, the place is asked for, API-1.60).
   */
  public static List<AgentGuesses.Entry> holding(
    List<AgentGuesses.Entry> matched,
    String seen
  ) {
    if (matched.size() < 2 || seen == null) {
      return matched;
    }
    List<AgentGuesses.Entry> result = new List<AgentGuesses.Entry>();
    Set<String> places = new Set<String>();
    for (AgentGuesses.Entry entry : matched) {
      places.add(IncomingBatch.fold(entry.place ?? ''));
      if (SeenSaves.value(entry.value, seen)) {
        result.add(entry);
      }
    }
    if (places.size() > 1) {
      return matched;
    }
    return result.size() == 1 ? result : matched;
  }
}
