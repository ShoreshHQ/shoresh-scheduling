/**
 * A refusal said to the person on a screen, or to an AI (docs/protocol/api.md API-1.105). A screen
 * may tell the director what to do next ("First choose another location for that activity"); an AI
 * is told only what is wrong, since a smaller AI reads advice as an instruction and repairs things
 * itself, unasked. The one runner (AgentRequest.answer) marks an action as an agent's.
 */
public with sharing class AgentRefusal {
  public static Boolean forAgent = false;

  /** The screen's sentence, or the agent's. */
  public static String say(String screen, String agent) {
    return forAgent ? agent : screen;
  }

  /** The problem, then the screen's advice; an agent hears the problem alone. */
  public static String withFix(String problem, String fix) {
    return forAgent ? problem : problem + ' ' + fix;
  }

  /**
   * A failure an AI door says in its own words (before, then the failure's own words, then
   * after), keeping its kind, so it is answered the same from every door (API-1.177): someone
   * else's change stays a conflict (409), Shoresh's or the screen's refusal stays a refusal (400),
   * and anything else stays Shoresh not knowing why (500), with its one support code.
   */
  public static Exception wrapped(String before, Exception e, String after) {
    return sameKind(e, (before ?? '') + ScreenErrors.words(e) + (after ?? ''));
  }

  /** wrapped(before, e, after) with nothing after. */
  public static Exception wrapped(String before, Exception e) {
    return wrapped(before, e, null);
  }

  /** The door's own sentence for e (made from ScreenErrors.words(e) once), as e's kind. */
  public static Exception sameKind(Exception e, String said) {
    return FailureKind.of(e, said);
  }
}
